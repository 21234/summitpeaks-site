// Shapes for 3D printing a hike. No browser code here, so a script can check it.
// Units: the map is in metres (a flat projection), the print is in millimetres.
// Every part is a closed mesh: each edge joins exactly two triangles, all facing out.

// One fixed projection and hex grid for all of South East Queensland, so tiles
// printed at different times still join. Never change these numbers.
export const GRID = { lng0: 153, lat0: -27.5, acrossM: 10000 };
const KY = (6371008.8 * Math.PI) / 180;
const KX = KY * Math.cos((GRID.lat0 * Math.PI) / 180);
export const project = (lng, lat) => [(lng - GRID.lng0) * KX, (lat - GRID.lat0) * KY];
export const unproject = (x, y) => [x / KX + GRID.lng0, y / KY + GRID.lat0];

const SQ3 = Math.sqrt(3);
const GRID_R = GRID.acrossM / SQ3; // flat-top hex: corner radius

/** The grid hex (q, r) holding a point, in metres. */
export function hexAt(x, y) {
  const q = ((2 / 3) * x) / GRID_R;
  const r = (-x / 3 + (SQ3 / 3) * y) / GRID_R;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(-q - r);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs + q + r);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return [rq, rr];
}
export const hexCentre = (q, r) => [GRID_R * 1.5 * q, GRID_R * SQ3 * (r + q / 2)];

/** Every grid hex a track (metres, [x, y]) passes through, in order of first visit. */
export function hexesOnTrack(xy) {
  const seen = new Map();
  for (const p of densify(xy, 100)) {
    const [q, r] = hexAt(p[0], p[1]);
    const k = `${q},${r}`;
    if (!seen.has(k)) seen.set(k, [q, r]);
  }
  return [...seen.values()];
}

/** Extra points so no step is longer than `step`. */
export function densify(pts, step) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i > 0) {
      const a = pts[i - 1];
      const n = Math.ceil(Math.hypot(p[0] - a[0], p[1] - a[1]) / step);
      for (let k = 1; k < n; k++) out.push([a[0] + ((p[0] - a[0]) * k) / n, a[1] + ((p[1] - a[1]) * k) / n]);
    }
    out.push(p);
  }
  return out;
}

/**
 * The print's outline. kind: "hex" (flat top) or "square". cx, cy: centre in metres.
 * half: hex apothem or half the square's side, in metres. sizeMm: across the flats.
 */
export function makeShape(kind, cx, cy, half, sizeMm) {
  const s = sizeMm / (2 * half); // mm per metre
  const h = sizeMm / 2; // apothem or half side, mm
  const normals = kind === "hex" ? [30, 90, 150, 210, 270, 330].map((d) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)]) : [[1, 0], [0, 1], [-1, 0], [0, -1]];
  return { kind, cx, cy, half, sizeMm, s, h, normals };
}

/** The outline's corners in mm, anticlockwise, grown by `grow` mm. */
export function corners(shape, grow = 0) {
  const a = shape.h + grow;
  if (shape.kind === "square") return [[a, -a], [a, a], [-a, a], [-a, -a]];
  const rc = (2 * a) / SQ3;
  return [0, 60, 120, 180, 240, 300].map((d) => [rc * Math.cos((d * Math.PI) / 180), rc * Math.sin((d * Math.PI) / 180)]);
}

/** Fit a shape around a track (metres) with some room to spare. */
export function fitShape(kind, xy, sizeMm) {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of xy) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const probe = makeShape(kind, cx, cy, 1, 2);
  let far = 0;
  for (const [x, y] of xy) for (const [nx, ny] of probe.normals) far = Math.max(far, (x - cx) * nx + (y - cy) * ny);
  return makeShape(kind, cx, cy, Math.max(600, far / 0.8), sizeMm);
}

/** A mesh being built: flat arrays, so big ones stay quick. */
class Mesh {
  constructor(name) {
    this.name = name;
    this.p = [];
    this.t = [];
  }
  v(x, y, z) {
    this.p.push(x, y, z);
    return this.p.length / 3 - 1;
  }
  f(a, b, c) {
    this.t.push(a, b, c);
  }
  done() {
    return { name: this.name, positions: new Float32Array(this.p), index: new Uint32Array(this.t) };
  }
}

/**
 * The land: a triangle lattice that fills the outline exactly, walls down to the
 * bed, and a flat bottom. zAt(X, Y) gives the top height in mm at a point in mm.
 */
