// ============================================================
// Emberhold — Kern-Spiellogik (Koop-Helden-RPG, WC3-Stil, vereinfacht)
// Diese Datei ist auf JEDEM Client identisch. Der Host führt
// damit die autoritative Simulation aus, alle Clients nutzen
// dieselbe Datei nur zum Zeichnen des vom Host erhaltenen Zustands.
// ============================================================

const CONFIG = {
  TILE: 28,
  MAP_W: 32,
  MAP_H: 22,
  TICK_MS: 100,           // Host-Simulationsrate (10 Hz)
  MAX_PLAYERS: 4,

  START_GOLD: 40,
  MAX_LEVEL: 8,

  PLAYER_COLORS: ['#3f8fd6', '#c94838', '#4bb56b', '#b57ce0'],
  PLAYER_NAMES:  ['Blau', 'Rot', 'Grün', 'Lila'],

  ALTAR: { x: 4, y: 11, safeRadius: 130 }, // Tile-Koordinaten + Sicherheitsradius in px

  HERO: {
    hpBase: 130, hpPerLevel: 20,
    manaBase: 60, manaPerLevel: 12,
    dmgBase: 9, dmgPerLevel: 2,
    speed: 100, radius: 11, range: 24, atkCooldown: 0.7,
    respawnTime: 5,
  },

  // XP, das man braucht, um von Level `lvl` auf `lvl+1` zu kommen
  xpForLevel(lvl) { return 30 + (lvl - 1) * 26; },

  MONSTER: {
    goblin: { hp: 45,  dmg: 5,  speed: 58, xp: 12, gold: 6,  aggro: 140, leash: 220, atkCooldown: 1.0, range: 20, radius: 9,  color: '#6f9c4e' },
    orc:    { hp: 115, dmg: 11, speed: 50, xp: 26, gold: 13, aggro: 150, leash: 250, atkCooldown: 1.1, range: 22, radius: 12, color: '#7a5230' },
    troll:  { hp: 230, dmg: 18, speed: 44, xp: 48, gold: 24, aggro: 165, leash: 280, atkCooldown: 1.3, range: 24, radius: 14, color: '#3f4a33' },
    boss:   { hp: 950, dmg: 30, speed: 42, xp: 0,  gold: 0,  aggro: 420, leash: 999999, atkCooldown: 1.0, range: 30, radius: 22, color: '#4a1e2b' },
  },

  ABILITIES: {
    strike: { key: '1', name: 'Kraftschlag', reqLevel: 1, manaCost: 10, cooldown: 4,  castRange: 150, kind: 'burst', multiplier: 2.2 },
    heal:   { key: '2', name: 'Heilung',     reqLevel: 3, manaCost: 20, cooldown: 12, kind: 'heal', base: 40, perLevel: 6 },
    nova:   { key: '3', name: 'Wirbelwind',  reqLevel: 5, manaCost: 25, cooldown: 10, kind: 'aoe', radius: 78, multiplier: 1.5 },
  },

  SHOP: {
    hppotion:  { name: 'Heiltrank',    cost: 35,  kind: 'heal', amount: 65 },
    manapotion:{ name: 'Manatrank',    cost: 25,  kind: 'mana', amount: 45 },
    vigor:     { name: 'Kraft-Amulett (permanent +14 max HP)', cost: 110, kind: 'vigor', amount: 14 },
  },

  // Monster-Lager: Position (Tile), Typ, Anzahl, Respawnzeit (s). Boss separat, ohne Respawn.
  CAMPS: [
    { type: 'goblin', x: 12, y: 6,  count: 3, respawn: 9  },
    { type: 'goblin', x: 9,  y: 17, count: 2, respawn: 9  },
    { type: 'orc',    x: 19, y: 9,  count: 2, respawn: 15 },
    { type: 'orc',    x: 20, y: 17, count: 2, respawn: 15 },
    { type: 'troll',  x: 26, y: 6,  count: 2, respawn: 22 },
  ],
  BOSS_LAIR: { x: 28, y: 17 },
};

let nextEntityId = 1;
function makeId() { return nextEntityId++; }

// ---------------- Zustandserzeugung (nur Host ruft das auf) ----------------

