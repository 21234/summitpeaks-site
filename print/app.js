// summitpeaks.au/print/: sign in, pick one of your recorded hikes, and download a 3D print of it.
// The key below is Summit's public one (it's in every copy of the app). The database only ever
// gives a signed-in person their own hikes.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TextGeometry } from "three/addons/geometries/TextGeometry.js";
import { FontLoader } from "three/addons/loaders/FontLoader.js";
import { makeModel, COLOURS } from "./model.js";
import { checkMesh } from "./mesh.js";
import { toStl, to3mf, zip } from "./files.js";

const API = "https://iwztddbwlsdfraxucrkd.supabase.co", KEY = "sb_publishable_oZc2qHFcCZnAsZzV0RcZ3g_EsoRzWaf";
const db = window.supabase.createClient(API, KEY, { auth: { persistSession: true, storageKey: "summit-print" } });
const box = document.getElementById("print");
const params = new URLSearchParams(location.search);
const demo = params.has("demo");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const wanted = UUID.test(params.get("hike") ?? "") ? params.get("hike") : null;
// For checks: the last model made, and whether each part is closed.
const debug = (window.summitPrint = {});

function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === "text") e.textContent = v;
    else if (v === true) e.setAttribute(k, "");
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c);
  return e;
}
const head = () => [el("h1", { text: "3D print a hike" }), el("p", { class: "lede", text: "Turn a hike you recorded in Summit into a model of the land, with your track on it." })];
function show(...kids) {
  box.replaceChildren(...head(), ...kids);
}