export function terrainMesh(shape, zAt, stepMm = 0.6) {
  const m = new Mesh("Terrain");
  const loop = [];
  if (shape.kind === "hex") {
    const rc = (2 * shape.h) / SQ3;
    const N = Math.max(40, Math.min(170, Math.round(rc / stepMm)));
    const d = rc / N, W = 2 * N + 1;
    const id = new Int32Array(W * W).fill(-1);
    const at = (i, j) => id[(i + N) * W + (j + N)];
    for (let i = -N; i <= N; i++)
      for (let j = -N; j <= N; j++) {
        if (Math.abs(i + j) > N) continue;
        const x = d * (i + j / 2), y = (d * j * SQ3) / 2;
        id[(i + N) * W + (j + N)] = m.v(x, y, zAt(x, y));
      }
    for (let i = -N; i < N; i++)
      for (let j = -N; j < N; j++) {
        const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), e = at(i + 1, j + 1);
        if (a >= 0 && b >= 0 && c >= 0) m.f(a, b, c);
        if (b >= 0 && e >= 0 && c >= 0) m.f(b, e, c);
      }
    const cs = [[N, 0], [0, N], [-N, N], [-N, 0], [0, -N], [N, -N]];
    for (let k = 0; k < 6; k++) {
      const [i0, j0] = cs[k], [i1, j1] = cs[(k + 1) % 6];
      for (let s = 0; s < N; s++) loop.push(at(i0 + ((i1 - i0) * s) / N, j0 + ((j1 - j0) * s) / N));
    }
  } else {
    const h = shape.h;
    const N = Math.max(60, Math.min(280, Math.round((2 * h) / stepMm)));
    const d = (2 * h) / N;
    const at = (i, j) => i * (N + 1) + j;
    for (let i = 0; i <= N; i++)
      for (let j = 0; j <= N; j++) {
        const x = -h + i * d, y = -h + j * d;
        m.v(x, y, zAt(x, y));
      }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < N; j++) {
        m.f(at(i, j), at(i + 1, j), at(i + 1, j + 1));
        m.f(at(i, j), at(i + 1, j + 1), at(i, j + 1));
      }
    for (let i = 0; i < N; i++) loop.push(at(i, 0));
    for (let j = 0; j < N; j++) loop.push(at(N, j));
    for (let i = N; i > 0; i--) loop.push(at(i, N));
    for (let j = N; j > 0; j--) loop.push(at(0, j));
  }
  // The first `top` triangles are the land's surface (used for colour layers).
  const top = m.t.length / 3;
  closeDown(m, loop);
  return { ...m.done(), top };
}

/**
 * A thin colour layer on the land: every surface triangle whose middle is of class
 * `value` (classOf(x, y) in mm), as a closed skin `depth` mm thick that follows the
 * land. Slicers give the overlap to the later part, so it shows on top. Null if none.
 */
