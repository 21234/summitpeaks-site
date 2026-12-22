// A small reader for vector map tiles (Mapbox Vector Tile format), enough to get
// polygons out: water, woodland and so on from OpenFreeMap (OpenMapTiles, from
// OpenStreetMap). Rings come back in lng/lat.

function reader(buf) {
  let p = 0;
  const varint = () => {
    let r = 0, s = 0, b;
    do { b = buf[p++]; r += (b & 0x7f) * 2 ** s; s += 7; } while (b & 0x80);
    return r;
  };
  return {
    get done() { return p >= buf.length; },
    tag() { const v = varint(); return [Math.floor(v / 8), v & 7]; },
    varint,
    bytes() { const n = varint(); const out = buf.subarray(p, p + n); p += n; return out; },
    skip(type) { if (type === 0) varint(); else if (type === 1) p += 8; else if (type === 2) p += varint(); else if (type === 5) p += 4; else throw new Error("bad tile"); },
  };
}

function readValue(buf) {
  const r = reader(buf);
  let v = null;
  while (!r.done) {
    const [f, t] = r.tag();
    if (f === 1) v = new TextDecoder().decode(r.bytes());
    else if (f >= 4 && f <= 6 && t === 0) v = r.varint();
    else r.skip(t);
  }
  return v;
}

/** Polygons of the wanted layers in a tile: [{ layer, cls, rings: [[[lng, lat], ...], ...] }]. */
export function readTile(buf, z, x, y, wanted) {
  const out = [];
  const r = reader(new Uint8Array(buf));
  while (!r.done) {
    const [f, t] = r.tag();
    if (f !== 3) { r.skip(t); continue; }
    const lr = reader(r.bytes());
    let name = "", extent = 4096;
    const keys = [], vals = [], feats = [];
    while (!lr.done) {
      const [lf, lt] = lr.tag();
      if (lf === 1) name = new TextDecoder().decode(lr.bytes());
      else if (lf === 2) feats.push(lr.bytes());
      else if (lf === 3) keys.push(new TextDecoder().decode(lr.bytes()));
      else if (lf === 4) vals.push(readValue(lr.bytes()));
      else if (lf === 5) extent = lr.varint();
      else lr.skip(lt);
    }
    if (!wanted.includes(name)) continue;
    const n = 2 ** z;
    const lng = (px) => ((x + px / extent) / n) * 360 - 180;
    const lat = (py) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / extent)) / n))) * 180) / Math.PI;
    for (const fb of feats) {
      const fr = reader(fb);
      let type = 0, geom = null;
      const props = {};
      while (!fr.done) {
        const [ff, ft] = fr.tag();
        if (ff === 2) { const tr = reader(fr.bytes()); while (!tr.done) { const k = tr.varint(), v = tr.varint(); props[keys[k]] = vals[v]; } }
        else if (ff === 3) type = fr.varint();
        else if (ff === 4) geom = fr.bytes();
        else fr.skip(ft);
      }
      if (type !== 3 || !geom) continue;
      const g = reader(geom);
      const rings = [];
      let cx = 0, cy = 0, ring = null;
      while (!g.done) {
        const c = g.varint(), cmd = c & 7, count = c >> 3;
        if (cmd === 7) { if (ring) rings.push(ring); ring = null; continue; }
        for (let i = 0; i < count; i++) {
          const dx = g.varint(), dy = g.varint();
          cx += (dx >> 1) ^ -(dx & 1);
          cy += (dy >> 1) ^ -(dy & 1);
          if (cmd === 1) { if (ring) rings.push(ring); ring = []; }
          ring.push([lng(cx), lat(cy)]);
        }
      }
      if (ring) rings.push(ring);
      out.push({ layer: name, cls: props.class ?? props.subclass ?? null, rings });
    }
  }
  return out;
}
