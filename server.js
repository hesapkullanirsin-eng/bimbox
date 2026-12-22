const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// index.html dosyasını sun
app.use(express.static(path.join(__dirname)));

// Oyunun relay sunucusunu algılaması için gerekli endpoint
app.get('/ping', (req, res) => {
  res.type('text/plain').send('kbs-ok');
});

const server = http.createServer(app);
const wss = new WebSocket.Server({ server, path: '/ws' });

// Odaları tutan yapı: code -> { host: ws, guest: ws }
const rooms = new Map();

function safeSend(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

wss.on('connection', (ws) => {
  let myCode = null;
  let role = null; // 'host' veya 'guest'

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch (e) {
      return;
    }

    if (msg.t === 'ping') {
      return;
    }

    // Oda Kurma (Normal 2 Kişilik veya TV Modu)
    if (msg.t === 'host') {
      const code = String(msg.code || '').toUpperCase().slice(0, 8);
      if (code.length < 4) return;
      if (rooms.has(code)) {
        safeSend(ws, { t: 'err', e: 'unavailable-id' });
        return;
      }
      myCode = code;
      role = 'host';
      rooms.set(code, { host: ws, guest: null });
      safeSend(ws, { t: 'hosted', code });
    }

    // Odaya Katılma
    else if (msg.t === 'join') {
      const code = String(msg.code || '').toUpperCase().slice(0, 8);
      const room = rooms.get(code);
      if (!room) {
        safeSend(ws, { t: 'err', e: 'peer-unavailable' });
        return;
      }
      if (room.guest) {
        safeSend(ws, { t: 'err', e: 'full' });
        return;
      }
      myCode = code;
      role = 'guest';
      room.guest = ws;

      safeSend(room.host, { t: 'joined' });
      safeSend(room.guest, { t: 'joined' });
    }

    // Veri İletimi (Oyun içi senkronizasyon + TV Kamera İskelet verisi)
    else if (msg.t === 'd' && myCode) {
      const room = rooms.get(myCode);
      if (!room) return;
      const target = role === 'host' ? room.guest : room.host;
      if (target) {
        safeSend(target, { t: 'd', d: msg.d });
      }
    }
  });

  ws.on('close', () => {
    if (!myCode) return;
    const room = rooms.get(myCode);
    if (!room) return;

    const other = role === 'host' ? room.guest : room.host;
    if (other) {
      safeSend(other, { t: 'bye' });
    }

    if (role === 'host') {
      rooms.delete(myCode);
    } else if (role === 'guest') {
      room.guest = null;
    }
  });
});

server.listen(PORT, () => {
  console.log(`Oyun sunucusu çalışıyor: http://localhost:${PORT}`);
});