export function coverMesh(terrain, classOf, value, name, depth = 0.6, lift = 0.02) {
  const P = terrain.positions, T = terrain.index;
  const m = new Mesh(name);
  const up = new Map(), down = new Map();
  const pair = (i) => {
    if (!up.has(i)) {
      up.set(i, m.v(P[i * 3], P[i * 3 + 1], P[i * 3 + 2] + lift));
      down.set(i, m.v(P[i * 3], P[i * 3 + 1], Math.max(0.2, P[i * 3 + 2] - depth)));
    }
  };
  // Which surface triangles are in the layer.
  const on = new Uint8Array(terrain.top);
  let n = 0;
  for (let t = 0; t < terrain.top; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    const x = (P[a * 3] + P[b * 3] + P[c * 3]) / 3, y = (P[a * 3 + 1] + P[b * 3 + 1] + P[c * 3 + 1]) / 3;
    if (classOf(x, y) === value) (on[t] = 1), n++;
  }
  // Specks smaller than about 5 mm² can't be printed in their own colour.
  if (n < 30) return null;
  // Where two patches only touch at a point, fill in round that point so the skin stays
  // one closed piece there (a few triangles, so the layer barely changes).
  const around = new Map();
  for (let t = 0; t < terrain.top; t++)
    for (let k = 0; k < 3; k++) {
      const v = T[t * 3 + k];
      if (!around.has(v)) around.set(v, []);
      around.get(v).push(t);
    }
  for (let pass = 0; pass < 20; pass++) {
    const out = new Map();
    const es = new Set();
    for (let t = 0; t < terrain.top; t++) if (on[t]) for (let k = 0; k < 3; k++) es.add(`${T[t * 3 + k]},${T[t * 3 + ((k + 1) % 3)]}`);
    for (const e of es) {
      const [u, v] = e.split(",");
      if (!es.has(`${v},${u}`)) out.set(u, (out.get(u) ?? 0) + 1);
    }
    const pinch = [...out].filter(([, c]) => c > 1).map(([v]) => Number(v));
    if (!pinch.length) break;
    for (const v of pinch) for (const t of around.get(v)) if (!on[t]) (on[t] = 1), n++;
  }
  const edges = new Map();
  for (let t = 0; t < terrain.top; t++) {
    if (!on[t]) continue;
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    pair(a); pair(b); pair(c);
    m.f(up.get(a), up.get(b), up.get(c));
    m.f(down.get(a), down.get(c), down.get(b));
    for (const [u, v] of [[a, b], [b, c], [c, a]]) edges.set(`${u},${v}`, [u, v]);
  }
  // Walls where a layer triangle has no layer neighbour across an edge.
  for (const [k, [u, v]] of edges) {
    if (edges.has(`${v},${u}`)) continue;
    m.f(up.get(v), up.get(u), down.get(u));
    m.f(up.get(v), down.get(u), down.get(v));
    void k;
  }
  return m.done();
}

/** Walls from an anticlockwise top loop down to z = 0, and a flat bottom. */
function closeDown(m, loop) {
  const P = m.p;
  const low = loop.map((i) => m.v(P[i * 3], P[i * 3 + 1], 0));
  const mid = m.v(0, 0, 0);
  for (let k = 0; k < loop.length; k++) {
    const n = (k + 1) % loop.length;
    m.f(low[k], low[n], loop[n]);
    m.f(low[k], loop[n], loop[k]);
    m.f(mid, low[n], low[k]);
  }
}

/** Keep the parts of a path (mm) that are inside the outline shrunk by `inset` mm. */
export function clipPath(shape, pts, inset) {
  const planes = shape.normals.map(([nx, ny]) => [nx, ny, shape.h - inset]);
  const runs = [];
  let run = null;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    let t0 = 0, t1 = 1;
    for (const [nx, ny, c] of planes) {
      const den = nx * (b[0] - a[0]) + ny * (b[1] - a[1]);
      const num = c - (nx * a[0] + ny * a[1]);
      if (den === 0) {
        if (num < 0) t0 = 2;
      } else if (den > 0) t1 = Math.min(t1, num / den);
      else t0 = Math.max(t0, num / den);
    }
    if (t0 > t1) {
      run = null;
      continue;
    }
    const pa = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
    const pb = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
    if (!run || t0 > 0) {
      run = [pa];
      runs.push(run);
    }
    run.push(pb);
    if (t1 < 1) run = null;
  }
  return runs.map(tidy).filter((r) => r.length >= 2);
}

/** Drop points closer than 0.05 mm together, and gentle smoothing so the ribbon doesn't fold. */
function tidy(run) {
  const out = [];
  for (const p of run) if (!out.length || Math.hypot(p[0] - out[out.length - 1][0], p[1] - out[out.length - 1][1]) > 0.05) out.push(p);
  return out.map((p, i) => (i === 0 || i === out.length - 1 ? p : [(out[i - 1][0] + 2 * p[0] + out[i + 1][0]) / 4, (out[i - 1][1] + 2 * p[1] + out[i + 1][1]) / 4]));
}

/**
 * The trail as its own solid: a ribbon `width` mm wide, `lift` mm above the land
 * and `sink` mm into it, one closed piece per run.
 */
