// ============================================================
// Emberhold RTS — Kern-Spiellogik
// Diese Datei läuft an zwei Stellen:
//  - im Browser (Rendering + Klick-Hilfsfunktionen)
//  - auf dem Server (autoritative Simulation, per require() geladen)
// Der Server führt applyCommand()/simulateTick() aus und sendet den
// kompletten Zustand an alle Clients; die Clients zeichnen nur.
// ============================================================

const CONFIG = {
  TILE: 24,
  MAP_W: 90,
  MAP_H: 58,
  TICK_MS: 100,
  MAX_PLAYERS: 4,

  START_GOLD: 200,
  START_WOOD: 100,
  START_PEASANTS: 3,

  PLAYER_COLORS: ['#3f8fd6', '#c94838', '#b57ce0', '#e0a83a'],
  PLAYER_NAMES: ['Blau', 'Rot', 'Lila', 'Gelb'],

  SPAWN_POINTS: [
    { x: 9, y: 9 },
    { x: 81, y: 9 },
    { x: 9, y: 49 },
    { x: 81, y: 49 },
  ],

  GOLD_MINES: [
    { x: 23, y: 9 }, { x: 68, y: 9 },
    { x: 23, y: 49 }, { x: 68, y: 49 },
  ],
  GOLD_MINE_AMOUNT: 8000,

  FOREST_CLUSTERS: [
    { x: 9, y: 22, trees: 7 },
    { x: 81, y: 22, trees: 7 },
    { x: 9, y: 36, trees: 7 },
    { x: 81, y: 36, trees: 7 },
  ],
  TREE_AMOUNT: 350,

  GATHER: {
    cycle: 1.1,
    goldPerCycle: 9,
    woodPerCycle: 7,
    carryCap: 10,
    range: 22,
  },

  PEASANT: {
    hp: 42, dmg: 3, speed: 92, radius: 8, range: 16, atkCooldown: 1.1,
    cost: { gold: 50 }, trainTime: 14, buildRange: 26,
  },
  FOOTMAN: {
    hp: 95, dmg: 15, speed: 78, radius: 10, range: 18, atkCooldown: 0.9,
    cost: { gold: 95, wood: 20 }, trainTime: 20,
  },

  HERO: {
    hpBase: 150, hpPerLevel: 22,
    manaBase: 60, manaPerLevel: 12,
    dmgBase: 10, dmgPerLevel: 2,
    speed: 105, radius: 12, range: 26, atkCooldown: 0.7,
    createCost: { gold: 60 },
    reviveCost: { gold: 90 },
    reviveTime: 20,
  },

  MAX_LEVEL: 8,
  xpForLevel(lvl) { return 30 + (lvl - 1) * 26; },

  ABILITIES: {
    strike: { key: '1', name: 'Kraftschlag', reqLevel: 1, manaCost: 10, cooldown: 4, castRange: 150, kind: 'burst', multiplier: 2.2 },
    heal: { key: '2', name: 'Heilung', reqLevel: 3, manaCost: 20, cooldown: 12, kind: 'heal', base: 40, perLevel: 6 },
    nova: { key: '3', name: 'Wirbelwind', reqLevel: 5, manaCost: 25, cooldown: 10, kind: 'aoe', radius: 78, multiplier: 1.5 },
  },

  BUILDINGS: {
    townhall: { name: 'Hauptgebäude', hp: 1300, radius: 30, trains: ['peasant'] },
    barracks: { name: 'Kaserne', hp: 650, radius: 24, cost: { gold: 150, wood: 60 }, buildTime: 30, trains: ['footman'] },
  },

  MONSTER: {
    wolf: { hp: 50, dmg: 6, speed: 74, xp: 10, gold: 8, aggro: 130, leash: 190, atkCooldown: 0.9, range: 18, radius: 9, color: '#7c8a7a' },
    troll: { hp: 165, dmg: 16, speed: 55, xp: 30, gold: 20, aggro: 150, leash: 230, atkCooldown: 1.1, range: 22, radius: 13, color: '#3f4a33' },
    ogre: { hp: 330, dmg: 25, speed: 48, xp: 55, gold: 36, aggro: 165, leash: 260, atkCooldown: 1.2, range: 26, radius: 17, color: '#5a3a2a' },
    boss: { hp: 2200, dmg: 42, speed: 45, xp: 0, gold: 0, aggro: 160, leash: 320, atkCooldown: 1.0, range: 32, radius: 26, color: '#4a1e2b' },
  },

  CAMPS: [
    { type: 'wolf', x: 32, y: 18, count: 3, respawn: 9 },
    { type: 'wolf', x: 59, y: 18, count: 3, respawn: 9 },
    { type: 'wolf', x: 32, y: 40, count: 3, respawn: 9 },
    { type: 'wolf', x: 59, y: 40, count: 3, respawn: 9 },
    { type: 'troll', x: 45, y: 13, count: 2, respawn: 17 },
    { type: 'troll', x: 45, y: 45, count: 2, respawn: 17 },
    { type: 'ogre', x: 27, y: 29, count: 2, respawn: 26 },
    { type: 'ogre', x: 63, y: 29, count: 2, respawn: 26 },
  ],
  BOSS_LAIR: { x: 45, y: 29 },
};

