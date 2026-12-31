import * as THREE from 'three';
import { playInWorker, controls } from '@moddio/client/browser';
import { W, H, type State } from '../sim';
import { initGpu, createRenderer, resizeToDisplay } from './voxolith/index';
const at = (x: number, y: number, z: number) => x + z * W + y * W * W;

const canvas = document.getElementById('input') as HTMLCanvasElement;
let view = document.getElementById('view') as HTMLCanvasElement;
const hud = document.getElementById('hud')!;
const NAMES = ['', 'Musgo', 'Argila', 'Ardósia', 'Âmbar', 'Copa', 'Cristal'];
const COLORS = [0, 0x3fae8c, 0xb8664a, 0x5b5f77, 0xe0a03c, 0xd9719f, 0x6ff3ff, 0xffd166, 0xff3355];
const keys = controls(canvas, { buttons: [{ key: ' ', label: 'Pular' }, { key: 'f', label: 'Minerar' }, { key: 'g', label: 'Colocar' }, { key: 't', label: 'Bomba' }] });
type Light = { day: number; sky: number[] };
type Gfx = (grid: Uint8Array, changed: number[] | null, eye: number[], light: Light) => void;

async function voxolith(): Promise<Gfx> {
  const gpu = await initGpu(view);
  const palette = new Float32Array(256 * 4);
  const c = new THREE.Color();
  COLORS.forEach((hex, i) => i && palette.set([...c.setHex(hex).toArray(), 1], i * 4));
  const r = await createRenderer(gpu, { size: { x: W, y: H, z: W }, data: new Uint8Array(W * H * W), palette });
  return (grid, box, eye, { day, sky }) => {
    if (box) r.edit({ x0: box[0], y0: box[1], z0: box[2], x1: box[3], y1: box[4], z1: box[5] }, (cells, ox, oy, oz) => {
      let dirty = false;
      for (let i = 0; i < 512; i++) {
        const x = ox + (i & 7), y = oy + ((i >> 3) & 7), z = oz + (i >> 6);
        if (x < W && y < H && z < W && cells[i] !== grid[at(x, y, z)]) { cells[i] = grid[at(x, y, z)]; dirty = true; }
      }
      return dirty;
    });
    resizeToDisplay(gpu);
    const cp = Math.cos(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch);
    r.render({
      camPos: eye as [number, number, number], camFwd: [-sy * cp, sp, -cy * cp], camRight: [cy, 0, -sy], camUp: [sy * sp, cp, cy * sp],
      tanHalfFov: 0.767, lightDir: [0.45, 0.8, 0.4], lightColor: [1.2 * day, 1.05 * day, 0.9 * day],
      ambientSky: [sky[0] + 0.15, sky[1] + 0.15, sky[2] + 0.2], ambientGround: [0.18, 0.14, 0.22], background: undefined,
    });
  };
}

