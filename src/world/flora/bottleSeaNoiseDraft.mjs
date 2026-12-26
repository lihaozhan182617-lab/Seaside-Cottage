// Bottle Sea source MIT (c) 2026 Prasenjit. rng/noise2/fbm2 only, exact source; no audio/camera.
export const clamp = (v,a=0,b=1)=>(v<a?a:v>b?b:v);
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let v = Math.imul(s ^ (s >>> 15), s | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- value noise ----------
const PERM = new Uint8Array(512);
const VAL = new Float32Array(256);
{
  const r = rng(1337);
  for (let i = 0; i < 256; i++) { PERM[i] = i; VAL[i] = r(); }
  for (let i = 255; i > 0; i--) { const j = (r() * (i + 1)) | 0; const t = PERM[i]; PERM[i] = PERM[j]; PERM[j] = t; }
  for (let i = 0; i < 256; i++) PERM[256 + i] = PERM[i];
}

/** 3D value noise in 0..1. `sharp` > 0 pushes it toward flat blocks with quick steps (jointed rock). */
export function noise3(x, y, z, sharp = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  if (sharp > 0) {
    const k = 1 / (1 - sharp);
    u = clamp((u - 0.5) * k + 0.5); v = clamp((v - 0.5) * k + 0.5); w = clamp((w - 0.5) * k + 0.5);
  }
  const X = xi & 255, Y = yi & 255, Z = zi & 255;
  const A = PERM[X] + Y, B = PERM[X + 1] + Y;
  const AA = PERM[A] + Z, AB = PERM[A + 1] + Z, BA = PERM[B] + Z, BB = PERM[B + 1] + Z;
  const a = VAL[PERM[AA]], b = VAL[PERM[BA]], c = VAL[PERM[AB]], d = VAL[PERM[BB]];
  const e = VAL[PERM[AA + 1]], f = VAL[PERM[BA + 1]], g = VAL[PERM[AB + 1]], h = VAL[PERM[BB + 1]];
  const x1 = a + (b - a) * u, x2 = c + (d - c) * u, x3 = e + (f - e) * u, x4 = g + (h - g) * u;
  const y1 = x1 + (x2 - x1) * v, y2 = x3 + (x4 - x3) * v;
  return y1 + (y2 - y1) * w;
}

export function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let u = x - xi, v = y - yi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const X = xi & 255, Y = yi & 255;
  const a = VAL[PERM[PERM[X] + Y]], b = VAL[PERM[PERM[X + 1] + Y]];
  const c = VAL[PERM[PERM[X] + Y + 1]], d = VAL[PERM[PERM[X + 1] + Y + 1]];
  const x1 = a + (b - a) * u, x2 = c + (d - c) * u;
  return x1 + (x2 - x1) * v;
}

export function fbm2(x, y, oct = 4) {
  let s = 0, a = 0.5;
  for (let i = 0; i < oct; i++) { s += a * noise2(x, y); x = x * 2.03 + 17.1; y = y * 2.03 + 9.2; a *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}



