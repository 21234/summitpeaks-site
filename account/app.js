// summitpeaks.au/account/: sign in with your Summit account, see your hikes, and open them on the 3D print page.
// The key below is Summit's public one (it's in every copy of the app). The database only ever
// gives a signed-in person their own hikes and check-ins.
{
  const API = "https://iwztddbwlsdfraxucrkd.supabase.co", KEY = "sb_publishable_oZc2qHFcCZnAsZzV0RcZ3g_EsoRzWaf";
  // Same storage key as the print page, so signing in here also signs you in there.
  const db = window.supabase.createClient(API, KEY, { auth: { persistSession: true, storageKey: "summit-print" } });
  const box = document.getElementById("acct");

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
  const show = (...kids) => box.replaceChildren(...kids);
  const dateText = (iso) => new Date(iso).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" });
  const kmText = (m) => `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;

  function signIn(error) {
    const email = el("input", { type: "email", id: "a-email", autocomplete: "email", required: true, placeholder: "Email" });
    const pass = el("input", { type: "password", id: "a-pass", autocomplete: "current-password", required: true, placeholder: "Password" });
    const go = el("button", { class: "go", type: "submit", text: "Sign in" });
    const note = el("p", { class: error ? "err" : "msg", text: error ?? "Use the email and password from the Summit app." });
    const form = el("form", { class: "signin", on: { submit: async (e) => {
      e.preventDefault();
      go.disabled = true;
      note.className = "msg";
      note.textContent = "Signing in…";
      const { error: err } = await db.auth.signInWithPassword({ email: email.value.trim(), password: pass.value });
      if (err) return signIn(/invalid/i.test(err.message) ? "That email and password don't match. Check them and try again." : err.message);
      home();
    } } }, note, email, pass, go);
    show(
      el("h1", { text: "Sign in" }),
      el("p", { class: "lede", text: "See your hikes and turn them into 3D prints." }),
      form,
      el("p", { class: "msg" }, "Forgot your password? Reset it from the app's sign-in screen."),
      el("p", { class: "msg" }, "No account yet? ", el("a", { href: "/#beta", text: "Join the beta" }), " and sign up in the app."),
    );
  }

  async function home() {
    show(el("h1", { text: "Your account" }), el("p", { class: "msg", text: "Loading…" }));
    const { data: s } = await db.auth.getSession();
    if (!s.session) return signIn();
    const me = s.session.user.id;
    const [p, hikes, summits, badges] = await Promise.all([
      db.from("profiles").select("username, display_name, avatar_url").eq("id", me).maybeSingle(),
      db.from("hikes").select("id, title, started_at, distance_m, climb_m, peak_id").eq("user_id", me).order("started_at", { ascending: false }).limit(200),
      db.from("summits").select("peak_id").eq("user_id", me).eq("verified", true).limit(5000),
      db.from("user_badges").select("badge_id", { count: "exact", head: true }).eq("user_id", me),
    ]);
    const prof = p.data ?? {};
    const name = prof.display_name?.trim() || (prof.username ? "@" + prof.username : "You");
    const peaks = new Set((summits.data ?? []).map((r) => r.peak_id)).size;
    const list = hikes.data ?? [];

    const ids = [...new Set(list.map((h) => h.peak_id).filter(Boolean))];
    const peakNames = new Map();
    if (ids.length) {
      const { data } = await db.from("peak_map").select("id, name").in("id", ids);
      (data ?? []).forEach((r) => peakNames.set(r.id, r.name));
    }

    let pic;
    if (/^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/avatars\//.test(prof.avatar_url || "")) {
      pic = el("img", { class: "a-pic", src: prof.avatar_url, alt: "" });
    } else pic = el("div", { class: "a-pic", text: name.replace(/^@/, "").charAt(0).toUpperCase() });

    const stat = (n, label) => el("div", {}, el("b", { text: String(n) }), el("span", { text: label }));
    const hikeRows = list.length
      ? el("ul", { class: "a-hikes" }, list.map((h) => el("li", {},
          el("div", {},
            el("b", { text: h.title?.trim() || peakNames.get(h.peak_id) || "My hike" }),
            el("span", { text: [dateText(h.started_at), kmText(h.distance_m), h.climb_m != null ? `${h.climb_m} m up` : null].filter(Boolean).join(" · ") })),
          el("a", { class: "a-print", href: `/print/?hike=${encodeURIComponent(h.id)}`, text: "3D print" }))))
      : el("p", { class: "msg" }, "No recorded hikes yet. In the app, tap ", el("b", { text: "Record a hike" }), " on the map, and they'll show up here.");

    show(
      el("div", { class: "a-head" }, pic, el("div", {}, el("h1", { text: name }), prof.username ? el("p", { class: "lede", text: "@" + prof.username }) : null)),
      el("div", { class: "a-stats" }, stat(peaks, peaks === 1 ? "peak climbed" : "peaks climbed"), stat(list.length, list.length === 1 ? "hike recorded" : "hikes recorded"), stat(badges.count ?? 0, badges.count === 1 ? "badge" : "badges")),
      el("h2", { text: "Your hikes" }),
      el("p", { class: "msg", text: "Pick one to turn it into a 3D print. Only you can see this list." }),
      hikeRows,
      el("h2", { text: "Account" }),
      el("ul", { class: "a-links" },
        prof.username ? el("li", {}, el("a", { href: `/u/?${encodeURIComponent(prof.username)}`, text: "Your public profile page" })) : null,
        el("li", {}, el("a", { href: "/print/?demo", text: "Try the 3D print maker with a sample hike" })),
        el("li", {}, el("a", { href: "/delete-account/", text: "Delete your account" }))),
      el("button", { class: "plain", on: { click: async () => (await db.auth.signOut(), signIn()) } }, "Sign out"),
    );
  }

  home().catch((e) => show(el("h1", { text: "Sign in" }), el("p", { class: "err", text: `Something went wrong: ${e.message}` })));
}