function createInitialState(playerInfos) {
  nextEntityId = 1;
  const state = {
    tick: 0,
    players: {},
    heroes: {},
    monsters: {},
    camps: [],
    boss: null,
    victory: false,
  };

  playerInfos.forEach((p, i) => {
    state.players[p.id] = { id: p.id, name: p.name, colorIndex: i, gold: CONFIG.START_GOLD };
    state.heroes[p.id] = makeHero(p.id);
    const ang = (Math.PI * 2 / 4) * i;
    state.heroes[p.id].x += Math.cos(ang) * 34;
    state.heroes[p.id].y += Math.sin(ang) * 34;
  });

  CONFIG.CAMPS.forEach((camp, i) => {
    const c = { id: i, type: camp.type, x: camp.x * CONFIG.TILE, y: camp.y * CONFIG.TILE, count: camp.count, respawn: camp.respawn, monsterIds: [], timer: 0 };
    for (let n = 0; n < camp.count; n++) spawnMonsterAtCamp(state, c);
    state.camps.push(c);
  });

  const lair = CONFIG.BOSS_LAIR;
  const boss = {
    id: makeId(), type: 'boss', ownerCamp: -1,
    x: lair.x * CONFIG.TILE, y: lair.y * CONFIG.TILE,
    spawnX: lair.x * CONFIG.TILE, spawnY: lair.y * CONFIG.TILE,
    hp: CONFIG.MONSTER.boss.hp, maxHp: CONFIG.MONSTER.boss.hp,
    state: 'idle', targetId: null, atkTimer: 0, lastHitBy: null,
  };
  state.monsters[boss.id] = boss;
  state.boss = boss.id;

  return state;
}

function heroLevelStats(level) {
  const H = CONFIG.HERO;
  return {
    maxHp: H.hpBase + H.hpPerLevel * (level - 1),
    maxMana: H.manaBase + H.manaPerLevel * (level - 1),
    dmg: H.dmgBase + H.dmgPerLevel * (level - 1),
  };
}

function makeHero(ownerId) {
  const stats = heroLevelStats(1);
  const altar = CONFIG.ALTAR;
  return {
    id: ownerId, kind: 'hero', ownerId,
    x: altar.x * CONFIG.TILE, y: altar.y * CONFIG.TILE,
    level: 1, xp: 0, xpNext: CONFIG.xpForLevel(1),
    hp: stats.maxHp, maxHp: stats.maxHp,
    mana: stats.maxMana, maxMana: stats.maxMana,
    dmg: stats.dmg, bonusHp: 0,
    state: 'idle', targetX: null, targetY: null, targetId: null, atkTimer: 0,
    alive: true, respawnTimer: 0,
    abilityCd: { strike: 0, heal: 0, nova: 0 },
  };
}

function spawnMonsterAtCamp(state, camp) {
  const spec = CONFIG.MONSTER[camp.type];
  const ang = Math.random() * Math.PI * 2;
  const r = Math.random() * 30;
  const m = {
    id: makeId(), type: camp.type, ownerCamp: camp.id,
    x: camp.x + Math.cos(ang) * r, y: camp.y + Math.sin(ang) * r,
    spawnX: camp.x, spawnY: camp.y,
    hp: spec.hp, maxHp: spec.hp,
    state: 'idle', targetId: null, atkTimer: 0, lastHitBy: null,
  };
  state.monsters[m.id] = m;
  camp.monsterIds.push(m.id);
}

// ---------------- Hilfsfunktionen ----------------

function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }

function monsterRadius(m) { return CONFIG.MONSTER[m.type].radius; }

function isSafeZone(x, y) {
  const a = CONFIG.ALTAR;
  return dist(x, y, a.x * CONFIG.TILE, a.y * CONFIG.TILE) <= a.safeRadius;
}

function nearestMonsterToPoint(state, x, y, maxRange) {
  let best = null, bestD = maxRange;
  for (const id in state.monsters) {
    const m = state.monsters[id];
    const d = dist(m.x, m.y, x, y);
    if (d <= bestD) { best = m; bestD = d; }
  }
  return best;
}

function addXp(hero, amount) {
  hero.xp += amount;
  while (hero.level < CONFIG.MAX_LEVEL && hero.xp >= hero.xpNext) {
    hero.xp -= hero.xpNext;
    hero.level++;
    const stats = heroLevelStats(hero.level);
    hero.maxHp = stats.maxHp + hero.bonusHp;
    hero.maxMana = stats.maxMana;
    hero.dmg = stats.dmg;
    hero.hp = hero.maxHp;
    hero.mana = hero.maxMana;
    hero.xpNext = CONFIG.xpForLevel(hero.level);
  }
}

// ---------------- Befehle anwenden (nur Host ruft das auf) ----------------

