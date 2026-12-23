// Home page only: the phone's feature tabs, scroll-in animations and the small peak map.
// Without this file the phone still swipes and every feature is still readable.
(() => {
  "use strict";
  document.documentElement.classList.add("js");
  const calm = matchMedia("(prefers-reduced-motion: reduce)");

  // --- Phone: the screens are a swipeable strip; tabs and swipes keep each other in step. ---
  const strip = document.querySelector(".show .screens");
  const tabs = [...document.querySelectorAll(".show .tab")];
  const dots = [...document.querySelectorAll(".show .dots i")];
  const cap = document.querySelector(".show .cap");
  const bar = document.querySelector(".tabs");
  let current = -1;

  function mark(i) {
    if (i === current) return;
    current = i;
    tabs.forEach((t, n) => (n === i ? t.setAttribute("aria-current", "true") : t.removeAttribute("aria-current")));
    dots.forEach((d, n) => d.classList.toggle("on", n === i));
    cap.textContent = tabs[i].querySelector("span").textContent;
    // Phones: keep the chosen chip in view, without moving the page.
    if (bar.scrollWidth > bar.clientWidth) {
      const t = tabs[i];
      bar.scrollTo({ left: t.offsetLeft - (bar.clientWidth - t.offsetWidth) / 2, behavior: calm.matches ? "auto" : "smooth" });
    }
  }

  // While a tab's slide is running, ignore the screens it passes on the way.
  let target = null;
  let settle = 0;
  function show(i) {
    target = i;
    mark(i);
    strip.querySelectorAll("img[loading=lazy]").forEach((m) => (m.loading = "eager"));
    strip.scrollTo({ left: i * strip.clientWidth, behavior: calm.matches ? "auto" : "smooth" });
    clearTimeout(settle);
    settle = setTimeout(() => (target = null), 900);
  }
  strip.addEventListener("scroll", () => {
    const i = Math.max(0, Math.min(tabs.length - 1, Math.round(strip.scrollLeft / strip.clientWidth)));
    if (target !== null && i !== target) return;
    mark(i);
  }, { passive: true });
  strip.addEventListener("pointerdown", () => (target = null));
  addEventListener("resize", () => strip.scrollTo({ left: current * strip.clientWidth, behavior: "instant" }));

  let hover = 0;
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => show(i));
    t.addEventListener("pointerenter", (e) => {
      if (e.pointerType !== "mouse") return;
      clearTimeout(hover);
      hover = setTimeout(() => i !== current && show(i), 140);
    });
    t.addEventListener("pointerleave", () => clearTimeout(hover));
  });
  mark(0);

  // --- Gentle fade-in as sections scroll into view. ---
  const seen = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add("in");
    seen.unobserve(e.target);
  }), { rootMargin: "0px 0px -8% 0px" });
  document.querySelectorAll(".reveal").forEach((e) => seen.observe(e));

  // --- Small live map. The map program only downloads when you scroll near it. ---
  const PEAKS = [
    ["Mount Barney East Peak", 1351, "Scenic Rim", 152.69844, -28.28059],
    ["Mount Maroon", 966, "Scenic Rim", 152.72852, -28.2094],
    ["Mount Superbus", 1371, "Main Range", 152.46034, -28.21845],
    ["Mount Mitchell", 1168, "Main Range", 152.39972, -28.06306],
    ["Mount Greville", 772, "Scenic Rim", 152.50267, -28.07451],
    ["Flinders Peak", 679, "Ipswich", 152.81016, -27.81263],
    ["Mount Ngungun", 253, "Glass House Mountains", 152.93501, -26.89978],
    ["Mount Coolum", 208, "Sunshine Coast", 153.0843, -26.56164],
    ["Mount Cooroora", 439, "Noosa hinterland", 152.83796, -26.37119],
    ["Mount Tempest", 285, "Moreton Island", 153.40377, -27.14182],
  ];
  const box = document.getElementById("peakmap");
  const chips = document.getElementById("peakchips");
  const metres = (m) => `${m.toLocaleString("en-AU")} m`;

  function load() {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "/vendor/maplibre/maplibre-gl.css";
    const js = document.createElement("script");
    js.src = "/vendor/maplibre/maplibre-gl.js";
    js.onload = () => { try { start(window.maplibregl); } catch { failed(); } };
    js.onerror = failed;
    document.head.append(css, js);
  }
  function failed() {
    box.innerHTML = '<p class="map-note">The map couldn\'t load here. It works in the app.</p>';
    chips.textContent = "";
  }
  function start(gl) {
    box.textContent = "";
    const dark = matchMedia("(prefers-color-scheme: dark)").matches;
    const map = new gl.Map({
      container: box,
      style: `https://tiles.openfreemap.org/styles/${dark ? "dark" : "liberty"}`,
      bounds: [[152.25, -28.45], [153.6, -26.2]],
      fitBoundsOptions: { padding: 24 },
      cooperativeGestures: true, // one finger scrolls the page, two move the map
      attributionControl: { compact: true },
      maxZoom: 14,
    });
    map.addControl(new gl.NavigationControl({ showCompass: false }), "top-right");
    // The same Queensland topo map and hill shading the app uses, laid over the street map.
    // If the topo tiles can't load, the street map underneath still shows.
    map.on("load", () => {
      // Keep the credits folded behind the (i) on small screens so they don't cover the map.
      if (box.clientWidth < 600) box.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show");
      const layers = map.getStyle().layers;
      const under = layers.find((l) => l.type === "symbol")?.id;
      // Zoomed out, the plain street map reads better; from zoom 9 the topo takes over, with its own labels.
      layers.filter((l) => l.type === "symbol").forEach((l) => map.setLayerZoomRange(l.id, l.minzoom ?? 0, 9));
      map.addSource("topo", {
        type: "raster", tileSize: 256, maxzoom: 16,
        tiles: ["https://spatial-gis.information.qld.gov.au/arcgis/rest/services/Basemaps/QldMap_Topo/MapServer/tile/{z}/{y}/{x}"],
        attribution: "Topographic map © State of Queensland (QldMap Topo), CC BY 4.0",
      });
      map.addLayer({ id: "topo", type: "raster", source: "topo", minzoom: 9,
        paint: dark ? { "raster-brightness-max": 0.8, "raster-contrast": 0.05 } : {} }, under);
      map.addSource("dem", {
        type: "raster-dem", encoding: "terrarium", tileSize: 256, maxzoom: 12,
        tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
        attribution: "Terrain: Mapzen Terrain Tiles on AWS",
      });
      map.addLayer({ id: "hills", type: "hillshade", source: "dem", minzoom: 9,
        paint: { "hillshade-exaggeration": 0.45, "hillshade-shadow-color": dark ? "#000000" : "#4A524D", "hillshade-highlight-color": "#ffffff" } }, under);
    });
    const popup = new gl.Popup({ offset: 14, closeButton: false });
    const items = PEAKS.map(([name, height, area, lng, lat]) => {
      const pin = document.createElement("button");
      pin.type = "button";
      pin.className = "pin";
      pin.setAttribute("aria-label", `${name}, ${metres(height)}`);
      new gl.Marker({ element: pin }).setLngLat([lng, lat]).addTo(map);
      const chip = document.createElement("button");
      chip.type = "button";
      chip.textContent = name;
      chip.setAttribute("aria-pressed", "false");
      chips.append(chip);
      const item = { pin, chip };
      const pick = (fly) => {
        items.forEach((x) => {
          x.pin.classList.toggle("on", x === item);
          x.chip.setAttribute("aria-pressed", String(x === item));
        });
        const b = document.createElement("div");
        const t = document.createElement("b");
        t.textContent = name;
        b.append(t, `${metres(height)} · ${area}`);
        popup.setLngLat([lng, lat]).setDOMContent(b).addTo(map);
        if (fly) map.flyTo({ center: [lng, lat], zoom: 11, duration: calm.matches ? 0 : 1600 });
      };
      pin.addEventListener("click", (e) => { e.stopPropagation(); pick(false); });
      chip.addEventListener("click", () => pick(true));
      return item;
    });
  }
  if (navigator.connection?.saveData) {
    // Data saver on: ask first.
    box.innerHTML = '<p class="map-note"><button type="button" class="tab"><b>Load the map</b></button></p>';
    box.querySelector("button").addEventListener("click", load, { once: true });
  } else {
    const near = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      near.disconnect();
      load();
    }, { rootMargin: "300px" });
    near.observe(box);
  }

  // --- Phones: a "Join the free beta" bar once the top button has scrolled away (hidden from the beta section down). ---
  const stick = document.querySelector(".stick-join"), hero = document.querySelector(".hero2"), betaBox = document.getElementById("beta");
  if (stick && hero && betaBox && "IntersectionObserver" in window) {
    let past = false, atBeta = false;
    const set = () => { const on = past && !atBeta; stick.classList.toggle("on", on); stick.setAttribute("aria-hidden", on ? "false" : "true"); stick.tabIndex = on ? 0 : -1; };
    new IntersectionObserver(([e]) => { past = !e.isIntersecting && e.boundingClientRect.top < 0; set(); }).observe(hero);
    // (and from there on down, so it never covers the questions or the footer)
    new IntersectionObserver(([e]) => { atBeta = e.isIntersecting || e.boundingClientRect.top < 0; set(); }, { rootMargin: "0px 0px 200px 0px" }).observe(betaBox);
  }
})();
