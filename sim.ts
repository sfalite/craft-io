import { defineSim } from '@moddio/sim';
import { rapier } from '@moddio/sim/rapier';
import RAPIER from '@dimforge/rapier3d-deterministic-compat';

export const W = 32, H = 16;
export interface Player { name: string; body: number; x: number; y: number; z: number; mx: number; mz: number; yaw: number; pitch: number; jump: boolean; dig: boolean; put: boolean; bomb: boolean; sel: number; wait: number; bag: number[] }
export interface Bomb { h: number; fuse: number; x: number; y: number; z: number }
// o mundo é uma string: o SDK não interpola strings (Uint8Array vira objeto comum no render)
export interface State { world: string; terrain: number; t: number; bombs: Bomb[]; players: Record<string, Player> }

const inside = (x: number, y: number, z: number) => x >= 0 && z >= 0 && y >= 0 && x < W && z < W && y < H;
const get = (w: string, x: number, y: number, z: number) => {
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  return inside(x, y, z) ? w.charCodeAt(x + z * W + y * W * W) - 48 : 0;
};
function set(state: State, world: any, x: number, y: number, z: number, b: number) {
  const i = x + z * W + y * W * W;
  state.world = state.world.slice(0, i) + b + state.world.slice(i + 1);
  world.getCollider(state.terrain).setVoxel(x, y, z, b > 0);
}
const look = (p: Player) => [-Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch), -Math.cos(p.yaw) * Math.cos(p.pitch)];

