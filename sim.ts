import { defineSim } from '@moddio/sim';

export const W = 32, H = 16;
export const at = (x: number, y: number, z: number) => x + z * W + y * W * W;
export interface Player { name: string; x: number; y: number; z: number; vy: number; mx: number; mz: number; yaw: number; pitch: number; jump: boolean; dig: boolean; put: boolean; sel: number; wait: number; bag: number[] }
export interface State { world: Uint8Array; players: Record<string, Player> }

const get = (w: Uint8Array, x: number, y: number, z: number) => {
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  return x < 0 || z < 0 || x >= W || z >= W || y < 0 || y >= H ? 0 : w[at(x, y, z)];
};
const hits = (w: Uint8Array, x: number, y: number, z: number) => {
  for (const dx of [-0.3, 0.3]) for (const dz of [-0.3, 0.3]) for (const dy of [0, 0.9, 1.7])
    if (get(w, x + dx, y + dy, z + dz)) return true;
  return false;
};
const spawn = (p: Player) => { p.x = 16.5; p.y = H; p.z = 16.5; p.vy = 0; };

export default defineSim({
  name: 'craft', version: '2', tickRate: 20, maxPlayers: 8, predict: 'world',
  input: { move: ['i8', 'i8'], yaw: 'u16', pitch: 'i8', sel: 'u8', buttons: { flags: ['jump', 'dig', 'put'] } },
  init(ctx): State {
    const world = new Uint8Array(W * W * H), a = ctx.rng() * 6, b = ctx.rng() * 6;
    for (let x = 0; x < W; x++) for (let z = 0; z < W; z++) {
      // ilha flutuante: topo ondulado, fundo afunilado
      const d = Math.sqrt((x - 16) * (x - 16) + (z - 16) * (z - 16));
      if (d > 15) continue;
      const top = Math.floor(8 + Math.sin(x / 4 + a) + Math.cos(z / 5 + b));
      for (let y = Math.max(0, Math.floor(d / 2)); y <= top; y++)
        world[at(x, y, z)] = y === top ? 1 : y > top - 3 ? 2 : ctx.rng() < 0.06 ? 6 : 3;
      if (d > 3 && d < 12 && ctx.rng() < 0.03) {
        for (let y = 1; y <= 3; y++) world[at(x, top + y, z)] = 4;
        for (let i = -1; i <= 1; i++) for (let k = -1; k <= 1; k++) world[at(x + i, top + 4, z + k)] = 5;
      }
    }
    return { world, players: {} };
  },
  join(state, id, _ctx, info) {
    const p: Player = { name: info.name, x: 0, y: 0, z: 0, vy: 0, mx: 0, mz: 0, yaw: 0, pitch: 0, jump: false, dig: false, put: false, sel: 4, wait: 0, bag: [0, 0, 0, 0, 20, 0, 0] };
    spawn(p); state.players[id] = p;
  },
  leave(state, id) { delete state.players[id]; },
  onInput(state, id, i) {
    const p = state.players[id];
    p.mx = i.move[0] / 127; p.mz = i.move[1] / 127;
    p.yaw = i.yaw / 65535 * 6.283185307; p.pitch = i.pitch / 127 * 1.5;
    p.sel = Math.min(6, Math.max(1, i.sel));
    p.jump = i.buttons.jump; p.dig = i.buttons.dig; p.put = i.buttons.put;
  },
  step(state) {
    const w = state.world;
    for (const id of Object.keys(state.players).sort()) {
      const p = state.players[id], s = Math.sin(p.yaw), c = Math.cos(p.yaw);
      const vx = (c * p.mx + s * p.mz) * 0.2, vz = (c * p.mz - s * p.mx) * 0.2;
      if (!hits(w, p.x + vx, p.y, p.z)) p.x += vx;
      if (!hits(w, p.x, p.y, p.z + vz)) p.z += vz;
      p.vy = Math.max(-0.6, p.vy - 0.04);
      if (!hits(w, p.x, p.y + p.vy, p.z)) p.y += p.vy;
      else { const ground = p.vy < 0; if (ground) p.y = Math.floor(p.y + p.vy) + 1; p.vy = ground && p.jump ? 0.36 : 0; }
      if (p.y < -12) spawn(p);
      if (p.wait > 0) p.wait--;
      if (p.wait || !(p.dig || p.put)) continue;
      const dx = -s * Math.cos(p.pitch), dy = Math.sin(p.pitch), dz = -c * Math.cos(p.pitch);
      let last: number[] | null = null;
      for (let t = 0; t < 5; t += 0.05) {
        const x = Math.floor(p.x + dx * t), y = Math.floor(p.y + 1.5 + dy * t), z = Math.floor(p.z + dz * t);
        const b = get(w, x, y, z);
        if (!b) { last = [x, y, z]; continue; }
        if (p.dig) { w[at(x, y, z)] = 0; p.bag[b]++; p.wait = 5; }
        else if (last && p.bag[p.sel] > 0) {
          const [a, h, d] = last;
          const busy = Object.keys(state.players).some((k) => { const o = state.players[k]; return Math.abs(o.x - a - 0.5) < 0.8 && Math.abs(o.z - d - 0.5) < 0.8 && o.y < h + 1 && o.y + 1.7 > h; });
          if (!busy && a >= 0 && d >= 0 && h >= 0 && a < W && d < W && h < H) { w[at(a, h, d)] = p.sel; p.bag[p.sel]--; p.wait = 5; }
        }
        break;
      }
    }
  },
});
