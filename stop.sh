#!/usr/bin/env bash
# Stoppt Clean OS und löscht alle noch laufenden Sitzungen.
set -euo pipefail
cd "$(dirname "$0")"
docker compose down
ids="$(docker ps -aq --filter label=clean-os=session)"
[ -n "$ids" ] && docker rm -f $ids >/dev/null
echo "Clean OS gestoppt, alle Sitzungen gelöscht."