const dateText = (iso) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
const kmText = (m) => `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
const timeText = (s) => (s == null ? null : `${Math.floor(s / 3600)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")} m`);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "hike";

// ---- Signing in and picking a hike ----

async function start() {
  if (demo) return openHike(await (await fetch("/print/sample.json")).json(), true);
  const { data } = await db.auth.getSession();
  if (!data.session) return signIn();
  if (wanted) return loadOne(wanted);
  return listHikes();
}

function signIn(error) {
  const email = el("input", { type: "email", autocomplete: "email", required: true, placeholder: "Email" });
  const pass = el("input", { type: "password", autocomplete: "current-password", required: true, placeholder: "Password" });
  const go = el("button", { class: "go", type: "submit", text: "Sign in" });
  const note = el("p", { class: error ? "err" : "msg", text: error ?? "Sign in with your Summit email and password." });
  const form = el(
    "form",
    {
      class: "signin",
      on: {
        submit: async (e) => {
          e.preventDefault();
          go.disabled = true;
          note.className = "msg";
          note.textContent = "Signing in…";
          const { error: err } = await db.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
          if (err) return signIn(/invalid/i.test(err.message) ? "That email and password don't match. Check them and try again." : err.message);
          return wanted ? loadOne(wanted) : listHikes();
        },
      },
    },
    note,
    email,
    pass,
    go,
  );
  show(form, el("p", { class: "msg" }, "No hikes yet? Record one in the app, or ", el("a", { href: "/print/?demo" , text: "try a sample hike on Mount Barney" }), "."));
}

const signOut = () =>
  el("button", { class: "plain", on: { click: async () => (await db.auth.signOut(), signIn()) } }, "Sign out");

async function names(rows) {
  const ids = [...new Set(rows.map((r) => r.peak_id).filter(Boolean))];
  if (!ids.length) return new Map();
  const { data } = await db.from("peak_map").select("id, name").in("id", ids);
  return new Map((data ?? []).map((p) => [p.id, p.name]));
}
const hikeName = (h, peaks) => h.title?.trim() || peaks.get(h.peak_id) || "My hike";

async function listHikes() {
  show(el("p", { class: "msg", text: "Finding your hikes…" }));
  const { data, error } = await db.from("hikes").select("id, title, started_at, distance_m, climb_m, moving_s, peak_id").order("started_at", { ascending: false }).limit(200);
  if (error) return show(el("p", { class: "err", text: `Couldn't load your hikes: ${error.message}` }), signOut());
  if (!data.length)
    return show(
      el("p", {}, "You haven't recorded any hikes yet. In the app, tap ", el("b", { text: "Record a hike" }), " on the map, and it will show up here."),
      el("p", {}, el("a", { href: "/print/?demo", text: "Try a sample hike on Mount Barney" })),
      signOut(),
    );
  const peaks = await names(data);
  show(
    el("p", { class: "msg", text: "Pick a hike to print." }),
    el(
      "ul",
      { class: "hikes" },
      data.map((h) =>
        el(
          "li",
          {},
          el(
            "button",
            { on: { click: () => loadOne(h.id) } },
            el("b", { text: hikeName(h, peaks) }),
            el("span", { text: [dateText(h.started_at), kmText(h.distance_m), h.climb_m != null ? `${h.climb_m} m up` : null].filter(Boolean).join(" · ") }),
          ),
        ),
      ),
    ),
    signOut(),
  );
}

async function loadOne(id) {
  show(el("p", { class: "msg", text: "Loading your hike…" }));
  const { data: s } = await db.auth.getSession();
  if (!s.session) return signIn();
  const { data, error } = await db.from("hikes").select("id, title, started_at, distance_m, climb_m, moving_s, peak_id, track").eq("id", id).maybeSingle();
  if (error || !data)
    return show(el("p", { class: "err", text: error ? `Couldn't load that hike: ${error.message}` : "We can't find that hike. It may have been deleted, or it belongs to someone else." }), el("button", { class: "plain", on: { click: listHikes } }, "See your hikes"));
  history.replaceState(null, "", `/print/?hike=${data.id}`);
  const peaks = await names([data]);
  openHike({ ...data, title: hikeName(data, peaks) }, false);
}

// ---- Making the model ----

/** A plain note for the zip: where each tile sits, measured from the first one. */
function layoutText(model) {
  const lines = ["Where each tile goes (centre of each tile, in mm, measured from the first tile; east is right, north is up).", "Tiles marked 'trail' have your hike on them.", ""];
  for (const pc of model.pieces) {
    const [x, y] = pc.offset;
    lines.push(`${pc.label.padEnd(14)} ${pc.around ? "around" : "trail "}  ${Math.round(Math.abs(x))} mm ${x < 0 ? "west" : "east"}, ${Math.round(Math.abs(y))} mm ${y < 0 ? "south" : "north"}`);
  }
  return lines.join("\r\n") + "\r\n";
}
const areaText = (km) => (km ? `${km} km across` : "fit my track");
const AREAS = [0, 3, 5, 7.5, 10, 15, 20];
const settings = { kind: "hex", areaKm: 0, sizeMm: 150, exag: 1.5, trail: "raised", frame: true, tiles: false, ring: 0 };

const tileCache = new Map();
function readTile(url) {
  if (!tileCache.has(url))
    tileCache.set(
      url,
      fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`land tile ${r.status}`);
          return r.blob();
        })
        .then((b) => createImageBitmap(b))
        .then((img) => {
          const c = document.createElement("canvas");
          c.width = c.height = 256;
          const g = c.getContext("2d", { willReadFrequently: true });
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, 256, 256).data;
        }),
    );
  return tileCache.get(url);
}

let font = null;
const loadFont = async () => (font ??= new FontLoader().parse(await (await fetch("/print/droid-sans-bold.json")).json()));

