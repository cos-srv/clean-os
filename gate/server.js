"use strict";
// Clean OS – Gate
// Prüft den 16-stelligen Zugangscode, startet pro Login einen frischen
// Desktop-Container und leitet den noVNC-WebSocket dorthin weiter.
// Sobald die Verbindung endet (Refresh, Tab zu, Netz weg), wird der Container
// sofort gelöscht. Es werden keine Cookies gesetzt und nichts protokolliert.

const http = require("node:http");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = Number(process.env.PORT) || 8080;
const ACCESS_CODE = String(process.env.ACCESS_CODE || "").replace(/\D/g, "");
const IMAGE = process.env.DESKTOP_IMAGE || "clean-os-desktop";
const NETWORK = process.env.DOCKER_NETWORK || "cleanos-net";
const MAX_SESSIONS = Number(process.env.MAX_SESSIONS) || 1;
const MAX_MINUTES = Number(process.env.SESSION_MAX_MINUTES) || 240;
const TRUST_PROXY = process.env.TRUST_PROXY === "1";
const CONNECT_TIMEOUT_MS = 60_000;
const LABEL = "clean-os";

if (!/^\d{16}$/.test(ACCESS_CODE)) {
  console.error("ACCESS_CODE muss genau 16 Ziffern haben (siehe .env).");
  process.exit(1);
}
const CODE_HASH = crypto.createHash("sha256").update(ACCESS_CODE).digest();

// ---------------------------------------------------------------- Docker-API

function docker(method, apiPath, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        socketPath: "/var/run/docker.sock",
        method,
        path: apiPath,
        headers: data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {},
      },
      (res) => {
        let buf = "";
        res.setEncoding("utf8");
        res.on("data", (c) => (buf += c));
        res.on("end", () => {
          if (res.statusCode >= 400) return reject(new Error(`Docker ${method} ${apiPath}: ${res.statusCode} ${buf.trim()}`));
          try {
            resolve(buf ? JSON.parse(buf) : null);
          } catch {
            resolve(buf);
          }
        });
      },
    );
    req.on("error", reject);
    if (data) req.write(data);
    req.end();
  });
}

async function createDesktop(width, height) {
  const name = `cleanos-${crypto.randomBytes(6).toString("hex")}`;
  await docker("POST", `/containers/create?name=${name}`, {
    Image: IMAGE,
    Hostname: "clean",
    Env: [`GEOMETRY=${width}x${height}`],
    Labels: { [LABEL]: "session" },
    HostConfig: {
      NetworkMode: NETWORK,
      AutoRemove: true,
      ShmSize: 512 * 1024 * 1024,
      Memory: 3 * 1024 * 1024 * 1024,
      NanoCpus: 2_000_000_000,
      PidsLimit: 1024,
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges"],
      // Alles Beschreibbare liegt nur im RAM
      Tmpfs: {
        "/home/user": "rw,exec,nosuid,nodev,uid=1000,gid=1000,mode=700,size=2g",
        "/tmp": "rw,exec,nosuid,nodev,mode=1777,size=512m",
      },
      LogConfig: { Type: "none", Config: {} },
    },
  });
  try {
    await docker("POST", `/containers/${name}/start`);
    await waitForPort(name, 6080, 30_000);
  } catch (err) {
    await removeDesktop(name);
    throw err;
  }
  return name;
}

async function removeDesktop(name) {
  try {
    await docker("DELETE", `/containers/${name}?force=true&v=true`);
  } catch {
    // existiert schon nicht mehr (AutoRemove) – ok
  }
}

async function cleanupOrphans() {
  const filters = encodeURIComponent(JSON.stringify({ label: [`${LABEL}=session`] }));
  const list = await docker("GET", `/containers/json?all=true&filters=${filters}`);
  await Promise.all(list.map((c) => removeDesktop(c.Id)));
  if (list.length) console.log(`${list.length} alte Sitzung(en) entfernt.`);
}

async function containerRunning(name) {
  try {
    const info = await docker("GET", `/containers/${name}/json`);
    return info.State.Running;
  } catch {
    return false; // schon gelöscht (AutoRemove) → abgestürzt
  }
}

// Wartet, bis websockify im Container lauscht. Stürzt der Container ab,
// wird sofort abgebrochen statt bis zum Timeout zu warten.
function waitForPort(host, port, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let tries = 0;
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const s = net.connect({ host, port });
      s.once("connect", () => {
        s.destroy();
        setTimeout(resolve, 300); // Fenstermanager kurz zeichnen lassen
      });
      s.once("error", async () => {
        s.destroy();
        tries += 1;
        if (Date.now() > deadline) return reject(new Error("Desktop startet nicht (Timeout)"));
        if (tries % 5 === 0 && !(await containerRunning(host))) return reject(new Error("Desktop-Container abgestürzt"));
        setTimeout(attempt, 150);
      });
    };
    attempt();
  });
}

// ---------------------------------------------------------------- Sitzungen

/** token -> { host, used, connectTimer, maxTimer } */
const sessions = new Map();
let starting = 0;

function destroySession(token) {
  const s = sessions.get(token);
  if (!s) return;
  sessions.delete(token);
  clearTimeout(s.connectTimer);
  clearTimeout(s.maxTimer);
  removeDesktop(s.host);
}

// ---------------------------------------------------------------- Brute-Force-Schutz

const attempts = new Map(); // ip -> { fails, blockedUntil }
const MAX_FAILS = 5;
const BLOCK_MS = 15 * 60_000;

