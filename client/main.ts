import * as THREE from 'three';
import { playInWorker, controls } from '@moddio/client/browser';
import { W, H, at, type State } from '../sim';

const canvas = document.querySelector('canvas')!, hud = document.getElementById('hud')!;
const NAMES = ['', 'Musgo', 'Argila', 'Ardósia', 'Âmbar', 'Copa', 'Cristal'];
const COLORS = [0, 0x3fae8c, 0xb8664a, 0x5b5f77, 0xe0a03c, 0xd9719f, 0x6ff3ff];
const keys = controls(canvas, { buttons: [{ key: ' ', label: 'Pular' }, { key: 'f', label: 'Minerar' }, { key: 'g', label: 'Colocar' }, { key: 'q', label: 'Bloco' }] });
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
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
const others = new Map<string, THREE.Mesh>();
const resize = () => { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); };
addEventListener('resize', resize); resize();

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

const game = await playInWorker({
  input: () => {
    if (keys.pressed('q')) sel = (sel % 6) + 1;
    for (let i = 1; i <= 6; i++) if (keys.pressed(String(i))) sel = i;
    const m = keys.move(), locked = document.pointerLockElement === canvas;
    const turn = ((yaw % 6.283185307) + 6.283185307) % 6.283185307;
    return {
      move: [m[0] * 127, m[1] * 127], yaw: (turn / 6.283185307) * 65535, pitch: (pitch / 1.5) * 127, sel,
      buttons: { jump: !!keys.keys.has?.(' '), dig: !!keys.keys.has?.('f') || (locked && keys.mouse.buttons[0]), put: !!keys.keys.has?.('g') || (locked && keys.mouse.buttons[2]) },
    };
  },
});

let seen = new Uint8Array(0);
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

game.onFrame(({ state }) => {
  const s = state as unknown as State, me = s.players[game.player];
  if (s.world.length !== seen.length || seen.some((v, i) => v !== s.world[i])) { seen = Uint8Array.from(s.world); rebuild(seen); }
  for (const [id, mesh] of others) if (!s.players[id]) { scene.remove(mesh); others.delete(id); }
  for (const [id, p] of Object.entries(s.players)) {
    if (id === game.player) continue;
    let mesh = others.get(id);
    if (!mesh) { mesh = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.7, 0.6), new THREE.MeshLambertMaterial({ color: 0xffd166 })); others.set(id, mesh); scene.add(mesh); }
    mesh.position.set(p.x, p.y + 0.85, p.z);
  }
  if (me) {
    camera.position.set(me.x, me.y + 1.5, me.z);
    hud.textContent = `${NAMES[sel]} × ${me.bag[sel]}`;
  }
  camera.rotation.set(pitch, yaw, 0);
  renderer.render(scene, camera);
});