export function trailMesh(runs, zAt, { width = 1.3, lift = 1, sink = 0.6, step = 0.6 } = {}) {
  const m = new Mesh("Trail");
  const w = width / 2;
  for (const raw of runs) {
    const pts = densify(raw, step);
    if (pts.length < 2) continue;
    const ring = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
      const [x, y] = pts[i];
      const lx = x + nx * w, ly = y + ny * w, rx = x - nx * w, ry = y - ny * w;
      const zs = [zAt(x, y), zAt(lx, ly), zAt(rx, ry)];
      const top = Math.max(...zs) + lift, bot = Math.max(0.2, Math.min(...zs) - sink);
      ring.push({ TL: m.v(lx, ly, top), TR: m.v(rx, ry, top), BL: m.v(lx, ly, bot), BR: m.v(rx, ry, bot) });
    }
    for (let i = 0; i + 1 < ring.length; i++) {
      const A = ring[i], B = ring[i + 1];
      m.f(A.TR, B.TR, B.TL); m.f(A.TR, B.TL, A.TL); // top
      m.f(A.BR, B.BL, B.BR); m.f(A.BR, A.BL, B.BL); // bottom
      m.f(A.BR, B.BR, B.TR); m.f(A.BR, B.TR, A.TR); // right side
      m.f(A.BL, A.TL, B.TL); m.f(A.BL, B.TL, B.BL); // left side
    }
    const S = ring[0], E = ring[ring.length - 1];
    m.f(S.BR, S.TR, S.TL); m.f(S.BR, S.TL, S.BL);
    m.f(E.BR, E.TL, E.TR); m.f(E.BR, E.BL, E.TL);
  }
  return m.done();
}

/** Distance from (x, y) to the nearest trail run, quick for many points (a bucket grid). */
export function nearTrail(runs, reach) {
  const cell = Math.max(reach, 0.5), grid = new Map();
  const segs = [];
  for (const r of runs) for (let i = 1; i < r.length; i++) segs.push([r[i - 1][0], r[i - 1][1], r[i][0], r[i][1]]);
  segs.forEach((s, k) => {
    const gx0 = Math.floor((Math.min(s[0], s[2]) - reach) / cell), gx1 = Math.floor((Math.max(s[0], s[2]) + reach) / cell);
    const gy0 = Math.floor((Math.min(s[1], s[3]) - reach) / cell), gy1 = Math.floor((Math.max(s[1], s[3]) + reach) / cell);
    for (let gx = gx0; gx <= gx1; gx++)
      for (let gy = gy0; gy <= gy1; gy++) {
        const key = gx * 100003 + gy;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(k);
      }
  });
  return (x, y) => {
    const list = grid.get(Math.floor(x / cell) * 100003 + Math.floor(y / cell));
    let best = Infinity;
    if (list)
      for (const k of list) {
        const [ax, ay, bx, by] = segs[k];
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
        best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
      }
    return best;
  };
}

/** A border around the outline, `width` mm wide and `height` mm tall, hugging the land's walls. */
export function frameMesh(shape, width, height) {
  const m = new Mesh("Frame");
  const inner = corners(shape), outer = corners(shape, width);
  const n = inner.length;
  const I = inner.map(([x, y]) => [m.v(x, y, 0), m.v(x, y, height)]);
  const O = outer.map(([x, y]) => [m.v(x, y, 0), m.v(x, y, height)]);
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    m.f(O[k][1], O[j][1], I[j][1]); m.f(O[k][1], I[j][1], I[k][1]); // top
    m.f(O[k][0], I[j][0], O[j][0]); m.f(O[k][0], I[k][0], I[j][0]); // bottom
    m.f(O[k][0], O[j][0], O[j][1]); m.f(O[k][0], O[j][1], O[k][1]); // outside wall
    m.f(I[k][0], I[k][1], I[j][1]); m.f(I[k][0], I[j][1], I[j][0]); // inside wall
  }
  return m.done();
}

/** Where text goes on the frame: the middle of each front edge, reading direction, and room. */
export function frameEdges(shape, width) {
  const mid = shape.h + width / 2;
  const edges = shape.kind === "hex" ? [270, 210, 330] : [270, 90];
  return edges.map((deg) => {
    const a = (deg * Math.PI) / 180, nx = Math.cos(a), ny = Math.sin(a);
    // Letters stand with their feet towards the outside; on a square the top edge reads upright too.
    const up = shape.kind === "square" && deg === 90 ? [0, 1] : [-nx, -ny];
    const len = shape.kind === "hex" ? (2 * mid) / SQ3 : 2 * mid;
    return { x: nx * mid, y: ny * mid, dir: [up[1], -up[0]], room: len * 0.78 - width };
  });
}