let nextEntityId = 1;
function makeId() { return nextEntityId++; }

// ---------------- Zustandserzeugung (nur Host/Server ruft das auf) ----------------

function createInitialState(playerInfos) {
  nextEntityId = 1;
  const state = {
    tick: 0,
    players: {},
    units: {},
    buildings: {},
    resourceNodes: {},
    camps: [],
    monsters: {},
    boss: null,
    victory: false,
  };

  playerInfos.forEach((p, i) => {
    const sp = CONFIG.SPAWN_POINTS[i % CONFIG.SPAWN_POINTS.length];
    state.players[p.id] = {
      id: p.id, name: p.name, colorIndex: i,
      gold: CONFIG.START_GOLD, wood: CONFIG.START_WOOD,
      heroId: null, heroCreated: false,
    };

    const th = makeBuilding(state, p.id, 'townhall', sp.x * CONFIG.TILE, sp.y * CONFIG.TILE);
    th.buildProgress = 1;
    th.hp = th.maxHp;

    for (let n = 0; n < CONFIG.START_PEASANTS; n++) {
      const ang = (Math.PI * 2 / CONFIG.START_PEASANTS) * n;
      makeUnit(state, p.id, 'peasant', th.x + Math.cos(ang) * 42, th.y + Math.sin(ang) * 42);
    }
  });

  CONFIG.GOLD_MINES.forEach(g => makeResourceNode(state, 'gold', g.x * CONFIG.TILE, g.y * CONFIG.TILE, CONFIG.GOLD_MINE_AMOUNT));
  CONFIG.FOREST_CLUSTERS.forEach(f => {
    for (let n = 0; n < f.trees; n++) {
      const ang = Math.random() * Math.PI * 2;
      const r = 12 + Math.random() * 55;
      makeResourceNode(state, 'tree', f.x * CONFIG.TILE + Math.cos(ang) * r, f.y * CONFIG.TILE + Math.sin(ang) * r, CONFIG.TREE_AMOUNT);
    }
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

function makeBuilding(state, ownerId, type, x, y) {
  const spec = CONFIG.BUILDINGS[type];
  const b = {
    id: makeId(), ownerId, type, x, y,
    hp: 1, maxHp: spec.hp,
    buildProgress: spec.buildTime ? 0 : 1,
    trainQueue: [],
  };
  if (b.buildProgress >= 1) b.hp = b.maxHp;
  state.buildings[b.id] = b;
  return b;
}

function unitSpec(kind) {
  if (kind === 'peasant') return CONFIG.PEASANT;
  if (kind === 'footman') return CONFIG.FOOTMAN;
  return CONFIG.HERO;
}

function makeUnit(state, ownerId, kind, x, y) {
  const spec = unitSpec(kind);
  const u = {
    id: makeId(), ownerId, kind, x, y,
    hp: spec.hp, maxHp: spec.hp,
    state: 'idle', targetX: null, targetY: null, targetId: null, atkTimer: 0,
    carrying: null, buildTargetId: null, _returnResourceId: null, _gatherTimer: 0,
  };
  state.units[u.id] = u;
  return u;
}

function heroLevelStats(level) {
  const H = CONFIG.HERO;
  return {
    maxHp: H.hpBase + H.hpPerLevel * (level - 1),
    maxMana: H.manaBase + H.manaPerLevel * (level - 1),
    dmg: H.dmgBase + H.dmgPerLevel * (level - 1),
  };
}

function makeHero(state, ownerId) {
  const stats = heroLevelStats(1);
  const player = state.players[ownerId];
  const th = nearestTownhall(state, ownerId, 0, 0);
  const x = th ? th.x + 46 : 0, y = th ? th.y : 0;
  const h = {
    id: makeId(), ownerId, kind: 'hero',
    x, y, level: 1, xp: 0, xpNext: CONFIG.xpForLevel(1),
    hp: stats.maxHp, maxHp: stats.maxHp, mana: stats.maxMana, maxMana: stats.maxMana,
    dmg: stats.dmg, bonusHp: 0,
    state: 'idle', targetX: null, targetY: null, targetId: null, atkTimer: 0,
    alive: true, reviving: false, reviveTimer: 0,
    abilityCd: { strike: 0, heal: 0, nova: 0 },
  };
  state.units[h.id] = h;
  player.heroId = h.id;
  player.heroCreated = true;
  return h;
}

function makeResourceNode(state, type, x, y, amount) {
  const r = { id: makeId(), type, x, y, amount, maxAmount: amount };
  state.resourceNodes[r.id] = r;
  return r;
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
function unitRadius(u) { return unitSpec(u.kind).radius; }
function monsterRadius(m) { return CONFIG.MONSTER[m.type].radius; }
function buildingRadius(b) { return CONFIG.BUILDINGS[b.type].radius; }

function nearestTownhall(state, ownerId, x, y) {
  let best = null, bestD = Infinity;
  for (const id in state.buildings) {
    const b = state.buildings[id];
    if (b.ownerId !== ownerId || b.type !== 'townhall') continue;
    const d = dist(b.x, b.y, x, y);
    if (d < bestD) { best = b; bestD = d; }
  }
  return best;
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

function hasResources(player, cost) {
  if (!cost) return true;
  if (cost.gold && player.gold < cost.gold) return false;
  if (cost.wood && player.wood < cost.wood) return false;
  return true;
}
function payResources(player, cost) {
  if (!cost) return;
  if (cost.gold) player.gold -= cost.gold;
  if (cost.wood) player.wood -= cost.wood;
}

function ownedUnit(state, playerId, unitId) {
  const u = state.units[unitId];
  if (!u || u.ownerId !== playerId) return null;
  return u;
}

// ---------------- Befehle anwenden (nur Server ruft das auf) ----------------

function applyCommand(state, playerId, cmd) {
  const player = state.players[playerId];
  if (!player || !cmd) return;

  if (cmd.type === 'move') {
    const u = ownedUnit(state, playerId, cmd.unitId);
    if (!u || (u.kind === 'hero' && !u.alive)) return;
    u.state = 'moving'; u.targetX = cmd.x; u.targetY = cmd.y; u.targetId = null; u.buildTargetId = null;
  }

  else if (cmd.type === 'attackTarget') {
    const u = ownedUnit(state, playerId, cmd.unitId);
    if (!u || (u.kind === 'hero' && !u.alive)) return;
    if (!state.monsters[cmd.targetId]) return;
    u.state = 'seeking'; u.targetId = cmd.targetId; u.targetX = null; u.targetY = null; u.buildTargetId = null;
  }

  else if (cmd.type === 'gather') {
    const u = ownedUnit(state, playerId, cmd.unitId);
    if (!u || u.kind !== 'peasant') return;
    if (!state.resourceNodes[cmd.resourceId]) return;
    u.state = 'seekingResource'; u.targetId = cmd.resourceId; u.targetX = null; u.targetY = null; u.buildTargetId = null;
  }

  else if (cmd.type === 'build') {
    const u = ownedUnit(state, playerId, cmd.unitId);
    if (!u || u.kind !== 'peasant') return;
    const spec = CONFIG.BUILDINGS[cmd.buildingType];
    if (!spec || !spec.cost) return; // Hauptgebäude ist nicht baubar
    if (!hasResources(player, spec.cost)) return;
    payResources(player, spec.cost);
    const b = makeBuilding(state, playerId, cmd.buildingType, cmd.x, cmd.y);
    u.state = 'seekingBuild'; u.buildTargetId = b.id; u.targetId = null; u.targetX = null; u.targetY = null;
  }

  else if (cmd.type === 'train') {
    const b = state.buildings[cmd.buildingId];
    if (!b || b.ownerId !== playerId || b.buildProgress < 1) return;
    const bSpec = CONFIG.BUILDINGS[b.type];
    if (!bSpec.trains.includes(cmd.unitType)) return;
    const uSpec = unitSpec(cmd.unitType);
    if (!hasResources(player, uSpec.cost)) return;
    payResources(player, uSpec.cost);
    b.trainQueue.push({ unitType: cmd.unitType, timer: uSpec.trainTime });
  }

  else if (cmd.type === 'createHero') {
    if (player.heroCreated) return;
    if (!hasResources(player, CONFIG.HERO.createCost)) return;
    payResources(player, CONFIG.HERO.createCost);
    makeHero(state, playerId);
  }

  else if (cmd.type === 'reviveHero') {
    const hero = state.units[player.heroId];
    if (!hero || hero.alive || hero.reviving) return;
    if (!hasResources(player, CONFIG.HERO.reviveCost)) return;
    payResources(player, CONFIG.HERO.reviveCost);
    hero.reviving = true; hero.reviveTimer = CONFIG.HERO.reviveTime;
  }

  else if (cmd.type === 'ability') {
    const hero = state.units[player.heroId];
    if (!hero || hero.kind !== 'hero' || !hero.alive) return;
    const spec = CONFIG.ABILITIES[cmd.abilityId];
    if (!spec) return;
    if (hero.level < spec.reqLevel) return;
    if (hero.mana < spec.manaCost) return;
    if (hero.abilityCd[cmd.abilityId] > 0) return;

    if (spec.kind === 'heal') {
      hero.hp = Math.min(hero.maxHp, hero.hp + spec.base + spec.perLevel * hero.level);
    } else if (spec.kind === 'burst') {
      const target = nearestMonsterToPoint(state, cmd.x ?? hero.x, cmd.y ?? hero.y, spec.castRange);
      if (!target) return;
      target.hp -= hero.dmg * spec.multiplier;
      target.lastHitBy = playerId;
    } else if (spec.kind === 'aoe') {
      for (const id in state.monsters) {
        const m = state.monsters[id];
        if (dist(m.x, m.y, hero.x, hero.y) <= spec.radius) { m.hp -= hero.dmg * spec.multiplier; m.lastHitBy = playerId; }
      }
    }
    hero.mana -= spec.manaCost;
    hero.abilityCd[cmd.abilityId] = spec.cooldown;
  }
}

// ---------------- Simulation (nur Server ruft das auf) ----------------

function simulateTick(state, dt) {
  state.tick++;

  for (const id in state.units) simulateUnit(state, state.units[id], dt);
  for (const id in state.buildings) simulateBuilding(state, state.buildings[id], dt);
  for (const camp of state.camps) simulateCamp(state, camp, dt);
  for (const id in state.monsters) simulateMonster(state, state.monsters[id], dt);

  for (const id in state.units) {
    const u = state.units[id];
    if (u.kind !== 'hero' && u.hp <= 0) delete state.units[id];
  }
  for (const id in state.buildings) {
    const b = state.buildings[id];
    if (b.buildProgress >= 1 && b.hp <= 0) delete state.buildings[id];
  }

  for (const id in state.monsters) {
    const m = state.monsters[id];
    if (m.hp > 0) continue;
    if (m.lastHitBy && state.players[m.lastHitBy]) {
      const spec = CONFIG.MONSTER[m.type];
      const owner = state.players[m.lastHitBy];
      owner.gold += spec.gold;
      const hero = state.units[owner.heroId];
      if (hero && hero.kind === 'hero') addXp(hero, spec.xp);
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

function simulateUnit(state, u, dt) {
  if (u.kind === 'hero') { simulateHero(state, u, dt); return; }
  const spec = unitSpec(u.kind);

  if (u.state === 'moving') {
    if (moveToward(u, u.targetX, u.targetY, dt, spec.speed)) u.state = 'idle';
  }

  else if (u.state === 'seeking') {
    const target = state.monsters[u.targetId];
    if (!target) { u.state = 'idle'; u.targetId = null; return; }
    const r = spec.radius + monsterRadius(target) + spec.range;
    if (dist(u.x, u.y, target.x, target.y) <= r) u.state = 'attacking';
    else moveToward(u, target.x, target.y, dt, spec.speed);
  }

  else if (u.state === 'attacking') {
    const target = state.monsters[u.targetId];
    if (!target) { u.state = 'idle'; u.targetId = null; return; }
    const r = spec.radius + monsterRadius(target) + spec.range;
    if (dist(u.x, u.y, target.x, target.y) > r) { u.state = 'seeking'; return; }
    u.atkTimer -= dt;
    if (u.atkTimer <= 0) {
      target.hp -= spec.dmg;
      target.lastHitBy = u.ownerId;
      u.atkTimer = spec.atkCooldown;
    }
  }

  else if (u.kind === 'peasant' && u.state === 'seekingResource') {
    const node = state.resourceNodes[u.targetId];
    if (!node || node.amount <= 0) { u.state = 'idle'; u.targetId = null; return; }
    const r = spec.radius + CONFIG.GATHER.range;
    if (dist(u.x, u.y, node.x, node.y) <= r) { u.state = 'harvesting'; u._gatherTimer = CONFIG.GATHER.cycle; }
    else moveToward(u, node.x, node.y, dt, spec.speed);
  }

  else if (u.kind === 'peasant' && u.state === 'harvesting') {
    const node = state.resourceNodes[u.targetId];
    if (!node || node.amount <= 0) { u.state = 'returning'; u._returnResourceId = u.targetId; u.targetId = null; return; }
    u._gatherTimer -= dt;
    if (u._gatherTimer <= 0) {
      const amt = node.type === 'gold' ? CONFIG.GATHER.goldPerCycle : CONFIG.GATHER.woodPerCycle;
      const take = Math.min(amt, node.amount, CONFIG.GATHER.carryCap);
      node.amount -= take;
      u.carrying = { type: node.type, amount: take };
      const wasResourceId = u.targetId;
      u.state = 'returning'; u._returnResourceId = wasResourceId; u.targetId = null;
      if (node.amount <= 0) delete state.resourceNodes[wasResourceId];
    }
  }

  else if (u.kind === 'peasant' && u.state === 'returning') {
    const th = nearestTownhall(state, u.ownerId, u.x, u.y);
    if (!th) { u.state = 'idle'; return; }
    const r = spec.radius + buildingRadius(th) + 4;
    if (dist(u.x, u.y, th.x, th.y) <= r) {
      if (u.carrying) {
        const player = state.players[u.ownerId];
        if (u.carrying.type === 'gold') player.gold += u.carrying.amount;
        else player.wood += u.carrying.amount;
        u.carrying = null;
      }
      const node = state.resourceNodes[u._returnResourceId];
      if (node && node.amount > 0) { u.state = 'seekingResource'; u.targetId = u._returnResourceId; }
      else u.state = 'idle';
      u._returnResourceId = null;
    } else {
      moveToward(u, th.x, th.y, dt, spec.speed);
    }
  }

  else if (u.kind === 'peasant' && u.state === 'seekingBuild') {
    const b = state.buildings[u.buildTargetId];
    if (!b || b.buildProgress >= 1) { u.state = 'idle'; u.buildTargetId = null; return; }
    if (dist(u.x, u.y, b.x, b.y) <= spec.buildRange) u.state = 'building';
    else moveToward(u, b.x, b.y, dt, spec.speed);
  }

  else if (u.kind === 'peasant' && u.state === 'building') {
    const b = state.buildings[u.buildTargetId];
    if (!b) { u.state = 'idle'; u.buildTargetId = null; return; }
    const bSpec = CONFIG.BUILDINGS[b.type];
    b.buildProgress = Math.min(1, b.buildProgress + dt / bSpec.buildTime);
    b.hp = Math.max(1, Math.round(bSpec.hp * b.buildProgress));
    if (b.buildProgress >= 1) { b.hp = b.maxHp; u.state = 'idle'; u.buildTargetId = null; }
  }
}

function simulateHero(state, hero, dt) {
  for (const k in hero.abilityCd) hero.abilityCd[k] = Math.max(0, hero.abilityCd[k] - dt);
  if (hero.alive) hero.mana = Math.min(hero.maxMana, hero.mana + 3 * dt);

  if (!hero.alive) {
    if (hero.reviving) {
      hero.reviveTimer -= dt;
      if (hero.reviveTimer <= 0) {
        const stats = heroLevelStats(hero.level);
        hero.maxHp = stats.maxHp + hero.bonusHp; hero.maxMana = stats.maxMana;
        hero.hp = hero.maxHp; hero.mana = hero.maxMana;
        const th = nearestTownhall(state, hero.ownerId, hero.x, hero.y);
        if (th) { hero.x = th.x + 46; hero.y = th.y; }
        hero.alive = true; hero.reviving = false; hero.state = 'idle'; hero.targetId = null;
      }
    }
    return;
  }

  const H = CONFIG.HERO;
  if (hero.state === 'moving') {
    if (moveToward(hero, hero.targetX, hero.targetY, dt, H.speed)) hero.state = 'idle';
  } else if (hero.state === 'seeking') {
    const target = state.monsters[hero.targetId];
    if (!target) { hero.state = 'idle'; hero.targetId = null; return; }
    const r = H.radius + monsterRadius(target) + H.range;
    if (dist(hero.x, hero.y, target.x, target.y) <= r) hero.state = 'attacking';
    else moveToward(hero, target.x, target.y, dt, H.speed);
  } else if (hero.state === 'attacking') {
    const target = state.monsters[hero.targetId];
    if (!target) { hero.state = 'idle'; hero.targetId = null; return; }
    const r = H.radius + monsterRadius(target) + H.range;
    if (dist(hero.x, hero.y, target.x, target.y) > r) { hero.state = 'seeking'; return; }
    hero.atkTimer -= dt;
    if (hero.atkTimer <= 0) { target.hp -= hero.dmg; target.lastHitBy = hero.ownerId; hero.atkTimer = H.atkCooldown; }
  }

  if (hero.hp <= 0 && hero.alive) {
    hero.alive = false; hero.hp = 0; hero.state = 'idle'; hero.targetId = null;
  }
}

function simulateBuilding(state, b, dt) {
  if (b.buildProgress < 1 || b.trainQueue.length === 0) return;
  const job = b.trainQueue[0];
  job.timer -= dt;
  if (job.timer <= 0) {
    b.trainQueue.shift();
    const ang = Math.random() * Math.PI * 2;
    const r = buildingRadius(b) + 20;
    makeUnit(state, b.ownerId, job.unitType, b.x + Math.cos(ang) * r, b.y + Math.sin(ang) * r);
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
    for (const id in state.units) {
      const u = state.units[id];
      if (u.kind === 'hero' && !u.alive) continue;
      const d = dist(m.x, m.y, u.x, u.y);
      if (d <= bestD) { best = u; bestD = d; }
    }
    if (best) { m.state = 'seeking'; m.targetId = best.id; }
    return;
  }

  if (m.state === 'seeking' || m.state === 'attacking') {
    const target = state.units[m.targetId];
    const leashDist = dist(m.x, m.y, m.spawnX, m.spawnY);
    if (!target || (target.kind === 'hero' && !target.alive) || leashDist > spec.leash) {
      m.state = 'returning'; m.targetId = null; return;
    }
    const r = monsterRadius(m) + unitRadius(target) + spec.range;
    const d = dist(m.x, m.y, target.x, target.y);
    if (d <= r) {
      m.state = 'attacking';
      m.atkTimer -= dt;
      if (m.atkTimer <= 0) { target.hp -= spec.dmg; m.atkTimer = spec.atkCooldown; }
    } else {
      m.state = 'seeking';
      moveToward(m, target.x, target.y, dt, spec.speed);
    }
    return;
  }

  if (m.state === 'returning') {
    const arrived = moveToward(m, m.spawnX, m.spawnY, dt, spec.speed);
    if (m.hp < m.maxHp) m.hp = Math.min(m.maxHp, m.hp + spec.hp * dt * 0.08);
    if (arrived) m.state = 'idle';
  }
}

// ---------------- Isometrische Projektion (Weltkoordinaten -> Bildschirm) ----------------
// Die Spiellogik (Positionen, Kollision, Kommandos) bleibt komplett kartesisch (x,y in
// Pixeln). Nur beim Zeichnen und beim Umrechnen von Mausklicks wird auf/von der
// isometrischen Ansicht projiziert — Warcraft/AoE2-artige Schrägperspektive mit den
// vorhandenen 2D-Sprites (die Sprites selbst werden dabei nicht verzerrt/geschert,
// sondern als flache "Billboards" an der projizierten Position gezeichnet).

const ISO_SX = 0.9;   // horizontale Streckung
const ISO_SY = 0.46;  // vertikale Stauchung (≈ 2:1-Rautenverhältnis)

function isoProject(x, y) {
  return { sx: (x - y) * ISO_SX, sy: (x + y) * ISO_SY };
}

function isoUnproject(sx, sy) {
  const x = (sx / ISO_SX + sy / ISO_SY) / 2;
  const y = (sy / ISO_SY - sx / ISO_SX) / 2;
  return { x, y };
}

// Bildschirm-Ursprung, sodass der von der Kamera anvisierte Weltpunkt in der
// Mitte des Sichtfensters landet.
function isoCameraOrigin(camera, viewW, viewH) {
  const c = isoProject(camera.x, camera.y);
  return { ox: viewW / 2 - c.sx, oy: viewH / 2 - c.sy };
}

// ---------------- Rendering (jeder Client ruft das auf) ----------------

function renderGame(ctx, state, localPlayerId, hoverTarget, selection, camera) {
  const cam = camera || { x: 0, y: 0 };
  const viewW = ctx.canvas.width, viewH = ctx.canvas.height;
  const { ox, oy } = isoCameraOrigin(cam, viewW, viewH);

  ctx.save();
  ctx.fillStyle = '#12190e';
  ctx.fillRect(0, 0, viewW, viewH);
  ctx.translate(ox, oy);

  const hasSprites = typeof Sprites !== 'undefined';
  const W = CONFIG.MAP_W * CONFIG.TILE, H = CONFIG.MAP_H * CONFIG.TILE;

  // Boden als Iso-Raute — die Karte ist rechteckig, ihre affine Projektion
  // bleibt ein Parallelogramm, daher reichen die 4 Eckpunkte.
  const c00 = isoProject(0, 0), c10 = isoProject(W, 0), c11 = isoProject(W, H), c01 = isoProject(0, H);
  ctx.fillStyle = '#2e3a22';
  ctx.beginPath();
  ctx.moveTo(c00.sx, c00.sy); ctx.lineTo(c10.sx, c10.sy); ctx.lineTo(c11.sx, c11.sy); ctx.lineTo(c01.sx, c01.sy);
  ctx.closePath(); ctx.fill();

  // Iso-Gitterlinien: jede Linie bleibt nach der affinen Projektion gerade,
  // also genügen jeweils die zwei Endpunkte.
  ctx.strokeStyle = 'rgba(0,0,0,0.08)'; ctx.lineWidth = 1;
  ctx.beginPath();
  for (let tx = 0; tx <= CONFIG.MAP_W; tx++) {
    const wx = tx * CONFIG.TILE;
    const a = isoProject(wx, 0), b = isoProject(wx, H);
    ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy);
  }
  for (let ty = 0; ty <= CONFIG.MAP_H; ty++) {
    const wy = ty * CONFIG.TILE;
    const a = isoProject(0, wy), b = isoProject(W, wy);
    ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy);
  }
  ctx.stroke();

  const lair = CONFIG.BOSS_LAIR;
  const lp = isoProject(lair.x * CONFIG.TILE, lair.y * CONFIG.TILE);
  ctx.strokeStyle = 'rgba(120,20,40,0.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.ellipse(lp.sx, lp.sy, 44, 44 * (ISO_SY / ISO_SX), 0, 0, Math.PI * 2); ctx.stroke();

  // Alle sichtbaren Objekte (Ressourcen, Gebäude, Monster, Einheiten) werden
  // gemeinsam nach Tiefe (Weltkoordinate x+y) sortiert gezeichnet, damit sich
  // z. B. eine Einheit korrekt vor/hinter einem Gebäude oder Baum einordnet.
  const drawItems = [];

  for (const id in state.resourceNodes) {
    const r = state.resourceNodes[id];
    drawItems.push({ depth: r.x + r.y, draw: () => {
      const p = isoProject(r.x, r.y);
      if (r.type === 'gold') {
        if (!(hasSprites && Sprites.drawGold(ctx, p.sx, p.sy))) {
          ctx.fillStyle = '#d4a83a';
          ctx.beginPath(); ctx.arc(p.sx, p.sy, 13, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#7a5c1c'; ctx.lineWidth = 2; ctx.stroke();
        }
      } else {
        if (!(hasSprites && Sprites.drawTree(ctx, p.sx, p.sy, id))) {
          ctx.fillStyle = '#355c2a';
          ctx.beginPath(); ctx.arc(p.sx, p.sy, 9, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#1f3a18'; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
    }});
  }

  for (const id in state.buildings) {
    const b = state.buildings[id];
    drawItems.push({ depth: b.x + b.y, draw: () => {
      const p = isoProject(b.x, b.y);
      const colorIndex = state.players[b.ownerId]?.colorIndex ?? 0;
      const color = CONFIG.PLAYER_COLORS[colorIndex];
      const r = buildingRadius(b);
      const isSelected = selection && selection.kind === 'building' && selection.id === b.id;
      const bp = { ...b, x: p.sx, y: p.sy };

      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(p.sx, p.sy + r * 0.6, r * 1.1, r * 0.42, 0, 0, Math.PI * 2); ctx.fill();

      ctx.globalAlpha = b.buildProgress < 1 ? 0.55 : 1;
      const sizeInfo = hasSprites ? Sprites.buildingSize(bp, r) : null;
      const spriteDrawn = hasSprites && Sprites.drawBuilding(ctx, bp, r, colorIndex);
      if (!spriteDrawn) {
        ctx.fillStyle = color;
        ctx.fillRect(p.sx - r, p.sy - r, r * 2, r * 2);
      }
      ctx.globalAlpha = 1;
      if (isSelected) {
        ctx.strokeStyle = '#f0c96a'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(p.sx, p.sy + r * 0.75, r * 1.15, r * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
      } else if (!spriteDrawn) {
        ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.5;
        ctx.strokeRect(p.sx - r, p.sy - r, r * 2, r * 2);
      }
      const topY = sizeInfo ? sizeInfo.top : p.sy - r;
      ctx.fillStyle = '#fff'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(CONFIG.BUILDINGS[b.type].name, p.sx, p.sy + r + 13);
      if (b.buildProgress < 1) {
        ctx.fillStyle = '#111'; ctx.font = '9px sans-serif';
        ctx.fillText(Math.round(b.buildProgress * 100) + '%', p.sx, p.sy + r + 25);
      }
      drawHpBar(ctx, p.sx, topY - 8, r * 2, b.hp, b.maxHp);
    }});
  }

  for (const id in state.monsters) {
    const m = state.monsters[id];
    drawItems.push({ depth: m.x + m.y, draw: () => {
      const p = isoProject(m.x, m.y);
      const spec = CONFIG.MONSTER[m.type];
      const r = spec.radius;
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.ellipse(p.sx, p.sy + r * 0.5, r * 0.9, r * 0.38, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = spec.color;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = hoverTarget === m.id ? '#f0c96a' : 'rgba(0,0,0,0.5)';
      ctx.lineWidth = hoverTarget === m.id ? 2.5 : 1;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, r + 1.5, 0, Math.PI * 2); ctx.stroke();
      if (m.type === 'boss') {
        ctx.fillStyle = '#f0c96a'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('OGER-KÖNIG', p.sx, p.sy - r - 12);
      }
      drawHpBar(ctx, p.sx, p.sy - r - 8, r * 2.4, m.hp, m.maxHp);
    }});
  }

  for (const id in state.units) {
    const u = state.units[id];
    if (u.kind === 'hero' && !u.alive) continue;
    drawItems.push({ depth: u.x + u.y, draw: () => {
      const p = isoProject(u.x, u.y);
      const colorIndex = state.players[u.ownerId]?.colorIndex ?? 0;
      const color = CONFIG.PLAYER_COLORS[colorIndex];
      const r = unitRadius(u);
      const isSelected = selection && selection.kind === 'unit' && selection.id === u.id;
      const up = { ...u, x: p.sx, y: p.sy };

      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.beginPath(); ctx.ellipse(p.sx, p.sy + r * 0.7, r * 0.9, r * 0.36, 0, 0, Math.PI * 2); ctx.fill();

      const spriteDrawn = hasSprites && Sprites.drawUnit(ctx, up, r, colorIndex);
      if (!spriteDrawn) {
        ctx.fillStyle = color;
        ctx.beginPath(); ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = isSelected ? '#f0c96a' : (u.ownerId === localPlayerId ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.5)');
      ctx.lineWidth = isSelected ? 2.5 : 1.3;
      ctx.beginPath(); ctx.arc(p.sx, p.sy, r + 1.5, 0, Math.PI * 2); ctx.stroke();
      if (u.kind === 'hero') {
        ctx.fillStyle = '#fff'; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(u.level, p.sx, p.sy + 3);
      } else if (u.kind === 'peasant' && u.carrying) {
        ctx.fillStyle = u.carrying.type === 'gold' ? '#d4a83a' : '#355c2a';
        ctx.beginPath(); ctx.arc(p.sx, p.sy - r - 4, 3, 0, Math.PI * 2); ctx.fill();
      }
      drawHpBar(ctx, p.sx, p.sy - r - 8, r * 2.4, u.hp, u.maxHp);
    }});
  }

  drawItems.sort((a, b) => a.depth - b.depth);
  drawItems.forEach(item => item.draw());

  ctx.textAlign = 'left';
  ctx.restore();
}

function drawHpBar(ctx, cx, y, width, hp, maxHp) {
  if (hp >= maxHp) return;
  const w = Math.max(18, width);
  const pct = Math.max(0, hp / maxHp);
  ctx.fillStyle = '#1c1610';
  ctx.fillRect(cx - w / 2, y, w, 4);
  ctx.fillStyle = pct > 0.5 ? '#4bb56b' : pct > 0.25 ? '#d4a83a' : '#c94838';
  ctx.fillRect(cx - w / 2, y, w * pct, 4);
}

// ---------------- Klick-Hilfsfunktionen (nur Client ruft das auf) ----------------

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

function unitAt(state, x, y, ownerId) {
  let best = null, bestD = Infinity;
  for (const id in state.units) {
    const u = state.units[id];
    if (ownerId && u.ownerId !== ownerId) continue;
    if (u.kind === 'hero' && !u.alive) continue;
    const r = unitRadius(u);
    const d = dist(u.x, u.y, x, y);
    if (d <= r + 4 && d < bestD) { best = u; bestD = d; }
  }
  return best;
}

function buildingAt(state, x, y, ownerId) {
  let best = null, bestD = Infinity;
  for (const id in state.buildings) {
    const b = state.buildings[id];
    if (ownerId && b.ownerId !== ownerId) continue;
    const r = buildingRadius(b);
    if (x >= b.x - r && x <= b.x + r && y >= b.y - r && y <= b.y + r) {
      const d = dist(b.x, b.y, x, y);
      if (d < bestD) { best = b; bestD = d; }
    }
  }
  return best;
}

function resourceAt(state, x, y) {
  let best = null, bestD = Infinity;
  for (const id in state.resourceNodes) {
    const r = state.resourceNodes[id];
    const rad = r.type === 'gold' ? 13 : 9;
    const d = dist(r.x, r.y, x, y);
    if (d <= rad + 4 && d < bestD) { best = r; bestD = d; }
  }
  return best;
}

// ============================================================
// Node-Export (nur wirksam auf dem Server, im Browser bleibt
// `module` undefined und dieser Block hat keine Wirkung).
// ============================================================
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { CONFIG, createInitialState, applyCommand, simulateTick };
}
