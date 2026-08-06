// ============================================================
// Emberhold — Netzwerk-Layer (WebSocket, Server-autoritativ)
// Der Node-Server (server.js) simuliert das Spiel und sendet
// regelmäßig den kompletten Zustand an alle Clients im Raum.
// Clients senden nur Befehle (Bewegen, Angreifen, ...) an den Server.
// Wer den Raum erstellt hat, ist "Host" nur im Sinne der Lobby-UI
// (er hat den Start-Button) — die Simulation läuft für alle gleich
// auf dem Server, nicht mehr im Browser des Hosts.
// ============================================================

const Net = {
  ws: null,
  isHost: false,          // nur UI: hat diesen Raum erstellt / darf starten
  roomCode: null,
  localPlayerId: null,
  onPlayerListChange: null,
  onStart: null,
  onState: null,
  onGameOver: null,
  onDisconnect: null,
  players: [],
  _pendingHostCb: null,
  _pendingJoinCb: null,

  _connect(cb) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let ws;
    try {
      ws = new WebSocket(`${proto}://${location.host}`);
    } catch (err) {
      cb(err);
      return;
    }
    this.ws = ws;
    let opened = false;
    ws.addEventListener('open', () => { opened = true; cb(null); });
    ws.addEventListener('error', () => { if (!opened) cb(new Error('Verbindung zum Server fehlgeschlagen')); });
    ws.addEventListener('close', () => { if (this.onDisconnect) this.onDisconnect(); });
    ws.addEventListener('message', ev => {
      let data;
      try { data = JSON.parse(ev.data); } catch { return; }
      this._onMessage(data);
    });
  },

  hostGame(myName, cb) {
    this.isHost = true;
    this._connect(err => {
      if (err) { cb(err); return; }
      this._pendingHostCb = cb;
      this._send({ type: 'host', name: myName });
    });
  },

  joinGame(myName, code, cb) {
    this.isHost = false;
    this._connect(err => {
      if (err) { cb(err); return; }
      this._pendingJoinCb = cb;
      this._send({ type: 'join', name: myName, code: (code || '').trim().toUpperCase() });
    });
  },

  _send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  },

  _onMessage(data) {
    if (data.type === 'hosted') {
      this.roomCode = data.code;
      this.localPlayerId = data.playerId;
      if (this._pendingHostCb) { this._pendingHostCb(null, data.code); this._pendingHostCb = null; }
    } else if (data.type === 'joined') {
      this.roomCode = data.code;
      this.localPlayerId = data.playerId;
      if (this._pendingJoinCb) { this._pendingJoinCb(null); this._pendingJoinCb = null; }
    } else if (data.type === 'error') {
      if (this._pendingJoinCb) { this._pendingJoinCb(new Error(data.message)); this._pendingJoinCb = null; }
      else if (this._pendingHostCb) { this._pendingHostCb(new Error(data.message)); this._pendingHostCb = null; }
    } else if (data.type === 'playerList') {
      this.players = data.players;
      if (this.onPlayerListChange) this.onPlayerListChange(this.players);
    } else if (data.type === 'start') {
      if (this.onStart) this.onStart(data.players);
    } else if (data.type === 'state') {
      if (this.onState) this.onState(data.state);
    } else if (data.type === 'victory') {
      if (this.onGameOver) this.onGameOver();
    }
  },

  hostStartGame() {
    this._send({ type: 'start' });
  },

  sendCommand(command) {
    this._send({ type: 'input', command });
  },
};
