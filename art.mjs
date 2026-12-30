// Offline bake: node bloodrush/art.mjs (Node 22.2+). All distances are in texels.
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

const size = 1024;
const mask = size - 1;
const field = () => new Float32Array(size * size);
const index = (x, y) => (y & mask) * size + (x & mask);
const mix = (a, b, t) => a + (b - a) * t;
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

function randomStream(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  };
}

// A gradient lattice with its last row and column wrapped onto the first.
// Integer periods let us shear and displace the domain without a tile seam.
function noise(random, cols, rows = cols) {
  const stride = 2 * (cols + 1);
  const g = new Float32Array(stride * (rows + 1));
  for (let y = 0; y < rows; y++) {
    const start = y * stride;
    for (let i = start; i < start + 2 * cols; i += 2) {
      const angle = random() * 2 * Math.PI;
      g[i] = Math.cos(angle);
      g[i + 1] = Math.sin(angle);
    }
    g.copyWithin(start + 2 * cols, start, start + 2);
  }
  g.copyWithin(rows * stride, 0, stride);
  const ox = random() * size;
  const oy = random() * size;
  return (x, y) => {
    const u = (x + ox) / size;
    const v = (y + oy) / size;
    const px = (u - Math.floor(u)) * cols;
    const py = (v - Math.floor(v)) * rows;
    const i = Math.floor(px);
    const j = Math.floor(py);
    const s = px - i;
    const t = py - j;
    const a = j * stride + i * 2;
    const b = a + stride;
    return 2 * mix(
      mix(g[a] * s + g[a + 1] * t, g[a + 2] * (s - 1) + g[a + 3] * t, fade(s)),
      mix(g[b] * s + g[b + 1] * (t - 1), g[b + 2] * (s - 1) + g[b + 3] * (t - 1), fade(s)),
      fade(t),
    );
  };
}

// Stamp a smooth, compact radial profile. Only the addresses wrap; distances
// are evaluated in the continuous plane, even for a branch crossing a corner.
function stamp(cx, cy, r, paint) {
  const inv = 1 / (r * r);
  for (let y = Math.ceil(cy - r); y <= cy + r; y++) {
    const dy = y - cy;
    for (let x = Math.ceil(cx - r); x <= cx + r; x++) {
      const dx = x - cx;
      const d = (dx * dx + dy * dy) * inv;
      if (d < 1) paint(index(x, y), d);
    }
  }
}

function vasculature(random, height, pigment) {
  const drift = noise(random, 11);
  const twist = noise(random, 36);
  function branch(x, y, angle, radius, length) {
    let fork = length * (0.09 + 0.2 * random());
    let turn = 0;
    let radiusHere = radius;
    const paint = (i, d) => {
      const core = (1 - d) ** 3;
      height[i] = Math.max(height[i], radiusHere * core * 0.48);
      pigment[i] = Math.max(pigment[i], Math.min(1, radiusHere / 5) * (1 - d) ** 2);
    };
    for (let s = 0; s < length; s++) {
      const t = s / length;
      radiusHere = radius * (1 - t * t) * (1 + 0.09 * twist(x, y));
      if (radiusHere < 0.7) break;
      stamp(x + 12 * drift(x, y) + 2 * twist(x, y), y + 9 * drift(y, x), radiusHere, paint);
      if (s >= fork && radiusHere > 3.4) {
        const delta = (random() < 0.5 ? -1 : 1) * (0.36 + random() * 0.7);
        branch(x, y, angle + delta, radiusHere * (0.38 + 0.23 * random()), length * (0.27 + 0.32 * random()));
        angle -= delta * 0.16;
        fork += length * (0.12 + random() * 0.21);
      }
      turn = 0.94 * turn + (random() - 0.5) * 0.008;
      angle += turn;
      x += Math.cos(angle);
      y += Math.sin(angle);
    }
  }
  for (let n = 0; n < 6; n++) {
    const x = random() * size;
    const y = random() * size;
    const a = random() * Math.PI;
    const r = 8 + random() * 8;
    branch(x, y, a, r, 300 + random() * 280);
    branch(x, y, a + Math.PI, r, 300 + random() * 280);
  }
}