function applyCommand(state, playerId, cmd) {
  const hero = state.heroes[playerId];
  if (!hero || !hero.alive) return;

  if (cmd.type === 'move') {
    hero.state = 'moving';
    hero.targetX = cmd.x; hero.targetY = cmd.y; hero.targetId = null;
  }

  else if (cmd.type === 'attack') {
    const target = state.monsters[cmd.targetId];
    if (!target) return;
    hero.state = 'seeking';
    hero.targetId = cmd.targetId; hero.targetX = null; hero.targetY = null;
  }

  else if (cmd.type === 'ability') {
    const spec = CONFIG.ABILITIES[cmd.abilityId];
    if (!spec) return;
    if (hero.level < spec.reqLevel) return;
    if (hero.mana < spec.manaCost) return;
    if (hero.abilityCd[cmd.abilityId] > 0) return;

    if (spec.kind === 'heal') {
      hero.hp = Math.min(hero.maxHp, hero.hp + spec.base + spec.perLevel * hero.level);
    } else if (spec.kind === 'burst') {
      const target = nearestMonsterToPoint(state, cmd.x ?? hero.x, cmd.y ?? hero.y, spec.castRange);
      if (!target) return; // kein Ziel in Reichweite -> Fähigkeit verpufft nicht ungenutzt
      target.hp -= hero.dmg * spec.multiplier;
      target.lastHitBy = playerId;
    } else if (spec.kind === 'aoe') {
      for (const id in state.monsters) {
        const m = state.monsters[id];
        if (dist(m.x, m.y, hero.x, hero.y) <= spec.radius) {
          m.hp -= hero.dmg * spec.multiplier;
          m.lastHitBy = playerId;
        }
      }
    }
    hero.mana -= spec.manaCost;
    hero.abilityCd[cmd.abilityId] = spec.cooldown;
  }

  else if (cmd.type === 'buy') {
    const item = CONFIG.SHOP[cmd.itemId];
    const player = state.players[playerId];
    if (!item || !player) return;
    if (!isSafeZone(hero.x, hero.y)) return;
    if (player.gold < item.cost) return;
    player.gold -= item.cost;
    if (item.kind === 'heal') hero.hp = Math.min(hero.maxHp, hero.hp + item.amount);
    else if (item.kind === 'mana') hero.mana = Math.min(hero.maxMana, hero.mana + item.amount);
    else if (item.kind === 'vigor') { hero.bonusHp += item.amount; hero.maxHp += item.amount; hero.hp += item.amount; }
  }
}

// ---------------- Simulation (nur Host ruft das auf) ----------------

function simulateTick(state, dt) {
  state.tick++;

  for (const pid in state.heroes) simulateHero(state, state.heroes[pid], dt);
  for (const camp of state.camps) simulateCamp(state, camp, dt);
  for (const id in state.monsters) simulateMonster(state, state.monsters[id], dt);

  // Tote Monster entfernen, XP/Gold verteilen, Camp-Respawn anstoßen
  for (const id in state.monsters) {
    const m = state.monsters[id];
    if (m.hp > 0) continue;
    if (m.lastHitBy && state.heroes[m.lastHitBy]) {
      const spec = CONFIG.MONSTER[m.type];
      addXp(state.heroes[m.lastHitBy], spec.xp);
      if (state.players[m.lastHitBy]) state.players[m.lastHitBy].gold += spec.gold;
    }
    delete state.monsters[id];
    if (m.type === 'boss') { state.victory = true; state.boss = null; }
    else {
      const camp = state.camps[m.ownerCamp];
      if (camp) { camp.monsterIds = camp.monsterIds.filter(x => x !== m.id); camp.timer = camp.respawn; }
    }
  }
}

function moveToward(e, tx, ty, dt, speed) {
  const d = dist(e.x, e.y, tx, ty);
  if (d < 2) return true;
  const step = Math.min(d, speed * dt);
  e.x += (tx - e.x) / d * step;
  e.y += (ty - e.y) / d * step;
  return step >= d;
}

