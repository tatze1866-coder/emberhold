// ============================================================
// Emberhold RTS — main.js: verbindet Lobby-UI, Netzwerk und Spiel
// ============================================================

const Game = {
  state: null,
  localPlayerId: null,
  canvas: null,
  ctx: null,
  _lastMouse: null,
  selection: null,      // { kind: 'unit'|'building', id }
  placingBuilding: null, // Baustellentyp ('barracks', ...) während Platzierung
  statusMsg: '',
  camera: { x: 0, y: 0 },
};

const VIEWPORT = { w: 960, h: 624 }; // Startwerte, werden von resizeCanvas() live ersetzt
const CAMERA_SPEED = 620; // Pixel/Sekunde beim Scrollen
const keysPressed = new Set();

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

// Game.camera.{x,y} ist (in der isometrischen Ansicht) der Weltpunkt, der in
// der Mitte des Sichtfensters angezeigt wird (siehe isoCameraOrigin in game.js).
function clampCamera() {
  const mapPixelW = CONFIG.MAP_W * CONFIG.TILE, mapPixelH = CONFIG.MAP_H * CONFIG.TILE;
  Game.camera.x = clamp(Game.camera.x, 0, mapPixelW);
  Game.camera.y = clamp(Game.camera.y, 0, mapPixelH);
}

function centerCameraOn(x, y) {
  Game.camera.x = x;
  Game.camera.y = y;
  clampCamera();
}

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

let myName = 'Anführer';

nameInput.addEventListener('input', () => { myName = nameInput.value.trim() || 'Anführer'; });

// -------------------- Lobby-Handler --------------------

el('#btn-host').addEventListener('click', () => {
  lobbyStatus.textContent = 'Erstelle Raum …';
  Net.hostGame(myName, (err, code) => {
    if (err) { lobbyStatus.textContent = 'Fehler: ' + err.message; return; }
    lobbyMenu.classList.add('hidden');
    lobbyRoom.classList.remove('hidden');
    roomCodeValue.textContent = code;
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
    roomCodeValue.textContent = Net.roomCode;
    roomStatus.textContent = 'Warte auf Spielstart durch den Ersteller …';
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
  if (Net.isHost) btnStartGame.disabled = players.length < 1;
};

btnStartGame.addEventListener('click', () => {
  if (Net.players.length > CONFIG.MAX_PLAYERS) {
    roomStatus.textContent = `Maximal ${CONFIG.MAX_PLAYERS} Spieler unterstützt.`;
    return;
  }
  Net.hostStartGame();
});

// Der Server simuliert das Spiel für alle gleich (auch für den Raum-
// Ersteller) — 'start' und 'state' kommen für jeden Client per WebSocket.
Net.onStart = (players) => { startGame(players); };
Net.onDisconnect = () => {
  roomStatus.textContent = 'Verbindung zum Server verloren.';
};

function startGame(players) {
  Game.localPlayerId = Net.localPlayerId;
  Game.state = createInitialState(players); // Platzhalter bis erster 'state' vom Server ankommt
  Net.onState = (state) => { Game.state = state; refreshCommandPanel(); };
  Net.onGameOver = () => endGame();
  enterGameScreen();
  const ownTh = Object.values(Game.state.buildings).find(b => b.ownerId === Game.localPlayerId && b.type === 'townhall');
  if (ownTh) centerCameraOn(ownTh.x, ownTh.y);
}

function endGame() {
  el('#gameover-title').textContent = 'SIEG';
  el('#gameover-text').textContent = 'Ihr habt gemeinsam den Oger-König besiegt!';
  showScreen('gameover');
}

el('#btn-rematch').addEventListener('click', () => location.reload());

// -------------------- Spielbildschirm / Eingabe --------------------

function resizeCanvas() {
  const wrap = el('.canvas-wrap');
  if (!wrap || !Game.canvas) return;
  const w = Math.max(320, Math.floor(wrap.clientWidth));
  const h = Math.max(240, Math.floor(wrap.clientHeight));
  VIEWPORT.w = w;
  VIEWPORT.h = h;
  Game.canvas.width = w;
  Game.canvas.height = h;
  clampCamera();
}

let resizeDebounce = null;
function onWindowResize() {
  clearTimeout(resizeDebounce);
  resizeDebounce = setTimeout(resizeCanvas, 100);
}

function enterGameScreen() {
  showScreen('game');
  Game.canvas = el('#game-canvas');
  resizeCanvas();
  Game.ctx = Game.canvas.getContext('2d');
  setupInput();
  window.addEventListener('resize', onWindowResize);
  requestAnimationFrame(renderLoop);
  setInterval(updateHud, 150);
}

function canvasCoords(evt) {
  const rect = Game.canvas.getBoundingClientRect();
  const scaleX = Game.canvas.width / rect.width;
  const scaleY = Game.canvas.height / rect.height;
  const screenX = (evt.clientX - rect.left) * scaleX;
  const screenY = (evt.clientY - rect.top) * scaleY;
  const { ox, oy } = isoCameraOrigin(Game.camera, VIEWPORT.w, VIEWPORT.h);
  const { x, y } = isoUnproject(screenX - ox, screenY - oy);
  return { x, y };
}

function setupInput() {
  const c = Game.canvas;
  c.addEventListener('contextmenu', e => { e.preventDefault(); cancelPlacement(); });
  c.addEventListener('mousemove', e => { Game._lastMouse = canvasCoords(e); });
  c.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    handleClick(canvasCoords(e));
  });

  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') { cancelPlacement(); return; }
    const k = e.key.toLowerCase();
    if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'w', 'a', 's', 'd'].includes(k)) keysPressed.add(k);
    if (Game.selection && Game.selection.kind === 'unit') {
      const u = Game.state.units[Game.selection.id];
      if (u && u.kind === 'hero') {
        if (e.key === '1') useAbility('strike');
        else if (e.key === '2') useAbility('heal');
        else if (e.key === '3') useAbility('nova');
      }
    }
  });
  window.addEventListener('keyup', e => { keysPressed.delete(e.key.toLowerCase()); });
}

