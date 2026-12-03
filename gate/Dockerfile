FROM node:22-alpine

# noVNC-Client (nur die Browser-Bibliothek)
RUN apk add --no-cache git \
 && git clone --depth 1 --branch v1.5.0 https://github.com/novnc/noVNC /tmp/novnc \
 && mkdir -p /app/public/novnc \
 && cp -r /tmp/novnc/core /tmp/novnc/vendor /app/public/novnc/ \
 && rm -rf /tmp/novnc && apk del git

WORKDIR /app
COPY server.js ./
COPY public ./public

ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.js"]
