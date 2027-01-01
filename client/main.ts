import { playInWorker, controls } from '@moddio/client/browser';
import { initGpu, createRenderer, resizeToDisplay } from './voxolith/index';
import { gen, height, hash, noise, ITEMS, RECIPES, WATER, CLOUD } from '../world';
import type { State } from '../sim';

const $ = (id: string) => document.getElementById(id) as any;
const canvas = $('input'), view = $('view'), hud = $('hud'), bag = $('bag'), hand = $('hand');
const keys = controls(canvas, { buttons: [{ key: ' ', label: 'Jump' }, { key: 'f', label: 'Mine' }, { key: 'g', label: 'Use' }, { key: 'e', label: 'Bag' }] });
let yaw = 0, pitch = -0.2, sel = 18, craft = 0, n = 0, open = false, hot: number[] = [];
const drags = new Map<number, [number, number]>();
canvas.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') canvas.requestPointerLock?.();
  else if (e.clientX < innerWidth / 2) return;
  drags.set(e.pointerId, [e.clientX, e.clientY]);
});
addEventListener('pointerup', (e) => drags.delete(e.pointerId));
addEventListener('pointercancel', (e) => drags.delete(e.pointerId));
addEventListener('pointermove', (e) => {
  const locked = document.pointerLockElement === canvas, last = drags.get(e.pointerId);
  if (!locked && !last) return;
  const dx = locked ? e.movementX : e.clientX - last![0], dy = locked ? e.movementY : e.clientY - last![1];
  if (last) drags.set(e.pointerId, [e.clientX, e.clientY]);
  yaw -= dx * 0.005;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - dy * 0.005));
});

// grass dirt stone bark wood leaf sand water snow coal iron gloom eye puff red
const RGB = [0x5aa63c, 0x8a5a36, 0x7d7f88, 0x5d3f24, 0xb98a52, 0x2f7a33, 0xdcc983, 0x2f6fd6, 0xf2f6ff, 0x1d1d22, 0xd9a07a, 0x4a2f6e, 0x6ff3ff, 0xf5d76e, 0xd9483b];
const ICON = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 5, 5];
const TOOL: Record<number, string> = { 13: '🥢', 14: '⛏️', 15: '⚒️', 16: '🗡️', 17: '🥩', 18: '💣', 19: '🍖' };
const col = (c: number, r: number) => (c - 1) * 3 + 1 + Math.min(2, (r * 3) | 0);
// every block is 8x8x8 micro voxels: that is the texture
function tex(b: number, x: number, y: number, z: number, r: number, r2: number): number {
  switch (b) {
    case 1: return col(y > (r2 < 0.5 ? 5 : 6) ? 1 : 2, r);
    case 2: return col(2, r);
    case 3: return col(3, r2 * 0.7 + r * 0.3);
    case 4: return y === 0 || y === 7 ? col(Math.floor(Math.max(Math.abs(x - 3.5), Math.abs(z - 3.5))) % 2 ? 5 : 4, r) : col(4, (x + z) % 3 ? r : 0);
    case 5: return r2 < 0.12 ? 0 : col(6, r);
    case 6: return col(7, r);
    case WATER: return y === 7 ? 0 : col(8, (x + z) % 8 < 4 ? 0.5 : 0.9);
    case 8: return col(y > 4 ? 9 : 3, r);
    case 9: case 10: return r2 < 0.25 ? col(b + 1, r) : col(3, r);
    case 11: return col(5, y % 4 === 3 ? 0 : 0.4 + r * 0.6);
    case 12: return col((y === 7 && (x % 7 === 0 || z % 7 === 0)) || y % 4 === 3 ? 4 : 5, r);
    case CLOUD: return y < 3 ? col(9, 0.9) : 0;
    default: return 0;
  }
}
const tiles = new Map<number, Uint8Array>();
// a few pre-built variants per block keep world updates fast
function tile(b: number, n: number) {
  let t = tiles.get(b * 4 + n);
  if (!t) tiles.set(b * 4 + n, (t = Uint8Array.from({ length: 512 }, (_, i) => {
    const x = i & 7, y = (i >> 3) & 7, z = i >> 6;
    return tex(b, x, y, z, hash(x + n * 8, y, z), hash((x >> 1) + n * 4, y >> 1, z >> 1));
  })));
  return t;
}
// models in 1/8 block: [x0,y0,z0,x1,y1,z1,colour], facing +z. 0 puffling, 1 gloomling, 2 player, 3 bomb
const MODELS = [
  [[-3, 1, -3, 2, 5, 2, 14], [-3, 0, -2, -2, 0, -1, 15], [1, 0, -2, 2, 0, -1, 15], [-2, 6, -1, -2, 8, 0, 15], [1, 6, -1, 1, 8, 0, 15], [-2, 3, 3, -2, 4, 3, 10], [1, 3, 3, 1, 4, 3, 10]],
  [[-2, 0, -2, 1, 7, 1, 12], [-4, 8, -4, 3, 13, 3, 12], [-3, 10, 4, -2, 11, 4, 13], [1, 10, 4, 2, 11, 4, 13]],
  [[-2, 0, -1, 1, 8, 0, 8], [-3, 9, -3, 2, 14, 2, 11], [-2, 11, 3, -2, 12, 3, 10], [1, 11, 3, 1, 12, 3, 10]],
  [[-2, -2, -2, 1, 1, 1, 10], [0, 2, 0, 0, 3, 0, 15]],
];