function cancelPlacement() {
  if (Game.placingBuilding) { Game.placingBuilding = null; setStatus(''); }
}

function setStatus(msg) {
  Game.statusMsg = msg;
  el('#status-line').textContent = msg;
}

function handleClick(pt) {
  const state = Game.state;
  if (!state) return;

  if (Game.placingBuilding) {
    const peasant = Game.selection && Game.selection.kind === 'unit' ? state.units[Game.selection.id] : null;
    if (!peasant || peasant.kind !== 'peasant' || peasant.ownerId !== Game.localPlayerId) {
      setStatus('Wähle zuerst einen eigenen Bauern aus.');
      Game.placingBuilding = null;
      return;
    }
    Net.sendCommand({ type: 'build', unitId: peasant.id, buildingType: Game.placingBuilding, x: pt.x, y: pt.y });
    Game.placingBuilding = null;
    setStatus('');
    return;
  }

  const monster = monsterAt(state, pt.x, pt.y);
  if (monster) {
    if (Game.selection && Game.selection.kind === 'unit') {
      Net.sendCommand({ type: 'attackTarget', unitId: Game.selection.id, targetId: monster.id });
    }
    return;
  }

  const ownUnit = unitAt(state, pt.x, pt.y, Game.localPlayerId);
  if (ownUnit) { selectEntity('unit', ownUnit.id); return; }

  const resource = resourceAt(state, pt.x, pt.y);
  if (resource) {
    if (Game.selection && Game.selection.kind === 'unit') {
      const u = state.units[Game.selection.id];
      if (u && u.kind === 'peasant') Net.sendCommand({ type: 'gather', unitId: u.id, resourceId: resource.id });
    }
    return;
  }

  const ownBuilding = buildingAt(state, pt.x, pt.y, Game.localPlayerId);
  if (ownBuilding) { selectEntity('building', ownBuilding.id); return; }

  // Sonstiges Gebäude oder leerer Boden
  const anyBuilding = buildingAt(state, pt.x, pt.y, null);
  if (anyBuilding) return;

  if (Game.selection && Game.selection.kind === 'unit') {
    Net.sendCommand({ type: 'move', unitId: Game.selection.id, x: pt.x, y: pt.y });
  } else {
    selectEntity(null, null);
  }
}

function selectEntity(kind, id) {
  Game.selection = kind ? { kind, id } : null;
  Game.placingBuilding = null;
  refreshCommandPanel();
}

function useAbility(abilityId) {
  const pt = Game._lastMouse || { x: 0, y: 0 };
  Net.sendCommand({ type: 'ability', abilityId, x: pt.x, y: pt.y });
}

// -------------------- Render-Loop --------------------

let lastFrameTime = null;