/** One welded, closed text part from three.js text shapes, laid on the frame. */
function textPart(spots, lines) {
  const pos = [], idx = [];
  const keys = new Map();
  spots.forEach((spot, k) => {
    const text = lines[k];
    if (!text) return;
    const g = new TextGeometry(text, { font, size: spot.size, depth: 0.9, curveSegments: 5, bevelEnabled: false });
    g.computeBoundingBox();
    const b = g.boundingBox, wide = b.max.x - b.min.x, tall = b.max.y - b.min.y;
    const fit = Math.min(1, spot.room / wide);
    const m = new THREE.Matrix4()
      .makeTranslation(spot.x, spot.y, spot.z - 0.3)
      .multiply(new THREE.Matrix4().makeRotationZ(Math.atan2(spot.dir[1], spot.dir[0])))
      .multiply(new THREE.Matrix4().makeScale(fit, fit, 1))
      .multiply(new THREE.Matrix4().makeTranslation(-(b.min.x + wide / 2), -(b.min.y + tall / 2), 0));
    g.applyMatrix4(m);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
      let v = keys.get(key);
      if (v == null) {
        v = pos.length / 3;
        keys.set(key, v);
        pos.push(x, y, z);
      }
      idx.push(v);
    }
    g.dispose();
  });
  // Drop any triangle that welding squashed to a line.
  const tri = [];
  for (let t = 0; t < idx.length; t += 3) if (idx[t] !== idx[t + 1] && idx[t + 1] !== idx[t + 2] && idx[t] !== idx[t + 2]) tri.push(idx[t], idx[t + 1], idx[t + 2]);
  return { name: "Text", color: COLOURS.Text, positions: new Float32Array(pos), index: new Uint32Array(tri) };
}

