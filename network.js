// ============================================================
// Emberhold — Netzwerk-Layer (WebSocket zu unserem eigenen Server)
// Der Server (server.js) ist die alleinige Autorität: er simuliert
// das Spiel und sendet den Zustand an alle Clients. Clients senden
// nur Befehle (Bewegen, Angreifen, Fähigkeit, Einkaufen, ...).
// ============================================================

const Net = {
  ws: null,
  localPlayerId: null,
  isHost: false,
  players: [],           // [{id, name, isHost}] — von der Lobby gemeldet
  onPlayerListChange: null,
  onStart: null,
  onState: null,
  onGameOver: null,
  onDisconnect: null,
  onError: null,

  connect(myName, cb) {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    let opened = false;
    try {
      this.ws = new WebSocket(`${proto}://${location.host}`);
    } catch (err) {
      cb(err); return;
    }

    this.ws.addEventListener('open', () => {
      opened = true;
      this.send({ type: 'join', name: myName });
      cb(null);
    });

    this.ws.addEventListener('message', evt => {
      let data;
      try { data = JSON.parse(evt.data); } catch { return; }
      this._onMessage(data);
    });

    this.ws.addEventListener('close', () => {
      if (opened && this.onDisconnect) this.onDisconnect();
    });

    this.ws.addEventListener('error', () => {
      if (!opened) cb(new Error('Verbindung zum Server fehlgeschlagen. Läuft der Server?'));
    });
  },

  _onMessage(data) {
    if (data.type === 'welcome') {
      this.localPlayerId = data.playerId;
      this.isHost = data.isHost;
    } else if (data.type === 'playerList') {
      this.players = data.players;
      const me = data.players.find(p => p.id === this.localPlayerId);
      if (me) this.isHost = me.isHost;
      if (this.onPlayerListChange) this.onPlayerListChange(data.players);
    } else if (data.type === 'start') {
      if (this.onStart) this.onStart(data.players);
    } else if (data.type === 'state') {
      if (this.onState) this.onState(data.state);
    } else if (data.type === 'victory') {
      if (this.onGameOver) this.onGameOver();
    } else if (data.type === 'error') {
      if (this.onError) this.onError(data.message);
    }
  },

  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  },

  requestStart() {
    this.send({ type: 'requestStart' });
  },

  sendCommand(command) {
    this.send({ type: 'input', command });
  },
};
