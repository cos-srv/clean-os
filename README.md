# Clean OS

Amnesisches Linux im Browser: Login mit 16-stelligem Code → frischer Debian-Desktop
(Openbox, Tor Browser, Dateimanager, Terminal) → bei Refresh / Tab schließen wird alles gelöscht.

## Starten

Voraussetzung: Docker (Docker Desktop, OrbStack oder Colima).

```bash
bash start.sh     # baut alles, zeigt den Zugangscode
bash stop.sh      # stoppt alles, löscht laufende Sitzungen
```

Dann **http://localhost:8080** öffnen (am besten im privaten Fenster).
Neuen Code erzeugen: `.env` löschen und `bash start.sh` erneut ausführen.

## Was wird wo gespeichert?

| Ort | Was |
| --- | --- |
| Desktop-Container | `/home/user` und `/tmp` liegen nur im RAM (tmpfs). Logging aus. Container wird bei Verbindungsende gelöscht. |
| Gate | Hält Sitzungen nur im Arbeitsspeicher. Keine Cookies, kein Logging von Nutzern. |
| Dein Browser | Kein Cache, kein Storage (`no-store`, `Clear-Site-Data`). Der Desktop ist nur ein Bildstrom. |
| Dein Rechner | Nur `.env` mit dem Zugangscode. |

## Grenzen – ehrlich

- **Browser-Verlauf:** Eine Webseite kann nicht verhindern, dass dein Browser
  `localhost:8080` in den Verlauf schreibt → privates Fenster benutzen.
- **Anonymität:** Nur der **Tor Browser** ist anonym. Das Terminal geht direkt ins
  Internet, außer du nutzt `torsocks <befehl>` (Tor Browser muss offen sein).
- **Echte Anonymität gegenüber dem eigenen Rechner** (RAM, Netzwerk, Betriebssystem)
  bietet nur ein amnesisches System wie **Tails** vom USB-Stick.
- **Leistung:** Läuft nativ auf x86_64 und ARM64 (Apple Silicon), keine Emulation.
  Desktop: TigerVNC + Openbox + tint2 statt eines vollen Desktops.
- **Fenstergröße Tor Browser:** wird absichtlich auf Standardmaße gerundet (Schutz vor
  Fingerprinting) – deshalb füllt er den Bildschirm nicht ganz aus.
- **Desktop:** Rechtsklick auf den Hintergrund öffnet das Menü (Tor Browser, Dateien, Terminal).
- **Server-Betrieb:** Das Gate hat Zugriff auf den Docker-Socket (= root auf dem Host).
  Nur auf einem eigenen Server betreiben, immer hinter HTTPS.
- Kein `sudo` im Desktop (bewusst: kein root, keine Capabilities).
