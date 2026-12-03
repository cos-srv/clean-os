#!/bin/bash
# Startet eine Desktop-Sitzung. /home/user und /tmp sind tmpfs (nur RAM) –
# beim Beenden des Containers ist alles weg.
set -euo pipefail

export HOME=/home/user USER=user DISPLAY=:1 PATH="/home/user/.local/bin:$PATH"
GEOMETRY="${GEOMETRY:-1600x900}"
[[ "$GEOMETRY" =~ ^[0-9]{3,4}x[0-9]{3,4}$ ]] || GEOMETRY=1600x900

# X-Server + VNC in einem Prozess (TigerVNC). Nur lokal, die Brücke unten
# ist der einzige Weg hinein. Fenstergröße folgt dem Browserfenster.
Xvnc :1 -geometry "$GEOMETRY" -depth 24 -dpi 96 \
  -localhost -rfbport 5900 -SecurityTypes None -AlwaysShared \
  -AcceptSetDesktopSize -nolisten tcp -CompareFB 1 >/dev/null 2>&1 &

# Währenddessen Home-Verzeichnis frisch aufsetzen
cp -rT /etc/skel "$HOME"
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications"
sed -e 's#<name>Clearlooks</name>#<name>clean</name>#' \
    -e 's#<number>4</number>#<number>1</number>#' \
    -e 's#<name>sans</name>#<name>DejaVu Sans Mono</name>#g' \
    -e 's#<size>8</size>#<size>10</size>#g' \
    -e 's#<policy>Smart</policy>#<policy>UnderMouse</policy>#' \
    /etc/xdg/openbox/rc.xml > "$HOME/.config/openbox/rc.xml"

# Tor Browser in den RAM kopieren (Profil, Verlauf, Tor-Daten landen dadurch nie auf der Platte)
cp -R /opt/tb "$HOME/.tor-browser"
# Downloads des Tor Browsers direkt im Home sichtbar machen
mkdir -p "$HOME/.tor-browser/Browser/Downloads"
ln -s "$HOME/.tor-browser/Browser/Downloads" "$HOME/Downloads"
profile="$HOME/.tor-browser/Browser/TorBrowser/Data/Browser/profile.default"
mkdir -p "$profile"
cat > "$profile/user.js" <<'EOF'
// Direkt mit dem Tor-Netzwerk verbinden, ohne Klick auf "Verbinden"
user_pref("torbrowser.settings.quickstart.enabled", true);
// Dunkle Oberfläche, Deutsch, keine Sprach-Hinweisleiste
user_pref("browser.theme.toolbar-theme", 0);
user_pref("ui.systemUsesDarkTheme", 1);
user_pref("intl.locale.requested", "de");
user_pref("intl.language_notification.shown", true);
EOF

cat > "$HOME/.local/bin/tor-browser" <<EOF
#!/bin/sh
exec "$HOME/.tor-browser/Browser/start-tor-browser" --detach "\$@"
EOF
chmod 755 "$HOME/.local/bin/tor-browser"

cat > "$HOME/.local/share/applications/tor-browser.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Tor Browser
Exec=$HOME/.local/bin/tor-browser
Icon=$HOME/.tor-browser/Browser/browser/chrome/icons/default/default128.png
Terminal=false
EOF

cat >> "$HOME/.bashrc" <<'EOF'

# --- Clean OS ---
export TORSOCKS_TOR_PORT=9150
PS1='\[\e[38;2;212;255;58m\]clean\[\e[0m\] \[\e[38;2;92;98;107m\]\w\[\e[0m\] › '
echo -e "\e[38;2;92;98;107mclean-os · ram only · wird beim Schließen gelöscht\e[0m"
echo -e "\e[38;2;92;98;107mtorsocks <befehl> → Traffic über Tor (Tor Browser muss offen sein)\e[0m"
EOF

for _ in $(seq 1 100); do [ -S /tmp/.X11-unix/X1 ] && break; sleep 0.05; done

xsetroot -solid '#0b0c0e' -cursor_name left_ptr
openbox >/dev/null 2>&1 &
tint2 >/dev/null 2>&1 &
tor-browser >/dev/null 2>&1 &

# WebSocket-Brücke für noVNC (nur im internen Docker-Netz erreichbar)
exec websockify 6080 127.0.0.1:5900 >/dev/null 2>&1
