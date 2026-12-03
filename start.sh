#!/usr/bin/env bash
# Baut alles und startet Clean OS. Beim ersten Start wird ein 16-stelliger
# Zugangscode erzeugt und in .env gespeichert (nur auf diesem Rechner).
set -euo pipefail
cd "$(dirname "$0")"

if ! err="$(docker info 2>&1 >/dev/null)"; then
  echo "Docker läuft nicht. Starte Docker Desktop (open -a Docker) bzw. OrbStack, warte bis es bereit ist, und versuch es nochmal."
  echo
  echo "Meldung von Docker:"
  echo "$err" | tail -3
  exit 1
fi

if [ ! -f .env ]; then
  code="$(LC_ALL=C tr -dc '0-9' </dev/urandom 2>/dev/null | head -c 16 || true)"
  umask 077
  echo "ACCESS_CODE=$code" > .env
  echo "Neuer Zugangscode erzeugt."
fi

echo "→ Baue Desktop-Image (beim ersten Mal einige Minuten) …"
docker build -t clean-os-desktop ./desktop

echo "→ Starte Gate …"
docker compose up -d --build

code="$(grep '^ACCESS_CODE=' .env | cut -d= -f2)"
echo
echo "  Clean OS läuft:  http://localhost:8080"
echo "  Zugangscode:     ${code:0:4} ${code:4:4} ${code:8:4} ${code:12:4}"
echo
echo "  Tipp: in einem privaten Fenster öffnen, dann bleibt auch lokal kein Verlauf."