function simulateHero(state, hero, dt) {
  for (const k in hero.abilityCd) hero.abilityCd[k] = Math.max(0, hero.abilityCd[k] - dt);
  // Mana-Regeneration
  hero.mana = Math.min(hero.maxMana, hero.mana + 3 * dt);

  if (!hero.alive) {
    hero.respawnTimer -= dt;
    if (hero.respawnTimer <= 0) {
      const stats = heroLevelStats(hero.level);
      hero.maxHp = stats.maxHp + hero.bonusHp;
      hero.maxMana = stats.maxMana;
      hero.hp = hero.maxHp; hero.mana = hero.maxMana;
      hero.x = CONFIG.ALTAR.x * CONFIG.TILE; hero.y = CONFIG.ALTAR.y * CONFIG.TILE;
      hero.alive = true; hero.state = 'idle'; hero.targetId = null;
    }
    return;
  }

  const H = CONFIG.HERO;

  if (hero.state === 'moving') {
    const arrived = moveToward(hero, hero.targetX, hero.targetY, dt, H.speed);
    if (arrived) hero.state = 'idle';
  } else if (hero.state === 'seeking') {
    const target = state.monsters[hero.targetId];
    if (!target) { hero.state = 'idle'; hero.targetId = null; return; }
    const r = H.radius + monsterRadius(target) + H.range;
    const d = dist(hero.x, hero.y, target.x, target.y);
    if (d <= r) hero.state = 'attacking';
    else moveToward(hero, target.x, target.y, dt, H.speed);
  } else if (hero.state === 'attacking') {
    const target = state.monsters[hero.targetId];
    if (!target) { hero.state = 'idle'; hero.targetId = null; return; }
    const r = H.radius + monsterRadius(target) + H.range;
    const d = dist(hero.x, hero.y, target.x, target.y);
    if (d > r) { hero.state = 'seeking'; return; }
    hero.atkTimer -= dt;
    if (hero.atkTimer <= 0) {
      target.hp -= hero.dmg;
      target.lastHitBy = hero.ownerId;
      hero.atkTimer = H.atkCooldown;
    }
  }

  if (hero.hp <= 0 && hero.alive) {
    hero.alive = false;
    hero.hp = 0;
    hero.respawnTimer = H.respawnTime;
    hero.state = 'idle'; hero.targetId = null;
  }
}

function simulateCamp(state, camp, dt) {
  if (camp.monsterIds.length >= camp.count) return;
  camp.timer -= dt;
  if (camp.timer <= 0) { spawnMonsterAtCamp(state, camp); camp.timer = camp.respawn; }
}

function simulateMonster(state, m, dt) {
  const spec = CONFIG.MONSTER[m.type];

  if (m.state === 'idle') {
    let best = null, bestD = spec.aggro;
    for (const pid in state.heroes) {
      const h = state.heroes[pid];
      if (!h.alive || isSafeZone(h.x, h.y)) continue;
      const d = dist(m.x, m.y, h.x, h.y);
      if (d <= bestD) { best = h; bestD = d; }
    }
    if (best) { m.state = 'seeking'; m.targetId = best.ownerId; }
    return;
  }

  if (m.state === 'seeking' || m.state === 'attacking') {
    const hero = state.heroes[m.targetId];
    const leashDist = dist(m.x, m.y, m.spawnX, m.spawnY);
    if (!hero || !hero.alive || leashDist > spec.leash || isSafeZone(hero.x, hero.y)) {
      m.state = 'returning'; m.targetId = null; return;
    }
    const r = monsterRadius(m) + CONFIG.HERO.radius + spec.range;
    const d = dist(m.x, m.y, hero.x, hero.y);
    if (d <= r) {
      m.state = 'attacking';
      m.atkTimer -= dt;
      if (m.atkTimer <= 0) {
        hero.hp -= spec.dmg;
        m.atkTimer = spec.atkCooldown;
      }
    } else {
      m.state = 'seeking';
      moveToward(m, hero.x, hero.y, dt, spec.speed);
    }
    return;
  }

  if (m.state === 'returning') {
    const arrived = moveToward(m, m.spawnX, m.spawnY, dt, spec.speed);
    if (m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + spec.hp * dt * 0.1);
    if (arrived) m.state = 'idle';
  }
}

// ---------------- Rendering (jeder Client ruft das auf) ----------------

