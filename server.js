// ============================================================
// Emberhold — eigener Server (Node.js + WebSocket)
//
// Macht zwei Dinge:
// 1. Liefert die Spieldateien (index.html, style.css, *.js) per HTTP aus.
// 2. Ist über WebSocket die EINZIGE Instanz, die die Spielsimulation
//    ausführt (nutzt dieselbe game.js wie der Browser). Alle Clients
//    (auch der "Host" in der Lobby) sind reine Anzeige-Clients, die
//    nur Befehle senden und Zustände empfangen.
//
// Start:  npm install   (einmalig)
//         npm start     (oder: node server.js)
// Dann im Browser http://localhost:3000 öffnen (oder die LAN-IP /
// öffentliche IP des Rechners, auf dem der Server läuft, für Freunde).
// ============================================================

const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { CONFIG, createInitialState, applyCommand, simulateTick } = require('./game.js');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = __dirname;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

// ---------------- Statischer Dateiserver ----------------

const server = http.createServer((req, res) => {
  let reqPath = decodeURIComponent(req.url.split('?')[0]);
  if (reqPath === '/') reqPath = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, reqPath));

  // Traversal außerhalb des Ordners verhindern
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Verboten'); return; }
  // server.js & package*.json nicht ausliefern
  if (/^\/(server\.js|package(-lock)?\.json)$/.test(reqPath)) { res.writeHead(404); res.end('Nicht gefunden'); return; }

  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Nicht gefunden'); return; }
    const ext = path.extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

// ---------------- WebSocket / Spiel-Autorität ----------------

const wss = new WebSocketServer({ server });

let nextPlayerNum = 0;
const lobby = [];          // [{ id, name, ws }] — Reihenfolge = lobby[0] ist Host
let gameState = null;
let gameStarted = false;
let commandQueue = [];     // [{ playerId, command }]
let gameLoopTimer = null;

function broadcast(msg) {
  const data = JSON.stringify(msg);
  wss.clients.forEach(client => { if (client.readyState === client.OPEN) client.send(data); });
}

function broadcastLobby() {
  broadcast({
    type: 'playerList',
    players: lobby.map((p, i) => ({ id: p.id, name: p.name, isHost: i === 0 })),
  });
}

wss.on('connection', (ws) => {
  let playerId = null;

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }

    if (msg.type === 'join') {
      if (gameStarted) {
        ws.send(JSON.stringify({ type: 'error', message: 'Das Spiel läuft schon — bitte warten, bis eine neue Runde startet.' }));
        return;
      }
      if (lobby.length >= CONFIG.MAX_PLAYERS) {
        ws.send(JSON.stringify({ type: 'error', message: `Raum ist voll (max. ${CONFIG.MAX_PLAYERS} Spieler).` }));
        return;
      }
      playerId = 'p' + (nextPlayerNum++);
      const name = String(msg.name || 'Held').trim().slice(0, 16) || 'Held';
      lobby.push({ id: playerId, name, ws });
      ws.send(JSON.stringify({ type: 'welcome', playerId, isHost: lobby.length === 1 }));
      broadcastLobby();
      console.log(`[+] ${name} (${playerId}) ist beigetreten (${lobby.length} Spieler im Raum)`);
    }

    else if (msg.type === 'requestStart') {
      if (gameStarted || !playerId) return;
      if (lobby[0]?.id !== playerId) return; // nur der Host darf starten
      if (lobby.length < 1) return;
      startGame();
    }

    else if (msg.type === 'input') {
      if (!gameStarted || !playerId) return;
      commandQueue.push({ playerId, command: msg.command });
    }
  });

  ws.on('close', () => {
    if (!playerId) return;
    const idx = lobby.findIndex(p => p.id === playerId);
    if (idx !== -1) {
      const [left] = lobby.splice(idx, 1);
      console.log(`[-] ${left.name} (${playerId}) hat den Raum verlassen`);
      if (!gameStarted) broadcastLobby();
    }
  });
});

function startGame() {
  gameStarted = true;
  gameState = createInitialState(lobby.map(p => ({ id: p.id, name: p.name })));
  commandQueue = [];
  broadcast({ type: 'start', players: lobby.map(p => ({ id: p.id, name: p.name })) });
  console.log(`Spiel gestartet mit ${lobby.length} Held(en).`);

  gameLoopTimer = setInterval(() => {
    const dt = CONFIG.TICK_MS / 1000;
    commandQueue.forEach(({ playerId, command }) => applyCommand(gameState, playerId, command));
    commandQueue = [];
    simulateTick(gameState, dt);
    broadcast({ type: 'state', state: gameState });

    if (gameState.victory) {
      clearInterval(gameLoopTimer);
      gameLoopTimer = null;
      broadcast({ type: 'victory' });
      console.log('Sieg! Der Oger-König wurde besiegt.');
      // Server läuft weiter, aber die Runde ist vorbei. Für eine neue Runde
      // muss der Server neu gestartet werden (siehe README).
    }
  }, CONFIG.TICK_MS);
}

server.listen(PORT, () => {
  console.log(`Emberhold-Server läuft auf http://localhost:${PORT}`);
  console.log('Für Freunde im selben Netzwerk: deine LAN-IP statt "localhost" verwenden.');
});
