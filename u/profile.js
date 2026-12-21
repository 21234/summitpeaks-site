// The web profile page. It asks the database for one person's public card
// (function web_profile, migration 33 in the app). The key below is Summit's
// public one: it's in every copy of the app, and only opens what's public.
(function () {
  var API = "https://iwztddbwlsdfraxucrkd.supabase.co", KEY = "sb_publishable_oZc2qHFcCZnAsZzV0RcZ3g_EsoRzWaf";
  var box = document.getElementById("profile");
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function say(title, text) {
    box.replaceChildren(el("h1", "", title), el("p", "lede", text));
  }
  var who = decodeURIComponent(location.search.slice(1).split("&")[0]).replace(/^@|=$/g, "").toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(who)) return say("Hike with friends on Summit", "This link doesn't have a username in it. Ask your friend to share it again from Me \u203a Invite a friend.");
  var open = document.getElementById("p-open");
  open.href = "summit://u/" + who;

  function show(p) {
    if (!p) return say("We can't find that person", "@" + who + " may have changed their username or closed their account.");
    open.hidden = false;
    document.title = p.name + " on Summit";
    var parts = [];
    var pic;
    if (/^https:\/\/[a-z0-9]+\.supabase\.co\/storage\/v1\/object\/public\/avatars\//.test(p.avatar || "")) {
      pic = el("img", "p-pic");
      pic.src = p.avatar;
      pic.alt = "";
    } else pic = el("div", "p-pic", p.name.replace(/^@/, "").charAt(0).toUpperCase());
    parts.push(pic, el("h1", "", p.name), el("p", "lede", "@" + p.username));
    if (!p.public) {
      parts.push(el("p", "", "Open the app to follow " + p.name + " and hike together."));
      return box.replaceChildren.apply(box, parts);
    }
    if (p.bio) parts.push(el("p", "p-bio", p.bio));
    var n = p.peak_count;
    parts.push(el("p", "p-count", n ? n + (n === 1 ? " peak climbed" : " peaks climbed") : "No peaks yet"));
    if (p.badges.length) {
      parts.push(el("h2", "", "Badges"));
      var b = el("ul", "p-chips");
      p.badges.forEach(function (x) { b.append(el("li", "", (x.icon ? x.icon + " " : "") + x.name)); });
      parts.push(b);
    }
    if (p.peaks.length) {
      parts.push(el("h2", "", "Peaks"));
      var l = el("ul", "p-chips");
      p.peaks.forEach(function (x) { l.append(el("li", "", x)); });
      if (n > p.peaks.length) l.append(el("li", "", "and " + (n - p.peaks.length) + " more"));
      parts.push(l);
    }
    box.replaceChildren.apply(box, parts);
  }

  fetch(API + "/rest/v1/rpc/web_profile", {
    method: "POST",
    headers: { apikey: KEY, Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ p_username: who }),
  })
    .then(function (r) { if (!r.ok) throw 0; return r.json(); })
    .then(show)
    .catch(function () {
      open.hidden = false;
      say("Couldn't load this profile", "Check your connection and reload the page. If you have Summit, you can still open @" + who + " in the app.");
    });
})();
