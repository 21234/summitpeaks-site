// What covers the land, for colour prints: water (sea, lakes, dams, wide rivers)
// and bush (woodland and forest), from OpenFreeMap's vector tiles (OpenMapTiles
// schema, data © OpenStreetMap contributors, ODbL). Everything else counts as
// cleared land.
import { readTile } from "./vt.js";

export const COVER_CREDIT = "Water and bush: © OpenMapTiles © OpenStreetMap contributors (ODbL), via OpenFreeMap";
export const NONE = 0, BUSH = 1, WATER = 2;
const BUSH_CLASSES = new Set(["wood", "forest"]);
export const MAX_COVER_TILES = 64;

const tx = (lng, z) => Math.floor(((lng + 180) / 360) * 2 ** z);
const ty = (lat, z) => Math.floor(((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * 2 ** z);

let tileUrl = null;
async function urlFor(fetchJson) {
  tileUrl ??= (await fetchJson("https://tiles.openfreemap.org/planet")).tiles[0];
  return tileUrl;
}

/** Fill polygons into a grid (even-odd, so lakes' islands stay land). */
function fill(grid, W, H, bbox, rings, value) {
  const [w, s, e, n] = bbox;
  const gx = (lng) => ((lng - w) / (e - w)) * W, gy = (lat) => ((n - lat) / (n - s)) * H;
  const edges = [];
  for (const ring of rings)
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      const ax = gx(a[0]), ay = gy(a[1]), bx = gx(b[0]), by = gy(b[1]);
      if (ay !== by) edges.push(ay < by ? [ax, ay, bx, by] : [bx, by, ax, ay]);
    }
  if (!edges.length) return;
  let y0 = Infinity, y1 = -Infinity;
  for (const ed of edges) { y0 = Math.min(y0, ed[1]); y1 = Math.max(y1, ed[3]); }
  for (let row = Math.max(0, Math.floor(y0)); row < Math.min(H, Math.ceil(y1)); row++) {
    const yc = row + 0.5, xs = [];
    for (const [ax, ay, bx, by] of edges) if (yc >= ay && yc < by) xs.push(ax + ((yc - ay) / (by - ay)) * (bx - ax));
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil(xs[k] - 0.5)), c1 = Math.min(W - 1, Math.floor(xs[k + 1] - 0.5));
      for (let c = c0; c <= c1; c++) if (grid[row * W + c] < value) grid[row * W + c] = value;
    }
  }
}

/**
 * Load the cover for an area [w, s, e, n] and return a lookup cover(lng, lat) →
 * NONE | BUSH | WATER. `fetchBytes(url)` gives an ArrayBuffer (or null), `fetchJson(url)` an object.
 */
export async function loadCover(bbox, z, { fetchBytes, fetchJson }, cells = 1024) {
  const [w, s, e, n] = bbox;
  while (z > 9 && (tx(e, z) - tx(w, z) + 1) * (ty(s, z) - ty(n, z) + 1) > MAX_COVER_TILES) z--;
  const url = await urlFor(fetchJson);
  const jobs = [];
  for (let x = tx(w, z); x <= tx(e, z); x++)
    for (let y = ty(n, z); y <= ty(s, z); y++)
      jobs.push(fetchBytes(url.replace("{z}", z).replace("{x}", x).replace("{y}", y)).then((b) => (b ? readTile(b, z, x, y, ["water", "landcover"]) : [])));
  const feats = (await Promise.all(jobs)).flat();
  const aspect = ((e - w) * Math.cos(((s + n) / 2) * (Math.PI / 180))) / (n - s);
  const W = Math.max(64, Math.round(aspect >= 1 ? cells : cells * aspect)), H = Math.max(64, Math.round(aspect >= 1 ? cells / aspect : cells));
  const grid = new Uint8Array(W * H);
  // Every feature on its own (a tile's polygons are already split per tile).
  for (const f of feats) {
    const v = f.layer === "water" ? WATER : BUSH_CLASSES.has(f.cls) ? BUSH : NONE;
    if (v) fill(grid, W, H, bbox, f.rings, v);
  }
  const counts = [0, 0, 0];
  for (const v of grid) counts[v]++;
  return {
    z,
    tiles: jobs.length,
    share: { bush: counts[BUSH] / grid.length, water: counts[WATER] / grid.length },
    at(lng, lat) {
      const c = Math.floor(((lng - w) / (e - w)) * W), r = Math.floor(((n - lat) / (n - s)) * H);
      return c < 0 || r < 0 || c >= W || r >= H ? NONE : grid[r * W + c];
    },
  };
}
