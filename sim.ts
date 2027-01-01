import { defineSim } from '@moddio/sim';
import { rapier } from '@moddio/sim/rapier';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { gen, height, solid, RECIPES, PLACEABLE, WATER, SEA } from './world';

export interface Player { name: string; body: number; x: number; y: number; z: number; vy: number; mx: number; mz: number; yaw: number; pitch: number; jump: boolean; dig: boolean; put: boolean; sel: number; n: number; wait: number; hp: number; food: number; bag: number[] }
export interface Mob { h: number; kind: number; hp: number; dir: number; x: number; y: number; z: number }
export interface Bomb { h: number; fuse: number; x: number; y: number; z: number }
export interface State { seed: number; t: number; rev: number; edits: Record<string, string>; chunks: Record<string, number>; mobs: Mob[]; bombs: Bomb[]; players: Record<string, Player> }

const N = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const get = (s: State, x: number, y: number, z: number) => {
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  const e = s.edits[x + ',' + y + ',' + z];
  return e === undefined ? gen(s.seed, x, y, z) : +e;
};
// Rapier: one voxel collider per 8x8 chunk, only around players
const vox = (s: State, w: any, x: number, y: number, z: number, on: boolean) => {
  const h = s.chunks[(x >> 3) + ',' + (z >> 3)];
  if (h !== undefined) w.getCollider(h).setVoxel(x, y, z, on);
};
function sync(s: State, w: any, x: number, y: number, z: number) {
  const on = solid(get(s, x, y, z));
  vox(s, w, x, y, z, on);
  if (!on) for (const [a, b, c] of N) if (solid(get(s, x + a, y + b, z + c))) vox(s, w, x + a, y + b, z + c, true);
}
function setBlock(s: State, w: any, x: number, y: number, z: number, b: number) {
  s.edits[x + ',' + y + ',' + z] = '' + b; s.rev++; sync(s, w, x, y, z);
}
function load(s: State, w: any, cx: number, cz: number) {
  const key = cx + ',' + cz;
  if (s.chunks[key] !== undefined) return;
  const v: number[] = [];
  for (let x = cx * 8; x < cx * 8 + 8; x++) for (let z = cz * 8; z < cz * 8 + 8; z++) {
    const h = height(s.seed, x, z);
    for (let y = Math.max(0, h - 3); y <= h + 6; y++)
      if (solid(gen(s.seed, x, y, z)) && N.some(([a, b, c]) => !solid(gen(s.seed, x + a, y + b, z + c)))) v.push(x, y, z);
  }
  s.chunks[key] = w.createCollider(RAPIER.ColliderDesc.voxels(Int32Array.from(v), { x: 1, y: 1, z: 1 })).handle;
  for (const k of Object.keys(s.edits)) { const [x, y, z] = k.split(',').map(Number); if (x >> 3 === cx && z >> 3 === cz) sync(s, w, x, y, z); }
}
function body(w: any, x: number, y: number, z: number, half: number): number {
  const b = w.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y, z).lockRotations().setCanSleep(false));
  w.createCollider(RAPIER.ColliderDesc.capsule(half, 0.3).setFriction(0), b);
  return b.handle;
}
function drive(s: State, w: any, h: number, half: number, vx: number, vz: number, jump: boolean) {
  const b = w.getRigidBody(h), p = b.translation(), feet = p.y - half - 0.3;
  const wet = get(s, p.x, feet + 0.5, p.z) === WATER;
  const ground = [-0.25, 0.25].some((i) => [-0.25, 0.25].some((k) => solid(get(s, p.x + i, feet - 0.1, p.z + k))));
  let vy = b.linvel().y;
  if (wet) vy = jump ? 3.5 : Math.max(vy * 0.7, -1.5); else if (ground && jump) vy = 7.5;
  b.setLinvel({ x: wet ? vx * 0.6 : vx, y: vy, z: wet ? vz * 0.6 : vz }, true);
}
const spawnY = (s: State) => Math.max(height(s.seed, 0, 0), SEA) + 2;
const move = (w: any, h: number, x: number, y: number, z: number) => { const b = w.getRigidBody(h); b.setTranslation({ x, y, z }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); };

