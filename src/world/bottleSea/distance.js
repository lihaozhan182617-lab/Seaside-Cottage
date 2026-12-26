// 1D squared distance transform (Felzenszwalb)
function edt1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
}

export function distanceTo(mask, nx, nz, target) {
  const out = new Float32Array(nx * nz);
  for (let i = 0; i < nx * nz; i++) out[i] = mask[i] === target ? 0 : 1e12;
  const size = Math.max(nx, nz);
  const f = new Float64Array(size), d = new Float64Array(size), v = new Int32Array(size), z = new Float64Array(size + 1);
  for (let x = 0; x < nx; x++) {
    for (let y = 0; y < nz; y++) f[y] = out[y * nx + x];
    edt1d(f, nz, d, v, z);
    for (let y = 0; y < nz; y++) out[y * nx + x] = d[y];
  }
  for (let y = 0; y < nz; y++) {
    for (let x = 0; x < nx; x++) f[x] = out[y * nx + x];
    edt1d(f, nx, d, v, z);
    for (let x = 0; x < nx; x++) out[y * nx + x] = Math.sqrt(d[x]);
  }
  return out;
}