function updateCamera(dt) {
  let sdx = 0, sdy = 0; // gewünschte Bewegung in Bildschirm-Richtung
  if (keysPressed.has('arrowleft') || keysPressed.has('a')) sdx -= 1;
  if (keysPressed.has('arrowright') || keysPressed.has('d')) sdx += 1;
  if (keysPressed.has('arrowup') || keysPressed.has('w')) sdy -= 1;
  if (keysPressed.has('arrowdown') || keysPressed.has('s')) sdy += 1;
  if (!sdx && !sdy) return;
  const len = Math.hypot(sdx, sdy) || 1;
  // Bildschirm-Richtung in Weltrichtung umrechnen, damit z.B. "rechts" auf dem
  // Bildschirm auch optisch nach rechts scrollt (isoUnproject ist linear).
  const world = isoUnproject((sdx / len) * CAMERA_SPEED * dt, (sdy / len) * CAMERA_SPEED * dt);
  Game.camera.x += world.x;
  Game.camera.y += world.y;
  clampCamera();
}

function renderLoop(ts) {
  if (lastFrameTime == null) lastFrameTime = ts;
  const dt = Math.min(0.05, (ts - lastFrameTime) / 1000);
  lastFrameTime = ts;
  updateCamera(dt);
  if (Game.state) {
    const hoverTarget = Game._lastMouse ? monsterAt(Game.state, Game._lastMouse.x, Game._lastMouse.y)?.id : null;
    renderGame(Game.ctx, Game.state, Game.localPlayerId, hoverTarget, Game.selection, Game.camera);
  }
  requestAnimationFrame(renderLoop);
}

// -------------------- HUD --------------------

function updateHud() {
  const state = Game.state;
  if (!state) return;
  const me = state.players[Game.localPlayerId];
  if (me) {
    el('#hud-gold').textContent = Math.floor(me.gold);
    el('#hud-wood').textContent = Math.floor(me.wood);
  }

  const dot = el('#hud-connection-dot');
  const connected = !!(Net.ws && Net.ws.readyState === WebSocket.OPEN);
  dot.classList.toggle('bad', !connected);
  el('#hud-connection-text').textContent = connected ? (Net.isHost ? 'Ersteller' : 'Verbunden') : 'Getrennt';

  if (me && me.heroCreated) {
    const hero = state.units[me.heroId];
    if (hero && !hero.alive && !hero.reviving) setStatus('Dein Held ist gefallen — am Hauptgebäude wiederbeleben.');
  }

  refreshCommandPanel();
}

// -------------------- Kontextabhängiges Kommandopanel --------------------

