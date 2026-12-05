(() => {
const h = (tag, attrs, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "class") e.className = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) e.setAttribute(k, v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c.nodeType ? c : document.createTextNode(c));
  return e;
};
window.h = h;
const app = document.getElementById("app");
const SEC = { game: ["Games", "/all-games/games/"], app: ["Apps", "/apps/"], movie: ["Movies", "/cinema/movies/"], show: ["Shows", "/cinema/shows/"], anime: ["Anime", "/cinema/anime/"] };
const itemPath = (it) => SEC[it.type][1] + it.slug + "/";
window.itemPath = itemPath;
window.SEC = SEC;
let SITE = null;
window.getSite = () => SITE;
window.setSite = (s) => { SITE = s; };

const trimDate = (d) => (d || "").split(",")[0].split("/").map((x) => String(parseInt(x, 10) || x)).join("/");
const linkify = (t) => {
  const out = [];
  let last = 0;
  for (const m of t.matchAll(/https?:\/\/[^\s<>"']+/g)) {
    out.push(t.slice(last, m.index));
    out.push(h("a", { href: m[0], target: "_blank", rel: "noopener" }, m[0]));
    last = m.index + m[0].length;
  }
  out.push(t.slice(last));
  return out;
};
// truffled.lol is blocked on a lot of school networks, so its cover pictures load through our own address
const picUrl = (u) => { try { const x = new URL(u); return x.hostname === "truffled.lol" ? "/px/truffled.lol" + x.pathname + x.search : u; } catch { return u; } };
const initials = (t) => t.replace(/[^A-Za-z ]/g, "").split(" ").filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "★";
const card = (it) => h("a", { class: "card", href: itemPath(it) },
  h("div", { class: "pic", style: it.img ? `background-image:url("${picUrl(it.img).replace(/"/g, "%22")}")` : null }, it.img ? "" : initials(it.title)),
  h("div", { class: "t" }, it.title));
const tileFor = (it) => h("a", { class: "gtile", href: itemPath(it), title: it.title, "aria-label": it.title },
  it.img ? h("img", { src: picUrl(it.img), alt: it.title, loading: "lazy", decoding: "async", onerror: (e) => { e.target.replaceWith(h("span", {}, it.title)); } }) : h("span", {}, it.title));
const btn = (label, href, ext) => h("a", { class: "btn", href, ...(ext ? { target: "_blank", rel: "noopener" } : {}) }, label);

// Google Drive share links -> embeddable player links
const embed = (u) => {
  if (!u) return u;
  // gn-math game pages wrap the game in their own pink header bar. gnmap.js knows the address of
  // the bare game for each id, so load that instead (falls back to the normal page if an id is new).
  const gm = u.match(/^https:\/\/gn-math\.dev\/games\.html\?id=(\d+)\s*$/);
  if (gm && window.GNMAP && window.GNMAP[gm[1]]) return "https://gn-math.dev/s/" + window.GNP + window.GNMAP[gm[1]] + "/?__gn_view=1";
  let m = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/) || u.match(/drive\.google\.com\/(?:open|uc)\?[^#]*id=([\w-]+)/);
  return m ? "https://drive.google.com/file/d/" + m[1] + "/preview" : u;
};

// gn-math.dev is left out: its pages build their own game frame and break when proxied (the game's
// code shows up as text), so those games always load straight from gn-math.dev, whatever the proxy flag says.
const canProxy = (u) => { try { const x = new URL(u); return x.protocol === "https:" && !/(^|\.)(drive\.google\.com|youtube\.com|youtu\.be|gn-math\.dev)$/.test(x.hostname); } catch { return false; } };
const viaProxy = (u) => { const x = new URL(u); return "/px/" + x.hostname + x.pathname + x.search; };

// "Doesn't work?" button + little form under the player
const REASONS = [["wont-load", "Won't load"], ["black-screen", "Black / white screen"], ["laggy", "Super laggy"], ["blocked", "Blocked at my school"], ["controls", "Controls don't work"], ["other", "Something else"]];
function reportBtn(it) {
  const key = "adless_rep_" + it.type + "-" + it.slug;
  let recent = false;
  try { recent = Date.now() - +(localStorage.getItem(key) || 0) < 6 * 3600e3; } catch {}
  const b = h("button", { class: "btn rep", type: "button" }, recent ? "Reported ✓" : "Doesn't work?");
  if (recent) b.disabled = true;
  b.addEventListener("click", () => {
    const old = b.parentNode.parentNode.querySelector(".repbox");
    if (old) { old.remove(); return; }
    let reason = "";
    const msg = h("p", { class: "repmsg" });
    const send = h("button", { class: "btn", type: "button", disabled: true }, "Send report");
    const opts = h("div", { class: "pills", role: "radiogroup", "aria-label": "What's wrong?" }, REASONS.map(([v, label]) =>
      h("button", { type: "button", class: "pill", role: "radio", "aria-checked": "false", onclick: (e) => {
        reason = v; send.disabled = false;
        opts.querySelectorAll(".pill").forEach((p) => { p.classList.toggle("on", p === e.currentTarget); p.setAttribute("aria-checked", String(p === e.currentTarget)); });
      } }, label)));
    const note = h("input", { class: "filter", maxlength: "200", placeholder: "Anything else? (optional)", "aria-label": "Extra details" });
    const box = h("div", { class: "repbox" }, h("p", { class: "lead" }, "What's wrong with " + it.title + "?"), opts, note,
      h("div", { class: "bar" }, send, h("button", { class: "btn", type: "button", onclick: () => box.remove() }, "Cancel")), msg);
    send.addEventListener("click", async () => {
      send.disabled = true; msg.textContent = "Sending…";
      try {
        const r = await fetch("/api/report", { method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ type: it.type, slug: it.slug, reason, note: note.value, ep: it.ep || "" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || "Couldn't send it. Try again later.");
        try { localStorage.setItem(key, String(Date.now())); } catch {}
        box.replaceChildren(h("p", { class: "lead" }, "Thanks! We'll take a look."));
        b.textContent = "Reported ✓"; b.disabled = true;
        setTimeout(() => box.remove(), 4000);
      } catch (e) { msg.textContent = e.message; send.disabled = false; }
    });
    b.parentNode.after(box);
  });
  return b;
}

function player(it) {
  const direct = it.html ? "/api/game/" + it.type + "-" + it.slug : embed(it.url);
  if (!direct) return h("p", { class: "empty" }, "This one isn't set up yet. Check back soon.");
  const proxiable = !it.html && canProxy(direct);
  const cur = () => (proxiable && it.proxy ? viaProxy(direct) : direct);
  // a proxied game runs on our own address, so it could read what this tab has stored.
  // forget the editor password before loading one, and remember that one ran (see route()).
  if (proxiable && it.proxy) {
    try { sessionStorage.removeItem("adless_admin_pw"); sessionStorage.removeItem("adless_admin_last"); } catch {}
    window.__pxUsed = true;
  }
  const proxySandbox = "allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-forms allow-modals allow-downloads";
  const f = h("iframe", { src: cur(), ...(it.html ? { sandbox: "allow-scripts allow-pointer-lock allow-popups allow-forms allow-modals allow-downloads" } : (proxiable && it.proxy ? { sandbox: proxySandbox } : {})), allow: "fullscreen; gamepad; autoplay; clipboard-write", allowfullscreen: "", referrerpolicy: "no-referrer", title: it.title });
  // give the game the keyboard. an iframe often doesn't take focus on its own, so Space or the
  // arrow keys scroll the page instead of reaching the game.
  const focusGame = () => { try { f.focus(); f.contentWindow && f.contentWindow.focus(); } catch {} };
  f.addEventListener("load", () => { focusGame(); setTimeout(focusGame, 400); });
  const GAME_KEYS = new Set([" ", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
  const forward = (e) => {
    if (!document.contains(f)) { document.removeEventListener("keydown", forward, true); document.removeEventListener("keyup", forward, true); return; }
    const t = e.target;
    if (t && t !== document.body && t !== document.documentElement && /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(t.tagName || "")) return;
    if (e.isTrusted === false) return;
    if (GAME_KEYS.has(e.key)) e.preventDefault();      // don't scroll the page while playing
    try {                                              // same-origin games only; others throw and are skipped
      const w = f.contentWindow, d = f.contentDocument;
      if (!w || !d || d.hasFocus()) return;            // the game already has the key
      const ne = new KeyboardEvent(e.type, { key: e.key, code: e.code, keyCode: e.keyCode, which: e.which, shiftKey: e.shiftKey, ctrlKey: e.ctrlKey, altKey: e.altKey, repeat: e.repeat, bubbles: true, cancelable: true });
      (d.activeElement || d.body || d).dispatchEvent(ne);
    } catch {}
  };
  document.addEventListener("keydown", forward, true);
  document.addEventListener("keyup", forward, true);
  // proxied games run on our address, so we can see when the proxy itself failed (its error text instead of a
  // game) and offer to load the game straight from its own site.
  const fb = h("div", { class: "repmsg", style: "display:none;margin:8px 0" }, "The proxy couldn't load this game. ",
    h("button", { class: "btn", onclick: () => { fb.style.display = "none"; f.removeAttribute("sandbox"); f.src = direct; } }, "Try without the proxy"));
  if (proxiable && it.proxy) {
    f.addEventListener("load", () => {
      try {
        const d = f.contentDocument, t = ((d && d.body && d.body.innerText) || "").trim();
        if (t.length < 400 && /isn't set up for the proxy|Couldn't reach|exceeded resource limits|Redirected to a host|Bad redirect|Error 1\d{3}|Bad gateway|Service Unavailable|^(404|not found)/i.test(t)) fb.style.display = "";
      } catch {}
    });
  }
  return h("div", { class: "player", onpointerdown: focusGame }, f, fb,
    h("div", { class: "bar" },
      h("button", { class: "btn", onclick: () => (f.requestFullscreen || f.webkitRequestFullscreen || (() => {})).call(f) }, "Fullscreen"),
      h("button", { class: "btn", onclick: () => {
        const w = window.open("about:blank", "_blank");
        if (!w) { alert("Your browser blocked the pop-up. Allow pop-ups for this site and try again."); return; }
        const d = w.document;
        d.title = "about:blank";
        d.body.style.cssText = "margin:0;background:#000;height:100vh";
        const fr = d.createElement("iframe");
        fr.src = new URL(cur(), location.href).href;
        fr.allow = "fullscreen; gamepad; autoplay; clipboard-write";
        fr.setAttribute("allowfullscreen", "");
        fr.style.cssText = "border:0;width:100%;height:100%";
        d.body.append(fr);
      } }, "Open in about:blank"),
      reportBtn(it)));
}

// Random game picker: a cover that keeps switching between games, and a button that opens one at random
const randomPicker = () => {
  const pool = SITE.items.filter((i) => i.type === "game" && i.img);
  if (!pool.length) return null;
  const rnd = (not) => { let g; for (let n = 0; n < 8; n++) { g = pool[Math.floor(Math.random() * pool.length)]; if (g !== not) break; } return g; };
  let cur = rnd(), spinning = false, timer = 0;
  const img = h("img", { class: "rimg", alt: "", decoding: "async" });
  const name = h("div", { class: "rname" });
  const frame = h("div", { class: "rframe" }, img);
  const show = (g) => { cur = g; img.src = picUrl(g.img); name.textContent = g.title; };
  img.onerror = () => { if (!spinning) show(rnd(cur)); };
  const preload = (g) => { const p = new Image(); p.src = picUrl(g.img); };
  const go = () => {
    if (spinning) return;
    spinning = true; clearInterval(timer); frame.classList.add("spin");
    const final = rnd(cur); let n = 0;
    const tick = () => {
      n++;
      if (n >= 14) { show(final); frame.classList.remove("spin"); setTimeout(() => { history.pushState(null, "", itemPath(final)); route(); window.scrollTo(0, 0); }, 450); return; }
      show(rnd(cur)); setTimeout(tick, 60 + n * 14);
    };
    tick();
  };
  const el = h("div", { class: "rpick" }, frame, name,
    h("button", { type: "button", class: "btn rbtn", onclick: go }, "🎲 Play a random game"));
  show(cur);
  let nxt = rnd(cur); preload(nxt);
  timer = setInterval(() => {
    if (!el.isConnected) { clearInterval(timer); return; }
    if (spinning || document.hidden) return;
    show(nxt); nxt = rnd(cur); preload(nxt);
  }, 1800);
  return el;
};

const pages = {
  home() {
    const latest = SITE.updates[0] ? trimDate(SITE.updates[0].date) : "";
    return h("div", { class: "hero" },
      randomPicker(),
      h("h1", {}, "Welcome to", h("br"), "Adless"),
      h("p", { class: "lead", style: "margin-top:34px" }, "some games won't work report it", h("br"), "We used to have 100% adless games but now its like 90% and 10% :c"),
      h("p", { class: "lead", style: "margin:20px 0 90px" }, "when it happens Also I can't add roblox sry :("),
      h("div", { class: "btnrow two" }, btn("Games", "/all-games/"), btn("UPDATES." + (latest ? " Latest: " + latest : ""), "/updates/")),
      h("div", { class: "btnrow three" }, btn("ADD A GAME", "/add-a-game/"), btn("Cinema", "/cinema/"), btn("APPS", "/apps/")));
  },
  updates() {
    return h("div", {}, h("h1", {}, "UPDATES"), h("div", { style: "height:30px" }),
      SITE.updates.map((u) => h("div", { class: "upd" }, h("b", {}, u.date), h("p", {}, linkify(u.text)))),
      SITE.discord ? h("div", { class: "upd" }, h("b", {}, "Community"), h("p", {}, "Discord for updates, announcements and suggestions: ", h("a", { href: SITE.discord, target: "_blank", rel: "noopener" }, SITE.discord))) : null);
  },
  allGames(genre) {
    const games = SITE.items.filter((i) => i.type === "game");
    const gs = (g) => g.genres || [];
    const grid = h("div", { class: "ggrid tight" });
    const cnt = h("p", { class: "gcount" });
    const head = h("h1", { class: "gh" });
    const f = h("input", { class: "filter", type: "search", placeholder: "Filter games…", "aria-label": "Filter games" });
    // text genre picker under the filter box; only genres that actually have games, with counts
    const pills = h("div", { class: "pills", role: "group", "aria-label": "Genre" });
    const withGames = SITE.genres.filter((x) => games.some((g) => gs(g).includes(x)));
    const pick = (x) => {
      genre = x || undefined;
      history.replaceState(null, "", genre ? "/all-games/genres/" + slug(genre) + "/" : "/all-games/");
      draw();
    };
    const drawPills = () => pills.replaceChildren(
      h("button", { type: "button", class: "pill" + (!genre ? " on" : ""), "aria-pressed": String(!genre), onclick: () => pick(null) }, `All (${games.length})`),
      ...withGames.map((x) => h("button", { type: "button", class: "pill" + (genre === x ? " on" : ""), "aria-pressed": String(genre === x), onclick: () => pick(x) },
        `${x} (${games.filter((g) => gs(g).includes(x)).length})`)));
    // draw the grid in batches so hundreds of covers don't all start loading at once
    let io = null;
    const fill = (list) => {
      if (io) io.disconnect();
      if (!list.length) { grid.replaceChildren(h("p", { class: "empty" }, "No games found.")); return; }
      const STEP = 60; let i = 0;
      grid.replaceChildren();
      const next = () => {
        grid.append(...list.slice(i, i + STEP).map(tileFor)); i += STEP;
        if (io) io.disconnect();
        if (i < list.length && io) io.observe(grid.lastElementChild);
      };
      if ("IntersectionObserver" in window) io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) next(); }, { rootMargin: "900px" });
      next();
      if (!io) while (i < list.length) next();
    };
    const draw = () => {
      const v = f.value.trim().toLowerCase();
      const inGenre = games.filter((g) => !genre || gs(g).includes(genre));
      const list = inGenre.filter((g) => g.title.toLowerCase().includes(v));
      head.textContent = genre || "ALL GAMES";
      cnt.textContent = v ? `${list.length} of ${inGenre.length} games` : `${inGenre.length} game${inGenre.length === 1 ? "" : "s"}`;
      fill(list);
      drawPills();
    };
    f.addEventListener("input", draw);
    draw();
    return h("div", {}, genre ? null : randomPicker(), head, cnt, f, withGames.length ? pills : null, grid);
  },
  genres() {
    const tile = (label, href, img) => h("a", { class: "gtile", href, title: label, "aria-label": label },
      img ? h("img", { src: img, alt: label, onerror: (e) => { e.target.replaceWith(h("span", {}, label)); } }) : h("span", {}, label));
    return h("div", {}, h("h1", { class: "gh" }, "Select Genre"),
      h("div", { class: "ggrid" },
        tile("ALL GAMES", "/all-games/", "/genres/all-games.png"),
        SITE.genres.map((g) => tile(g, "/all-games/genres/" + slug(g) + "/", "/genres/" + slug(g) + ".png"))));
  },
  apps() {
    return h("div", {}, h("h1", {}, "APPS"),
      h("div", { class: "ggrid tight" }, SITE.items.filter((i) => i.type === "app").map(tileFor)));
  },
  addGame() {
    return h("div", { class: "hero" }, h("h1", {}, "ADD A GAME/Report a Bug"), h("div", { style: "height:40px" }),
      h("div", { class: "btnrow", style: "max-width:520px" }, btn("SUGGEST A GAME/REPORT A BUG", SITE.addGameForm || "#", true)));
  },
  cinema(only) {
    const sec = (title, type, limit, more) => { const all = SITE.items.filter(i=>i.type===type); const l = limit ? all.slice(0,limit) : all; if(!l.length) return null;
        return h("div",{class:"ggrid cin"}, h("h2",{class:"ch"},title), l.map(tileFor), more && all.length>l.length ? h("div",{}, btn("Load More", more)) : null); };
      if (only) {
      const m = { movies: ["Movies", "movie"], shows: ["Shows", "show"], anime: ["Anime", "anime"] }[only];
      return h("div", {}, h("h1", { class: "gh" }, m[0]), h("div", { class: "ggrid cin tight" }, SITE.items.filter((i) => i.type === m[1]).map(tileFor)));
    }
    return h("div", {}, h("h1", {}, "Cinema"),
      SITE.addMovieForm ? h("div", { class: "btnrow", style: "max-width:260px;margin:20px auto 0" }, btn("Add a Movie", SITE.addMovieForm, true)) : null,
      sec("MOVIES", "movie", 5, "/cinema/movies/"), sec("SHOWS", "show", 5, "/cinema/shows/"), sec("Anime", "anime", 5, "/cinema/anime/"));
  },
  credits() {
    return h("div", {}, h("h1", {}, "Credits"), h("div", { style: "height:30px" }),
      SITE.credits.map((c) => h("div", { class: "credit" }, h("h2", {}, c.name),
        c.youtube ? h("iframe", { src: "https://www.youtube-nocookie.com/embed/" + c.youtube, allowfullscreen: "", loading: "lazy", title: c.name }) : null)));
  },
  item(it) {
    const eps = it.episodes || [];
    if (!eps.length) return h("div", {}, h("h1", {}, it.title), player(it));
    let cur = 0;
    const holder = h("div", {});
    const list = h("div", { class: "eps" });
    const label = h("p", { class: "lead" });
    const go = (i) => { cur = Math.max(0, Math.min(eps.length - 1, i)); draw(); };
    const draw = () => {
      const e = eps[cur];
      label.textContent = (e.season ? e.season + " · " : "") + (e.title || "Episode " + (cur + 1));
      holder.replaceChildren(player({ ...it, url: e.url, html: false, title: it.title + " " + (e.title || ""), ep: (e.season ? e.season + " · " : "") + (e.title || "Episode " + (cur + 1)) }),
        h("div", { class: "btnrow", style: "max-width:420px;margin:18px auto 0" },
          cur > 0 ? h("button", { class: "btn", onclick: () => go(cur - 1) }, "‹ Previous") : null,
          cur < eps.length - 1 ? h("button", { class: "btn", onclick: () => go(cur + 1) }, "Next ›") : null));
      let last = null; const kids = [];
      eps.forEach((x, i) => {
        if ((x.season || "") !== last) { last = x.season || ""; if (last) kids.push(h("h3", { class: "ep-s" }, last)); }
        kids.push(h("button", { class: "ep" + (i === cur ? " on" : ""), onclick: () => { go(i); window.scrollTo({ top: 0, behavior: "smooth" }); } }, x.title || "Episode " + (i + 1)));
      });
      list.replaceChildren(...kids);
    };
    draw();
    return h("div", {}, h("h1", {}, it.title), label, holder, list);
  },
};
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

function route() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  document.querySelectorAll("nav a[data-p]").forEach((a) => {
    const p = a.dataset.p;
    a.classList.toggle("on", p === "/" ? path === "/" : path === p || path.startsWith(p + "/"));
  });
  document.getElementById("nav").classList.remove("open");
  let el, title = "Adless Games (Reborn)";
  if (path === "/admin") {
    // after a proxied game has run in this tab, open the editor in a completely fresh page so
    // nothing the game's scripts may have changed in this page can touch the editor
    if (window.__pxUsed) { location.reload(); return; }
    app.replaceChildren(h("p", { class: "empty" }, "Loading editor…"));
    const go = () => window.renderAdmin(app);
    if (window.renderAdmin) go();
    else { const s = h("script", { src: "/admin.js" }); s.onload = go; document.body.append(s); }
    document.title = "Editor - " + title;
    return;
  }
  const m = (re) => path.match(re);
  let r;
  if (path === "/" || path === "/home") el = pages.home();
  else if (path === "/updates") el = pages.updates();
  else if (path === "/all-games") el = pages.allGames();
  else if (path === "/all-games/genres") el = pages.genres();
  else if ((r = m(/^\/all-games\/genres\/([^/]+)$/))) {
    const g = SITE.genres.find((x) => slug(x) === r[1]);
    el = g ? pages.allGames(g) : null;
  } else if (path === "/apps") el = pages.apps();
  else if (path === "/add-a-game") el = pages.addGame();
  else if (path === "/cinema") el = pages.cinema();
  else if ((r = m(/^\/cinema\/(movies|shows|anime)$/))) el = pages.cinema(r[1]);
  else if (path === "/credits") el = pages.credits();
  else {
    const hit = SITE.items.find((i) => itemPath(i).replace(/\/$/, "") === path.replace(/^(\/)adm\//, "/"));
    if (hit) { el = pages.item(hit); title = hit.title + " - " + title; }
  }
  if (!el) el = h("div", {}, h("h1", {}, "Page not found"), h("p", { class: "empty" }, "That page doesn't exist. ", h("a", { href: "/" }, "Go home")));
  app.replaceChildren(el);
  document.title = title;
  window.scrollTo(0, 0);
}
window.route = route;

document.addEventListener("click", (e) => {
  const a = e.target.closest("a[href]");
  if (!a || a.target || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin || u.pathname.startsWith("/api/")) return;
  e.preventDefault();
  history.pushState(null, "", u.pathname + u.search);
  route();
});
addEventListener("popstate", route);

// search
const sbtn = document.getElementById("sbtn"), box = document.getElementById("search"), q = document.getElementById("q"), res = document.getElementById("results");
const closeSearch = () => { box.classList.remove("open"); res.style.display = "none"; q.value = ""; };
sbtn.onclick = () => { box.classList.add("open"); q.focus(); };
document.getElementById("sx").onclick = closeSearch;
addEventListener("keydown", (e) => { if (e.key === "Escape") closeSearch(); });
q.addEventListener("input", () => {
  const v = q.value.trim().toLowerCase();
  if (!v || !SITE) { res.style.display = "none"; return; }
  const hits = SITE.items.filter((i) => i.title.toLowerCase().includes(v)).slice(0, 12);
  res.replaceChildren(...(hits.length ? hits.map((i) => h("a", { href: itemPath(i), onclick: closeSearch }, i.title, h("small", {}, SEC[i.type][0]))) : [h("a", { href: "#", onclick: (e) => e.preventDefault() }, "No results")]));
  res.style.display = "block";
});
document.getElementById("mbtn").onclick = () => document.getElementById("nav").classList.toggle("open");

fetch("/api/site").then((r) => r.json()).then((s) => { SITE = s; route(); })
  .catch(() => { app.replaceChildren(h("p", { class: "empty" }, "Couldn't load the site. Refresh to try again.")); });
})();