export default defineSim({
  name: 'craft', version: '4', tickRate: 20, maxPlayers: 8, predict: 'world',
  physics: rapier(RAPIER, { gravity: { x: 0, y: -20, z: 0 }, timestep: 1 / 20 }),
  input: { move: ['i8', 'i8'], yaw: 'u16', pitch: 'i8', sel: 'u8', craft: 'u8', n: 'u8', buttons: { flags: ['jump', 'dig', 'put'] } },
  init(ctx): State { return { seed: ctx.int(100000), t: 0, rev: 0, edits: {}, chunks: {}, mobs: [], bombs: [], players: {} }; },
  join(s, id, ctx, info) {
    const y = spawnY(s), bag = new Array(20).fill(0);
    bag[17] = 2; bag[18] = 3;
    s.players[id] = { name: info.name, body: body(ctx.physics, 0.5, y + 0.85, 0.5, 0.55), x: 0.5, y, z: 0.5, vy: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, dig: false, put: false, sel: 18, n: 0, wait: 0, hp: 20, food: 20, bag };
  },
  leave(s, id, ctx) { ctx.physics.removeRigidBody(ctx.physics.getRigidBody(s.players[id].body)); delete s.players[id]; },
  onInput(s, id, i) {
    const p = s.players[id];
    p.mx = i.move[0] / 127; p.mz = i.move[1] / 127;
    p.yaw = i.yaw / 65535 * 6.283185307; p.pitch = i.pitch / 127 * 1.5; p.sel = i.sel % 20;
    ({ jump: p.jump, dig: p.dig, put: p.put } = i.buttons);
    if (i.n === p.n) return;
    p.n = i.n;
    const r = RECIPES[i.craft];
    if (!r || (i.craft >= 3 && !p.bag[12])) return;
    for (let k = 2; k < r.length; k += 2) if (p.bag[r[k]] < r[k + 1]) return;
    for (let k = 2; k < r.length; k += 2) p.bag[r[k]] -= r[k + 1];
    p.bag[r[0]] += r[1];
  },
  step(s, ctx) {
    const w = ctx.physics, ids = Object.keys(s.players).sort(), night = Math.cos(ctx.frame / 2400 * 6.283185) < -0.3;
    s.t = ctx.frame;
    for (const id of ids) {
      const p = s.players[id], cx = Math.floor(p.x) >> 3, cz = Math.floor(p.z) >> 3, sin = Math.sin(p.yaw), cos = Math.cos(p.yaw);
      for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) load(s, w, cx + a, cz + c);
      p.vy = w.getRigidBody(p.body).linvel().y;
      drive(s, w, p.body, 0.55, (cos * p.mx + sin * p.mz) * 4.5, (cos * p.mz - sin * p.mx) * 4.5, p.jump);
    }
    for (const m of s.mobs) {
      let target: Player | undefined, best = 14;
      for (const id of ids) { const p = s.players[id], d = Math.hypot(p.x - m.x, p.z - m.z); if (d < best) { best = d; target = p; } }
      const chase = m.kind === 1 && target;
      if (chase) m.dir = Math.atan2(target!.x - m.x, target!.z - m.z);
      else if ((ctx.frame + Math.floor(m.x * 7)) % 60 === 0) m.dir = ctx.rng() * 6.283;
      const v = chase ? 2.6 : 1.2;
      drive(s, w, m.h, 0.25, Math.sin(m.dir) * v, Math.cos(m.dir) * v, solid(get(s, m.x + Math.sin(m.dir) * 0.6, m.y + 0.3, m.z + Math.cos(m.dir) * 0.6)));
      if (chase && best < 1.2 && Math.abs(target!.y - m.y) < 2 && ctx.frame % 20 === 0) target!.hp -= 3;
    }
    w.step();
    for (const id of ids) {
      const p = s.players[id], b = w.getRigidBody(p.body), at = b.translation();
      p.x = at.x; p.y = at.y - 0.85; p.z = at.z;
      if (p.vy < -11 && b.linvel().y > -1) p.hp -= Math.floor(-p.vy - 10);
      if (ctx.frame % (p.mx || p.mz ? 300 : 600) === 0 && p.food > 0) p.food--;
      if (ctx.frame % 40 === 0) { if (!p.food) p.hp--; else if (p.food > 16 && p.hp < 20) p.hp++; }
      if (p.hp <= 0 || p.y < -10) { const y = spawnY(s); move(w, p.body, 0.5, y + 0.85, 0.5); p.x = p.z = 0.5; p.y = y; p.hp = p.food = 20; continue; }
      if (p.wait > 0) p.wait--;
      if (p.wait || !(p.dig || p.put)) continue;
      const dx = -Math.sin(p.yaw) * Math.cos(p.pitch), dy = Math.sin(p.pitch), dz = -Math.cos(p.yaw) * Math.cos(p.pitch);
      if (p.put && (p.sel === 17 || p.sel === 19) && p.bag[p.sel] && p.food < 20) { p.bag[p.sel]--; p.food = Math.min(20, p.food + (p.sel === 19 ? 8 : 4)); p.wait = 15; continue; }
      if (p.put && p.sel === 18 && p.bag[18]) {
        const h = body(w, p.x + dx, p.y + 1.5 + dy, p.z + dz, 0.05);
        w.getRigidBody(h).setLinvel({ x: dx * 12, y: dy * 12 + 3, z: dz * 12 }, true);
        s.bombs.push({ h, fuse: 40, x: p.x, y: p.y + 1.5, z: p.z }); p.bag[18]--; p.wait = 20; continue;
      }
      let last: number[] | null = null;
      for (let t = 0; t < 5; t += 0.1) {
        const X = p.x + dx * t, Y = p.y + 1.5 + dy * t, Z = p.z + dz * t;
        const mob = p.dig && s.mobs.find((m) => m.hp > 0 && Math.abs(m.x - X) < 0.5 && Math.abs(m.z - Z) < 0.5 && Y > m.y - 0.1 && Y < m.y + 1.6);
        if (mob) { mob.hp -= p.sel === 16 ? 5 : 2; if (mob.hp <= 0) p.bag[mob.kind ? 9 : 17] += 2; p.wait = 8; break; }
        const x = Math.floor(X), y = Math.floor(Y), z = Math.floor(Z), v = get(s, x, y, z);
        if (!solid(v)) { last = [x, y, z]; continue; }
        if (p.dig && y < 1) break;
        if (p.dig) {
          const flood = y <= SEA && N.some(([a, b, c]) => b >= 0 && get(s, x + a, y + b, z + c) === WATER);
          setBlock(s, w, x, y, z, flood ? WATER : 0); p.bag[v]++;
          p.wait = v === 3 || v === 9 || v === 10 ? (p.sel === 15 ? 3 : p.sel === 14 ? 7 : 18) : 6;
        } else if (last && PLACEABLE.includes(p.sel) && p.bag[p.sel] > 0) {
          const [a, h, c] = last;
          const busy = ids.some((k) => { const o = s.players[k]; return Math.abs(o.x - a - 0.5) < 0.8 && Math.abs(o.z - c - 0.5) < 0.8 && o.y < h + 1 && o.y + 1.7 > h; });
          if (!busy && h >= 0 && h < 31) { setBlock(s, w, a, h, c, p.sel); p.bag[p.sel]--; p.wait = 5; }
        }
        break;
      }
    }
    s.bombs = s.bombs.filter((bomb) => {
      const at = w.getRigidBody(bomb.h).translation();
      bomb.x = at.x; bomb.y = at.y; bomb.z = at.z;
      if (--bomb.fuse > 0) return true;
      for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) {
        const a = Math.floor(at.x) + x, b = Math.floor(at.y) + y, c = Math.floor(at.z) + z;
        if (x * x + y * y + z * z <= 6 && b > 0 && solid(get(s, a, b, c))) setBlock(s, w, a, b, c, 0);
      }
      for (const id of ids) { const p = s.players[id]; if (Math.hypot(p.x - at.x, p.y + 1 - at.y, p.z - at.z) < 3) p.hp -= 8; }
      for (const m of s.mobs) if (Math.hypot(m.x - at.x, m.y - at.y, m.z - at.z) < 3) m.hp = 0;
      w.removeRigidBody(w.getRigidBody(bomb.h));
      return false;
    });
    s.mobs = s.mobs.filter((m) => {
      const b = w.getRigidBody(m.h), at = b.translation();
      m.x = at.x; m.y = at.y - 0.55; m.z = at.z;
      const keep = m.hp > 0 && (night || !m.kind) && m.y > -5 && ids.some((id) => Math.hypot(s.players[id].x - m.x, s.players[id].z - m.z) < 17);
      if (!keep) w.removeRigidBody(b);
      return keep;
    });
    if (ctx.frame % 40 !== 0 || !ids.length) return;
    if (s.mobs.length < 8) {
      const p = s.players[ids[ctx.int(ids.length)]], a = ctx.rng() * 6.283, d = 8 + ctx.int(6);
      const x = Math.floor(p.x + Math.sin(a) * d), z = Math.floor(p.z + Math.cos(a) * d), h = height(s.seed, x, z);
      if (h > SEA) s.mobs.push({ h: body(w, x + 0.5, h + 2, z + 0.5, 0.25), kind: night ? 1 : 0, hp: night ? 10 : 6, dir: a, x: x + 0.5, y: h + 1.45, z: z + 0.5 });
    }
    for (const key of Object.keys(s.chunks)) {
      const [cx, cz] = key.split(',').map(Number);
      if (ids.every((id) => Math.max(Math.abs((Math.floor(s.players[id].x) >> 3) - cx), Math.abs((Math.floor(s.players[id].z) >> 3) - cz)) > 3)) {
        w.removeCollider(w.getCollider(s.chunks[key]), false); delete s.chunks[key];
      }
    }
  },
  render: (s) => s,
});