function three(): Gfx {
const renderer = new THREE.WebGLRenderer({ canvas: view, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2b2350);
scene.fog = new THREE.Fog(0x2b2350, 20, 45);
const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
camera.rotation.order = 'YXZ';
const sun = new THREE.DirectionalLight(0xffe0c0, 1.6);
sun.position.set(1, 2, 0.5);
scene.add(sun, new THREE.HemisphereLight(0xbfd4ff, 0x40305a, 1.8));
const cube = new THREE.BoxGeometry(1, 1, 1);
const blocks = new THREE.InstancedMesh(cube, new THREE.MeshLambertMaterial(), W * W * H);
blocks.frustumCulled = false;
scene.add(blocks);
const dummy = new THREE.Object3D(), color = new THREE.Color();
function rebuild(world: Uint8Array) {
  const solid = (x: number, y: number, z: number) => x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < W && world[at(x, y, z)] > 0;
  let n = 0;
  for (let y = 0; y < H; y++) for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
    const b = world[at(x, y, z)];
    if (!b || (solid(x + 1, y, z) && solid(x - 1, y, z) && solid(x, y + 1, z) && solid(x, y - 1, z) && solid(x, y, z + 1) && solid(x, y, z - 1))) continue;
    dummy.position.set(x + 0.5, y + 0.5, z + 0.5); dummy.updateMatrix();
    blocks.setMatrixAt(n, dummy.matrix);
    blocks.setColorAt(n++, color.setHex(COLORS[b]).multiplyScalar(0.88 + ((x * 7 + y * 13 + z * 5) % 5) * 0.05));
  }
  blocks.count = n;
  blocks.instanceMatrix.needsUpdate = true;
  if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;
}

return (grid, changed, eye, { day, sky }) => {
    if (changed) rebuild(grid);
    (scene.background as THREE.Color).setRGB(sky[0], sky[1], sky[2]); scene.fog!.color.copy(scene.background as THREE.Color);
    sun.intensity = 1.6 * day;
    if (view.width !== Math.floor(innerWidth * renderer.getPixelRatio())) { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
    camera.position.set(eye[0], eye[1], eye[2]); camera.rotation.set(pitch, yaw, 0);
    renderer.render(scene, camera);
  };
}

let yaw = 0, pitch = -0.3, sel = 4;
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

let gfx: Gfx, engine = 'Voxolith';
try { if (!(await (navigator as any).gpu?.requestAdapter())) throw new Error('sem WebGPU'); gfx = await voxolith(); }
catch (e) { console.warn(String(e)); engine = 'three.js'; view.replaceWith((view = view.cloneNode() as HTMLCanvasElement)); gfx = three(); }

const game = await playInWorker({
  input: () => {
    if (keys.pressed('q')) sel = (sel % 6) + 1;
    for (let i = 1; i <= 6; i++) if (keys.pressed(String(i))) sel = i;
    const m = keys.move(), locked = document.pointerLockElement === canvas;
    const turn = ((yaw % 6.283185307) + 6.283185307) % 6.283185307;
    return {
      move: [m[0] * 127, m[1] * 127], yaw: (turn / 6.283185307) * 65535, pitch: (pitch / 1.5) * 127, sel,
      buttons: { jump: !!keys.keys.has?.(' '), dig: !!keys.keys.has?.('f') || (locked && keys.mouse.buttons[0]), put: !!keys.keys.has?.('g') || (locked && keys.mouse.buttons[2]), bomb: keys.keys.has('t') },
    };
  },
});

const grid = new Uint8Array(W * H * W);
let hudText = '';
hud.addEventListener('pointerdown', (e) => { const i = (e.target as HTMLElement).dataset.i; if (i) sel = +i;
  if ((e.target as HTMLElement).dataset.alt) { view.replaceWith((view = view.cloneNode() as HTMLCanvasElement)); view.width = 1; gfx = three(); engine = 'three.js'; grid.fill(0); hudText = ''; }
});
game.onFrame(({ state }) => {
  const s = state as unknown as State | null, me = s?.players[game.player];
  if (!s || !me) return;
  const next = new Uint8Array(W * H * W);
  for (let i = 0; i < next.length; i++) next[i] = s.world.charCodeAt(i) - 48;
  const stamp = (x: number, y: number, z: number, v: number) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); if (x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < W) next[at(x, y, z)] = v; };
  for (const [id, p] of Object.entries(s.players)) if (id !== game.player) { stamp(p.x, p.y + 0.2, p.z, 7); stamp(p.x, p.y + 1.2, p.z, 7); }
  for (const b of s.bombs) stamp(b.x, b.y, b.z, 8);
  let box: number[] | null = null;
  for (let i = 0; i < next.length; i++) if (next[i] !== grid[i]) {
    const q = [i % W, Math.floor(i / (W * W)), Math.floor(i / W) % W];
    box = box ? [...q.map((v, k) => Math.min(v, box![k])), ...q.map((v, k) => Math.max(v, box![k + 3]))] : [...q, ...q];
    grid[i] = next[i];
  }
  const day = 0.25 + 0.75 * Math.max(0, Math.min(1, Math.cos(s.t / 2400 * 6.283) + 0.6));
  gfx(grid, box, [me.x, me.y + 1.5, me.z], { day, sky: [0.25 * day, 0.45 * day, 0.75 * day] });
  const html = NAMES.slice(1).map((n, k) => `<button data-i="${k + 1}" title="${n}" style="width:42px;height:42px;margin:2px;color:#fff;text-shadow:0 0 3px #000;background:#${COLORS[k + 1].toString(16).padStart(6, '0')};border:3px solid ${sel === k + 1 ? '#fff' : '#0006'}">${me.bag[k + 1]}</button>`).join('') + `<div>${NAMES[sel]} · ${engine} · T = bomba</div>` + (engine === 'Voxolith' ? '<button data-alt="1">Tela em branco? Usar three.js</button>' : '');
  if (html !== hudText) hud.innerHTML = hudText = html;
});
