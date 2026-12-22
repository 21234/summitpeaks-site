// Turns a hike's track into the parts to print: land, trail and frame (text is added on
// the page, which has the font). No browser code here, so a script can check it.
import { GRID, project, unproject, hexesOnTrack, hexCentre, makeShape, fitShape, corners, terrainMesh, trailMesh, clipPath, nearTrail, frameMesh, frameEdges, densify, groupFrame, coverMesh } from "./mesh.js";
import { loadCover, BUSH, WATER } from "./cover.js";

export const COLOURS = { Terrain: "#9DB58A", Trail: "#C2541F", Frame: "#F2EEE6", Text: "#2F5D50", Cleared: "#CDBB8A", Bush: "#4E7A43", Water: "#3F86C6" };
export const BASE_MM = 3; // solid plinth under the lowest land
export const TRAIL_W = 1.3;
const STEP = 0.6; // mm between land points

/** AWS Terrain Tiles ("terrarium"): free, no key, the same land data as the app. */
export const tileUrl = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

const tx = (lng, z) => ((lng + 180) / 360) * 2 ** z;
const ty = (lat, z) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

/**
 * Loads the tiles covering a box and returns height(lng, lat) in metres.
 * readTile(url) must give the tile's 256 x 256 RGBA pixels.
 */
export async function loadTerrain([w, s, e, n], z, readTile) {
  while (z > 9 && (Math.floor(tx(e, z)) - Math.floor(tx(w, z)) + 1) * (Math.floor(ty(s, z)) - Math.floor(ty(n, z)) + 1) > 64) z--;
  const x0 = Math.floor(tx(w, z)), x1 = Math.floor(tx(e, z)), y0 = Math.floor(ty(n, z)), y1 = Math.floor(ty(s, z));
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
  const m = new Float32Array(W * H);
  const jobs = [];
  for (let x = x0; x <= x1; x++)
    for (let y = y0; y <= y1; y++)
      jobs.push(
        readTile(tileUrl(z, x, y)).then((px) => {
          for (let j = 0; j < 256; j++)
            for (let i = 0; i < 256; i++) {
              const k = (j * 256 + i) * 4;
              m[((y - y0) * 256 + j) * W + (x - x0) * 256 + i] = px[k] * 256 + px[k + 1] + px[k + 2] / 256 - 32768;
            }
        }),
      );
  await Promise.all(jobs);
  return {
    zoom: z,
    tiles: jobs.length,
    height(lng, lat) {
      const fx = Math.min(W - 1.001, Math.max(0, (tx(lng, z) - x0) * 256 - 0.5));
      const fy = Math.min(H - 1.001, Math.max(0, (ty(lat, z) - y0) * 256 - 0.5));
      const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j;
      const a = m[j * W + i], b = m[j * W + i + 1], c = m[(j + 1) * W + i], d = m[(j + 1) * W + i + 1];
      return Math.max(0, a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v);
    },
  };
}

/**
 * opts: track ([lng, lat] points), kind ("hex" | "square"), sizeMm, exag, trail ("raised" | "groove"),
 * frame (bool), tiles (bool: fixed grid of 10 km hexes that join), areaKm (0 = fit the track,
 * else how much land across, centred on the hike, never less than the track needs), readTile.
 * Returns { pieces: [{ id, label, shape, offset, parts, textSpots }], zoom, tiles }.
 */
/** The grid tiles a track crosses, then `ring` rows of tiles all round them ([q, r, around]). */
export const MAX_TILES = 40;
export const NB = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
export function tilesFor(xy, ring = 0, add = [], drop = []) {
  const out = hexesOnTrack(xy).map(([q, r]) => [q, r, false]);
  const seen = new Set(out.map(([q, r]) => `${q},${r}`));
  let edge = out;
  for (let k = 0; k < (ring || 0); k++) {
    const next = [];
    for (const [q, r] of edge)
      for (const [dq, dr] of NB) {
        const key = `${q + dq},${r + dr}`;
        if (!seen.has(key)) { seen.add(key); next.push([q + dq, r + dr, true]); }
      }
    out.push(...next); edge = next;
  }
  // Single tiles added or taken away in the preview (the hike's own tiles always stay).
  const gone = new Set(drop);
  const keep = out.filter(([q, r, around]) => !around || !gone.has(`${q},${r}`));
  for (const k of add)
    if (!seen.has(k)) { seen.add(k); const [q, r] = k.split(",").map(Number); keep.push([q, r, true]); }
  out.length = 0; out.push(...keep);
  if (out.length > MAX_TILES) throw new Error(`that would be ${out.length} tiles (most is ${MAX_TILES}); pick fewer tiles around it`);
  return out;
}

/** How much land to show: fit the track, or a set width centred on it (but never cutting the track). */
export function areaShape(kind, xy, sizeMm, areaKm) {
  const fit = fitShape(kind, xy, sizeMm);
  const half = (areaKm || 0) * 500;
  return half > fit.half ? makeShape(kind, fit.cx, fit.cy, half, sizeMm) : fit;
}