/** Checks a mesh is closed, faces out and has volume. Returns problems (empty when fine). */
export function checkMesh(part, weld = 0) {
  const P = part.positions, T = part.index;
  let map = null;
  if (weld) {
    const seen = new Map();
    map = new Uint32Array(P.length / 3);
    for (let i = 0; i < P.length / 3; i++) {
      const k = `${Math.round(P[i * 3] / weld)},${Math.round(P[i * 3 + 1] / weld)},${Math.round(P[i * 3 + 2] / weld)}`;
      if (!seen.has(k)) seen.set(k, i);
      map[i] = seen.get(k);
    }
  }
  const at = (i) => (map ? map[i] : i);
  const edges = new Map();
  const problems = [];
  let vol = 0, degenerate = 0;
  for (let t = 0; t < T.length; t += 3) {
    const a = at(T[t]), b = at(T[t + 1]), c = at(T[t + 2]);
    if (a === b || b === c || a === c) {
      degenerate++;
      continue;
    }
    for (const [u, v] of [[a, b], [b, c], [c, a]]) edges.set(`${u}>${v}`, (edges.get(`${u}>${v}`) ?? 0) + 1);
    const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
    const bx = P[b * 3], by = P[b * 3 + 1], bz = P[b * 3 + 2];
    const cx = P[c * 3], cy = P[c * 3 + 1], cz = P[c * 3 + 2];
    vol += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  let open = 0, doubled = 0;
  for (const [k, n] of edges) {
    if (n > 1) doubled++;
    const [u, v] = k.split(">");
    if (edges.get(`${v}>${u}`) !== 1) open++;
  }
  if (open) problems.push(`${open} edges without a matching neighbour`);
  if (doubled) problems.push(`${doubled} edges used twice the same way`);
  if (!(vol > 0)) problems.push(`volume ${vol.toFixed(2)} mm³ (should be positive)`);
  if (degenerate > T.length / 3 / 100) problems.push(`${degenerate} squashed triangles`);
  return { problems, volume: vol, triangles: T.length / 3 };
}

/**
 * A frame round a group of grid tiles (in mm, around tile centres `centres`, each a hex
 * of apothem h). Follows the outside of the group with `gap` mm of room so the tiles drop
 * in, is `width` wide and `height` tall, and is cut into parts that each fit a `bed` mm
 * square. Returns [{ part, spots }] where spots are the front edges for lettering
 * (line 0 the bottom edge, 1 lower left, 2 lower right).
 */
export function groupFrame(centres, h, width, height, gap = 0.4, bed = 240) {
  const key = (x, y) => `${Math.round(x * 100)},${Math.round(y * 100)}`;
  const have = new Set(centres.map(([x, y]) => key(x, y)));
  const rc = (2 * h) / SQ3;
  // Every tile edge with no tile beyond it, running anticlockwise round its tile.
  const next = new Map();
  for (const [cx, cy] of centres)
    for (let k = 0; k < 6; k++) {
      const a = ((30 + 60 * k) * Math.PI) / 180;
      if (have.has(key(cx + 2 * h * Math.cos(a), cy + 2 * h * Math.sin(a)))) continue;
      const p = [cx + rc * Math.cos((60 * k * Math.PI) / 180), cy + rc * Math.sin((60 * k * Math.PI) / 180)];
      const q = [cx + rc * Math.cos((60 * (k + 1) * Math.PI) / 180), cy + rc * Math.sin((60 * (k + 1) * Math.PI) / 180)];
      next.set(key(...p), { p, q });
    }
  // Join them into loops; the anticlockwise ones are outsides (clockwise ones are holes, left open).
  const loops = [];
  while (next.size) {
    const [k0] = next.keys();
    const loop = [];
    let k = k0;
    while (next.has(k)) {
      const e = next.get(k);
      next.delete(k);
      loop.push(e.p);
      k = key(...e.q);
    }
    let area = 0;
    for (let i = 0; i < loop.length; i++) {
      const [x1, y1] = loop[i], [x2, y2] = loop[(i + 1) % loop.length];
      area += x1 * y2 - x2 * y1;
    }
    if (area > 0) loops.push(loop);
  }
  const out = [];
  for (const loop of loops) {
    const n = loop.length;
    const normal = (i) => {
      const [x1, y1] = loop[i], [x2, y2] = loop[(i + 1) % n];
      const l = Math.hypot(x2 - x1, y2 - y1);
      return [(y2 - y1) / l, -(x2 - x1) / l];
    };
    const off = (d) =>
      loop.map((v, i) => {
        const a = normal((i - 1 + n) % n), b = normal(i);
        const f = d / (1 + a[0] * b[0] + a[1] * b[1]);
        return [v[0] + (a[0] + b[0]) * f, v[1] + (a[1] + b[1]) * f];
      });
    const I = off(gap), O = off(gap + width);
    // Lettering on the lowest edge facing down, down-left and down-right.
    const spots = [];
    [270, 210, 330].forEach((deg, line) => {
      let best = -1, bestY = Infinity;
      for (let i = 0; i < n; i++) {
        const [nx, ny] = normal(i);
        if (Math.abs(Math.atan2(ny, nx) - (deg > 180 ? deg - 360 : deg) * (Math.PI / 180)) > 0.01) continue;
        const my = (loop[i][1] + loop[(i + 1) % n][1]) / 2 + Math.abs((loop[i][0] + loop[(i + 1) % n][0]) / 2) * 1e-3;
        if (my < bestY) { bestY = my; best = i; }
      }
      if (best < 0) return;
      const [nx, ny] = normal(best), j = (best + 1) % n;
      const mx = (I[best][0] + I[j][0] + O[best][0] + O[j][0]) / 4, my = (I[best][1] + I[j][1] + O[best][1] + O[j][1]) / 4;
      spots.push({ edge: best, line, x: mx, y: my, dir: [-ny, nx], room: Math.hypot(I[j][0] - I[best][0], I[j][1] - I[best][1]) * 0.92 - width, z: height, size: width * 0.5 });
    });
    // Where to cut: start on an outer corner, then take corners while the part fits the bed.
    const fits = (a, b) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = a; i <= b; i++) {
        const v = O[i % n], w = I[i % n];
        x0 = Math.min(x0, v[0], w[0]); x1 = Math.max(x1, v[0], w[0]); y0 = Math.min(y0, v[1], w[1]); y1 = Math.max(y1, v[1], w[1]);
      }
      return { ok: x1 - x0 <= bed && y1 - y0 <= bed, w: x1 - x0, d: y1 - y0 };
    };
    const whole = fits(0, n);
    const cuts = [];
    if (!whole.ok) {
      let s = 0;
      while (s < n) {
        let e = s + 1;
        while (e < s + n && e + 1 <= n && fits(s, e + 1).ok) e++;
        cuts.push([s, e]);
        s = e;
      }
    }
    const strip = (a, b, closed) => {
      const m = new Mesh("Frame");
      const cnt = closed ? n : b - a + 1;
      const Iv = [], Ov = [];
      for (let t = 0; t < cnt; t++) {
        const i = (a + t) % n;
        Iv.push([m.v(I[i][0], I[i][1], 0), m.v(I[i][0], I[i][1], height)]);
        Ov.push([m.v(O[i][0], O[i][1], 0), m.v(O[i][0], O[i][1], height)]);
      }
      const last = closed ? cnt : cnt - 1;
      for (let k = 0; k < last; k++) {
        const j = (k + 1) % cnt;
        m.f(Ov[k][1], Ov[j][1], Iv[j][1]); m.f(Ov[k][1], Iv[j][1], Iv[k][1]); // top
        m.f(Ov[k][0], Iv[j][0], Ov[j][0]); m.f(Ov[k][0], Iv[k][0], Iv[j][0]); // bottom
        m.f(Ov[k][0], Ov[j][0], Ov[j][1]); m.f(Ov[k][0], Ov[j][1], Ov[k][1]); // outside wall
        m.f(Iv[k][0], Iv[k][1], Iv[j][1]); m.f(Iv[k][0], Iv[j][1], Iv[j][0]); // inside wall
      }
      if (!closed) {
        const s = 0, e = cnt - 1;
        m.f(Iv[s][0], Ov[s][0], Ov[s][1]); m.f(Iv[s][0], Ov[s][1], Iv[s][1]); // start end
        m.f(Ov[e][0], Iv[e][0], Iv[e][1]); m.f(Ov[e][0], Iv[e][1], Ov[e][1]); // finish end
      }
      return m.done();
    };
    if (!cuts.length) out.push({ part: strip(0, n, true), spots, size: [whole.w, whole.d] });
    else
      for (const [a, b] of cuts) {
        const f = fits(a, b);
        out.push({ part: strip(a, b, false), spots: spots.filter((sp) => { const e = sp.edge < a ? sp.edge + n : sp.edge; return e >= a && e < b; }), size: [f.w, f.d] });
      }
  }
  return out;
}
