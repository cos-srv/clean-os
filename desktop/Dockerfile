# Flüchtiger Linux-Desktop: Debian + Openbox + Terminal + Tor Browser, per noVNC erreichbar.
# Läuft nativ auf x86_64 und ARM64 (Apple Silicon) – keine Emulation.
FROM debian:bookworm-slim

ARG TARGETARCH
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8

# Bewusst minimal: ein VNC-X-Server, ein Fenstermanager, ein Panel, ein Terminal, ein Dateimanager.
RUN apt-get update && apt-get install -y --no-install-recommends \
      tigervnc-standalone-server websockify \
      openbox tint2 lxterminal pcmanfm x11-xserver-utils \
      adwaita-icon-theme gnome-themes-extra gtk2-engines-pixbuf fonts-dejavu-core \
      ca-certificates curl gnupg dirmngr jq xz-utils \
      libgtk-3-0 libdbus-glib-1-2 libasound2 libx11-xcb1 libxt6 \
      nano less procps iproute2 torsocks \
  && rm -rf /var/lib/apt/lists/* /usr/share/doc/* /usr/share/man/* /usr/share/locale/*

# Tor Browser: neueste stabile Version direkt von torproject.org, passend zur CPU.
# Die Signatur wird gegen den offiziellen Tor-Browser-Signaturschlüssel geprüft –
# stimmt sie nicht, bricht der Build ab.
ARG TB_KEY=EF6E286DDA85EA2A4BA7DE684E2C6E8793298290
RUN set -eux; \
    case "$TARGETARCH" in \
      amd64) plat=linux-x86_64 ;; \
      arm64) plat=linux-aarch64 ;; \
      *) echo "Nicht unterstützte Architektur: $TARGETARCH"; exit 1 ;; \
    esac; \
    entry="$(curl -fsSL https://aus1.torproject.org/torbrowser/update_3/release/downloads.json | jq -c --arg p "$plat" '.downloads[$p].ALL')"; \
    curl -fsSL -o /tmp/tb.tar.xz "$(echo "$entry" | jq -r .binary)"; \
    curl -fsSL -o /tmp/tb.tar.xz.asc "$(echo "$entry" | jq -r .sig)"; \
    export GNUPGHOME="$(mktemp -d)"; \
    gpg --batch --auto-key-locate nodefault,wkd --locate-keys torbrowser@torproject.org; \
    gpg --batch --status-fd 1 --verify /tmp/tb.tar.xz.asc /tmp/tb.tar.xz | grep -q "VALIDSIG .* ${TB_KEY}\$"; \
    mkdir -p /opt/tb; \
    tar -xJf /tmp/tb.tar.xz -C /opt/tb --strip-components=1 --no-same-owner --no-same-permissions; \
    # Archiv bringt Rechte 700 mit → für den Desktop-User lesbar machen
    chmod -R u+rwX,go+rX,go-w /opt/tb; \
    rm -rf /tmp/tb.tar.xz /tmp/tb.tar.xz.asc "$GNUPGHOME"; \
    apt-get purge -y --auto-remove gnupg dirmngr jq xz-utils

RUN useradd -m -u 1000 -s /bin/bash user
COPY skel/ /etc/skel/
COPY start.sh /usr/local/bin/start-desktop
RUN chmod 755 /usr/local/bin/start-desktop

USER user
WORKDIR /home/user
EXPOSE 6080
CMD ["/usr/local/bin/start-desktop"]