export async function makeModel(o) {
  const xy = o.track.map(([lng, lat]) => project(lng, lat));
  const shapes = o.tiles
    ? tilesFor(xy, o.ring, o.add, o.drop).map(([q, r, around]) => Object.assign(makeShape("hex", ...hexCentre(q, r), GRID.acrossM / 2, o.sizeMm), { id: `${q}_${r}`, key: `${q},${r}`, label: `Tile ${q},${r}`, around }))
    : [Object.assign(areaShape(o.kind, xy, o.sizeMm, o.areaKm), { id: "fit", label: "Your hike" })];
  // The land data's detail to match the print's.
  const mPerStep = STEP / shapes[0].s;
  const zoom = o.tiles ? 12 : mPerStep < 28 ? 13 : 12;
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const sh of shapes)
    for (const [X, Y] of corners(sh)) {
      const [lng, lat] = unproject(sh.cx + X / sh.s, sh.cy + Y / sh.s);
      w = Math.min(w, lng); e = Math.max(e, lng); s = Math.min(s, lat); n = Math.max(n, lat);
    }
  const box = [w - 0.002, s - 0.002, e + 0.002, n + 0.002];
  // Water and bush (colour prints): loaded alongside the land.
  const [land, cover] = await Promise.all([
    loadTerrain(box, zoom, o.readTile),
    o.cover && o.readCover ? loadCover(box, o.tiles ? 12 : 13, o.readCover) : null,
  ]);
  const elev = (x, y) => land.height(...unproject(x, y));

  const frameW = o.frame && !o.tiles ? Math.max(7, o.sizeMm * 0.06) : 0;
  const pieces = shapes.map((sh) => {
    const ck = o.tiles && o.cache ? `${sh.id}|${o.sizeMm}|${o.exag}|${o.trail}|${cover ? "c" : ""}` : null;
    if (ck && o.cache.has(ck)) {
      const [ox, oy] = [(sh.cx - shapes[0].cx) * sh.s, (sh.cy - shapes[0].cy) * sh.s];
      return { id: sh.id, key: sh.key, label: sh.label, around: !!sh.around, shape: sh, offset: [ox, oy], parts: o.cache.get(ck).map((p) => ({ ...p })), textSpots: [] };
    }
    // Fit: the lowest land sits on the plinth. Tiles: sea level does, so neighbours match.
    let low = 0;
    if (!o.tiles) {
      low = Infinity;
      for (let i = 0; i <= 40; i++)
        for (let j = 0; j <= 40; j++) low = Math.min(low, elev(sh.cx + ((i / 20 - 1) * sh.half), sh.cy + ((j / 20 - 1) * sh.half)));
    }
    const zOf = (X, Y) => BASE_MM + Math.max(0, elev(sh.cx + X / sh.s, sh.cy + Y / sh.s) - low) * sh.s * o.exag;
    const local = densify(xy.map(([x, y]) => [(x - sh.cx) * sh.s, (y - sh.cy) * sh.s]), 2);
    let zAt = zOf;
    if (o.trail === "groove") {
      // Uses the whole track (not just this tile's part) so a groove lines up across a tile edge.
      const dist = nearTrail([local], TRAIL_W);
      zAt = (X, Y) => {
        const z = zOf(X, Y), d = dist(X, Y);
        return d > TRAIL_W / 2 + STEP ? z : z - 0.8 * Math.min(1, (TRAIL_W / 2 + STEP - d) / STEP);
      };
    }
    const ground = terrainMesh(sh, zAt, STEP);
    const parts = [{ ...ground, color: cover ? COLOURS.Cleared : COLOURS.Terrain }];
    if (cover) {
      const classOf = (X, Y) => cover.at(...unproject(sh.cx + X / sh.s, sh.cy + Y / sh.s));
      const bush = coverMesh(ground, classOf, BUSH, "Bush");
      const water = coverMesh(ground, classOf, WATER, "Water");
      if (bush) parts.push({ ...bush, color: COLOURS.Bush, cover: true });
      if (water) parts.push({ ...water, color: COLOURS.Water, cover: true });
    }
    if (o.trail === "raised") {
      const runs = clipPath(sh, local, TRAIL_W / 2 + 0.4);
      if (runs.length) parts.push({ ...trailMesh(runs, zOf, { width: TRAIL_W }), color: COLOURS.Trail });
    }
    let textSpots = [];
    if (frameW) {
      parts.push({ ...frameMesh(sh, frameW, BASE_MM + 2.5), color: COLOURS.Frame });
      textSpots = frameEdges(sh, frameW).map((t) => ({ ...t, z: BASE_MM + 2.5, size: frameW * 0.5 }));
    }
    const [ox, oy] = [(sh.cx - shapes[0].cx) * sh.s, (sh.cy - shapes[0].cy) * sh.s];
    if (ck) o.cache.set(ck, parts);
    return { id: sh.id, key: sh.key, label: sh.label, around: !!sh.around, shape: sh, offset: [ox, oy], parts, textSpots };
  });
  let spare = [];
  if (o.tiles) {
    // A frame round the whole group, cut to fit a print bed.
    if (o.frame) {
      const w = Math.max(7, o.sizeMm * 0.06);
      groupFrame(pieces.map((pc) => pc.offset), shapes[0].h, w, BASE_MM + 2.5).forEach((f, k, all) =>
        pieces.push({ id: `frame_${k + 1}`, label: all.length > 1 ? `Frame part ${k + 1} of ${all.length}` : "Frame", frame: true, size: f.size, offset: [0, 0], parts: [{ ...f.part, color: COLOURS.Frame }], textSpots: f.spots }),
      );
    }
    // Empty spots next to the group, to tap and add in the preview.
    const have = new Set(shapes.map((sh) => sh.key));
    const seen = new Set();
    for (const sh of shapes) {
      const [q, r] = sh.key.split(",").map(Number);
      for (const [dq, dr] of NB) {
        const k = `${q + dq},${r + dr}`;
        if (have.has(k) || seen.has(k)) continue;
        seen.add(k);
        const [x, y] = hexCentre(q + dq, r + dr);
        spare.push({ key: k, offset: [(x - shapes[0].cx) * shapes[0].s, (y - shapes[0].cy) * shapes[0].s], h: shapes[0].h });
      }
    }
  }
  return { pieces, spare, zoom: land.zoom, tiles: land.tiles, cover: cover ? { z: cover.z, tiles: cover.tiles, share: cover.share } : null };
}
