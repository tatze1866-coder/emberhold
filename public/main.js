// ============================================================
// Emberhold — main.js: verbindet Lobby-UI, Netzwerk und Spiel
// ============================================================

const Game = {
  state: null,
  localPlayerId: null,
  canvas: null,
  ctx: null,
  _lastMouse: null,
};

// -------------------- DOM --------------------
const el = sel => document.querySelector(sel);
const screens = {
  lobby: el('#lobby-screen'),
  game: el('#game-screen'),
  gameover: el('#gameover-screen'),
};
function showScreen(name) {
  Object.values(screens).forEach(s => s.classList.add('hidden'));
  screens[name].classList.remove('hidden');
}

const lobbyMenu = el('#lobby-menu');
const lobbyRoom = el('#lobby-room');
const lobbyStatus = el('#lobby-status');
const roomCodeValue = el('#room-code-value');
const playerListEl = el('#player-list');
const btnStartGame = el('#btn-start-game');
const roomStatus = el('#room-status');
const nameInput = el('#name-input');

let myName = 'Held';

nameInput.addEventListener('input', () => { myName = nameInput.value.trim() || 'Held'; });

// -------------------- Lobby-Handler --------------------

el('#btn-host').addEventListener('click', () => {
  lobbyStatus.textContent = 'Erstelle Raum …';
  Net.hostGame(myName, (err, id) => {
    if (err) { lobbyStatus.textContent = 'Fehler: ' + err.message; return; }
    lobbyMenu.classList.add('hidden');
    lobbyRoom.classList.remove('hidden');
    roomCodeValue.textContent = id;
    btnStartGame.classList.remove('hidden');
  });
});

el('#btn-join').addEventListener('click', () => {
  const code = el('#join-code-input').value.trim();
  if (!code) { lobbyStatus.textContent = 'Bitte einen Code eingeben.'; return; }
  lobbyStatus.textContent = 'Verbinde …';
  Net.joinGame(myName, code, (err) => {
    if (err) { lobbyStatus.textContent = 'Verbindung fehlgeschlagen: ' + err.message; return; }
    lobbyMenu.classList.add('hidden');
    lobbyRoom.classList.remove('hidden');
    roomCodeValue.textContent = code;
    roomStatus.textContent = 'Warte auf Spielstart durch den Host …';
  });
});

el('#btn-copy-code').addEventListener('click', () => {
  navigator.clipboard.writeText(roomCodeValue.textContent).catch(() => {});
});

Net.onPlayerListChange = (players) => {
  playerListEl.innerHTML = '';
  players.forEach((p, i) => {
    const li = document.createElement('li');
    const sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.background = CONFIG.PLAYER_COLORS[i % CONFIG.PLAYER_COLORS.length];
    li.appendChild(sw);
    const label = document.createElement('span');
    label.textContent = p.name + (p.id === Net.localPlayerId ? ' (du)' : '');
    li.appendChild(label);
    playerListEl.appendChild(li);
  });
  if (Net.isHost) {
    btnStartGame.disabled = players.length < 1;
  }
};

btnStartGame.addEventListener('click', () => {
  if (Net.players.length > CONFIG.MAX_PLAYERS) {
    roomStatus.textContent = `Maximal ${CONFIG.MAX_PLAYERS} Spieler unterstützt.`;
    return;
  }
  Net.hostStartGame();
});

// Der Server simuliert das Spiel für alle gleich — auch für den
// Spieler, der den Raum erstellt hat. 'start' und 'state' kommen
// für jeden Client per WebSocket vom Server.
Net.onStart = (players) => { startGame(players); };
Net.onDisconnect = () => {
  roomStatus.textContent = 'Verbindung zum Server verloren.';
};

// -------------------- Spielstart --------------------

function startGame(players) {
  Game.localPlayerId = Net.localPlayerId;
  Game.state = createInitialState(players); // Platzhalter bis erster 'state' vom Server ankommt
  Net.onState = (state) => { Game.state = state; };
  Net.onGameOver = () => endGame();
  enterGameScreen();
}

function endGame() {
  el('#gameover-title').textContent = 'SIEG';
  el('#gameover-text').textContent = 'Ihr habt den Oger-König gemeinsam besiegt!';
  showScreen('gameover');
}

el('#btn-rematch').addEventListener('click', () => location.reload());

// -------------------- Spielbildschirm / Eingabe --------------------

function enterGameScreen() {
  showScreen('game');
  Game.canvas = el('#game-canvas');
  Game.canvas.width = CONFIG.MAP_W * CONFIG.TILE;
  Game.canvas.height = CONFIG.MAP_H * CONFIG.TILE;
  Game.ctx = Game.canvas.getContext('2d');
  setupInput();
  requestAnimationFrame(renderLoop);
  setInterval(updateHud, 150);
}

function canvasCoords(evt) {
  const rect = Game.canvas.getBoundingClientRect();
  const scaleX = Game.canvas.width / rect.width;
  const scaleY = Game.canvas.height / rect.height;
  return { x: (evt.clientX - rect.left) * scaleX, y: (evt.clientY - rect.top) * scaleY };
}