function vessel(height, albedo, roughness) {
  const random = randomStream(0x2ea893c5);
  const veins = field();
  vasculature(random, height, veins);
  const flow = noise(random, 4, 3);
  const drift = noise(random, 12, 8);
  const stress = noise(random, 33, 23);
  const tissue = noise(random, 6, 5);
  const lobes = noise(random, 14, 6);
  const folds = noise(random, 23, 7);
  const cords = noise(random, 51, 12);
  const strands = noise(random, 104, 25);
  const grain = noise(random, 89);
  const cells = noise(random, 192, 124);
  const pores = noise(random, 378);
  const ridged = v => Math.sqrt(v * v + 0.018) - 0.4;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = index(x, y);
      const u = x + 54 * flow(x, y) + 14 * drift(x, y);
      const v = y + 26 * flow(y, x) + 9 * drift(y, x);
      const base = tissue(u, v);
      const lobe = lobes(u, v);
      const tension = stress(u, v);
      const s = u + 5 * tension + 0.92 * grain(x, y);
      const seam = ridged(folds(s, v));
      const cord = ridged(cords(s + 6 * lobe, v));
      const fiber = strands(s + 4 * seam, v);
      const mottling = grain(u, v);
      const skin = cells(x + 4 * tension, y);
      const dust = pores(x, y);
      const vein = veins[i];
      const weave = (1 - 0.48 * vein) * (1 + 0.38 * base);
      height[i] += 9 * base + 6 * lobe + 3.9 * seam + 1.1 * tension
        + weave * (1.36 * cord + 0.46 * fiber + 0.35 * mottling) + 0.21 * skin + 0.093 * dust;
      albedo[i] = 0.848 + 0.105 * base + 0.081 * lobe + 0.085 * seam + 0.04 * cord
        + 0.059 * tension + 0.052 * mottling + 0.036 * skin - 0.32 * vein;
      roughness[i] = 0.345 - 0.054 * lobe - 0.04 * seam + 0.065 * tension
        + 0.053 * mottling + 0.046 * skin + 0.033 * dust - 0.047 * vein;
    }
  }
}

function cell(height, albedo, roughness) {
  const random = randomStream(0xaf73541a);
  // Scattered membrane depressions with a shallow raised lip, not a second
  // biconcave shape (the mesh already supplies that large-scale curvature).
  for (let n = 0; n < 4100; n++) {
    const r = 3.5 + 15 * random() ** 4;
    const depth = 0.047 + random() * 0.08;
    stamp(random() * size, random() * size, r, (i, d) => {
      height[i] += r * depth * (4.8 * d - 1) * (1 - d) ** 3;
    });
  }
  const density = noise(random, 6);
  const bulges = noise(random, 15);
  const membrane = noise(random, 39);
  const granules = noise(random, 82);
  const lipid = noise(random, 177);
  const grain = noise(random, 362);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = index(x, y);
      const body = density(x, y);
      const p = bulges(x, y);
      const q = membrane(x + 5 * p, y + 6 * body);
      const g = granules(x + 2 * q, y + 3 * p);
      const skin = lipid(x + g, y + q);
      const speck = grain(x, y);
      albedo[i] = 0.815 + 0.075 * body + 0.04 * p + 0.05 * q + 0.045 * g
        + 0.046 * skin + 0.05 * speck + 0.14 * height[i];
      roughness[i] = 0.385 - 0.058 * body + 0.035 * p + 0.035 * q
        + 0.04 * g + 0.052 * skin + 0.058 * speck;
      height[i] += 1.05 * p + 0.57 * q + (0.27 * g + 0.144 * skin + 0.086 * speck) * (1 + 0.29 * body);
    }
  }
}

function bake(material) {
  const h = field();
  const albedo = field();
  const roughness = field();
  material(h, albedo, roughness);
  const rgba = Buffer.allocUnsafe(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = index(x, y);
      const dx = (h[index(x - 1, y)] - h[index(x + 1, y)]) * 0.5;
      const dy = (h[index(x, y - 1)] - h[index(x, y + 1)]) * 0.5;
      const scale = 127.5 / Math.sqrt(1 + dx * dx + dy * dy);
      // Positive curvature at three footprints darkens the concave creases.
      let occlusion = 0;
      for (let r = 2; r <= 32; r *= 4) {
        const around = h[index(x - r, y)] + h[index(x + r, y)] + h[index(x, y - r)] + h[index(x, y + r)];
        occlusion += Math.max(0, around * 0.25 - h[i]) / r;
      }
      rgba[4 * i] = Math.round(127.5 + dx * scale);
      rgba[4 * i + 1] = Math.round(127.5 + dy * scale);
      rgba[4 * i + 2] = Math.round(255 * clamp(roughness[i] + 0.08 * occlusion, 0.22, 0.55));
      rgba[4 * i + 3] = Math.round(255 * clamp(albedo[i] - 0.38 * occlusion, 0.3, 1));
    }
  }
  return rgba;
}

// Raw RGBA8 with no transfer function, colour profile or premultiplication.
function chunk(tag, data) {
  const bytes = Buffer.allocUnsafe(12 + data.length);
  bytes.writeUInt32BE(data.length);
  bytes.write(tag, 4);
  data.copy(bytes, 8);
  bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), 8 + data.length);
  return bytes;
}

function save(name, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = 4 * size;
  const rows = Buffer.allocUnsafe(size * (stride + 1));
  let dest = 0;
  for (let row = 0; row < rgba.length; row += stride) {
    rows[dest++] = 3; // PNG Average filter
    for (let i = row; i < row + stride; i++) {
      const left = i >= row + 4 ? rgba[i - 4] : 0;
      const above = row ? rgba[i - stride] : 0;
      rows[dest++] = rgba[i] - ((left + above) >> 1);
    }
  }
  writeFileSync(new URL(name, import.meta.url), Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]));
}

save('vessel.png', bake(vessel));
save('cell.png', bake(cell));