const BX = 48, BY = 32, VOL = BX * BX * BY;
const at = (x: number, y: number, z: number) => x + z * BX + y * BX * BX;

async function start() {
  const gpu = await initGpu(view);
  const palette = new Float32Array(1024);
  RGB.forEach((hex, i) => [0.82, 1, 1.15].forEach((k, j) => {
    const lin = (v: number) => Math.min(1, (v / 255) ** 2.2 * k);
    palette.set([lin(hex >> 16), lin((hex >> 8) & 255), lin(hex & 255), 1], (i * 3 + 1 + j) * 4);
  }));
  const r = await createRenderer(gpu, { size: { x: BX * 8, y: BY * 8, z: BX * 8 }, palette });
  const base = new Uint8Array(VOL), blocks = new Uint8Array(VOL), shown = new Uint8Array(VOL), next = new Uint8Array(VOL);
  let ox = 1e9, oz = 1e9, stamp = '', sig = '', boxes: number[][] = [];

  const game = await playInWorker({
    input: () => {
      for (let i = 1; i <= 9; i++) if (keys.pressed(String(i)) && hot[i - 1]) sel = hot[i - 1];
      if (keys.pressed('e')) { open = !open; document.exitPointerLock?.(); }
      const m = keys.move(), locked = document.pointerLockElement === canvas, turn = ((yaw % 6.283185307) + 6.283185307) % 6.283185307;
      return {
        move: [m[0] * 127, m[1] * 127], yaw: (turn / 6.283185307) * 65535, pitch: (pitch / 1.5) * 127, sel, craft, n,
        buttons: { jump: keys.keys.has(' '), dig: keys.keys.has('f') || (locked && keys.mouse.buttons[0]), put: keys.keys.has('g') || (locked && keys.mouse.buttons[2]) },
      };
    },
  });
  document.body.addEventListener('pointerdown', (e) => {
    const d = (e.target as HTMLElement).closest('button')?.dataset;
    if (d?.s) sel = +d.s;
    if (d?.c) { craft = +d.c; n = (n + 1) & 255; }
  });

  let htmlHud = '', htmlBag = '';
  game.onFrame(({ state }) => {
    const s = state as unknown as State | null, me = s?.players[game.player];
    if (!s || !me) return;
    const seed = Math.round(s.seed), px = Math.floor(me.x), pz = Math.floor(me.z);
    let moved = false;
    if (Math.abs(px - ox - 24) > 8 || Math.abs(pz - oz - 24) > 8) {
      ox = px - 24; oz = pz - 24; moved = true;
      for (let z = 0; z < BX; z++) for (let x = 0; x < BX; x++) {
        const h = height(seed, ox + x, oz + z);
        for (let y = 0; y < BY; y++) base[at(x, y, z)] = gen(seed, ox + x, y, oz + z, h);
      }
    }
    const ex = me.x - ox, ey = me.y + 1.5, ez = me.z - oz;
    const under = ey >= 0 && ey < BY && blocks[at(Math.floor(ex), Math.floor(ey), Math.floor(ez))] === WATER;
    const drift = Math.floor(s.t / 60), key = [s.rev, drift, under].join();
    const dirty = new Set<number>();
    if (moved || key !== stamp) {
      stamp = key;
      blocks.set(base);
      for (const k in s.edits) {
        const [x, y, z] = k.split(',').map(Number);
        if (x >= ox && z >= oz && x < ox + BX && z < oz + BX && y >= 0 && y < BY) blocks[at(x - ox, y, z - oz)] = +s.edits[k];
      }
      const open_ = (x: number, y: number, z: number) => x >= 0 && z >= 0 && y >= 0 && x < BX && z < BX && (y >= BY || blocks[at(x, y, z)] === 0 || blocks[at(x, y, z)] === WATER);
      for (let y = 0; y < BY; y++) for (let z = 0; z < BX; z++) for (let x = 0; x < BX; x++) {
        const i = at(x, y, z), b = blocks[i];
        let v = 0;
        if (b === WATER) v = !under && (y + 1 >= BY || blocks[at(x, y + 1, z)] === 0) ? b : 0;
        else if (b) v = open_(x + 1, y, z) || open_(x - 1, y, z) || open_(x, y + 1, z) || open_(x, y - 1, z) || open_(x, y, z + 1) || open_(x, y, z - 1) ? b : 0;
        else if (y === BY - 1 && noise(7, (ox + x + drift) / 9, (oz + z) / 9) > 0.68) v = CLOUD;
        next[i] = v;
        if (v !== shown[i] || (moved && v)) dirty.add(i);
      }
      shown.set(next);
    }
    const list: number[][] = [];
    const add = (model: number, x: number, y: number, z: number, dir: number) => {
      const X = Math.round((x - ox) * 8), Y = Math.round(y * 8), Z = Math.round((z - oz) * 8), q = Math.round(dir / 1.5707963) & 3;
      for (let [x0, y0, z0, x1, y1, z1, c] of MODELS[model]) {
        for (let i = 0; i < q; i++) [x0, z0, x1, z1] = [z0, -x1 - 1, z1, -x0 - 1];
        const e = [X + x0, Y + y0, Z + z0, X + x1, Y + y1, Z + z1, col(c, 0.5)];
        if (e[0] >= 0 && e[1] >= 0 && e[2] >= 0 && e[3] < BX * 8 && e[4] < BY * 8 && e[5] < BX * 8) list.push(e);
      }
    };
    for (const m of s.mobs) add(Math.round(m.kind), m.x, m.y, m.z, m.dir);
    for (const b of s.bombs) add(3, b.x, b.y, b.z, 0);
    for (const [id, p] of Object.entries(s.players)) if (id !== game.player) add(2, p.x, p.y, p.z, p.yaw + 3.1416);
    const nextSig = list.join(';');
    if (nextSig !== sig || moved) {
      for (const e of [...boxes, ...list]) for (let y = e[1] >> 3; y <= e[4] >> 3; y++) for (let z = e[2] >> 3; z <= e[5] >> 3; z++) for (let x = e[0] >> 3; x <= e[3] >> 3; x++) dirty.add(at(x, y, z));
      sig = nextSig; boxes = list;
    }
    if (dirty.size) r.editMany([...dirty].map((i) => {
      const x = (i % BX) * 8, y = Math.floor(i / (BX * BX)) * 8, z = (Math.floor(i / BX) % BX) * 8;
      return { x0: x, y0: y, z0: z, x1: x + 7, y1: y + 7, z1: z + 7 };
    }), (cells, vx, vy, vz) => {
      const b = shown[at(vx >> 3, vy >> 3, vz >> 3)];
      const t = b ? tile(b, (hash(ox + (vx >> 3), vy >> 3, oz + (vz >> 3)) * 4) | 0) : null;
      const near = boxes.filter((e) => e[0] < vx + 8 && e[3] >= vx && e[1] < vy + 8 && e[4] >= vy && e[2] < vz + 8 && e[5] >= vz);
      let changed = false;
      for (let i = 0; i < 512; i++) {
        const x = i & 7, y = (i >> 3) & 7, z = i >> 6, Y = vy + y;
        let v = t ? t[i] : 0;
        for (const e of near) if (vx + x >= e[0] && vx + x <= e[3] && Y >= e[1] && Y <= e[4] && vz + z >= e[2] && vz + z <= e[5]) v = e[6];
        if (cells[i] !== v) { cells[i] = v; changed = true; }
      }
      return changed;
    });
    resizeToDisplay(gpu);
    const day = 0.2 + 0.8 * Math.max(0, Math.min(1, Math.cos((s.t / 2400) * 6.283) + 0.6));
    const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
    r.render({
      camPos: [ex * 8, ey * 8, ez * 8], camFwd: [-sy * cp, sp, -cy * cp], camRight: [cy, 0, -sy], camUp: [sy * sp, cp, cy * sp], tanHalfFov: 0.767,
      lightDir: [0.45, 0.8, 0.4], lightColor: [1.2 * day, 1.05 * day, 0.9 * day],
      ambientSky: [0.4 * day, 0.6 * day, 0.95 * day], ambientGround: [0.18, 0.14, 0.22],
    } as any);

    view.style.filter = under ? 'sepia(1) hue-rotate(170deg) saturate(3) brightness(.7)' : '';
    const owned = ITEMS.map((_, i) => i).filter((i) => me.bag[i] > 0);
    hot = owned.slice(0, 9);
    const color = (i: number) => (ICON[i] ? '#' + RGB[ICON[i] - 1].toString(16).padStart(6, '0') : '#444');
    const slot = (i: number) => `<button data-s="${i}" title="${ITEMS[i]}" style="background:${color(i)};border-color:${sel === i ? '#fff' : '#0006'}">${TOOL[i] ?? ''} ${Math.round(me.bag[i])}</button>`;
    const h1 = `<div>❤️ ${Math.ceil(me.hp)}/20 &nbsp; 🍗 ${Math.ceil(me.food)}/20</div>${hot.map(slot).join('')}<div>${ITEMS[sel]} · E = inventory</div>`;
    if (h1 !== htmlHud) hud.innerHTML = htmlHud = h1;
    const h2 = `<h3>Inventory</h3>${owned.map(slot).join('')}<h3>Crafting</h3>` + RECIPES.map((rc, i) => {
      let ok = i < 3 || me.bag[12] > 0, cost = '';
      for (let k = 2; k < rc.length; k += 2) { ok = ok && me.bag[rc[k]] >= rc[k + 1]; cost += ` ${rc[k + 1]} ${ITEMS[rc[k]]}`; }
      return `<button data-c="${i}" class="r" ${ok ? '' : 'style="opacity:.4"'}>${rc[1]}× ${ITEMS[rc[0]]} ←${cost}${i < 3 ? '' : ' (Workbench)'}</button>`;
    }).join('');
    bag.hidden = !open;
    if (h2 !== htmlBag) bag.innerHTML = htmlBag = h2;
    hand.firstElementChild.style.background = TOOL[sel] ? 'none' : color(sel);
    hand.firstElementChild.textContent = me.bag[sel] > 0 ? TOOL[sel] ?? '' : '';
    hand.firstElementChild.style.visibility = me.bag[sel] > 0 ? '' : 'hidden';
    hand.style.transform = me.dig || me.put ? `rotate(${Math.sin(performance.now() / 60) * 18 - 10}deg)` : `translateY(${me.mx || me.mz ? Math.sin(performance.now() / 120) * 8 : 0}px)`;
  });
}
start().catch((e) => { console.error(e); hud.textContent = 'This game needs WebGPU (try a recent Edge or Chrome). ' + e.message; });