function setupInput() {
  const c = Game.canvas;
  c.addEventListener('contextmenu', e => e.preventDefault());

  c.addEventListener('mousemove', e => { Game._lastMouse = canvasCoords(e); });

  c.addEventListener('mousedown', e => {
    // Linksklick bewegt den Helden (bequemer als Rechtsklick-only)
    if (e.button !== 0) return;
    handleClick(canvasCoords(e));
  });

  c.addEventListener('contextmenu', e => {
    handleClick(canvasCoords(e));
  });

  window.addEventListener('keydown', e => {
    if (e.key === '1') useAbility('strike');
    else if (e.key === '2') useAbility('heal');
    else if (e.key === '3') useAbility('nova');
  });
}

function handleClick(pt) {
  const state = Game.state;
  if (!state) return;
  const target = monsterAt(state, pt.x, pt.y);
  if (target) {
    Net.sendCommand({ type: 'attack', targetId: target.id });
  } else {
    Net.sendCommand({ type: 'move', x: pt.x, y: pt.y });
  }
}

function useAbility(abilityId) {
  const pt = Game._lastMouse || { x: 0, y: 0 };
  Net.sendCommand({ type: 'ability', abilityId, x: pt.x, y: pt.y });
}

function buyItem(itemId) {
  Net.sendCommand({ type: 'buy', itemId });
}

// -------------------- Render-Loop --------------------

function renderLoop() {
  if (Game.state) {
    const hoverTarget = Game._lastMouse ? monsterAt(Game.state, Game._lastMouse.x, Game._lastMouse.y)?.id : null;
    renderGame(Game.ctx, Game.state, Game.localPlayerId, hoverTarget);
  }
  requestAnimationFrame(renderLoop);
}

// -------------------- HUD --------------------

function updateHud() {
  const state = Game.state;
  if (!state) return;
  const me = state.players[Game.localPlayerId];
  const hero = state.heroes[Game.localPlayerId];
  if (me) el('#hud-gold').textContent = Math.floor(me.gold);

  const dot = el('#hud-connection-dot');
  const connected = !!(Net.ws && Net.ws.readyState === WebSocket.OPEN);
  dot.classList.toggle('bad', !connected);
  el('#hud-connection-text').textContent = connected ? (Net.isHost ? 'Host' : 'Verbunden') : 'Getrennt';

  if (hero) renderHeroPanel(hero, me);
  renderShopPanel(hero, me);
  renderDeathOverlay(hero);
}

function renderHeroPanel(hero, me) {
  el('#hero-level').textContent = 'Level ' + hero.level;
  el('#hud-hp-fill').style.width = (100 * Math.max(0, hero.hp) / hero.maxHp).toFixed(0) + '%';
  el('#hud-hp-text').textContent = `${Math.max(0, Math.round(hero.hp))} / ${hero.maxHp}`;
  el('#hud-mana-fill').style.width = (100 * hero.mana / hero.maxMana).toFixed(0) + '%';
  el('#hud-mana-text').textContent = `${Math.round(hero.mana)} / ${hero.maxMana}`;
  el('#hud-xp-fill').style.width = (100 * hero.xp / hero.xpNext).toFixed(0) + '%';

  Object.entries(CONFIG.ABILITIES).forEach(([id, spec]) => {
    const btn = el('#ability-' + id);
    const locked = hero.level < spec.reqLevel;
    const cd = hero.abilityCd[id];
    btn.disabled = locked || cd > 0 || hero.mana < spec.manaCost || !hero.alive;
    btn.querySelector('.ability-cd').textContent = locked ? `Lvl ${spec.reqLevel}` : (cd > 0 ? Math.ceil(cd) + 's' : '');
    btn.classList.toggle('locked', locked);
  });
}

function renderShopPanel(hero, me) {
  const panel = el('#shop-panel');
  if (!hero || !hero.alive || !isSafeZone(hero.x, hero.y)) {
    panel.classList.add('hidden');
    return;
  }
  panel.classList.remove('hidden');
  Object.entries(CONFIG.SHOP).forEach(([id, item]) => {
    const btn = el('#shop-' + id);
    if (btn) btn.disabled = me.gold < item.cost;
  });
}

function renderDeathOverlay(hero) {
  const overlay = el('#death-overlay');
  if (hero && !hero.alive) {
    overlay.classList.remove('hidden');
    el('#death-timer').textContent = Math.ceil(hero.respawnTimer);
  } else {
    overlay.classList.add('hidden');
  }
}

// Shop- und Skill-Buttons verdrahten (Skript liegt am Ende von <body>, DOM ist bereit)
document.querySelectorAll('[data-shop-item]').forEach(btn => {
  btn.addEventListener('click', () => buyItem(btn.dataset.shopItem));
});
document.querySelectorAll('[data-ability]').forEach(btn => {
  btn.addEventListener('click', () => useAbility(btn.dataset.ability));
});
