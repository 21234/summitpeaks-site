// STL, 3MF and zip files, made in the browser. No browser code here, so a script can check them.

/** Binary STL of several parts together. */
export function toStl(parts, title = "Summit") {
  let n = 0;
  for (const p of parts) n += p.index.length / 3;
  const buf = new ArrayBuffer(84 + n * 50);
  const dv = new DataView(buf);
  const head = new TextEncoder().encode(title.slice(0, 79));
  new Uint8Array(buf, 0, 80).set(head);
  dv.setUint32(80, n, true);
  let o = 84;
  for (const { positions: P, index: T } of parts)
    for (let t = 0; t < T.length; t += 3) {
      const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const L = Math.hypot(nx, ny, nz) || 1;
      nx /= L; ny /= L; nz /= L;
      for (const v of [nx, ny, nz, P[a], P[a + 1], P[a + 2], P[b], P[b + 1], P[b + 2], P[c], P[c + 1], P[c + 2]]) {
        dv.setFloat32(o, v, true);
        o += 4;
      }
      o += 2;
    }
  return new Uint8Array(buf);
}

const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" })[c]);
const num = (v) => (Math.round(v * 1000) / 1000).toString();

/** A 3MF: one object made of separate parts (land, trail, frame, text), each with its own colour. */
export function to3mf(parts, title = "Summit") {
  const x = [];
  x.push('<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-AU" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">');
  x.push(`<metadata name="Title">${esc(title)}</metadata><metadata name="Application">Summit (summitpeaks.au)</metadata>`);
  x.push('<resources><basematerials id="1">');
  for (const p of parts) x.push(`<base name="${esc(p.name)}" displaycolor="${p.color ?? "#808080"}FF"/>`);
  x.push("</basematerials>");
  parts.forEach((p, k) => {
    const P = p.positions, T = p.index;
    x.push(`<object id="${k + 2}" type="model" name="${esc(p.name)}" pid="1" pindex="${k}"><mesh><vertices>`);
    const v = [];
    for (let i = 0; i < P.length; i += 3) v.push(`<vertex x="${num(P[i])}" y="${num(P[i + 1])}" z="${num(P[i + 2])}"/>`);
    x.push(v.join(""), "</vertices><triangles>");
    const t = [];
    for (let i = 0; i < T.length; i += 3) t.push(`<triangle v1="${T[i]}" v2="${T[i + 1]}" v3="${T[i + 2]}"/>`);
    x.push(t.join(""), "</triangles></mesh></object>");
  });
  const whole = parts.length + 2;
  x.push(`<object id="${whole}" type="model" name="${esc(title)}"><components>`);
  parts.forEach((_, k) => x.push(`<component objectid="${k + 2}"/>`));
  x.push(`</components></object></resources><build><item objectid="${whole}"/></build></model>`);
  const enc = new TextEncoder();
  return zip([
    { name: "[Content_Types].xml", data: enc.encode('<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>') },
    { name: "_rels/.rels", data: enc.encode('<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>') },
    { name: "3D/3dmodel.model", data: enc.encode(x.join("")) },
  ]);
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function crc32(d) {
  let c = 0xffffffff;
  for (let i = 0; i < d.length; i++) c = CRC[(c ^ d[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A plain zip (stored, not compressed): files = [{ name, data: Uint8Array }]. */
export function zip(files) {
  const enc = new TextEncoder();
  const chunks = [], dir = [];
  let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true);
    h.setUint32(14, crc, true); h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true);
    chunks.push(new Uint8Array(h.buffer), name, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    dir.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + size;
  }
  let dirSize = 0;
  for (const d of dir) dirSize += d.length;
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, dirSize, true); e.setUint32(16, off, true);
  const all = [...chunks, ...dir, new Uint8Array(e.buffer)];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of all) {
    out.set(a, o);
    o += a.length;
  }
  return out;
}
