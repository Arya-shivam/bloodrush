import { arenas, tiles, cols, rows, size, sites, match } from './arena.js';
import { program } from './gl.js';

const { sin, cos, PI, sqrt, min, max, floor, ceil } = Math;
const tau = 2 * PI;
const clamp = a => max(0, min(1, a));
const width = cols * size, length = rows * size;

// Walk the solid/open boundary with the chamber on the left. Only turns
// survive: the muscle folds and vessels run continuously across tile edges.
function contours() {
  const edges = new Map();
  for (let z = 1; z < rows - 1; z++) {
    for (let x = 1; x < cols - 1; x++) {
      if (tiles[z][x] === '#') continue;
      const a = z * cols + x, b = a + cols;
      if (tiles[z - 1][x] === '#') edges.set(a, a + 1);
      if (tiles[z][x + 1] === '#') edges.set(a + 1, b + 1);
      if (tiles[z + 1][x] === '#') edges.set(b + 1, b);
      if (tiles[z][x - 1] === '#') edges.set(b, a);
    }
  }
  const loops = [];
  while (edges.size) {
    const first = edges.keys().next().value;
    const loop = [];
    let p = first;
    do {
      const q = edges.get(p);
      edges.delete(p);
      const x = p % cols, z = floor(p / cols);
      loop.push({ x: x * size, z: z * size, dx: q % cols - x, dz: floor(q / cols) - z });
      p = q;
    } while (p !== first);
    loops.push(roundContour(loop.filter((p, i) => {
      const prev = loop[(i + loop.length - 1) % loop.length];
      return p.dx !== prev.dx || p.dz !== prev.dz;
    })));
  }
  return loops;
}

// Convex turns grow in radius as the wall flares. In recesses the centre
// moves instead, so an expanding arch won't fold back through itself.
function roundContour(turns) {
  const points = [];
  const n = turns.length;
  for (let i = 0; i < n; i++) {
    const a = turns[(i + n - 1) % n], b = turns[i];
    b.turn = a.dx * b.dz - a.dz * b.dx;
    b.radius = b.turn > 0 ? .69 : 1.08 + .14 * sin(b.x + b.z * .81);
  }
  for (let i = 0; i < n; i++) {
    const a = turns[(i + n - 1) % n], b = turns[i], c = turns[(i + 1) % n];
    const { x, z, turn, radius } = b;
    const cx = -a.dz - b.dz, cz = a.dx + b.dx;
    const count = ceil(radius * PI / .46);
    for (let j = 0; j < count; j++) {
      const t = j * PI / (2 * count);
      const nx = -a.dz * cos(t) - b.dz * sin(t), nz = a.dx * cos(t) + b.dx * sin(t);
      points.push({ x: x + turn * radius * (cx - nx), z: z + turn * radius * (cz - nz),
        dx: turn > 0 ? cx * .67 : nx, dz: turn > 0 ? cz * .67 : nz, cavity: turn > 0 ? 1 : 0 });
    }
    const span = Math.abs(c.x - x) + Math.abs(c.z - z) - radius - c.radius;
    const steps = ceil(span / .26);
    for (let j = 0; j < steps; j++) {
      const d = span * j / steps;
      const u = turn > 0 ? clamp(1 - d / 1.3) : 0;
      const v = c.turn > 0 ? clamp(1 - (span - d) / 1.3) : 0;
      const k = 1 - .33 * (u + v);
      points.push({ x: x + b.dx * (radius + d), z: z + b.dz * (radius + d),
        dx: -b.dz * k - .67 * (u * a.dz + v * c.dz),
        dz: b.dx * k + .67 * (u * a.dx + v * c.dx), cavity: u + v });
    }
  }
  return points;
}

// Local pools of light inside the tissue. Negative power denotes the cool
// spectrum. Bake the energy and first directional moment of each spectrum
// separately, preserving view-dependent glints without a light loop per pixel.
const lights = [
  [9, 4, 8, 14, 6], [23, 3, 10, 12, -5], [34, 5, 9, 13, 8], [45, 3, 11, 11, -5],
  [55, 4, 8, 13, 7], [68, 3, 10, 11, -4], [10, 3, 19, 12, -4], [23, 5, 21, 15, 9],
  [38, 4, 18, 12, 9], [52, 3, 21, 13, -5], [66, 5, 20, 14, 9], [8, 4, 30, 13, 8],
  [25, 3, 32, 12, 6], [35, 5, 27, 12, -6], [38, 3.6, 34, 11, 7], [52, 5, 31, 12, -5],
  [68, 4, 30, 12, -5], [14, 3.6, 42, 15, 9], [28, 5, 41, 12, 7], [40, 3, 41, 12, -5],
  [48, 4, 42, 12, 5], [62, 3.6, 42, 15, -9], [8, 4, 51, 11, -4], [24, 3, 52, 12, -5],
  [37, 5, 51, 14, 9], [51, 5, 51, 15, -6], [68, 4, 52, 13, 7], [14, 4, 60, 14, 8],
  [31, 4, 61, 11, -4], [42, 4, 59, 13, 8], [57, 3, 60, 12, -5], [69, 4, 61, 12, 6],
];

// Add each spectrum's directional moment and energy at one point:
// warm xyz + power, then cool xyz + power.
function gather(x, y, z, out, k) {
  for (let j = 0; j < lights.length; j++) {
    const light = lights[j], dx = light[0] - x, dz = light[2] - z, dy = light[1] - y;
    const r2 = light[3] * light[3], d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= r2) continue;
    const f = 1 - d2 / r2;
    const power = Math.abs(light[4]) * f * f / (1 + .13 * d2), inv = power / sqrt(.01 + d2);
    const i = k + (light[4] > 0 ? 0 : 4);
    out[i] += dx * inv; out[i + 1] += dy * inv; out[i + 2] += dz * inv; out[i + 3] += power;
  }
}
// The same light at actor height, with unit directions towards each source.
export function roomLight(x, z, out) {
  out.fill(0);
  gather(x, 1.5, z, out, 0);
  for (let i = 0; i < 8; i += 4) {
    const d = sqrt(out[i] * out[i] + out[i + 1] * out[i + 1] + out[i + 2] * out[i + 2]);
    if (d > 1e-5) {
      out[i] /= d; out[i + 1] /= d; out[i + 2] /= d;
    } else out[i + 1] = 1;
  }
}

