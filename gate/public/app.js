import RFB from "/novnc/core/rfb.js";

const $ = (id) => document.getElementById(id);
const login = $("login");
const screen = $("screen");
const form = $("form");
const input = $("code");
const toggle = $("toggle");
const submit = $("submit");
const status = $("status");
const statusText = status.querySelector("span");

const READY = "bereit · nur ram";
const setStatus = (text, kind = "") => {
  statusText.textContent = text;
  status.className = kind;
};

// Code formatieren: 0000 0000 0000 0000
input.addEventListener("input", () => {
  const digits = input.value.replace(/\D/g, "").slice(0, 16);
  input.value = digits.replace(/(\d{4})(?=\d)/g, "$1 ");
  if (status.className === "err") setStatus(READY);
});

toggle.addEventListener("click", () => {
  const masked = input.classList.toggle("masked");
  toggle.setAttribute("aria-label", masked ? "Code anzeigen" : "Code verbergen");
  input.focus();
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const code = input.value.replace(/\D/g, "");
  if (code.length !== 16) return setStatus("code hat 16 ziffern", "err");

  submit.disabled = true;
  setStatus("starte desktop", "busy");

  let res;
  try {
    res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, w: window.innerWidth, h: window.innerHeight }),
      cache: "no-store",
      credentials: "omit",
    });
  } catch {
    submit.disabled = false;
    return setStatus("server nicht erreichbar", "err");
  }

  const data = await res.json().catch(() => ({}));
  submit.disabled = false;
  if (!res.ok) return setStatus((data.error || "unbekannter fehler").replace(/\.$/, "").toLowerCase(), "err");

  input.value = ""; // Code nicht im DOM behalten
  setStatus("verbinde", "busy");
  connect(data.token);
});

function connect(token) {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  const rfb = new RFB(screen, `${proto}://${location.host}/ws?t=${encodeURIComponent(token)}`);
  // Desktop passt sich der Fenstergröße an (kein Skalieren = scharf + schnell)
  rfb.resizeSession = true;
  rfb.scaleViewport = false;
  rfb.qualityLevel = 7;
  rfb.compressionLevel = 1;
  rfb.focusOnClick = true;
  rfb.background = "#0b0c0e";

  rfb.addEventListener("connect", () => {
    screen.classList.remove("pending");
    login.hidden = true;
    rfb.focus();
  });
  rfb.addEventListener("disconnect", () => {
    screen.replaceChildren();
    screen.hidden = true;
    screen.classList.remove("pending");
    login.hidden = false;
    setStatus("sitzung beendet · alles gelöscht");
    input.focus();
  });
  // Unsichtbar, aber mit Layout – noVNC braucht die Größe schon beim Verbinden
  screen.classList.add("pending");
  screen.hidden = false;
}

input.focus();