function renderGame(ctx, state, localPlayerId, hoverTarget) {
  const W = CONFIG.MAP_W * CONFIG.TILE, H = CONFIG.MAP_H * CONFIG.TILE;
  ctx.clearRect(0, 0, W, H);

  // Boden
  ctx.fillStyle = '#2e3a22';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  for (let x = 0; x <= CONFIG.MAP_W; x++) { ctx.beginPath(); ctx.moveTo(x*CONFIG.TILE,0); ctx.lineTo(x*CONFIG.TILE,H); ctx.stroke(); }
  for (let y = 0; y <= CONFIG.MAP_H; y++) { ctx.beginPath(); ctx.moveTo(0,y*CONFIG.TILE); ctx.lineTo(W,y*CONFIG.TILE); ctx.stroke(); }

  // Sicherheitszone / Altar
  const a = CONFIG.ALTAR;
  const ax = a.x * CONFIG.TILE, ay = a.y * CONFIG.TILE;
  ctx.fillStyle = 'rgba(212,168,58,0.10)';
  ctx.beginPath(); ctx.arc(ax, ay, a.safeRadius, 0, Math.PI*2); ctx.fill();
  ctx.strokeStyle = 'rgba(212,168,58,0.35)'; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(ax, ay, a.safeRadius, 0, Math.PI*2); ctx.stroke();
  ctx.fillStyle = '#d4a83a';
  ctx.beginPath(); ctx.moveTo(ax, ay-16); ctx.lineTo(ax+14, ay+10); ctx.lineTo(ax-14, ay+10); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#7a5c1c'; ctx.lineWidth = 2; ctx.stroke();
  ctx.fillStyle = '#3a2f14'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('ALTAR', ax, ay + 26);

  // Boss-Lair Markierung
  const lair = CONFIG.BOSS_LAIR;
  ctx.strokeStyle = 'rgba(120,20,40,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(lair.x*CONFIG.TILE, lair.y*CONFIG.TILE, 40, 0, Math.PI*2); ctx.stroke();

  // Monster
  for (const id in state.monsters) {
    const m = state.monsters[id];
    const spec = CONFIG.MONSTER[m.type];
    const r = spec.radius;
    ctx.fillStyle = spec.color;
    ctx.beginPath(); ctx.arc(m.x, m.y, r, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = hoverTarget === m.id ? '#f0c96a' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = hoverTarget === m.id ? 2.5 : 1;
    ctx.beginPath(); ctx.arc(m.x, m.y, r+1.5, 0, Math.PI*2); ctx.stroke();
    if (m.type === 'boss') {
      ctx.fillStyle = '#f0c96a'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('OGER-KÖNIG', m.x, m.y - r - 12);
    }
    drawHpBar(ctx, m.x, m.y - r - 8, r*2.4, m.hp, m.maxHp);
  }

  // Helden
  for (const pid in state.heroes) {
    const h = state.heroes[pid];
    if (!h.alive) continue;
    const color = CONFIG.PLAYER_COLORS[state.players[pid]?.colorIndex ?? 0];
    const r = CONFIG.HERO.radius;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(h.x, h.y, r, 0, Math.PI*2); ctx.fill();
    ctx.strokeStyle = pid === localPlayerId ? '#f0c96a' : 'rgba(0,0,0,0.5)';
    ctx.lineWidth = pid === localPlayerId ? 2.5 : 1.5;
    ctx.beginPath(); ctx.arc(h.x, h.y, r+1.5, 0, Math.PI*2); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(h.level, h.x, h.y + 3);
    drawHpBar(ctx, h.x, h.y - r - 8, r*2.4, h.hp, h.maxHp);
  }

  ctx.textAlign = 'left';
}

function drawHpBar(ctx, cx, y, width, hp, maxHp) {
  if (hp >= maxHp) return;
  const w = Math.max(18, width);
  const pct = Math.max(0, hp / maxHp);
  ctx.fillStyle = '#1c1610';
  ctx.fillRect(cx - w/2, y, w, 4);
  ctx.fillStyle = pct > 0.5 ? '#4bb56b' : pct > 0.25 ? '#d4a83a' : '#c94838';
  ctx.fillRect(cx - w/2, y, w * pct, 4);
}

function monsterAt(state, x, y) {
  let best = null, bestD = Infinity;
  for (const id in state.monsters) {
    const m = state.monsters[id];
    const r = monsterRadius(m);
    const d = dist(m.x, m.y, x, y);
    if (d <= r + 4 && d < bestD) { best = m; bestD = d; }
  }
  return best;
}

// ============================================================
// Diese Datei wird jetzt an zwei Stellen geladen:
//  - im Browser per <script> (alles landet auf window/global scope)
//  - auf dem Server per require('./game.js') als autoritative Simulation
// Der Export unten passiert nur, wenn ein CommonJS-`module` existiert
// (also nur in Node), im Browser bleibt er wirkungslos.
// ============================================================
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CONFIG, createInitialState, applyCommand, simulateTick,
    isSafeZone, monsterAt, dist,
  };
}