const roof = (x, z) => 7.1 + .61 * sin(x * .38 + .23 * z) + .48 * cos(.43 * z - .16 * x)
  + .22 * sin(x * 1.15 + .44 * z + sin(z * .89)) + .13 * cos(1.77 * z - x * .42);
const stride = 21; // position, normal, tangent, UV, occlusion, tissue, warm, cool
const chunkSize = 10, chunkCols = ceil(width / chunkSize);
const courses = 30, veinSteps = 32, forkSteps = 15, sides = 8;
const spacing = .5, planeCols = width / spacing + 1, planeRows = length / spacing + 1;
const veinCount = wall => ceil(wall.length / 24);

function chamber(gl) {
  const organ = arenas.findIndex(arena => arena.tiles === tiles);
  const walls = contours();
  // Thick trabeculae run in oblique bundles across the vault, well above
  // the walkable and shootable space. Their roots disappear into the roof.
  const arches = [
    [4, 13, 21, 6], [20, 5, 33, 19], [24, 13, 46, 5], [41, 5, 57, 18], [57, 14, 71, 7],
    [9, 24, 24, 16], [28, 24, 46, 16], [51, 14, 69, 27], [7, 30, 24, 44], [17, 34, 34, 28],
    [35, 24, 55, 37], [54, 38, 71, 30], [5, 44, 24, 53], [24, 49, 42, 38], [36, 44, 51, 52],
    [51, 49, 70, 40], [8, 62, 27, 53], [25, 55, 43, 64], [34, 63, 51, 53], [50, 52, 70, 62],
  ];
  const archSteps = 52, archSides = 10;
  // Section through the valve from the inner throat, around the curled
  // leaflet and back up into the vault: radius, height, depth of the fold.
  const valve = organ === 0 ? [
    [1.16, 8.8, 0], [1.12, 5.85, .1], [.81, 5.12, .45], [.54, 4.55, .92],
    [.62, 4.28, 1], [.92, 4.16, 1], [1.52, 4.13, .87], [1.86, 4.31, .73],
    [2.14, 4.23, .61], [2.38, 4.45, .5], [2.57, 4.93, .42], [2.62, 5.66, .26],
    [3.15, 6.46, .14], [3.69, 8.8, 0],
  ] : [];
  const valveCols = 73, cords = organ === 0 ? 15 : 0, cordSteps = 26;
  const buds = organ === 0 ? 0 : 3, budCols = 13, budRows = 11;
  const count = walls.reduce((total, wall) => total + (wall.length + 1) * courses
    + veinCount(wall) * (veinSteps + 2 * forkSteps) * sides, 2 * planeCols * planeRows
    + arches.length * (2 * archSteps * archSides + buds * budCols * budRows)
    + valveCols * valve.length + cords * cordSteps * archSides);
  const data = new Float32Array(stride * count);
  const buckets = Array.from({ length: chunkCols * ceil(length / chunkSize) }, () => []);
  let cursor = 0;

  function point(x, y, z, u, v, ao, kind) {
    const k = cursor++ * stride;
    data[k] = x; data[k + 1] = y; data[k + 2] = z;
    data[k + 9] = u; data[k + 10] = v; data[k + 11] = ao; data[k + 12] = kind;
    return k;
  }

  function quad(a, b, c, d) {
    const i = a * stride;
    const bucket = floor(data[i] / chunkSize) + chunkCols * floor(data[i + 2] / chunkSize);
    buckets[bucket].push(a, b, c, c, b, d);
  }

  // Central differences on each strip. Closed strips duplicate their first
  // column with a whole number of extra UV cycles for seamless filtering.
  function surface(base, w, h, loop, flip) {
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) {
        const a = base + row * w + col, k = a * stride;
        const l = k - stride * (col ? 1 : loop ? 2 - w : 0);
        const r = k + stride * (col < w - 1 ? 1 : loop ? 2 - w : 0);
        const b = row ? k - w * stride : k, t = row < h - 1 ? k + w * stride : k;
        const tx = data[r] - data[l], ty = data[r + 1] - data[l + 1], tz = data[r + 2] - data[l + 2];
        const bx = data[t] - data[b], by = data[t + 1] - data[b + 1], bz = data[t + 2] - data[b + 2];
        const nx = ty * bz - tz * by, ny = tz * bx - tx * bz, nz = tx * by - ty * bx;
        const invN = flip / sqrt(nx * nx + ny * ny + nz * nz), invT = 1 / sqrt(tx * tx + ty * ty + tz * tz);
        data[k + 3] = nx * invN; data[k + 4] = ny * invN; data[k + 5] = nz * invN;
        data[k + 6] = tx * invT; data[k + 7] = ty * invT; data[k + 8] = tz * invT;
        if (col < w - 1 && row < h - 1) quad(a, a + 1, a + w, a + w + 1);
      }
    }
  }

  // Distance to nearby solid footprints for soft floor contact shadows.
  for (let layer = 0; layer < 2; layer++) {
    const base = cursor;
    for (let j = 0; j < planeRows; j++) {
      for (let i = 0; i < planeCols; i++) {
        const x = i * spacing, z = j * spacing;
        const gx = floor(x / size), gz = floor(z / size);
        let d2 = 16;
        for (let b = gz - 1; b <= gz + 1; b++) {
          for (let a = gx - 1; a <= gx + 1; a++) {
            if (tiles[b]?.[a] !== '#') continue;
            const dx = max(0, Math.abs(x - (a + .5) * size) - size / 2);
            const dz = max(0, Math.abs(z - (b + .5) * size) - size / 2);
            d2 = min(d2, dx * dx + dz * dz);
          }
        }
        const ao = .16 + .84 * d2 / (d2 + (layer ? 3.2 : 1.05));
        const y = layer ? roof(x, z) : .014 * sin(x * 2.1 + z * .53) * cos(z * 1.53 - x * .61) - .014;
        point(x, y, z, x * .14 + .11 * sin(z * .63 + x * .21), (layer ? z : -z) * .135 + x * .047, ao, layer);
      }
    }
    surface(base, planeCols, planeRows, false, layer ? 1 : -1);
  }

  // Swept sections use a wall-relative frame for embedded arteries and a
  // downward frame for free-standing chords. The sampled wall, not an ideal
  // cylinder or plane, determines the path and depth of every branch.
  const path = new Float32Array(archSteps * 7);
  function sweep(steps, kind, free) {
    const n = free ? archSides : sides;
    const base = cursor;
    for (let i = 0; i < steps; i++) {
      const p = i * 7, l = max(0, p - 7), r = min((steps - 1) * 7, p + 7);
      const x = path[r] - path[l], y = path[r + 1] - path[l + 1], z = path[r + 2] - path[l + 2];
      const ax = path[p + 3], ay = path[p + 4], az = path[p + 5];
      const dx = y * az - z * ay, dy = z * ax - x * az, dz = x * ay - y * ax;
      const inv = 1 / sqrt(dx * dx + dy * dy + dz * dz);
      const sx = dx * inv, sy = dy * inv, sz = dz * inv;
      const h = 1 / sqrt(x * x + y * y + z * z);
      const nx = (sy * z - sz * y) * h, ny = (sz * x - sx * z) * h, nz = (sx * y - sy * x) * h;
      const radius = path[p + 6];
      for (let j = 0; j < n; j++) {
        const u = j / (n - 1), a = free ? tau * u : (u - .5) * 3.32;
        const side = sin(a) * radius, out = cos(a) * radius - (free ? 0 : .024);
        point(path[p] + side * sx + out * nx, path[p + 1] + side * sy + out * ny,
          path[p + 2] + side * sz + out * nz, free ? u : u * .19, i * .069,
          free ? .76 + .22 * cos(a) : .34 + .66 * max(0, cos(a)), kind);
      }
    }
    surface(base, n, steps, free, 1);
  }

  for (const wall of walls) {
    const base = cursor, w = wall.length + 1;
    const cycles = Math.round(wall.length / 24);
    for (let j = 0; j < courses; j++) {
      const t = j === 0 ? 0 : j === courses - 1 ? 1 : (j - .73) / (courses - 2.46);
      const foot = clamp(1 - t * 6.5), vault = clamp((t - .47) / .53);
      const flare = .96 * (1 - sqrt(1 - foot * foot)) + 1.63 * (1 - sqrt(1 - vault * vault));
      for (let i = 0; i < w; i++) {
        const p = wall[i % wall.length], u = i / wall.length;
        const s = tau * u * cycles;
        const twist = .65 * sin(.68 * p.x - .44 * p.z + t * 4.5) + .34 * sin(s - t * 7);
        // Round alveoli, deeply furrowed gyri and long gastric folds.
        let bulge;
        if (organ === 2) bulge = sqrt(.5 + .5 * cos(2 * s + 3.8 * twist + 15 * t));
        else if (organ === 3) bulge = sqrt(.5 + .5 * cos(2 * s + 1.2 * twist));
        else {
          const fold = sin(s * 3 + twist * 2.7 + 7 * t) * .5 + .5;
          const rib = sin(28 * t + 2.3 * twist + s * 2) * .5 + .5;
          bulge = organ === 1 ? sqrt(fold * rib) : .64 * sqrt(fold) + .36 * sqrt(rib);
        }
        const relief = (.23 + .34 * clamp(t * 3 - 1)) * (bulge - .61) + .055 * twist;
        const d = flare + relief * clamp(min(t, 1 - t) * 10);
        const x = p.x + p.dx * d, z = p.z + p.dz * d;
        const y = t * (roof(x, z) + .21) - .055;
        const ao = (.41 + .68 * bulge) * (1 - .35 * p.cavity) * (.28 + .72 * clamp(t * 10)) * (1 - .58 * vault ** 5);
        point(x, y, z, u * cycles + twist * .135 + t * .34, t * 1.17 + .09 * sin(s + t * 2), ao, 1);
      }
    }
    surface(base, w, courses, true, 1);

    const trunks = veinCount(wall);
    for (let g = 0; g < trunks; g++) {
      const seed = g * 4.13 + wall[0].x * .66 + wall[0].z;
      const origin = (g + .5) * wall.length / trunks;
      const radius = (organ === 2 ? .077 : .14) + .041 * sin(seed);
      const type = cos(seed * 2.3) > -.28 ? 2 : 3;
      for (let branch = 0; branch < 3; branch++) {
        const steps = branch ? forkSteps : veinSteps;
        for (let i = 0; i < steps; i++) {
          const a = i / (steps - 1), p = i * 7;
          const t = branch ? .055 + branch * .205 + a * .34 : a;
          const v = 2 + 25 * t + .84 * sin(seed + t * 9);
          const u = origin + 6 * sin(seed) * (t - .5) + 2.6 * sin(t * 6 + seed) + .57 * sin(t * 19 + seed)
            + (branch ? (branch === 1 ? 1 : -1) * (a * 9 + .56 * sin(a * 9)) : 0);
          const col = (floor(u) + wall.length) % wall.length;
          const k = (base + floor(v) * w + col) * stride, m = k + w * stride;
          const fx = u - floor(u), fy = v - floor(v);
          for (let j = 0; j < 6; j++) {
            path[p + j] = (data[k + j] * (1 - fx) + data[k + stride + j] * fx) * (1 - fy)
              + (data[m + j] * (1 - fx) + data[m + stride + j] * fx) * fy;
          }
          path[p + 6] = radius * (branch ? .55 * (1 - a * .91) : .97 + .12 * sin(15 * t + seed))
            * (.12 + .88 * clamp(min(t * 5, (1 - t) * 4)));
          if (organ === 2 && !branch) path[p + 6] *= 1 + 1.8 * max(0, cos(17 * t + seed)) ** 6;
        }
        sweep(steps, type, false);
      }
    }
  }

  // Attach sacs, synapses or hanging drops directly to the sampled arch.
  // Keep even the longest drops above the camera and combat space.
  function bud(k) {
    const base = cursor;
    const radius = (organ === 1 ? .73 : organ === 2 ? .42 : .26) + .09 * sin(path[k]);
    const height = min(path[k + 1] - 4, organ === 3 ? 1.64 : radius * 1.35);
    for (let j = 0; j < budRows; j++) {
      const v = j / (budRows - 1), a = .001 + (PI - .002) * v;
      const r = radius * sin(a) * (organ === 3 ? 1 + .65 * cos(a) : 1);
      const y = path[k + 1] - height + (height + .34) * (.5 - .5 * cos(a));
      for (let i = 0; i < budCols; i++) {
        const u = i / (budCols - 1);
        point(path[k] + r * cos(tau * u), y, path[k + 2] + r * sin(tau * u), u, v, .95 - .4 * v, 6);
      }
    }
    surface(base, budCols, budRows, true, -1);
  }

  for (const [x, z, endX, endZ] of arches) {
    for (let cord = 0; cord < 2; cord++) {
      for (let i = 0; i < archSteps; i++) {
        const t = i / (archSteps - 1), j = i * 7, bend = sin(t * PI);
        path[j] = x + (endX - x) * t + .77 * sin(7 * t + z);
        path[j + 1] = 9.8 - bend * (4.37 + .61 * sin(x) + .28 * sin(t * 9 + z)) - .21 * cord;
        path[j + 2] = z + (endZ - z) * t + 1.3 * sin(6 * t + x) + cord * (.73 + .32 * sin(t * 9));
        path[j + 3] = 0; path[j + 4] = -1; path[j + 5] = 0;
        path[j + 6] = (.87 - .51 * bend + .09 * sin(14 * t + z)) * (cord ? .45 : 1);
        if (organ === 1) path[j + 6] *= 1.2 + .23 * cos(i * 2.1);
        if (organ === 2) path[j + 6] *= .46;
        if (organ === 3) path[j + 6] *= 1.46;
      }
      sweep(archSteps, cord || organ === 2 ? 2 : 1, true);
      if (!cord) {
        for (let j = 0; j < buds; j++) bud(7 * (25 + (j - 1) * (organ === 1 ? 3 : 6)));
      }
    }
  }

  // Three scalloped cusps. Even at full contraction the lowest edge stays
  // above the follow camera, with no obstruction across the centre lane.
  const throat = cursor;
  for (let j = 0; j < valve.length; j++) {
    const [radius, height, fold] = valve[j];
    for (let i = 0; i < valveCols; i++) {
      const u = i / (valveCols - 1), a = tau * u;
      const cusp = sqrt(.5 - .5 * cos(3 * a));
      const r = radius + fold * (.65 * (1 - cusp) + .056 * sin(12 * a));
      const y = height + fold * (.59 - .92 * cusp + .042 * sin(9 * a));
      point(38 + r * cos(a), y, 34 + r * sin(a), 3 * u, j / (valve.length - 1),
        .58 + .4 * cusp, 4);
    }
  }
  if (valve.length) surface(throat, valveCols, valve.length, true, -1);

  // Fan out the chordae in three bundles. Their narrow ends are embedded
  // inside the rim and their thicker roots disappear into the ceiling.
  for (let i = 0; i < cords; i++) {
    const spread = i % 5 - 2;
    const angle = tau * floor(i / 5) / 3 + .25;
    for (let j = 0; j < cordSteps; j++) {
      const t = j / (cordSteps - 1), p = j * 7;
      const a = angle + spread * (.08 + .26 * t) + .14 * sin(4 * t);
      const r = 1.75 + t * (6.8 + 1.4 * sin(i * 3.7));
      path[p] = 38 + r * cos(a);
      path[p + 1] = 5.03 + 3.86 * t * t - (.71 + .24 * cos(i)) * sin(PI * t);
      path[p + 2] = 34 + r * sin(a);
      path[p + 3] = 0; path[p + 4] = -1; path[p + 5] = 0;
      path[p + 6] = (.14 + .33 * t * t + .025 * sin(15 * t + i)) * (spread ? .47 : 1);
    }
    sweep(cordSteps, 5, true);
  }

  for (let i = 0; i < data.length; i += stride) {
    gather(data[i], data[i + 1], data[i + 2], data, i + 13);
  }

  const vao = gl.createVertexArray(), vertices = gl.createBuffer(), elements = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  let offset = 0;
  [3, 3, 3, 4, 4, 4].forEach((n, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, 4 * stride, 4 * offset);
    offset += n;
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, 4 * buckets.reduce((n, b) => n + b.length, 0), gl.STATIC_DRAW);
  const chunks = [];
  offset = 0;
  buckets.forEach((indices, i) => {
    if (!indices.length) return;
    gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, offset, new Uint32Array(indices));
    chunks.push({ x: (i % chunkCols + .5) * chunkSize, z: (floor(i / chunkCols) + .5) * chunkSize,
      offset, count: indices.length, distance: 0 });
    offset += 4 * indices.length;
  });
  return { tiles, organ, vao, vertices, elements, chunks };
}