export default defineSim({
  name: 'craft', version: '3', tickRate: 20, maxPlayers: 8, predict: 'world',
  physics: rapier(RAPIER, { gravity: { x: 0, y: -20, z: 0 }, timestep: 1 / 20 }),
  input: { move: ['i8', 'i8'], yaw: 'u16', pitch: 'i8', sel: 'u8', buttons: { flags: ['jump', 'dig', 'put', 'bomb'] } },
  init(ctx): State {
    const w = new Array(W * W * H).fill(0), solid: number[] = [], a = ctx.rng() * 6, b = ctx.rng() * 6;
    const put = (x: number, y: number, z: number, v: number) => { w[x + z * W + y * W * W] = v; };
    for (let x = 0; x < W; x++) for (let z = 0; z < W; z++) {
      const d = Math.sqrt((x - 16) * (x - 16) + (z - 16) * (z - 16));
      if (d > 15) continue;
      const top = Math.floor(8 + Math.sin(x / 4 + a) + Math.cos(z / 5 + b));
      for (let y = Math.floor(d / 2); y <= top; y++) put(x, y, z, y === top ? 1 : y > top - 3 ? 2 : ctx.rng() < 0.06 ? 6 : 3);
      if (d > 3 && d < 12 && ctx.rng() < 0.03) {
        for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) put(x + i, top + 4, z + k, 5);
        for (let y = 1; y <= 3; y++) put(x, top + y, z, 4);
      }
    }
    w.forEach((v, i) => { if (v) solid.push(i % W, Math.floor(i / (W * W)), Math.floor(i / W) % W); });
    const terrain = ctx.physics.createCollider(RAPIER.ColliderDesc.voxels(Int32Array.from(solid), { x: 1, y: 1, z: 1 })).handle;
    return { world: w.join(''), terrain, t: 0, bombs: [], players: {} };
  },
  join(state, id, ctx, info) {
    const body = ctx.physics.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(16.5, H, 16.5).lockRotations().setCanSleep(false));
    ctx.physics.createCollider(RAPIER.ColliderDesc.capsule(0.55, 0.3).setFriction(0), body);
    state.players[id] = { name: info.name, body: body.handle, x: 16.5, y: H, z: 16.5, mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, dig: false, put: false, bomb: false, sel: 4, wait: 0, bag: [0, 0, 0, 0, 20, 0, 0] };
  },
  leave(state, id, ctx) {
    ctx.physics.removeRigidBody(ctx.physics.getRigidBody(state.players[id].body));
    delete state.players[id];
  },
  onInput(state, id, i) {
    const p = state.players[id];
    p.mx = i.move[0] / 127; p.mz = i.move[1] / 127;
    p.yaw = i.yaw / 65535 * 6.283185307; p.pitch = i.pitch / 127 * 1.5;
    p.sel = Math.min(6, Math.max(1, i.sel));
    ({ jump: p.jump, dig: p.dig, put: p.put, bomb: p.bomb } = i.buttons);
  },
  step(state, ctx) {
    const world = ctx.physics, ids = Object.keys(state.players).sort();
    state.t = ctx.frame;
    for (const id of ids) {
      const p = state.players[id], body = world.getRigidBody(p.body), s = Math.sin(p.yaw), c = Math.cos(p.yaw);
      const ground = [-0.25, 0.25].some((i) => [-0.25, 0.25].some((k) => get(state.world, p.x + i, p.y - 0.1, p.z + k)));
      body.setLinvel({ x: (c * p.mx + s * p.mz) * 4.5, y: ground && p.jump ? 8 : body.linvel().y, z: (c * p.mz - s * p.mx) * 4.5 }, true);
    }
    world.step();
    for (const id of ids) {
      const p = state.players[id], body = world.getRigidBody(p.body);
      let at = body.translation();
      if (at.y < -12) { body.setTranslation({ x: 16.5, y: H + 1, z: 16.5 }, true); body.setLinvel({ x: 0, y: 0, z: 0 }, true); at = body.translation(); }
      p.x = at.x; p.y = at.y - 0.85; p.z = at.z;
      if (p.wait > 0) p.wait--;
      if (p.wait) continue;
      const [dx, dy, dz] = look(p);
      if (p.bomb) {
        const b = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x + dx, p.y + 1.5 + dy, p.z + dz).setLinvel(dx * 12, dy * 12 + 3, dz * 12).setCcdEnabled(true));
        world.createCollider(RAPIER.ColliderDesc.ball(0.3).setRestitution(0.6), b);
        state.bombs.push({ h: b.handle, fuse: 40, x: p.x, y: p.y + 1.5, z: p.z });
        p.wait = 20;
      }
      if (!(p.dig || p.put)) continue;
      let last: number[] | null = null;
      for (let t = 0; t < 5; t += 0.05) {
        const x = Math.floor(p.x + dx * t), y = Math.floor(p.y + 1.5 + dy * t), z = Math.floor(p.z + dz * t), v = get(state.world, x, y, z);
        if (!v) { last = [x, y, z]; continue; }
        if (p.dig) { set(state, world, x, y, z, 0); p.bag[v]++; p.wait = 5; }
        else if (last && p.bag[p.sel] > 0) {
          const [a, h, d] = last;
          const busy = ids.some((k) => { const o = state.players[k]; return Math.abs(o.x - a - 0.5) < 0.8 && Math.abs(o.z - d - 0.5) < 0.8 && o.y < h + 1 && o.y + 1.7 > h; });
          if (!busy && inside(a, h, d)) { set(state, world, a, h, d, p.sel); p.bag[p.sel]--; p.wait = 5; }
        }
        break;
      }
    }
    state.bombs = state.bombs.filter((bomb) => {
      const body = world.getRigidBody(bomb.h), at = body.translation();
      bomb.x = at.x; bomb.y = at.y; bomb.z = at.z;
      if (--bomb.fuse > 0) return true;
      for (let x = -2; x <= 2; x++) for (let y = -2; y <= 2; y++) for (let z = -2; z <= 2; z++) {
        const a = Math.floor(at.x) + x, b = Math.floor(at.y) + y, d = Math.floor(at.z) + z;
        if (x * x + y * y + z * z <= 6 && get(state.world, a, b, d)) set(state, world, a, b, d, 0);
      }
      world.removeRigidBody(body);
      return false;
    });
  },
  render: (state) => state,
});
