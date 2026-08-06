// ============================================================
// Emberhold — server.js
// Node-Server, der das Spiel autoritativ simuliert und den
// Zustand per WebSocket an alle Spieler eines Raums sendet.
// Ersetzt die vorherige Peer-to-Peer-Variante (PeerJS): jetzt
// läuft ein echter Server, den man z. B. auf Render, Railway,
// Fly.io oder einem eigenen Root-Server hosten kann.
// ============================================================

const path = require('path');
const http = require('http');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');

const { CONFIG, createInitialState, applyCommand, simulateTick } = require('./public/game.js');

const PORT = process.env.PORT || 3000;

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// -------------------- Raumverwaltung --------------------

const rooms = new Map(); // code -> room

// Zeichen ohne leicht verwechselbare (I, O, 0, 1)
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeRoomCode() {
  let code;
  do {
    code = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function makeRoom(code) {
  const room = {
    code,
    players: [],       // [{id, name, ws}]
    creatorId: null,
    started: false,
    state: null,
    commandQueue: [],
    tickInterval: null,
    victorySent: false,
  };
  rooms.set(code, room);
  return room;
}

function addPlayer(room, ws, name) {
  const id = 'p' + room.players.length;
  const player = { id, name: String(name || 'Held').slice(0, 16) || 'Held', ws };
  room.players.push(player);
  ws.roomCode = room.code;
  ws.playerId = id;
  return player;
}

function publicPlayerList(room) {
  return room.players.map(p => ({ id: p.id, name: p.name }));
}

function broadcast(room, msg) {
  const data = JSON.stringify(msg);
  for (const p of room.players) {
    if (p.ws.readyState === WebSocket.OPEN) p.ws.send(data);
  }
}

function notifyPlayerList(room) {
  broadcast(room, { type: 'playerList', players: publicPlayerList(room) });
}

function send(ws, msg) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function startRoom(room) {
  room.started = true;
  room.state = createInitialState(publicPlayerList(room));
  broadcast(room, { type: 'start', players: publicPlayerList(room) });

  room.tickInterval = setInterval(() => {
    const dt = CONFIG.TICK_MS / 1000;
    for (const { playerId, command } of room.commandQueue) {
      applyCommand(room.state, playerId, command);
    }
    room.commandQueue = [];
    simulateTick(room.state, dt);
    broadcast(room, { type: 'state', state: room.state });

    if (room.state.victory && !room.victorySent) {
      room.victorySent = true;
      broadcast(room, { type: 'victory' });
      stopRoom(room);
    }
  }, CONFIG.TICK_MS);
}

function stopRoom(room) {
  if (room.tickInterval) {
    clearInterval(room.tickInterval);
    room.tickInterval = null;
  }
  // Leeren/beendeten Raum nach einer Weile aufräumen
  setTimeout(() => rooms.delete(room.code), 5 * 60 * 1000);
}

function handleDisconnect(ws) {
  const room = rooms.get(ws.roomCode);
  if (!room) return;

  room.players = room.players.filter(p => p.ws !== ws);

  if (room.players.length === 0) {
    stopRoom(room);
    rooms.delete(room.code);
    return;
  }
  // Falls der Raumersteller vor Spielstart geht, rückt der nächste nach
  if (!room.started && room.creatorId === ws.playerId) {
    room.creatorId = room.players[0].id;
  }
  if (!room.started) notifyPlayerList(room);
}

// -------------------- WebSocket-Nachrichten --------------------

wss.on('connection', ws => {
  ws.on('message', raw => {
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    handleMessage(ws, data);
  });
  ws.on('close', () => handleDisconnect(ws));
});

function handleMessage(ws, data) {
  if (!data || typeof data.type !== 'string') return;

  if (data.type === 'host') {
    const room = makeRoom(makeRoomCode());
    const player = addPlayer(room, ws, data.name);
    room.creatorId = player.id;
    send(ws, { type: 'hosted', code: room.code, playerId: player.id });
    notifyPlayerList(room);
    return;
  }

  if (data.type === 'join') {
    const room = rooms.get(String(data.code || '').toUpperCase());
    if (!room) { send(ws, { type: 'error', message: 'Raum nicht gefunden.' }); return; }
    if (room.started) { send(ws, { type: 'error', message: 'Das Spiel läuft bereits.' }); return; }
    if (room.players.length >= CONFIG.MAX_PLAYERS) { send(ws, { type: 'error', message: 'Der Raum ist voll.' }); return; }
    const player = addPlayer(room, ws, data.name);
    send(ws, { type: 'joined', code: room.code, playerId: player.id });
    notifyPlayerList(room);
    return;
  }

  // Alles Weitere braucht einen bestehenden Raum
  const room = rooms.get(ws.roomCode);
  if (!room) return;

  if (data.type === 'start') {
    if (room.started || ws.playerId !== room.creatorId) return;
    startRoom(room);
    return;
  }

  if (data.type === 'input') {
    if (!room.started || !data.command) return;
    room.commandQueue.push({ playerId: ws.playerId, command: data.command });
  }
}

server.listen(PORT, () => {
  console.log(`Emberhold-Server läuft auf http://localhost:${PORT}`);
});