function refreshCommandPanel() {
  const panel = el('#command-panel');
  const state = Game.state;
  if (!state) return;

  let selected = null;
  if (Game.selection) {
    selected = Game.selection.kind === 'unit' ? state.units[Game.selection.id] : state.buildings[Game.selection.id];
    if (!selected) { Game.selection = null; }
  }

  if (!selected) {
    panel.innerHTML = '<p class="panel-hint">Klicke einen eigenen Bauern, Soldaten, Helden oder ein Gebäude an.</p>';
    return;
  }

  const isMine = selected.ownerId === Game.localPlayerId;
  const me = state.players[Game.localPlayerId];
  let html = '';

  if (Game.selection.kind === 'unit') {
    const label = selected.kind === 'peasant' ? 'Bauer' : selected.kind === 'footman' ? 'Fußsoldat' : 'Held';
    html += `<div class="sel-info">${label}${selected.kind === 'hero' ? ' · Level ' + selected.level : ''} — HP ${Math.max(0, Math.round(selected.hp))}/${selected.maxHp}</div>`;

    if (selected.kind === 'hero') {
      if (!selected.alive) {
        html += `<div class="panel-hint">${selected.reviving ? 'Wird wiederbelebt … ' + Math.ceil(selected.reviveTimer) + 's' : 'Held gefallen.'}</div>`;
      } else {
        html += `<div class="bar-group"><div class="bar-track mana-track"><div class="bar-fill mana-fill" style="width:${(100 * selected.mana / selected.maxMana).toFixed(0)}%"></div></div><span class="bar-text">${Math.round(selected.mana)}/${selected.maxMana} Mana</span></div>`;
        html += '<div class="ability-panel">';
        Object.entries(CONFIG.ABILITIES).forEach(([id, spec]) => {
          const locked = selected.level < spec.reqLevel;
          const cd = selected.abilityCd[id];
          const disabled = locked || cd > 0 || selected.mana < spec.manaCost;
          html += `<button class="ability-btn ${locked ? 'locked' : ''}" data-ability="${id}" ${disabled ? 'disabled' : ''}>
            <span class="ability-key">${spec.key}</span>
            <span class="ability-name">${spec.name}</span>
            <span class="ability-cd">${locked ? 'Lvl ' + spec.reqLevel : (cd > 0 ? Math.ceil(cd) + 's' : '')}</span>
          </button>`;
        });
        html += '</div>';
      }
    }

    if (isMine && selected.kind === 'peasant') {
      const spec = CONFIG.BUILDINGS.barracks;
      const affordable = me.gold >= spec.cost.gold && me.wood >= spec.cost.wood;
      html += `<div class="cmd-panel">
        <button class="cmd-btn" data-place="barracks" ${affordable ? '' : 'disabled'}>Kaserne bauen <span class="cost">${spec.cost.gold}g / ${spec.cost.wood}h</span></button>
      </div>`;
    }
  }

  else if (Game.selection.kind === 'building') {
    const bSpec = CONFIG.BUILDINGS[selected.type];
    html += `<div class="sel-info">${bSpec.name} — HP ${Math.round(selected.hp)}/${selected.maxHp}${selected.buildProgress < 1 ? ' · im Bau (' + Math.round(selected.buildProgress * 100) + '%)' : ''}</div>`;

    if (isMine && selected.buildProgress >= 1) {
      html += '<div class="cmd-panel">';
      if (selected.type === 'townhall') {
        const pCost = CONFIG.PEASANT.cost;
        html += `<button class="cmd-btn" data-train="peasant" data-building="${selected.id}" ${me.gold >= pCost.gold ? '' : 'disabled'}>Bauer ausbilden <span class="cost">${pCost.gold}g</span></button>`;
        if (!me.heroCreated) {
          const hc = CONFIG.HERO.createCost;
          html += `<button class="cmd-btn" data-hero-create="1" ${me.gold >= hc.gold ? '' : 'disabled'}>Held erstellen <span class="cost">${hc.gold}g</span></button>`;
        } else {
          const hero = state.units[me.heroId];
          if (hero && !hero.alive && !hero.reviving) {
            const rc = CONFIG.HERO.reviveCost;
            html += `<button class="cmd-btn" data-hero-revive="1" ${me.gold >= rc.gold ? '' : 'disabled'}>Held wiederbeleben <span class="cost">${rc.gold}g</span></button>`;
          } else if (hero && hero.reviving) {
            html += `<div class="panel-hint">Wiederbelebung … ${Math.ceil(hero.reviveTimer)}s</div>`;
          }
        }
      } else if (selected.type === 'barracks') {
        const fCost = CONFIG.FOOTMAN.cost;
        const canAfford = me.gold >= fCost.gold && me.wood >= fCost.wood;
        html += `<button class="cmd-btn" data-train="footman" data-building="${selected.id}" ${canAfford ? '' : 'disabled'}>Fußsoldat ausbilden <span class="cost">${fCost.gold}g / ${fCost.wood}h</span></button>`;
      }
      if (selected.trainQueue && selected.trainQueue.length > 0) {
        html += `<div class="panel-hint">Ausbildung: ${Math.ceil(selected.trainQueue[0].timer)}s (${selected.trainQueue.length} in Warteschlange)</div>`;
      }
      html += '</div>';
    }
  }

  panel.innerHTML = html;
  wireCommandPanel(panel);
}

function wireCommandPanel(panel) {
  panel.querySelectorAll('[data-ability]').forEach(btn => {
    btn.addEventListener('click', () => useAbility(btn.dataset.ability));
  });
  panel.querySelectorAll('[data-place]').forEach(btn => {
    btn.addEventListener('click', () => { Game.placingBuilding = btn.dataset.place; setStatus('Baustelle platzieren: Klicke auf die Karte (Rechtsklick/Esc zum Abbrechen).'); });
  });
  panel.querySelectorAll('[data-train]').forEach(btn => {
    btn.addEventListener('click', () => Net.sendCommand({ type: 'train', buildingId: btn.dataset.building, unitType: btn.dataset.train }));
  });
  const heroCreateBtn = panel.querySelector('[data-hero-create]');
  if (heroCreateBtn) heroCreateBtn.addEventListener('click', () => Net.sendCommand({ type: 'createHero' }));
  const heroReviveBtn = panel.querySelector('[data-hero-revive]');
  if (heroReviveBtn) heroReviveBtn.addEventListener('click', () => Net.sendCommand({ type: 'reviveHero' }));
}