function openHike(hike, isDemo) {
  const coords = hike.track?.coordinates ?? [];
  if (coords.length < 2) return show(el("p", { class: "err", text: "This hike doesn't have enough of a track to print." }));
  const view = el("div", { class: "view", role: "img", "aria-label": "3D preview. Drag to turn it, pinch or scroll to zoom." });
  const busy = el("div", { class: "busy", text: "Making your model…" });
  view.append(busy);
  const dl = el("div", { class: "downloads" });
  const extra = el("div");
  const seg = (title, key, opts) =>
    el(
      "div",
      {},
      el("h3", { text: title }),
      el(
        "div",
        { class: "seg", role: "group", "aria-label": title, "data-key": key },
        opts.map(([v, label]) => el("button", { type: "button", "data-v": String(v), on: { click: () => set(key, v) } }, label)),
      ),
    );
  const check = (key, label, help) =>
    el("label", { class: "check" }, el("input", { type: "checkbox", "data-key": key, on: { change: (e) => set(key, e.target.checked) } }), el("span", {}, label, el("small", { text: help })));
  const areaOut = el("output", { class: "area-val" });
  const areaIn = el("input", {
    type: "range", min: "0", max: String(AREAS.length - 1), step: "1", "aria-label": "Area of land",
    on: { input: (e) => { areaOut.textContent = areaText(AREAS[+e.target.value]); }, change: (e) => set("areaKm", AREAS[+e.target.value]) },
  });
  const area = el(
    "div",
    { class: "area" },
    el("h3", {}, "Area ", areaOut),
    areaIn,
    el("div", { class: "area-ticks", "aria-hidden": "true" }, ...["Fit my track", "5 km", "10 km", "20 km"].map((t) => el("span", { text: t }))),
    el("small", { class: "fine", text: "How much land around your hike. Bigger areas show the whole mountain or range, with your track on it." }),
  );
  const ringSeg = seg("Tiles around it", "ring", [[0, "None"], [1, "1 ring"], [2, "2 rings"]]);
  ringSeg.append(el("small", { class: "fine", text: "Adds the land all round the tiles your hike crosses (no trail on them), to fill out a bigger map." }));
  const opts = el(
    "div",
    { class: "opts" },
    seg("Shape", "kind", [["hex", "Hexagon"], ["square", "Square"]]),
    area,
    seg("Size across", "sizeMm", [[100, "10 cm"], [150, "15 cm"], [200, "20 cm"]]),
    seg("Height", "exag", [[1, "True"], [1.5, "1.5×"], [2, "2×"], [3, "3×"]]),
    seg("Trail", "trail", [["raised", "Raised"], ["groove", "Groove"]]),
    check("frame", "Frame with the hike's details", "Name, date, distance, climb and time along the front edges."),
    check("tiles", "Tiles that join up", "A fixed grid of 10 km hexagons across SEQ. Prints from different hikes fit together like a map."),
    ringSeg,
    el("div", {}, el("h3", { text: "Download" }), dl),
    extra,
  );
  const top = [];
  if (isDemo) top.push(el("p", { class: "note" }, "This is a sample hike up Mount Barney East Peak. ", el("a", { href: "/print/", text: "Sign in" }), " to print your own."));
  else top.push(el("p", { class: "msg" }, el("button", { class: "plain", on: { click: listHikes } }, "‹ Your hikes"), " · ", signOut()));
  show(...top, el("h2", { text: hike.title }), el("p", { class: "msg", text: [dateText(hike.started_at), kmText(hike.distance_m), hike.climb_m != null ? `${hike.climb_m} m up` : null, timeText(hike.moving_s)].filter(Boolean).join(" · ") }), el("div", { class: "maker" }, view, opts));

  const scene = setupView(view);
  let job = 0, timer = 0;
  function refresh() {
    for (const g of opts.querySelectorAll(".seg")) {
      const key = g.dataset.key;
      for (const b of g.querySelectorAll("button")) {
        b.setAttribute("aria-pressed", String(String(settings[key]) === b.dataset.v));
        b.disabled = settings.tiles && key === "kind" && b.dataset.v === "square";
      }
    }
    ringSeg.hidden = !settings.tiles;
    areaIn.value = String(Math.max(0, AREAS.indexOf(settings.areaKm)));
    areaIn.disabled = settings.tiles;
    areaOut.textContent = settings.tiles ? "10 km tiles" : areaText(settings.areaKm);
    for (const c of opts.querySelectorAll("input[type=checkbox]")) {
      c.checked = settings[c.dataset.key];
      if (c.dataset.key === "frame") c.disabled = settings.tiles;
    }
  }
  function set(key, v) {
    settings[key] = v;
    if (key === "tiles" && v) settings.kind = "hex";
    refresh();
    clearTimeout(timer);
    timer = setTimeout(build, 150);
  }
  async function build() {
    const mine = ++job;
    busy.hidden = false;
    busy.textContent = "Making your model…";
    dl.replaceChildren();
    extra.replaceChildren();
    try {
      await new Promise((r) => setTimeout(r, 30));
      const t0 = performance.now();
      const [model] = await Promise.all([makeModel({ track: coords, readTile, ...settings }), loadFont()]);
      if (mine !== job) return;
      const lines = [hike.title, dateText(hike.started_at), [kmText(hike.distance_m), hike.climb_m != null ? `${hike.climb_m} m up` : null, timeText(hike.moving_s)].filter(Boolean).join(" · ")];
      for (const pc of model.pieces)
        if (pc.textSpots.length) pc.parts.push(textPart(pc.textSpots, pc.textSpots.length === 2 ? [lines[0], `${lines[1]} · ${lines[2]}`] : lines));
      debug.ms = Math.round(performance.now() - t0);
      debug.model = model;
      debug.checks = model.pieces.flatMap((pc) => pc.parts.map((p) => ({ piece: pc.label, part: p.name, ...checkMesh(p, p.name === "Text" ? 1e-4 : 0) })));
      scene.show(model.pieces);
      downloads(model);
      busy.hidden = true;
    } catch (e) {
      if (mine !== job) return;
      busy.textContent = `Couldn't make the model: ${e instanceof Error ? e.message : e}. Check your connection and try another setting.`;
    }
  }
  function downloads(model) {
    const base = `summit-${slug(hike.title)}`;
    const btn = (label, cls, fn) => el("button", { type: "button", class: cls, on: { click: fn } }, label);
    if (!settings.tiles) {
      const parts = model.pieces[0].parts;
      dl.append(
        btn("3MF (multi-colour)", "go", () => save(to3mf(parts, hike.title), `${base}.3mf`)),
        btn("STL", "go", () => save(toStl(parts, hike.title), `${base}.stl`)),
      );
      const size = model.pieces[0].shape.sizeMm + (settings.frame ? 2 * Math.max(7, settings.sizeMm * 0.06) : 0);
      extra.append(el("p", { class: "fine", text: `About ${Math.round(size / 10)} cm across and ${tallest(parts)} cm tall. The 3MF keeps the land, trail${settings.frame ? ", frame and lettering" : ""} as separate parts, so a multi-colour printer can give each its own colour.` }));
    } else {
      const n = model.pieces.length;
      dl.append(
        btn(`All ${n} tile${n === 1 ? "" : "s"} (zip)`, "go", () =>
          save(
            zip([{ name: "where-each-tile-goes.txt", data: new TextEncoder().encode(layoutText(model)) }, ...model.pieces.flatMap((pc) => [{ name: `${base}-tile-${pc.id}.3mf`, data: to3mf(pc.parts, `${hike.title} ${pc.label}`) }, { name: `${base}-tile-${pc.id}.stl`, data: toStl(pc.parts, `${hike.title} ${pc.label}`) }])]),
            `${base}-tiles.zip`,
          ),
        ),
      );
      extra.append(
        el("ul", { class: "tiles" }, model.pieces.map((pc) => el("li", {}, el("b", { text: pc.label + (pc.around ? " · around" : " · trail") }), btn("3MF", "plain", () => save(to3mf(pc.parts, `${hike.title} ${pc.label}`), `${base}-tile-${pc.id}.3mf`)), btn("STL", "plain", () => save(toStl(pc.parts, `${hike.title} ${pc.label}`), `${base}-tile-${pc.id}.stl`))))),
        el("p", { class: "fine", text: "Each tile covers 10 km across, and its height starts from sea level, so tiles from any of your hikes join up when printed at the same size and height. The tile number is its place on the grid." }),
      );
    }
  }
  refresh();
  build();
}

