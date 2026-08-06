// ============================================================
// Emberhold — sprites.js: lädt die Tiny-Swords-Sprites und
// zeichnet sie anstelle der einfachen Formen. Läuft NUR im
// Browser (wird nicht vom Server per require() geladen) und
// greift nirgends in die Spiel-Logik ein — bei fehlendem/noch
// ladendem Bild fällt game.js automatisch auf die alten Formen
// zurück (siehe renderGame in game.js).
// ============================================================

const Sprites = (function () {
  // Reihenfolge MUSS zu CONFIG.PLAYER_COLORS in game.js passen
  const COLOR_FOLDERS = ['blue', 'red', 'purple', 'yellow'];
  const FRAME = 192; // Breite/Höhe je Frame in allen Einheiten-Sheets

  const UNIT_SPRITES = {
    peasant: { file: 'pawn', idleFrames: 8, runFrames: 6 },
    footman: { file: 'warrior', idleFrames: 8, runFrames: 6 },
    hero: { file: 'monk', idleFrames: 6, runFrames: 4 },
  };
  const BUILDING_SPRITES = {
    townhall: { file: 'castle', w: 320, h: 256 },
    barracks: { file: 'barracks', w: 192, h: 256 },
  };

  const images = {};
  function load(path) {
    const img = new Image();
    img.src = path;
    images[path] = img;
    return img;
  }
  function ready(img) { return !!img && img.complete && img.naturalWidth > 0; }

  COLOR_FOLDERS.forEach(color => {
    Object.values(UNIT_SPRITES).forEach(spec => {
      load(`assets/units/${color}/${spec.file}_idle.png`);
      load(`assets/units/${color}/${spec.file}_run.png`);
    });
    Object.values(BUILDING_SPRITES).forEach(spec => {
      load(`assets/buildings/${color}/${spec.file}.png`);
    });
  });
  load('assets/resources/gold.png');
  const treeImgs = [1, 2, 3, 4].map(n => load(`assets/resources/tree${n}.png`));

  // -------- Einheiten: Blickrichtung + Lauf/Idle-Erkennung pro Einheit --------
  const unitAnim = {};

  function drawUnit(ctx, u, r, colorIndex) {
    const spec = UNIT_SPRITES[u.kind];
    if (!spec) return false;
    const color = COLOR_FOLDERS[((colorIndex % COLOR_FOLDERS.length) + COLOR_FOLDERS.length) % COLOR_FOLDERS.length];
    const idleImg = images[`assets/units/${color}/${spec.file}_idle.png`];
    const runImg = images[`assets/units/${color}/${spec.file}_run.png`];
    if (!ready(idleImg)) return false;

    let c = unitAnim[u.id];
    if (!c) c = unitAnim[u.id] = { lastX: u.x, lastY: u.y, facing: 1, lastMoveTs: 0 };
    const now = performance.now();
    const dx = u.x - c.lastX, dy = u.y - c.lastY;
    if (dx * dx + dy * dy > 0.3) {
      c.lastMoveTs = now;
      if (dx > 0.4) c.facing = 1; else if (dx < -0.4) c.facing = -1;
    }
    c.lastX = u.x; c.lastY = u.y;
    const moving = (now - c.lastMoveTs) < 250;

    const useRun = moving && ready(runImg);
    const img = useRun ? runImg : idleImg;
    const frames = useRun ? spec.runFrames : spec.idleFrames;
    const frame = Math.floor(now / 110) % frames;

    const size = r * 4.4;
    ctx.save();
    ctx.translate(u.x, u.y + r * 0.3);
    ctx.scale(c.facing, 1);
    ctx.drawImage(img, frame * FRAME, 0, FRAME, FRAME, -size / 2, -size / 2, size, size);
    ctx.restore();
    return true;
  }

  // -------- Gebäude --------
  function buildingSize(b, r) {
    const spec = BUILDING_SPRITES[b.type];
    if (!spec) return null;
    const w = r * 2.6;
    const h = w * (spec.h / spec.w);
    return { w, h, top: b.y + r - h, bottom: b.y + r };
  }

  function drawBuilding(ctx, b, r, colorIndex) {
    const spec = BUILDING_SPRITES[b.type];
    if (!spec) return false;
    const color = COLOR_FOLDERS[((colorIndex % COLOR_FOLDERS.length) + COLOR_FOLDERS.length) % COLOR_FOLDERS.length];
    const img = images[`assets/buildings/${color}/${spec.file}.png`];
    if (!ready(img)) return false;
    const { w, h, top } = buildingSize(b, r);
    ctx.drawImage(img, b.x - w / 2, top, w, h);
    return true;
  }

  // -------- Ressourcen --------
  function drawGold(ctx, x, y) {
    const img = images['assets/resources/gold.png'];
    if (!ready(img)) return false;
    const size = 34;
    ctx.drawImage(img, x - size / 2, y - size / 2, size, size);
    return true;
  }

  function hashSeed(id) {
    const s = String(id);
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  function drawTree(ctx, x, y, id) {
    const seed = hashSeed(id);
    const img = treeImgs[seed % treeImgs.length];
    if (!ready(img)) return false;
    const frameSize = img.naturalHeight;
    const frames = Math.max(1, Math.round(img.naturalWidth / frameSize));
    const frame = Math.floor((performance.now() / 160 + (seed % 7)) ) % frames;
    const size = 44;
    ctx.drawImage(img, frame * frameSize, 0, frameSize, frameSize, x - size / 2, y - size - 4, size, size);
    return true;
  }

  return { drawUnit, drawBuilding, buildingSize, drawGold, drawTree };
})();
