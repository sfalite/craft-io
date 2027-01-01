export const SEA = 11, WATER = 7, CLOUD = 20;
export const ITEMS = ['', 'Grass', 'Dirt', 'Stone', 'Log', 'Leaves', 'Sand', 'Water', 'Snow', 'Coal', 'Iron', 'Planks', 'Workbench', 'Stick', 'Wood Pickaxe', 'Iron Pickaxe', 'Sword', 'Raw Meat', 'Bomb', 'Roast'];
export const PLACEABLE = [1, 2, 3, 4, 5, 6, 8, 11, 12];
// [result, amount, ingredient, amount, ...]; from index 3 on you need a Workbench
export const RECIPES = [[11, 4, 4, 1], [13, 4, 11, 2], [12, 1, 11, 4], [14, 1, 11, 3, 13, 2], [15, 1, 10, 3, 13, 2], [16, 1, 3, 2, 13, 1], [19, 1, 17, 1, 9, 1], [18, 2, 9, 2, 6, 1]];
export const solid = (b: number) => b > 0 && b !== WATER;
export const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
export const noise = (seed: number, x: number, z: number) => {
  const i = Math.floor(x), k = Math.floor(z), u = x - i, v = z - k, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v);
  const a = hash(i, seed, k), b = hash(i + 1, seed, k), c = hash(i, seed, k + 1), d = hash(i + 1, seed, k + 1);
  return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t;
};
export const height = (seed: number, x: number, z: number) => {
  const m = noise(seed, x / 48, z / 48);
  return Math.min(23, Math.floor(5 + m * m * 18 + noise(seed + 1, x / 14, z / 14) * 7));
};
export function gen(seed: number, x: number, y: number, z: number, h = height(seed, x, z)): number {
  if (y <= h) {
    if (y === h) return h >= 19 ? 8 : h <= SEA + 1 ? 6 : 1;
    if (y > h - 3) return h <= SEA + 1 ? 6 : 2;
    const r = hash(x >> 1, y >> 1, z >> 1);
    return r < 0.07 ? 9 : r < 0.11 ? 10 : 3;
  }
  if (y <= SEA) return WATER;
  if (y > h + 8) return 0;
  for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) {
    if (hash(x + a, seed + 2, z + c) > 0.015) continue;
    const t = height(seed, x + a, z + c);
    if (t <= SEA + 1 || t >= 19) continue;
    if (!a && !c && y <= t + 4) return 4;
    if (y >= t + 4 && y <= t + 5) return 5;
  }
  return 0;
}