function tallest(parts) {
  let z = 0;
  for (const p of parts) for (let i = 2; i < p.positions.length; i += 3) z = Math.max(z, p.positions[i]);
  return (z / 10).toFixed(1);
}

function save(bytes, name) {
  const a = el("a", { href: URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" })), download: name });
  document.body.append(a);
  a.click();
  setTimeout(() => (URL.revokeObjectURL(a.href), a.remove()), 1000);
}

// ---- The 3D view ----

function setupView(view) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  view.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 4 / 3, 1, 5000);
  camera.up.set(0, 0, 1);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445544, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(-300, -200, 500);
  scene.add(sun);
  const group = new THREE.Group();
  scene.add(group);
  const resize = () => {
    const w = view.clientWidth, h = view.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(view);
  resize();
  let first = true, shown = 0;
  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
  return {
    show(pieces) {
      if (pieces.length !== shown) first = true; // more or fewer tiles: frame the whole lot again
      shown = pieces.length;
      for (const m of group.children) m.geometry.dispose();
      group.clear();
      for (const pc of pieces)
        for (const p of pc.parts) {
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.BufferAttribute(p.positions, 3));
          g.setIndex(new THREE.BufferAttribute(p.index, 1));
          g.computeVertexNormals();
          const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: pc.around ? new THREE.Color(p.color).lerp(new THREE.Color("#ffffff"), 0.18) : p.color, roughness: 0.85, flatShading: p.name !== "Terrain" }));
          mesh.position.set(pc.offset[0], pc.offset[1], 0);
          group.add(mesh);
        }
      const box3 = new THREE.Box3().setFromObject(group);
      const c = box3.getCenter(new THREE.Vector3()), r = box3.getSize(new THREE.Vector3()).length() / 2;
      controls.target.copy(c);
      if (first) {
        camera.position.set(c.x, c.y - r * 1.75, c.z + r * 1.55);
        first = false;
      }
      camera.near = r / 50;
      camera.far = r * 20;
      camera.updateProjectionMatrix();
    },
  };
}

start().catch((e) => show(el("p", { class: "err", text: `Something went wrong: ${e instanceof Error ? e.message : e}` })));