function clientIp(req) {
  if (TRUST_PROXY) {
    const fwd = req.headers["x-forwarded-for"];
    if (typeof fwd === "string") return fwd.split(",")[0].trim();
  }
  return req.socket.remoteAddress || "?";
}

function isBlocked(ip) {
  const a = attempts.get(ip);
  return a && a.blockedUntil > Date.now();
}

function registerFail(ip) {
  const a = attempts.get(ip) || { fails: 0, blockedUntil: 0 };
  a.fails += 1;
  if (a.fails >= MAX_FAILS) {
    a.blockedUntil = Date.now() + BLOCK_MS;
    a.fails = 0;
  }
  attempts.set(ip, a);
}

function codeMatches(code) {
  const hash = crypto.createHash("sha256").update(code).digest();
  return crypto.timingSafeEqual(hash, CODE_HASH);
}

// ---------------------------------------------------------------- HTTP

const SECURITY_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
  Pragma: "no-cache",
  Expires: "0",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  "Content-Security-Policy":
    "default-src 'self'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const PUBLIC_DIR = path.join(__dirname, "public");

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, ...headers });
  res.end(body);
}

function json(res, status, obj) {
  send(res, status, JSON.stringify(obj), { "Content-Type": "application/json" });
}

function readBody(req, limit = 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("zu groß"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function handleLogin(req, res) {
  const ip = clientIp(req);
  if (isBlocked(ip)) return json(res, 429, { error: "Zu viele Fehlversuche. Bitte später erneut versuchen." });

  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch {
    return json(res, 400, { error: "Ungültige Anfrage." });
  }

  const code = String(body.code || "").replace(/\D/g, "");
  if (code.length !== 16 || !codeMatches(code)) {
    registerFail(ip);
    await new Promise((r) => setTimeout(r, 800));
    return json(res, 401, { error: "Falscher Zugangscode." });
  }
  attempts.delete(ip);

  if (sessions.size + starting >= MAX_SESSIONS) {
    return json(res, 429, { error: "Es läuft bereits eine Sitzung. Schließe sie zuerst." });
  }

  const clamp = (v, min, max, def) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(Math.max(n, min), max) & ~1 : def;
  };
  const width = clamp(body.w, 1024, 2560, 1600);
  const height = clamp(body.h, 640, 1600, 900);

  starting += 1;
  let host;
  try {
    host = await createDesktop(width, height);
  } catch (err) {
    console.error("Start fehlgeschlagen:", err.message);
    return json(res, 500, { error: "Desktop konnte nicht gestartet werden." });
  } finally {
    starting -= 1;
  }

  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, {
    host,
    used: false,
    // Wird die Verbindung nicht innerhalb von 60 s aufgebaut → löschen
    connectTimer: setTimeout(() => destroySession(token), CONNECT_TIMEOUT_MS),
    maxTimer: setTimeout(() => destroySession(token), MAX_MINUTES * 60_000),
  });
  json(res, 200, { token });
}

function serveStatic(req, res) {
  const url = new URL(req.url, "http://x");
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, "Forbidden");

  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, "Not found");
    const headers = { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" };
    // Beim Laden der Startseite alles löschen, was der Browser evtl. zu dieser Seite hält
    if (rel === "/index.html") headers["Clear-Site-Data"] = '"cache", "cookies", "storage"';
    send(res, 200, data, headers);
  });
}

const server = http.createServer((req, res) => {
  if (req.method === "POST" && req.url === "/api/login") {
    handleLogin(req, res).catch(() => json(res, 500, { error: "Serverfehler." }));
  } else if (req.method === "GET" || req.method === "HEAD") {
    serveStatic(req, res);
  } else {
    send(res, 405, "Method not allowed");
  }
});

// ---------------------------------------------------------------- WebSocket-Weiterleitung

server.on("upgrade", (req, socket, head) => {
  const reject = (code) => socket.end(`HTTP/1.1 ${code}\r\nConnection: close\r\n\r\n`);
  const url = new URL(req.url, "http://x");
  const token = url.searchParams.get("t") || "";
  const s = url.pathname === "/ws" ? sessions.get(token) : undefined;

  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return reject("403 Forbidden");
    } catch {
      return reject("403 Forbidden");
    }
  }
  // Token gilt genau für eine Verbindung → Refresh = neue Anmeldung nötig
  if (!s || s.used) return reject("403 Forbidden");
  s.used = true;
  clearTimeout(s.connectTimer);

  const upstream = net.connect({ host: s.host, port: 6080 });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    socket.destroy();
    upstream.destroy();
    destroySession(token);
  };

  upstream.once("connect", () => {
    let raw = "GET /websockify HTTP/1.1\r\n";
    for (let i = 0; i < req.rawHeaders.length; i += 2) raw += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    upstream.write(raw + "\r\n");
    if (head && head.length) upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  upstream.on("error", close);
  upstream.on("close", close);
  socket.on("error", close);
  socket.on("close", close);
});

// ---------------------------------------------------------------- Start / Stopp

async function shutdown() {
  await Promise.all([...sessions.keys()].map((t) => destroySession(t)));
  await cleanupOrphans().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

cleanupOrphans()
  .catch((err) => console.error("Docker nicht erreichbar:", err.message))
  .finally(() => server.listen(PORT, () => console.log(`Clean OS Gate läuft auf Port ${PORT}`)));