// Linear-light tissue colours, emissions and fog for each chamber.
const palettes = [
  {
    ground: [.1,.03,.026], lining: [.215,.06,.05], artery: [.2,.035,.027], vein: [.07,.028,.042],
    signal: [.33,.034,.006], warmFog: [.088,.05,.044], coolFog: [.042,.05,.062],
  },
  {
    ground: [.038,.066,.074], lining: [.098,.175,.185], artery: [.15,.235,.22], vein: [.04,.06,.095],
    signal: [.052,.41,.53], warmFog: [.042,.078,.088], coolFog: [.042,.06,.088],
  },
  {
    ground: [.058,.038,.078], lining: [.15,.095,.2], artery: [.09,.13,.21], vein: [.14,.05,.15],
    signal: [.035,.56,1.45], warmFog: [.072,.048,.1], coolFog: [.042,.046,.09],
  },
  {
    ground: [.09,.064,.032], lining: [.225,.145,.06], artery: [.19,.17,.05], vein: [.09,.04,.022],
    signal: [.47,.59,.009], warmFog: [.1,.07,.034], coolFog: [.06,.074,.034],
  },
];

const vertex = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 tangent;
layout(location=3) in vec4 skin;
layout(location=4) in vec4 warm;
layout(location=5) in vec4 cold;
uniform mat4 vp, shadowVp;
uniform float time;
uniform vec4 sites;
uniform highp int organ;
uniform bool siege;
out vec3 P, N, T;
out vec4 tissue, W, C, region, S;
out vec2 air; // drifting smoke density, ground layer
void main() {
  float pulse;
  if (organ == 0) {
    float phase = fract(time * 1.19 - dot(position,vec3(.006,.018,.008)));
    vec2 beat = (vec2(phase) - vec2(.24,.48)) * vec2(12.,17.);
    pulse = dot(exp2(-beat*beat),vec2(1.,.43));
  } else if (organ == 1) pulse = .5 + .5*sin(time*1.55-position.z*.066);
  else if (organ == 2) pulse = .5 + .5*sin(time*3.8+position.x*.53-position.z*.31);
  else pulse = .5 + .5*sin(time*1.82-position.z*.58);
  P = position;
  float contract = pulse * smoothstep(0.,1.5,P.y) * (organ == 1 ? 2.4 : 1.);
  P.xz += contract * .044 * sin(P.zx * .87 + P.y * .5);
  P.y -= .021 * contract * P.y;
  vec2 mid = position.xz - vec2(38.,34.);
  if (skin.w == 4.) {
    float closure = pulse * smoothstep(.07,.26,skin.y) * (1.-smoothstep(.36,.65,skin.y));
    P.xz -= .54 * closure * mid;
    P.y -= .14 * closure;
  }
  // Broad colour pools and high, hazier vaults need only vertex resolution.
  vec2 a = position.xz-sites.xy, b = position.xz-sites.zw;
  float site = siege ? smoothstep(0.,159.,dot(b,b)) - smoothstep(0.,159.,dot(a,a)) : 0.;
  region = vec4(pulse,site,1.-smoothstep(0.,61.,dot(mid,mid)),smoothstep(1.6,6.5,P.y));
  N = normal; T = tangent; tissue = skin; W = warm; C = cold;
  vec4 q = shadowVp * vec4(P+.03*normal,1.);
  S = vec4(.5*(q.xyz+q.w),q.w);
  air = vec2(.975+.175*sin(P.x*.21+time*.13+1.7*sin(P.z*.17-time*.09)),exp2(-1.1*max(P.y,0.)));
  gl_Position = vp * vec4(P,1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 P, N, T;
in vec4 tissue, W, C, region, S;
in vec2 air;
uniform vec3 eye;
uniform vec4 sites;
uniform float gain, time;
uniform highp int organ;
uniform bool siege;
uniform vec3 ground, lining, artery, vein, signal, warmFog, coolFog;
uniform vec3 hazard; // phase (0 off, 1 warning, 2 active), centre Z, half width
uniform vec4 flash;  // nearest muzzle or blast, power
uniform vec3 flashTint;
uniform sampler2D vessel;
uniform highp sampler2DShadow shadowMap;
uniform bool shade;
uniform int quality;
uniform vec4 fires[4]; // position, flickering power
out vec4 frag;

const vec3 warmLight = vec3(1.,.77,.63), coolLight = vec3(.32,1.1,1.64);

// Broken pinpoint glints from the fluid film over the broad sheen of flesh.
float wet(vec3 n,vec3 v,vec3 l,float gloss,float film) {
  float h = max(dot(n,normalize(v+l)),.0001);
  return (.0014*gloss*film*pow(h,gloss) + .05*pow(h,11.)) * smoothstep(-.05,.25,dot(n,l));
}
// Diffuse light bleeding past the terminator, furthest at long wavelengths.
vec3 scatter(float d,vec3 depth) {
  return max((d+depth)/(1.+depth),0.);
}
float castShadow() {
  vec3 q = S.xyz/S.w;
  vec2 e = abs(q.xy-.5);
  float inside = 1.-smoothstep(.42,.5,max(e.x,e.y));
  if (inside<=0. || q.z>=1. || q.z<=0.) return 1.;
  float angle = 6.2831853*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  vec2 texel = 1./vec2(textureSize(shadowMap,0));
  vec2 r = vec2(cos(angle),sin(angle))*2., k = vec2(-r.y,r.x)*.5*texel;
  r *= texel;
  float z = q.z-.0012;
  float light = textureLod(shadowMap,vec3(q.xy+r,z),0.) + textureLod(shadowMap,vec3(q.xy-r,z),0.)
    + textureLod(shadowMap,vec3(q.xy+k,z),0.) + textureLod(shadowMap,vec3(q.xy-k,z),0.);
  return mix(1.,.25*light,inside);
}
float stroke(float d,float r,float w,float aa) {
  return 1. - smoothstep(w-aa,w+aa,abs(d-r));
}
// Signed distances for a pair of heavy, square-cut field stencils.
// Local +Y runs up the letter, and the cap height is two units.
float letter(vec2 p,bool isA) {
  float cap = abs(p.y)-1.;
  if (isA) {
    float legs = abs(abs(p.x)+.32*p.y-.46)-.17;
    float bar = max(abs(p.x)-.52,abs(p.y+.25)-.145);
    return max(cap,min(legs,bar));
  }
  vec2 q = vec2(max(0.,p.x-.13),abs(p.y)-.5);
  float bowls = max(-.5-p.x,abs(length(q)-.35)-.15);
  return min(bowls,max(abs(p.x+.47)-.17,cap));
}
// Returns the dry pigment and its coverage before wear.
vec4 paint(vec2 xz,vec2 pixel) {
  bool isA = xz.x < 38.;
  float side = isA ? -1. : 1.;
  vec2 p = xz - (isA ? sites.xy : sites.zw);
  float d2 = dot(p,p);
  float aa = clamp(.46*max(pixel.x,pixel.y),.005,.14);
  float stencil, ink = 0., spill = 0.;
  if (d2 < 32.) {
    float d = sqrt(d2);
    float radial = clamp(.54*dot(abs(p),pixel)/max(d,.01),.005,.12);
    float turn = atan(p.y,p.x+.00001) * 1.27323954;
    float ticks = 1.-smoothstep(.065,.105,abs(fract(4.*turn+.5)-.5));
    float arc = smoothstep(.055,.078,abs(fract(turn+.5)-.5));
    ink = stroke(d,4.16,.062,radial) + .58 * stroke(d,3.94,.024,radial) * arc
      + .78 * stroke(d,3.79,.095,radial) * ticks + .74 * stroke(d,.86,.036,radial) * arc;
    spill = .13 * exp2(-abs(d-4.16)*4.);
    // Leave the centre free for the charge. Opposing stencils read upright
    // from both spawns and stay fixed to the floor when players turn.
    stencil = letter(vec2(-p.x*sign(p.y),2.22-abs(p.y))/vec2(1.24,1.17),isA);
  } else {
    // The first junctions face the two spawns. On the cross lanes the
    // lettering turns with the route. The chevrons always point outwards.
    bool spawn = xz.y < 16. || xz.y > 52.;
    float laneZ = spawn ? (xz.y < 16. ? 10. : 58.) : (xz.y < 28. ? 22. : 34.);
    vec2 lane = vec2(-side*(xz.y-laneZ),side*(xz.x-38.)-(spawn ? 4.6 : 12.));
    if (abs(lane.x)>1.2 || abs(lane.y)>1.95) return vec4(0.);
    float chevron = lane.y+.65*abs(lane.x);
    float arrows = max(abs(lane.x)-.86,min(abs(chevron-1.02),abs(chevron-1.54))-.15);
    vec2 text = lane+vec2(0.,.71);
    if (spawn) text = vec2(text.y,-text.x)*side*sign(34.-laneZ);
    stencil = min(arrows,letter(text/vec2(.82,.93),isA)*.85);
  }
  vec3 dye = isA ? vec3(.6,.29,.055) : vec3(.07,.25,.46);
  float mark = min(1.,ink+1.-smoothstep(-aa,aa,stencil));
  float border = 1.-smoothstep(.065-aa,.065+aa,stencil);
  // The dark primer shows around the lettering, with a dusting of overspray.
  return vec4(dye*mix(.1,1.,max(mark,step(border,.01))),max(max(mark,.8*border),spill));
}

// One world-space boundary for the painted warning and the damaging field.
// A narrow lit skirt carries the field around corners onto the base of walls.
vec3 field(float edge) {
  float rim = 1.-smoothstep(.07,.16,edge);
  if (hazard.x < 1.5) {
    float hatch = smoothstep(.43,.56,fract(.84*(P.x+P.z))) * (1.-smoothstep(.5,.61,edge));
    return vec3(1.,.34,.01)*(.22+.07*sin(5.*time)+rim*1.65+hatch*.83);
  }
  if (organ == 1) {
    // Wind combs the floor into long, broken streamlines.
    float x = P.x-10.*time;
    float lane = P.z+.19*sin(.75*x+P.z)+.09*sin(P.x*1.6);
    float streak = exp2(-22.*abs(fract(lane*1.8)-.5)) * smoothstep(-.6,.75,sin(x*.92+floor(lane*1.8)*13.));
    return vec3(.23,.76,1.)*(.32+1.7*rim) + vec3(.72,1.24,1.5)*streak;
  }
  if (organ == 2) {
    // Nested triangular waves give the electrical discharge sharp bends.
    float x = P.x+1.7*time;
    float kink = .42*abs(fract(x*.81)-.5)+.21*abs(fract(x*2.23)-.5)+.12*abs(fract(x*5.12)-.5);
    float arc = abs(fract(P.z*.49+kink+.15*sin(P.x+time*4.))-.5);
    return vec3(.52,.055,1.05)*(.39+rim+exp2(-12.*arc)) + vec3(.76,1.34,1.9)*exp2(-62.*arc);
  }
  vec2 p = P.xz+.14*sin(P.zx*2.7+time*1.8);
  float bubble = length(fract(p*1.28)-.5);
  float fizz = stroke(bubble,.23+.09*sin(3.*time+floor(p.x*1.28)*7.),.027,.022);
  float foam = .5+.5*sin(p.x*4.6+sin(p.y*5.2+time*2.4));
  return vec3(.42,1.1,.007)*(.37+1.4*rim+foam*.21) + vec3(.84,1.1,.18)*fizz;
}
void main() {
  vec3 delta = eye-P;
  float dist = length(delta);
  vec3 v = delta/dist;
  vec2 pixel = fwidth(P.xz);
  vec4 m = texture(vessel,tissue.xy);
  vec4 grain = texture(vessel,tissue.xy*3.17 + vec2(.14,.42));
  bool floorSkin = tissue.w<.5;
  vec3 a = normalize(N), t = normalize(T);
  vec2 slope = (m.rg-.5) * (floorSkin ? .73 : 1.35) + (grain.rg-.5)*.46;
  if (quality>0) {
    // Turned a quarter so its capillaries never line up with the larger folds.
    vec2 fine = texture(vessel,tissue.yx*vec2(11.3,-11.3)).rg-.5;
    slope += vec2(-fine.y,fine.x) * .5 * (1.-smoothstep(3.,15.,dist));
  }
  // Room-sized variation, blurred to metre scale. Channels have unit deviation.
  // Eased between texels: plain filtering shows its grid at this contrast.
  vec2 broad = (P.xz+P.y*vec2(.61,-.43))*1.728 + (m.rg-.5)*.9 + .5, cellAt = fract(broad);
  broad = (floor(broad)+cellAt*cellAt*(3.-2.*cellAt)-.5)/64.;
  // A second, turned layer keeps either one's lattice from reading as tiles.
  vec2 turned = mat2(.8,.6,-.6,.8)*(P.xz+P.y*vec2(.43,.57))*2.31 + (grain.rg-.5)*.8 + 7.5, at = fract(turned);
  turned = (floor(turned)+at*at*(3.-2.*at)-.5)/64.;
  vec4 zone = (.56*textureLod(vessel,broad,4.)+.44*textureLod(vessel,turned,4.)-vec4(.5,.5,.349,.801))
    * vec4(14.2,20.8,28.,12.);
  float mid = (m.a-.801)*9.3, fleck = (grain.a-.801)*9.3;
  float rough = (m.b*.78 + grain.b*.22 - .349)*20.;
  float pigment = m.a*.84 + grain.a*.34;
  float cavity = min(pigment*pigment*pigment,1.15);

  // Raw flesh, pale fascia, bruising and fat, all relative to the organ's hue.
  vec3 albedo = floorSkin ? ground : lining;
  if (tissue.w>1.5) albedo = tissue.w>2.5 ? vein : artery;
  float lum = dot(albedo,vec3(.2126,.7152,.0722));
  albedo = mix(albedo,lum*vec3(2.6,2.2,1.9)+.5*albedo,.58*smoothstep(.4,2.2,zone.r+.45*fleck));
  albedo = mix(albedo,lum*vec3(3.,2.2,1.05)+.35*albedo,.5*smoothstep(.8,2.3,zone.g+.5*fleck-.3*mid));
  albedo *= mix(vec3(1.),vec3(.5,.34,.62),smoothstep(.4,2.1,.3*mid-zone.r));
  albedo *= mix(vec3(.56,.4,.4),vec3(1.),smoothstep(.7,1.,pigment));
  vec3 worn = vec3(0.);
  if (floorSkin && siege) {
    vec4 stencil = paint(P.xz,pixel);
    stencil.a *= .12+.8*smoothstep(-1.5,.3,.7*fleck+.45*mid+.5*zone.g);
    albedo = mix(albedo,stencil.rgb,stencil.a);
    worn = stencil.rgb*stencil.a;
  }
  // Soot settles low; its thickest patches are charred matt black.
  float soot = smoothstep(.2,2.1,.3*fleck-zone.a+1.3*exp2(-.9*max(P.y,0.))-.55);
  albedo = mix(albedo,vec3(.013,.011,.01),.76*soot);
  albedo += .035*soot*(1.-soot)*max(fleck,0.)*vec3(1.,.93,.84);
  float film = clamp(.6-.22*zone.b-.17*rough-.6*soot,.04,1.);
  float gloss = mix(28.,420.,film*film);
  // Fluid collects in the hollows of the floor.
  float puddle = floorSkin ? smoothstep(.72,.88,.16*zone.g-.07*mid-35.7*P.y) : 0.;
  slope *= 1.-.93*puddle;
  albedo *= 1.-.62*puddle;
  cavity = mix(cavity,1.,puddle);
  film = mix(film,1.,puddle);
  gloss = mix(gloss,900.,puddle) / (1.+.01*dist*dist);
  float ao = tissue.z * cavity;

  vec3 n = normalize(a + t*slope.x + cross(a,t)*slope.y);
  vec3 w = normalize(W.xyz+vec3(.09,.12,.04));
  vec3 c = normalize(C.xyz+vec3(-.03,.12,-.09));
  float pulse = region.x, amber = max(region.y,0.), azure = max(-region.y,0.);
  float red = W.w*(.96+.1*pulse+.08*pulse*region.z), blue = C.w;
  // The key light has no room shadows, so only surfaces facing it near the
  // floor receive the silhouettes of actors.
  float lit = 1.;
  if (shade) {
    float facing = smoothstep(0.,.35,dot(a,vec3(-.395,.869,-.296))) * (1.-smoothstep(2.,4.,P.y));
    if (facing>0.) lit = 1.-.82*facing*(1.-castShadow());
  }
  vec3 warmth = warmLight*(red*lit), chill = coolLight*(blue*lit);
  vec3 flesh = lining/max(max(lining.r,lining.g),lining.b);
  vec3 depth = (.21*(vec3(1.,.25,.18)+flesh)) * (1.-.8*soot) + .02;
  vec3 light = 1.12*(warmth*scatter(dot(n,w),depth) + chill*scatter(dot(n,c),depth));
  light += (mix(vec3(.052,.044,.042),vec3(.115,.12,.13),.5+.5*n.y) + .05*red*warmLight + .04*blue*coolLight)
    * (.45+.55*lit);
  vec3 color = albedo*light;
  color += vec3(.024,.012,.001)*amber*red*lit + vec3(.001,.011,.026)*azure*blue*lit;
  float graze = 1.-clamp(dot(n,v),0.,1.), fresnel = graze*graze;
  fresnel *= fresnel;
  // Thin edges glow when a light stands behind them.
  float thin = tissue.w>3.5 ? .3 : floorSkin ? 0. : .06;
  vec2 behind = max(vec2(-dot(v,w),-dot(v,c)),0.);
  behind *= behind;
  color += thin*(.2+.8*graze*graze)*(1.-soot)*flesh*vec3(1.,.55,.45)*(warmth*behind.x+chill*behind.y);
  color += (.6+1.5*fresnel) * (warmth*wet(n,v,w,gloss,film) + chill*wet(n,v,c,gloss,film));
  color += fresnel * film * (vec3(.05,.036,.03)*red + vec3(.012,.028,.038)*blue);
  if (puddle>.01) {
    // Dark mirror of the vault overhead, read where the reflected ray meets it.
    vec3 r = reflect(-v,n);
    r.y = max(r.y,.04);
    vec3 vault = lining*(.6*red*warmLight+.4*blue*coolLight) + .02;
    if (quality>0) {
      vec2 q = P.xz+r.xz*min(7./r.y,14.);
      float folds = textureLod(vessel,vec2(q.x*.14,q.y*.135+q.x*.047),3.).a;
      vault *= 1.7*folds*folds*folds;
    }
    color += puddle*(.035+.9*fresnel*graze)*(.4+.6*smoothstep(0.,.5,r.y))*1.4*vault;
  }
  color += .07*worn;
  if (tissue.w>5.5) {
    float rim = 1.-abs(dot(n,v));
    rim *= rim;
    if (organ == 1) color += signal*(.05+.2*rim+.07*pulse);
    else if (organ == 2) color += signal*(.05+.26*pulse+.1*rim);
    else color += signal*(.08+.18*rim+.04*sin(tissue.y*9.+time*2.));
  } else if (tissue.w>3.5) {
    // Translucent leaflet lips and finer, cooler strands of connective tissue.
    if (tissue.w<4.5) {
      float lip = exp2(-39.*abs(tissue.y-.326)) + .67*exp2(-47.*abs(tissue.y-.616));
      float seam = exp2(-16.*abs(fract(tissue.x+.5)-.5));
      color += (vec3(.03,.006,.005) + vec3(.19,.05,.032)*(lip+.47*seam))*(.6+.7*pulse);
    } else {
      color += vec3(.055,.016,.013)*(.48+pulse+.43*fresnel);
    }
  } else if (tissue.w>1.5 && organ == 2) {
    float impulse = exp2(-32.*abs(fract(.71*tissue.y-time*.77+P.x*.06)-.5));
    color += (tissue.w<2.5 ? signal : vec3(.6,.09,.52)) * (.025+.38*impulse)*tissue.z;
  } else if (tissue.w>1.5 && tissue.w<2.5) {
    vec3 flow = mix(signal,vec3(.55,.2,.02),amber);
    color += mix(flow,vec3(.03,.2,.52),azure) * (.03+.09*pulse) * tissue.z;
  }
  if (flash.w>0.) {
    vec3 l = flash.xyz-P;
    float d2 = dot(l,l);
    l /= sqrt(d2+.01);
    color += flashTint * flash.w * (albedo*1.6*scatter(dot(n,l),depth) + .3*wet(n,v,l,gloss,film)) / (1.+.16*d2);
  }
  int burning = quality==0 ? 2 : 4;
  for (int i=0; i<burning; i++) {
    vec4 fire = fires[i];
    if (fire.w<=0.) continue;
    vec3 l = fire.xyz-P;
    float d2 = dot(l,l);
    if (d2>=144.) continue;
    l /= sqrt(d2+.01);
    float reach = 1.-d2/144.;
    color += vec3(1.,.36,.08) * (fire.w*reach*reach/(1.+.3*d2))
      * (2.2*albedo*scatter(dot(n,l),depth) + .4*wet(n,v,l,gloss,film));
  }
  color *= ao;
  vec3 core = .3*warmFog*region.z;
  if (floorSkin) color += core*(.52+.78*pulse)*ao;
  if (hazard.x>0. && P.y<1.3) {
    float edge = hazard.z-abs(P.z-hazard.y);
    if (edge>0.) color += field(edge)*(1.-smoothstep(.04,1.3,P.y));
  }
  // Smoke hangs low and drifts, but keeps silhouettes readable at 30 m.
  float mist = 1. - exp2(-dist*air.x*(.0075+.00038*dist+.0065*air.y+.007*region.w));
  vec3 haze = mix(mix(warmFog,coolFog,clamp(.23*blue,0.,.76)),vec3(.074,.064,.054),.55);
  haze *= .68+.2*min(red+.5*blue,2.);
  haze += vec3(.02,.011,.001)*amber + vec3(.001,.01,.024)*azure + core*(.4+.4*pulse);
  frag = vec4(mix(color,haze,mist)*gain,0.);
}`;

const dustVertex = `#version 300 es
uniform mat4 vp;
uniform vec3 eye;
uniform float time, height;
uniform highp int organ;
uniform vec3 hazard, fleck;
out vec3 tint;
void main() {
  float i = float(gl_VertexID);
  vec3 seed = fract(sin(i*vec3(73.13,13.21,41.17))*14375.97);
  vec3 p = seed*vec3(26.,6.,26.);
  p.xz += .47*sin(vec2(i,1.31*i)+time*.46);
  p.y += .41*sin(time*.82+i) + .15;
  p.z -= 26.*floor((p.z-eye.z)/26.+.5);
  bool swept = hazard.x>1.5 && abs(p.z-hazard.y)<hazard.z;
  if (swept) {
    if (organ == 1) p.x += time*(8.+seed.y*5.);
    else if (organ == 2) p.y = 2.4*fract(time*1.8+seed.y);
    else p.y = 1.5*seed.x*max(0.,sin(time*4.5+i));
  }
  p.x -= 26.*floor((p.x-eye.x)/26.+.5);
  float d = length(p-eye);
  gl_Position = vp*vec4(p,1.);
  gl_PointSize = clamp(height*(.007+.023*seed.y)/max(d,.2),1.6,14.);
  // Mostly drifting ash, with a few living motes in the organ's colour.
  tint = (swept ? 2.6*fleck : mix(vec3(.17,.15,.13),.7*fleck,step(.85,seed.z)))
    * smoothstep(.5,2.,d)*(1.-smoothstep(6.,13.,d))*(.2+.56*seed.x);
}`;
const dustFragment = `#version 300 es
precision highp float;
in vec3 tint;
uniform float gain;
out vec4 frag;
void main() {
  vec2 p = gl_PointCoord*2.-1.;
  float f = max(0.,1.-dot(p,p));
  frag = vec4(tint*gain*f*f,0.);
}`;

const nearFirst = (a, b) => a.distance - b.distance;
export function createWorld(gl, gain) {
  let world;
  const body = program(gl, vertex, fragment), dust = program(gl, dustVertex, dustFragment);
  gl.useProgram(body.p);
  gl.uniform1i(body.u.vessel, 1);
  gl.uniform1i(body.u.shadowMap, 4);
  gl.uniform4f(body.u.sites, sites[0].x, sites[0].z, sites[1].x, sites[1].z);
  gl.uniform1f(body.u.gain, gain);
  gl.useProgram(dust.p);
  gl.uniform1f(dust.u.gain, gain);
  return function draw(s, view) {
    if (world?.tiles !== tiles) {
      if (world) {
        gl.deleteVertexArray(world.vao);
        gl.deleteBuffer(world.vertices);
        gl.deleteBuffer(world.elements);
      }
      world = chamber(gl);
      const palette = palettes[world.organ];
      gl.useProgram(body.p);
      gl.uniform1i(body.u.organ, world.organ);
      for (const [name, tint] of Object.entries(palette)) gl.uniform3fv(body.u[name], tint);
      gl.useProgram(dust.p);
      gl.uniform1i(dust.u.organ, world.organ);
      if (world.organ) gl.uniform3fv(dust.u.fleck, palette.signal);
      else gl.uniform3f(dust.u.fleck, 1, .33, .17);
    }
    const { vao, chunks, organ } = world;
    const { vp, x, y, z } = view;
    const time = view.reduced ? 0 : view.time;
    const phase = organ && (s[1365] ? 2 : s[1366] ? 1 : 0);
    gl.useProgram(body.p);
    gl.uniform1i(body.u.siege, s[1344] === 0 && !s[match]);
    gl.uniform3f(body.u.hazard, phase, s[1367], s[1368]);
    gl.uniformMatrix4fv(body.u.vp, false, vp);
    gl.uniform3f(body.u.eye, x, y, z);
    gl.uniform4fv(body.u.flash, view.fx.light);
    gl.uniform3fv(body.u.flashTint, view.fx.tint);
    gl.uniform1f(body.u.time, time);
    gl.uniform1i(body.u.quality, view.quality);
    gl.uniform4fv(body.u.fires, view.fires);
    gl.uniform1i(body.u.shade, view.shadow.on);
    if (view.shadow.on) gl.uniformMatrix4fv(body.u.shadowVp, false, view.shadow.vp);
    gl.bindVertexArray(vao);
    // Conservative clip-space extent, including the quads crossing each
    // chunk edge. Submit near pieces first to keep the wet shader off hidden walls.
    for (const chunk of chunks) {
      const dx = x - chunk.x, dz = z - chunk.z;
      chunk.distance = dx * dx + dz * dz;
    }
    chunks.sort(nearFirst);
    const rx = 10 * sqrt(1 + (view.focal / view.aspect) ** 2), ry = 10 * sqrt(1 + view.focal ** 2);
    for (const chunk of chunks) {
      const a = chunk.x, b = chunk.z;
      const depth = vp[3] * a + vp[7] * 4 + vp[11] * b + vp[15];
      if (depth < -10 || Math.abs(vp[0] * a + vp[4] * 4 + vp[8] * b + vp[12]) > depth + rx
        || Math.abs(vp[1] * a + vp[5] * 4 + vp[9] * b + vp[13]) > depth + ry) continue;
      gl.drawElements(gl.TRIANGLES, chunk.count, gl.UNSIGNED_INT, chunk.offset);
    }
    gl.useProgram(dust.p);
    gl.uniformMatrix4fv(dust.u.vp, false, vp);
    gl.uniform3f(dust.u.eye, x, y, z);
    gl.uniform1f(dust.u.time, time);
    gl.uniform1f(dust.u.height, gl.drawingBufferHeight);
    gl.uniform3f(dust.u.hazard, phase, s[1367], s[1368]);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArrays(gl.POINTS, 0, 670);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
  };
}
