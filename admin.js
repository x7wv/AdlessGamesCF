// Editor UI, loaded only on /admin
window.renderAdmin = function (root) {
  const h = window.h;
  const KEY = "adless_admin_pw";
  const LAST = "adless_admin_last";
  const IDLE_MS = 15 * 60 * 1000; // auto-forget the password after 15 minutes of no activity
  let pw = "";
  try {
    const last = +(sessionStorage.getItem(LAST) || 0);
    if (last && Date.now() - last > IDLE_MS) { sessionStorage.removeItem(KEY); sessionStorage.removeItem(LAST); }
    else pw = sessionStorage.getItem(KEY) || "";
  } catch {}
  const touch = () => { try { sessionStorage.setItem(LAST, String(Date.now())); } catch {} };
  if (pw) touch();
  ["click", "keydown", "input"].forEach((ev) => root.addEventListener(ev, () => { if (pw) touch(); }));
  let data = null;      // working copy
  let dirty = false;
  let tab = "items";
  let typeFilter = "game", query = "", onlyMissing = false;
  let linkFilter = "", proxyFilter = "all";
  let onlyNoGenre = false;
  let genreToAssign = "";
  let showDupes = false;
  let selected = new Set();
  const keyOf = (i) => i.type + "|" + i.slug;
  const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
  const normTitle = (t) => (t || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  // items that share a normalized title or an identical link with at least one other item
  // (across every type, not just the one you're currently filtered to) — Map item -> reasons[]
  function findDupes() {
    const byTitle = new Map(), byUrl = new Map();
    const push = (map, key, it) => { if (!map.has(key)) map.set(key, []); map.get(key).push(it); };
    for (const it of data.items) {
      const nt = normTitle(it.title);
      if (nt) push(byTitle, nt, it);
      const u = (it.url || "").trim().toLowerCase().replace(/\/+$/, "");
      if (u) push(byUrl, u, it);
    }
    const flagged = new Map();
    for (const arr of byTitle.values()) if (arr.length > 1) for (const it of arr) flagged.set(it, [...(flagged.get(it) || []), "title"]);
    for (const arr of byUrl.values()) if (arr.length > 1) for (const it of arr) flagged.set(it, [...(flagged.get(it) || []), "link"]);
    return flagged;
  }
  let imgs = null;

  const style = h("style", {}, `
  .ad{max-width:1000px;margin:0 auto;font-size:15px}
  .ad h1{font-size:32px;line-height:44px}
  .ad .tabs{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:18px 0}
  .ad .tabs button{background:#111;color:#fff;border:1px solid #444;padding:8px 16px;cursor:pointer;font:600 14px Poppins,sans-serif}
  .ad .tabs button.on{background:#ebe0d7;color:#1c1c1c;border-color:#ebe0d7}
  .ad input,.ad select,.ad textarea{background:#111;color:#fff;border:1px solid #444;padding:9px 11px;font:400 15px Poppins,sans-serif;width:100%}
  .ad textarea{min-height:110px;resize:vertical}
  .ad label{display:block;margin:12px 0 4px;color:#bbb;font-size:13px}
  .ad .row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
  .ad .row>*{flex:1;min-width:140px;width:auto}
  .ad .b{background:#ebe0d7;color:#1c1c1c;border:0;padding:9px 18px;font:600 14px Poppins,sans-serif;cursor:pointer;flex:none;width:auto;min-width:0}
  .ad .b.g{background:#222;color:#fff;border:1px solid #555}
  .ad a.b{text-decoration:none;display:inline-block}
  .ad .b.r{background:#5a1d1d;color:#fff}
  .ad .item{display:flex;gap:12px;align-items:center;border-bottom:1px solid #222;padding:8px 4px}
  .ad .item .th{width:64px;height:40px;background:#222 center/cover;flex:none}
  .ad .item .nm{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .ad .ok{color:#7ddc8f;font-size:12px;flex:none}.ad .no{color:#e7a35b;font-size:12px;flex:none}
  .ad .save{position:sticky;top:0;z-index:15;background:#000;border-bottom:1px solid #333;padding:10px 0;display:flex;gap:12px;align-items:center;justify-content:center}
  .ad .msg{font-size:14px}.ad .err{color:#ff8b8b}.ad .good{color:#7ddc8f}
  .ad .modal{position:fixed;inset:0;background:#000c;z-index:50;overflow:auto;padding:20px}
  .ad .panel{background:#0d0d0d;border:1px solid #444;max-width:640px;margin:0 auto;padding:22px}
  .ad .imgs{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-top:14px}
  .ad .imgs div{background:#111;border:1px solid #333;padding:6px;font-size:12px}
  .ad .imgs img{width:100%;aspect-ratio:16/10;object-fit:cover;display:block;cursor:pointer}
  .ad .chk{display:flex;flex-wrap:wrap;gap:6px 16px}.ad .chk label{display:flex;gap:6px;align-items:center;margin:0;color:#ddd;font-size:14px}.ad .chk input{width:auto}
  .ad .hint{color:#999;font-size:13px;margin:4px 0 0}
  `);
  const mount = (...kids) => root.replaceChildren(style, h("div", { class: "ad" }, ...kids));

  async function call(path, opts = {}) {
    const r = await fetch(path, { ...opts, headers: { "x-admin-password": pw, ...(opts.headers || {}) } });
    let j = {};
    try { j = await r.json(); } catch {}
    if (!r.ok) throw new Error(j.error || "Request failed (" + r.status + ")");
    return j;
  }

  function login(note) {
    const p = h("input", { type: "password", placeholder: "Password", autocomplete: "current-password" });
    const msg = h("p", { class: "msg err" }, note || "");
    const go = async () => {
      pw = p.value;
      msg.textContent = "";
      try {
        const r = await call("/api/login", { method: "POST" });
        try { sessionStorage.setItem(KEY, pw); } catch {}
        touch();
        try { const fr = await fetch("/api/site?fresh=1", { cache: "no-store" }); if (fr.ok) window.setSite(await fr.json()); } catch {}
        data = JSON.parse(JSON.stringify(window.getSite()));
        if (!r.kv) alert("Heads up: the KV storage isn't connected yet, so you can look around but saving won't work. See the setup steps.");
        show();
      } catch (e) { msg.textContent = e.message; }
    };
    p.addEventListener("keydown", (e) => e.key === "Enter" && go());
    mount(h("h1", {}, "Editor"), h("div", { style: "max-width:340px;margin:30px auto" }, h("label", {}, "Password"), p, h("div", { style: "height:14px" }), h("button", { class: "b", onclick: go }, "Log in"), msg));
    p.focus();
  }

  const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  const mark = () => { dirty = true; };

  async function save(msg) {
    msg.className = "msg"; msg.textContent = "Saving…";
    try {
      const r = await call("/api/site", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
      dirty = false;
      window.setSite(JSON.parse(JSON.stringify(data)));
      msg.className = "msg good"; msg.textContent = "Saved (" + r.items + " items). Live now.";
    } catch (e) { msg.className = "msg err"; msg.textContent = e.message; }
  }

  async function uploadFile(file) {
    let blob = file, type = file.type;
    if (type !== "image/gif" && /^image\//.test(type)) {
      const bmp = await createImageBitmap(file);
      if (bmp.width > 1600 || file.size > 1.5 * 1024 * 1024) {
        const k = Math.min(1, 1600 / bmp.width);
        const c = document.createElement("canvas");
        c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        blob = await new Promise((res) => c.toBlob(res, "image/webp", 0.85));
        type = "image/webp";
      }
    }
    return call("/api/img", { method: "POST", headers: { "content-type": type, "x-filename": encodeURIComponent(file.name) }, body: blob });
  }

  async function pickImage() {
    // returns chosen image url or null
    if (!imgs) { try { imgs = await call("/api/imgs"); } catch { imgs = []; } }
    return new Promise((resolve) => {
      const done = (v) => { m.remove(); resolve(v); };
      const grid = h("div", { class: "imgs" });
      const draw = () => grid.replaceChildren(...imgs.map((i) => h("div", {}, h("img", { src: i.url, onclick: () => done(i.url) }), i.name || i.id)));
      draw();
      const file = h("input", { type: "file", accept: "image/*", multiple: "", style: "display:none", onchange: async () => {
        for (const f of file.files) { try { const r = await uploadFile(f); imgs.unshift({ id: r.id, url: r.url, name: f.name }); } catch (e) { alert(e.message); } }
        draw();
      } });
      const m = h("div", { class: "ad modal" }, h("div", { class: "panel" }, h("h2", { style: "margin:0 0 10px" }, "Pick a picture"),
        h("div", { class: "row" }, h("button", { class: "b", onclick: () => file.click() }, "Upload new"), file, h("button", { class: "b g", onclick: () => done(null) }, "Cancel")), grid));
      root.querySelector(".ad").append(m);
    });
  }

  function editItem(it, isNew) {
    const f = { ...it, genres: [...(it.genres || [])] };
    const err = h("p", { class: "msg err" });
    const title = h("input", { value: f.title });
    const sl = h("input", { value: f.slug });
    const type = h("select", {}, Object.entries(window.SEC).map(([k, v]) => h("option", { value: k, ...(k === f.type ? { selected: "" } : {}) }, v[0])));
    const url = h("input", { value: f.url, placeholder: "https://… (the game's embed link)" });
    const px = h("input", { type: "checkbox", style: "width:auto", ...(f.proxy ? { checked: "" } : {}) });
    const code = h("textarea", { rows: 6, placeholder: f.html ? "(HTML already saved. Paste new code here to replace it.)" : "Or paste the game's full HTML code here (<!DOCTYPE html> …)", style: "font-family:monospace;font-size:12px" });
    let dropHtml = false;
    const isCin = ["movie", "show", "anime"].includes(f.type);
    const epLines = (f.episodes || []).map((e) => (e.season ? e.season + " | " : "") + (e.title || "") + " | " + e.url).join("\n");
    const eps = h("textarea", { rows: 8, placeholder: "One per line:\nEpisode name | Google Drive link\nSeason 1 | Episode 1 | Google Drive link\n(or just a link per line and I'll number them)", style: "font-family:monospace;font-size:12px" });
    eps.value = epLines;
    const img = h("input", { value: f.img, placeholder: "Picture URL (optional)" });
    const prev = h("div", { class: "th", style: "width:120px;height:75px;background:#222 center/cover;margin-top:8px" });
    const setPrev = () => { prev.style.backgroundImage = img.value ? `url("${img.value.replace(/"/g, "%22")}")` : "none"; };
    setPrev(); img.addEventListener("input", setPrev);
    let slugTouched = !isNew;
    sl.addEventListener("input", () => { slugTouched = true; });
    title.addEventListener("input", () => { if (!slugTouched) sl.value = slugify(title.value); });
    url.addEventListener("change", () => {
      const m = url.value.match(/src\s*=\s*["']([^"']+)["']/i);
      if (m) url.value = m[1];
    });
    const chks = data.genres.map((g) => { const c = h("input", { type: "checkbox", ...(f.genres.includes(g) ? { checked: "" } : {}) }); return [g, c]; });
    const close = () => m.remove();
    const m = h("div", { class: "ad modal" }, h("div", { class: "panel" },
      h("h2", { style: "margin:0 0 6px" }, isNew ? "Add new" : "Edit"),
      h("label", {}, "Type"), type,
      h("label", {}, "Title"), title,
      h("label", {}, "Link slug (the end of the page address)"), sl,
      h("label", {}, "Game / embed URL"), url,
      h("p", { class: "hint" }, "Paste the link that opens the game. You can also paste the whole <iframe> code and I'll pull the link out."),
      h("label", { style: "display:flex;gap:8px;align-items:center;margin-top:10px" }, px, "Load this through the proxy (turn on when the game's website is blocked, or — for pasted HTML — when it loads something from an extra host you listed below)"),
      h("label", {}, "Episodes / parts (Google Drive links)"), eps,
      h("p", { class: "hint" }, "For shows, anime or multi-part movies. Paste the Drive share link for each. Leave empty and use the single link above for a normal movie."),
      h("label", {}, "Game HTML code"), code,
      h("p", { class: "hint" }, "For games that are a page of HTML code instead of a link. It runs in a sealed box, so it can't touch the site. Saves when you press Done."),
      f.html ? h("button", { class: "b g", onclick: (e) => { dropHtml = true; code.value = ""; e.target.textContent = "HTML will be removed when you press Done"; } }, "Remove saved HTML") : null,
      h("label", {}, "Picture"), h("div", { class: "row" }, img, h("button", { class: "b g", onclick: async () => { const u = await pickImage(); if (u) { img.value = u; setPrev(); } } }, "Choose / upload")), prev,
      data.genres.length ? [h("label", {}, "Genres"), h("div", { class: "chk" }, chks.map(([g, c]) => h("label", {}, c, g)))] : null,
      err,
      h("div", { class: "row", style: "margin-top:16px" },
        h("button", { class: "b", onclick: async () => {
          const s = slugify(sl.value || title.value);
          if (!title.value.trim() || !s) { err.textContent = "Needs a title."; return; }
          if (url.value.trim() && !/^https?:\/\//i.test(url.value.trim())) { err.textContent = "The URL has to start with https://"; return; }
          if (data.items.some((x) => x !== it && x.type === type.value && x.slug === s)) { err.textContent = "Another entry already uses that slug."; return; }
          const episodes = [];
          for (const [n, line] of eps.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).entries()) {
            const parts = line.split("|").map((x) => x.trim());
            const link = parts.pop().replace(/^.*?(https?:\/\/\S+).*$/i, "$1");
            if (!/^https?:\/\//i.test(link)) { err.textContent = "Episode line " + (n + 1) + " needs a link starting with https://"; return; }
            episodes.push({ season: parts.length > 1 ? parts[0] : "", title: parts.length > 1 ? parts[1] : parts[0] || "Episode " + (n + 1), url: link });
          }
          it.episodes = episodes;
          it.proxy = px.checked;
          const oldKey = it.type + "-" + it.slug, newKey = type.value + "-" + s;
          try {
            const have = code.value.trim();
            if (have) { await call("/api/game/" + newKey, { method: "PUT", headers: { "content-type": "text/html" }, body: have }); it.html = true; }
            else if (dropHtml) { await call("/api/game/" + oldKey, { method: "DELETE" }); it.html = false; }
            else if (it.html && it.slug && oldKey !== newKey) {
              const r = await fetch("/api/game/" + oldKey); const t = await r.text();
              await call("/api/game/" + newKey, { method: "PUT", headers: { "content-type": "text/html" }, body: t });
            }
          } catch (e) { err.textContent = "Couldn't save the HTML: " + e.message; return; }
          Object.assign(it, { type: type.value, title: title.value.trim(), slug: s, url: url.value.trim(), img: img.value.trim(), genres: chks.filter(([, c]) => c.checked).map(([g]) => g) });
          if (!it.id) it.id = type.value[0] + "-" + s;
          if (isNew) data.items.push(it);
          mark(); close(); show();
        } }, "Done"),
        h("button", { class: "b g", onclick: close }, "Cancel"),
        isNew ? null : h("button", { class: "b r", onclick: () => { if (confirm("Delete " + it.title + "?")) { data.items.splice(data.items.indexOf(it), 1); mark(); close(); show(); } } }, "Delete"))));
    root.querySelector(".ad").append(m);
    title.focus();
  }

  function itemsTab() {
    const dupes = showDupes ? findDupes() : null;
    const list = (showDupes
      ? [...dupes.keys()].filter((i) => i.title.toLowerCase().includes(query.toLowerCase()))
      : data.items.filter((i) => i.type === typeFilter
        && i.title.toLowerCase().includes(query.toLowerCase())
        && (!onlyMissing || !(i.url || i.html || (i.episodes || []).length))
        && (!onlyNoGenre || !(i.genres || []).length)
        && (!linkFilter || hostOf(i.url).toLowerCase().includes(linkFilter.toLowerCase()) || (i.url || "").toLowerCase().includes(linkFilter.toLowerCase()))
        && (proxyFilter === "all" || (proxyFilter === "proxied" ? !!i.proxy : !i.proxy))))
      .sort((a, b) => a.title.localeCompare(b.title));
    const missing = data.items.filter((i) => i.type === typeFilter && !(i.url || i.html || (i.episodes || []).length)).length;
    const noGenre = data.items.filter((i) => i.type === typeFilter && !(i.genres || []).length).length;
    const q = h("input", { value: query, placeholder: "Search…", oninput: (e) => { query = e.target.value; const pos = e.target.selectionStart; show(); const n = root.querySelector(".ad input[placeholder='Search…']"); n.focus(); n.setSelectionRange(pos, pos); } });
    const lf = h("input", { value: linkFilter, placeholder: "Filter by link (e.g. truffled, gamesnacks…)", oninput: (e) => { linkFilter = e.target.value; const pos = e.target.selectionStart; show(); const n = root.querySelector(".ad input[placeholder^='Filter by link']"); n.focus(); n.setSelectionRange(pos, pos); } });
    const visKeys = list.map(keyOf);
    const allVisSelected = visKeys.length > 0 && visKeys.every((k) => selected.has(k));
    const selCount = visKeys.filter((k) => selected.has(k)).length;
    const setProxyForSelected = (on) => {
      const targets = list.filter((i) => selected.has(keyOf(i)) && (on ? (i.url || i.html) : true));
      if (!targets.length) { alert(selCount ? "None of the selected entries can be proxied (they need a link, or pasted HTML plus a host in the extra-hosts box)." : "Select some entries first (or check \"select all visible\" below)."); return; }
      if (!confirm("Turn the proxy " + (on ? "ON" : "OFF") + " for " + targets.length + " selected entr" + (targets.length === 1 ? "y" : "ies") + "?")) return;
      targets.forEach((i) => { i.proxy = on; });
      mark(); show();
    };
    const addGenreToSelected = () => {
      const targets = list.filter((i) => selected.has(keyOf(i)));
      if (!genreToAssign) { alert("Pick a genre from the dropdown first."); return; }
      if (!targets.length) { alert("Select some entries first (or check \"select all visible\" below)."); return; }
      targets.forEach((i) => { if (!(i.genres || []).includes(genreToAssign)) i.genres = [...(i.genres || []), genreToAssign]; });
      mark(); show();
    };
    const clearGenresForSelected = () => {
      const targets = list.filter((i) => selected.has(keyOf(i)));
      if (!targets.length) { alert("Select some entries first (or check \"select all visible\" below)."); return; }
      if (!confirm("Clear all genres from " + targets.length + " selected entr" + (targets.length === 1 ? "y" : "ies") + "?")) return;
      targets.forEach((i) => { i.genres = []; });
      mark(); show();
    };
    const removeItems = (targets, what) => {
      const names = targets.slice(0, 8).map((i) => "• " + i.title).join("\n") + (targets.length > 8 ? "\n…and " + (targets.length - 8) + " more" : "");
      if (!confirm("Remove " + targets.length + " " + what + "?\n\n" + names + "\n\nNothing is saved until you press Save, and Reload brings them back.")) return false;
      const gone = new Set(targets);
      data.items = data.items.filter((i) => !gone.has(i));
      selected = new Set();
      mark(); show();
      return true;
    };
    const deleteSelected = () => {
      const targets = list.filter((i) => selected.has(keyOf(i)));
      if (!targets.length) { alert("Select some entries first (or check \"select all shown below\")."); return; }
      removeItems(targets, "selected entr" + (targets.length === 1 ? "y" : "ies"));
    };
    const removeByNames = () => {
      const box = root.querySelector(".ad textarea.rmnames");
      const wanted = (box ? box.value : "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
      if (!wanted.length) { alert("Paste some names first, one per line."); return; }
      const byName = new Map();
      data.items.forEach((i) => { const k = normTitle(i.title); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(i); });
      const found = [], missingNames = [];
      wanted.forEach((w) => { const m = byName.get(normTitle(w)); if (m) m.forEach((i) => { if (!found.includes(i)) found.push(i); }); else missingNames.push(w); });
      if (!found.length) { alert("None of those names matched an entry.\n\nNot found:\n" + missingNames.join("\n")); return; }
      if (missingNames.length && !confirm("Couldn't find " + missingNames.length + " of the names:\n" + missingNames.slice(0, 10).join("\n") + (missingNames.length > 10 ? "\n…" : "") + "\n\nContinue with the " + found.length + " that matched?")) return;
      if (removeItems(found, "entr" + (found.length === 1 ? "y" : "ies"))) { if (box) box.value = ""; }
    };
    return [
      h("div", { class: "row" },
        showDupes ? null : h("select", { onchange: (e) => { typeFilter = e.target.value; selected = new Set(); show(); } }, Object.entries(window.SEC).map(([k, v]) => h("option", { value: k, ...(k === typeFilter ? { selected: "" } : {}) }, v[0] + " (" + data.items.filter((i) => i.type === k).length + ")"))),
        q,
        showDupes ? null : h("button", { class: "b", onclick: () => editItem({ type: typeFilter, title: "", slug: "", url: "", img: "", genres: [] }, true) }, "+ Add new")),
      h("div", { class: "row", style: "margin-top:8px" },
        h("button", { class: "b g", onclick: () => { showDupes = !showDupes; selected = new Set(); show(); } },
          showDupes ? "← Back to normal list" : "Find possible duplicates"),
        showDupes ? null : lf,
        showDupes ? null : h("select", { onchange: (e) => { proxyFilter = e.target.value; show(); } },
          h("option", { value: "all", ...(proxyFilter === "all" ? { selected: "" } : {}) }, "All (proxied + not)"),
          h("option", { value: "proxied", ...(proxyFilter === "proxied" ? { selected: "" } : {}) }, "Proxied only"),
          h("option", { value: "notproxied", ...(proxyFilter === "notproxied" ? { selected: "" } : {}) }, "Not proxied only"))),
      showDupes ? h("p", { class: "hint" }, "Entries that share a normalized title or an identical link with at least one other entry, across every type (" + list.length + " flagged). Matched on title spelling and exact link, so close-but-different titles won't show up here.") : null,
      showDupes ? null : h("div", { class: "row", style: "margin:8px 0" },
        h("button", { class: "b r", onclick: deleteSelected }, "Delete selected" + (selCount ? " (" + selCount + ")" : "")),
        h("details", { style: "flex:1 1 100%" },
          h("summary", { style: "cursor:pointer" }, "Remove by name list"),
          h("p", { class: "hint" }, "Paste game names, one per line. Names are matched ignoring capitals and punctuation, across every section. You'll see what matched before anything is removed."),
          h("textarea", { class: "rmnames", rows: 6, placeholder: "Monkey Mart\nStickman Golf" }),
          h("button", { class: "b r", style: "margin-top:6px", onclick: removeByNames }, "Find and remove"))),
      showDupes ? null : h("div", { class: "row", style: "margin:8px 0" },
        h("button", { class: "b g", onclick: () => setProxyForSelected(true) }, "Proxy ON for selected" + (selCount ? " (" + selCount + ")" : "")),
        h("button", { class: "b g", onclick: () => setProxyForSelected(false) }, "Proxy OFF for selected" + (selCount ? " (" + selCount + ")" : ""))),
      showDupes || !data.genres.length ? null : h("div", { class: "row", style: "margin:8px 0" },
        h("select", { onchange: (e) => { genreToAssign = e.target.value; } },
          h("option", { value: "" }, "Pick a genre…"),
          data.genres.map((g) => h("option", { value: g, ...(g === genreToAssign ? { selected: "" } : {}) }, g))),
        h("button", { class: "b g", onclick: addGenreToSelected }, "Add genre to selected" + (selCount ? " (" + selCount + ")" : "")),
        h("button", { class: "b g", onclick: clearGenresForSelected }, "Clear genres for selected" + (selCount ? " (" + selCount + ")" : ""))),
      showDupes ? null : h("label", { style: "display:flex;gap:8px;align-items:center" }, h("input", { type: "checkbox", style: "width:auto", ...(onlyMissing ? { checked: "" } : {}), onchange: (e) => { onlyMissing = e.target.checked; show(); } }), "Only show ones with no link yet (" + missing + ")"),
      showDupes ? null : h("label", { style: "display:flex;gap:8px;align-items:center" }, h("input", { type: "checkbox", style: "width:auto", ...(onlyNoGenre ? { checked: "" } : {}), onchange: (e) => { onlyNoGenre = e.target.checked; show(); } }), "Only show ones with no genre yet (" + noGenre + ")"),
      h("label", { style: "display:flex;gap:8px;align-items:center" }, h("input", { type: "checkbox", style: "width:auto", ...(allVisSelected ? { checked: "" } : {}), onchange: (e) => { if (e.target.checked) visKeys.forEach((k) => selected.add(k)); else visKeys.forEach((k) => selected.delete(k)); show(); } }), "Select all shown below (" + list.length + ")"),
      h("div", { style: "margin-top:10px" }, list.map((i) => {
        const k = keyOf(i);
        const host = hostOf(i.url);
        const reasons = showDupes ? dupes.get(i) : null;
        return h("div", { class: "item" },
          h("input", { type: "checkbox", style: "width:auto;flex:none", ...(selected.has(k) ? { checked: "" } : {}), onchange: (e) => { if (e.target.checked) selected.add(k); else selected.delete(k); show(); } }),
          h("div", { class: "th", style: i.img ? `background-image:url("${i.img.replace(/"/g, "%22")}")` : "" }),
          h("div", { class: "nm" }, i.title, h("span", { style: "display:block;color:#888;font-size:11px" },
            (showDupes ? window.SEC[i.type][0] + (host ? " · " : "") : ""), host, reasons ? " · matched on " + reasons.join(" & ") : "",
            (i.genres || []).length ? " · " + i.genres.join(", ") : "")),
          (i.url || i.html || (i.episodes || []).length) ? h("span", { class: "ok" }, (i.html ? "has HTML" : (i.episodes || []).length ? (i.episodes.length + " episodes") : "has link") + (i.proxy ? " · proxy" : "")) : h("span", { class: "no" }, "no link"),
          h("button", { class: "b g", onclick: () => editItem(i, false) }, "Edit"));
      })),
      list.length ? null : h("p", { class: "empty" }, "Nothing here."),
    ];
  }

  function bulkTab() {
    const t = h("select", {}, Object.entries(window.SEC).map(([k, v]) => h("option", { value: k, ...(k === "game" ? { selected: "" } : {}) }, v[0])));
    const ta = h("textarea", { style: "min-height:220px", placeholder: "Slope 2 | https://example.com/slope2/\nCookie Clicker | https://example.com/cookie/\nBrand New Game | https://example.com/new/" });
    const out = h("p", { class: "msg" });
    return [h("p", {}, "Paste one per line as ", h("b", {}, "Title | link"), ", ", h("b", {}, "Title | link | picture"), ", or ", h("b", {}, "Title | link | picture | genre"), " (genre must spell one of your existing genres exactly, or it's ignored). Only new titles get added. Anything whose title already exists is left alone, never changed. Press the Save button at the top afterwards."),
      h("label", {}, "Type"), t, h("label", {}, "List"), ta,
      h("div", { style: "margin-top:12px" }, h("button", { class: "b", onclick: () => {
        let add = 0, bad = [], skipped = [];
        for (const line of ta.value.split("\n")) {
          if (!line.trim()) continue;
          const parts = line.split("|").map((x) => x.trim());
          if (parts.length < 2) { bad.push(line); continue; }
          const title = parts[0], u = parts[1].replace(/\s/g, "%20"), img = (parts[2] || "").replace(/\s/g, "%20");
          const genre = parts[3] && data.genres.includes(parts[3]) ? parts[3] : "";
          if (!title || !/^https?:\/\//i.test(u)) { bad.push(line); continue; }
          const s = slugify(title);
          // never touch an existing entry here, even if its slug or title happens to collide —
          // this box is for adding new ones only
          const ex = data.items.find((x) => x.type === t.value && (x.slug === s || x.title.toLowerCase() === title.toLowerCase()));
          if (ex) { skipped.push(title); continue; }
          data.items.push({ id: t.value[0] + "-" + s, type: t.value, slug: s, title, url: u, img, genres: genre ? [genre] : [] }); add++;
        }
        if (add) mark();
        out.className = bad.length ? "msg err" : "msg good";
        out.textContent = `${add} added.` + (skipped.length ? ` ${skipped.length} left alone because something with that title/slug already exists: ${skipped.slice(0, 5).join(", ")}${skipped.length > 5 ? "…" : ""}.` : "")
          + (bad.length ? ` ${bad.length} line(s) skipped (need "Title | https://link"): ${bad.slice(0, 3).join(" / ")}` : "");
        if (add || skipped.length) { ta.value = bad.join("\n"); }
      } }, "Apply"), out)];
  }

  function genresTab() {
    const wrap = h("div", {});
    const draw = () => {
      wrap.replaceChildren(...data.genres.map((g, i) => h("div", { class: "row", style: "margin-bottom:8px" },
        h("input", { value: g, onchange: (e) => { const nv = e.target.value.trim(); if (!nv) return; data.items.forEach((x) => { x.genres = x.genres.map((y) => (y === g ? nv : y)); }); data.genres[i] = nv; mark(); draw(); } }),
        h("button", { class: "b r", onclick: () => { if (confirm("Delete genre " + g + "?")) { data.genres.splice(i, 1); data.items.forEach((x) => { x.genres = x.genres.filter((y) => y !== g); }); mark(); draw(); } } }, "Delete"))));
    };
    draw();
    const n = h("input", { placeholder: "New genre name" });
    // bulk add: one per line (commas also work), skips blanks and anything already in the list (ignoring capitals)
    const ta = h("textarea", { rows: "8", placeholder: "Paste genre names, one per line (or separated by commas)\nPlatformer\nPuzzle\nHorror" });
    const out = h("div", {});
    const bulkAdd = () => {
      const have = new Set(data.genres.map((g) => g.toLowerCase()));
      const added = [], skipped = [];
      for (const raw of ta.value.split(/[\n,]/)) {
        const v = raw.trim();
        if (!v) continue;
        if (have.has(v.toLowerCase())) { skipped.push(v); continue; }
        have.add(v.toLowerCase());
        data.genres.push(v);
        added.push(v);
      }
      if (added.length) { mark(); draw(); ta.value = ""; }
      out.className = added.length ? "msg good" : "msg err";
      out.textContent = added.length || skipped.length
        ? `${added.length} added${added.length ? ": " + added.join(", ") : ""}.` + (skipped.length ? ` ${skipped.length} already existed: ${skipped.join(", ")}.` : "") + (added.length ? " Press Save at the top." : "")
        : "Nothing to add. Paste some genre names first.";
    };
    return [h("p", {}, "Tick which games belong to a genre from each game's Edit window."), wrap,
      h("div", { class: "row" }, n, h("button", { class: "b", onclick: () => { const v = n.value.trim(); if (v && !data.genres.some((g) => g.toLowerCase() === v.toLowerCase())) { data.genres.push(v); mark(); n.value = ""; draw(); } } }, "Add genre")),
      h("h3", { style: "margin-top:20px" }, "Bulk add genres"),
      h("p", {}, "Paste a bunch of genre names at once. Names that already exist are skipped. Remember each genre's tile picture goes in the /genres/ folder as its name in lowercase with dashes (e.g. Card & Board → card-board.png)."),
      ta, h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "b", onclick: bulkAdd }, "Add all")), out];
  }

  function updatesTab() {
    const wrap = h("div", {});
    const draw = () => {
      wrap.replaceChildren(...data.updates.map((u, i) => h("div", { style: "border:1px solid #333;padding:12px;margin-bottom:12px" },
        h("div", { class: "row" }, h("input", { value: u.date, placeholder: "Date", oninput: (e) => { u.date = e.target.value; mark(); } }),
          h("button", { class: "b g", onclick: () => { if (i > 0) { [data.updates[i - 1], data.updates[i]] = [data.updates[i], data.updates[i - 1]]; mark(); draw(); } } }, "Up"),
          h("button", { class: "b r", onclick: () => { if (confirm("Delete this update?")) { data.updates.splice(i, 1); mark(); draw(); } } }, "Delete")),
        h("textarea", { oninput: (e) => { u.text = e.target.value; mark(); } }, u.text))));
    };
    draw();
    return [h("button", { class: "b", onclick: () => { const d = new Date(); data.updates.unshift({ date: d.toLocaleString("en-US", { month: "numeric", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }), text: "" }); mark(); draw(); } }, "+ New update"), h("div", { style: "height:14px" }), wrap,
      h("label", {}, "Discord link"), h("input", { value: data.discord || "", oninput: (e) => { data.discord = e.target.value.trim(); mark(); } })];
  }

  function creditsTab() {
    const wrap = h("div", {});
    const draw = () => {
      wrap.replaceChildren(...data.credits.map((c, i) => h("div", { class: "row", style: "margin-bottom:8px" },
        h("input", { value: c.name, placeholder: "@name", oninput: (e) => { c.name = e.target.value; mark(); } }),
        h("input", { value: c.youtube, placeholder: "YouTube video ID or link", onchange: (e) => { const m = e.target.value.match(/(?:v=|embed\/|youtu\.be\/)([\w-]{6,20})/); c.youtube = m ? m[1] : e.target.value.trim(); e.target.value = c.youtube; mark(); } }),
        h("button", { class: "b r", onclick: () => { data.credits.splice(i, 1); mark(); draw(); } }, "Delete"))));
    };
    draw();
    return [wrap, h("button", { class: "b", onclick: () => { data.credits.push({ name: "", youtube: "" }); mark(); draw(); } }, "+ Add credit"),
      h("h2", {}, "Proxy"),
      h("label", {}, "Extra hosts the proxy may reach (one per line, like cdn.example.com). Games you switch to the proxy are added automatically. Use this for sites a game loads its files from. Start an entry with *. (like *.1games.io) to also allow every subdomain of that site — handy when a game's own site splits its files across several subdomains (cdn, cdn2, api, ...) and Play silently does nothing with the proxy on."),
      h("textarea", { rows: 5, style: "font-family:monospace;font-size:12px", oninput: (e) => { data.proxyHosts = e.target.value.split(/\r?\n/).map((x) => x.trim()).filter(Boolean); mark(); } }, (data.proxyHosts || []).join("\n")),
      h("h2", {}, "Form links"),
      h("label", {}, "Suggest a game / report a bug form"), h("input", { value: data.addGameForm || "", oninput: (e) => { data.addGameForm = e.target.value.trim(); mark(); } }),
      h("label", {}, "Add a movie form"), h("input", { value: data.addMovieForm || "", oninput: (e) => { data.addMovieForm = e.target.value.trim(); mark(); } })];
  }

  function picturesTab() {
    const grid = h("div", { class: "imgs" });
    const draw = () => grid.replaceChildren(...(imgs || []).map((i) => h("div", {}, h("img", { src: i.url, title: "Click to copy link", onclick: () => navigator.clipboard?.writeText(location.origin + i.url) }), h("div", { style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap" }, i.name || i.id),
      h("button", { class: "b r", style: "margin-top:6px;padding:4px 10px", onclick: async () => { if (!confirm("Delete this picture? Anything using it will lose its image.")) return; try { await call("/api/img/" + i.id, { method: "DELETE" }); imgs = imgs.filter((x) => x !== i); draw(); } catch (e) { alert(e.message); } } }, "Delete"))));
    const file = h("input", { type: "file", accept: "image/*", multiple: "", style: "display:none", onchange: async () => {
      msg.className = "msg"; msg.textContent = "Uploading…";
      try { for (const f of file.files) { const r = await uploadFile(f); imgs.unshift({ id: r.id, url: r.url, name: f.name }); } msg.className = "msg good"; msg.textContent = "Uploaded."; } catch (e) { msg.className = "msg err"; msg.textContent = e.message; }
      draw();
    } });
    const msg = h("p", { class: "msg" });
    if (!imgs) call("/api/imgs").then((r) => { imgs = r; draw(); }).catch((e) => { msg.className = "msg err"; msg.textContent = e.message; imgs = []; });
    else draw();
    return [h("p", {}, "Upload pictures here, then pick them when you edit a game. Big pictures are shrunk automatically. Click a picture to copy its link."),
      h("button", { class: "b", onclick: () => file.click() }, "Upload pictures"), file, msg, grid];
  }

  let reports = null;   // loaded from the server when the Reports tab is opened
  const REASON_LABEL = { "wont-load": "Won't load", "black-screen": "Black/white screen", laggy: "Laggy", blocked: "Blocked at school", controls: "Controls broken", other: "Other" };
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 60 ? m + "m ago" : m < 1440 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago"; };
  function reportsTab() {
    const wrap = h("div", {});
    const msg = h("p", { class: "msg" });
    const dismiss = async (keys, label) => {
      if (!confirm("Dismiss " + keys.length + " report" + (keys.length === 1 ? "" : "s") + (label ? " for " + label : "") + "?")) return;
      try {
        for (let i = 0; i < keys.length; i += 400) await call("/api/reports", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ keys: keys.slice(i, i + 400) }) });
        const gone = new Set(keys); reports = reports.filter((r) => !gone.has(r.key)); draw(); show();
      } catch (e) { msg.className = "msg err"; msg.textContent = e.message; }
    };
    const draw = () => {
      if (!reports) { wrap.replaceChildren(h("p", { class: "hint" }, "Loading reports…")); return; }
      if (!reports.length) { wrap.replaceChildren(h("p", { class: "hint" }, "No reports. Everything's working (or nobody's said otherwise).")); return; }
      const groups = new Map();
      for (const r of reports) { const k = r.type + "|" + r.slug; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
      const rows = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || b[1][0].at - a[1][0].at).map(([k, list]) => {
        const it = data.items.find((x) => keyOf(x) === k);
        const counts = {};
        list.forEach((r) => { counts[r.reason] = (counts[r.reason] || 0) + 1; });
        const notes = list.filter((r) => r.note || r.ep);
        const name = it ? it.title : list[0].slug + " (deleted)";
        return h("div", { class: "item", style: "align-items:flex-start" },
          h("div", { style: "flex:1;min-width:0" },
            h("b", {}, name), h("span", { class: "hint", style: "margin-left:8px" }, (window.SEC[list[0].type] || ["?"])[0] + " · " + list.length + " report" + (list.length === 1 ? "" : "s") + " · last " + ago(list[0].at)
              + (it && it.proxy ? " · proxy on" : "") + (it && !it.url && !it.html && !(it.episodes || []).length ? " · no link!" : "")),
            h("div", { class: "hint" }, Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([r, n]) => (REASON_LABEL[r] || r) + (n > 1 ? " ×" + n : "")).join(" · ")),
            notes.length ? h("ul", { style: "margin:6px 0 0;padding-left:18px;color:#ccc;font-size:13px" },
              notes.slice(0, 8).map((r) => h("li", {}, (r.ep ? "[" + r.ep + "] " : "") + (r.note || "(no note)") + " — " + ago(r.at)))) : null),
          h("div", { class: "row", style: "flex:none;gap:6px" },
            it ? h("a", { class: "b g", href: window.itemPath(it), target: "_blank", rel: "noopener" }, "Open") : null,
            it ? h("button", { class: "b g", onclick: () => editItem(it, false) }, "Edit") : null,
            h("button", { class: "b r", onclick: () => dismiss(list.map((r) => r.key), name) }, "Dismiss")));
      });
      wrap.replaceChildren(...rows);
    };
    if (!reports) call("/api/reports").then((r) => { reports = r; draw(); show(); }).catch((e) => { msg.className = "msg err"; msg.textContent = e.message; reports = []; draw(); });
    draw();
    return [h("p", {}, "When someone hits \"Doesn't work?\" under a game, it shows up here, grouped by game with the most-reported first. Fix the game (new link, turn the proxy on, etc.), then Dismiss. Reports clear themselves after 60 days."),
      h("div", { class: "row", style: "margin:8px 0" },
        h("button", { class: "b g", onclick: () => { reports = null; show(); } }, "Refresh"),
        reports && reports.length ? h("button", { class: "b r", onclick: () => dismiss(reports.map((r) => r.key)) }, "Dismiss all") : null),
      msg, wrap];
  }

  // ---- Ad blocker tab: scan games for ad networks, then proxy only the ones that have ads ----
  const scan = { running: false, stop: false, done: 0, total: 0, res: new Map(), picked: null };   // res: key -> result
  let adDraw = () => {};   // redraw of whichever Ad blocker tab is on screen now
  const proxiable = (u) => { try { const x = new URL(u); return x.protocol === "https:" && !/(^|\.)(drive\.google\.com|youtube\.com|youtu\.be|googlevideo\.com|gn-math\.dev)$/.test(x.hostname); } catch { return false; } };
  function adTab() {
    const out = h("div", {});
    const status = h("p", { class: "msg" });
    const onlyOff = h("input", { type: "checkbox", style: "width:auto", checked: "" });
    const targets = () => data.items.filter((i) => (i.type === "game" || i.type === "app") && i.url && !i.html && proxiable(i.url) && (!onlyOff.checked || !i.proxy));
    const draw = () => {
      const rows = data.items.filter((i) => scan.res.has(keyOf(i)));
      const withAds = rows.filter((i) => (scan.res.get(keyOf(i)).ads || []).length);
      const failed = rows.filter((i) => scan.res.get(keyOf(i)).error);
      const trackersOnly = rows.filter((i) => { const r = scan.res.get(keyOf(i)); return !r.error && !(r.ads || []).length && (r.trackers || []).length; }).length;
      const clean = rows.length - withAds.length - failed.length - trackersOnly;
      if (!scan.picked) scan.picked = new Set();
      status.className = scan.loggedOut ? "msg err" : "msg";
      status.textContent = scan.loggedOut ? "Logged out partway through. Log in again and scan again." : scan.total ? (scan.running ? `Scanning… ${scan.done} of ${scan.total}` : `Scanned ${scan.done} of ${scan.total}.`)
        + ` ${withAds.length} with ads · ${trackersOnly} trackers only · ${clean} clean · ${failed.length} couldn't check` : "";
      const turnOn = () => {
        let n = 0;
        for (const i of withAds) if (scan.picked.has(keyOf(i)) && proxiable(i.url) && !i.proxy) { i.proxy = true; n++; }
        if (n) { mark(); }
        scan.picked = new Set();
        alert(n ? `Ad blocker turned on for ${n} game${n === 1 ? "" : "s"}. Press Save at the top.` : "Nothing new to turn on.");
        draw();
      };
      out.replaceChildren(
        withAds.length ? h("div", {},
          h("h3", { style: "margin-top:18px" }, `Games with ads (${withAds.length})`),
          h("div", { class: "row", style: "margin:6px 0" },
            h("button", { class: "b", onclick: turnOn }, `Turn ad blocker on for ticked (${scan.picked.size})`),
            h("button", { class: "b g", onclick: () => { scan.picked = new Set(withAds.filter((i) => !i.proxy && proxiable(i.url)).map(keyOf)); draw(); } }, "Tick all"),
            h("button", { class: "b g", onclick: () => { scan.picked = new Set(); draw(); } }, "Untick all")),
          withAds.map((i) => {
            const r = scan.res.get(keyOf(i));
            const can = proxiable(i.url);
            const box = h("input", { type: "checkbox", style: "width:auto", ...(scan.picked.has(keyOf(i)) ? { checked: "" } : {}), ...(i.proxy || !can ? { disabled: "" } : {}),
              onchange: (e) => { e.target.checked ? scan.picked.add(keyOf(i)) : scan.picked.delete(keyOf(i)); draw(); } });
            return h("div", { class: "item" }, box,
              h("div", { style: "flex:1;min-width:0" }, h("b", {}, i.title), " ",
                h("span", { class: "hint" }, hostOf(i.url) + " · " + r.ads.join(", ")
                  + (r.copied ? " · same page as the rest of this site" : "")
                  + (i.proxy ? " · blocker ON" : !can ? " · can't be blocked (Google Drive / YouTube)" : ""))),
              h("a", { class: "b g", href: window.itemPath(i), target: "_blank", rel: "noopener" }, "Open"));
          })) : null,
        failed.length ? h("details", { style: "margin-top:16px" }, h("summary", { class: "hint", style: "cursor:pointer" }, `Couldn't check ${failed.length} (site down, blocked our server, or not a web page)`),
          failed.map((i) => h("div", { class: "hint" }, i.title + " — " + hostOf(i.url) + " — " + scan.res.get(keyOf(i)).error))) : null);
    };
    const run = async () => {
      if (scan.running) return;
      const list = targets();
      scan.running = true; scan.stop = false; scan.loggedOut = false; scan.done = 0; scan.total = list.length; scan.res = new Map(); scan.picked = new Set();
      if (tab === "ads") show();
      const inflight = new Map();   // host -> requests in flight
      const byHost = new Map();   // host -> [hashes]  (skip the rest of a site that serves the same page for every game)
      let idx = 0;
      const worker = async () => {
        while (!scan.stop && idx < list.length) {
          const it = list[idx++];
          const host = hostOf(it.url);
          if (!byHost.has(host)) byHost.set(host, []);
          const seen = byHost.get(host);
          const busy = inflight.get(host) || 0;
          if (seen.length < 3 && busy >= 3 - seen.length && !(seen.length === 0 && busy === 0)) {
            // wait for this site's first few results before sending more to it; do something else meanwhile
            list.push(it); await new Promise((r) => setTimeout(r, 40)); continue;
          }
          if (seen.length >= 3 && seen.every((x) => x.hash && x.hash === seen[0].hash)) {
            scan.res.set(keyOf(it), { ...seen[0], copied: true });
            if ((seen[0].ads || []).length && !it.proxy && proxiable(it.url)) scan.picked.add(keyOf(it));
          } else {
            inflight.set(host, busy + 1);
            try {
              const r = await call("/api/adscan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: it.url }) });
              const v = r.ok === false && !r.ads ? { error: r.error || ("HTTP " + r.status) } : r.status >= 400 ? { ...r, error: "HTTP " + r.status } : r;
              scan.res.set(keyOf(it), v);
              if (!v.error) seen.push(v);
              if ((v.ads || []).length && !it.proxy && proxiable(it.url)) scan.picked.add(keyOf(it));   // tick new finds by default
            } catch (e) {
              if (/Not allowed/.test(e.message)) { scan.stop = true; status.className = "msg err"; scan.loggedOut = true; return; }
              scan.res.set(keyOf(it), { error: e.message });
            } finally { inflight.set(host, (inflight.get(host) || 1) - 1); }
          }
          scan.done++;
          if (scan.done % 5 === 0 || scan.done === list.length) adDraw();
        }
      };
      await Promise.all(Array.from({ length: 6 }, worker));
      scan.running = false;
      if (tab === "ads") show(); else adDraw();
    };
    adDraw = draw;
    draw();
    return [
      h("p", {}, "The ad blocker removes ads, ad pop-ups and trackers from games that load through the proxy, including ads a game tries to load later on. Proxying makes a game load through your server, so instead of turning it on everywhere, scan your games and turn it on only for the ones that actually have ads. Everything else keeps loading straight from its own site, as fast as before."),
      h("p", { class: "hint" }, "Pasted-HTML games always have the blocker on. The scan reads each game's page (and one frame inside it), so ads that only appear after you click Play may not show up. If someone reports ads on a game, turn its proxy on from its Edit window."),
      h("label", { style: "display:flex;gap:8px;align-items:center;color:#ddd" }, onlyOff, "Skip games that already have the blocker on"),
      h("div", { class: "row", style: "margin:10px 0" },
        h("button", { class: "b", ...(scan.running ? { disabled: "" } : {}), onclick: run }, scan.running ? "Scanning…" : scan.total ? "Scan again" : "Scan games for ads"),
        scan.running ? h("button", { class: "b r", onclick: () => { scan.stop = true; } }, "Stop") : null),
      status, out];
  }

  function show() {
    const msg = h("span", { class: "msg" }, dirty ? "Unsaved changes" : "");
    const tabs = { items: ["Games & more", itemsTab], bulk: ["Bulk add links", bulkTab], genres: ["Genres", genresTab], updates: ["Updates", updatesTab], credits: ["Credits & links", creditsTab], pics: ["Pictures", picturesTab], ads: ["Ad blocker", adTab], reports: ["Reports" + (reports && reports.length ? " (" + reports.length + ")" : ""), reportsTab] };
    mount(
      h("h1", {}, "Editor"),
      h("div", { class: "save" }, msg, h("button", { class: "b", onclick: () => save(msg) }, "Save"), h("button", { class: "b g", onclick: () => { try { sessionStorage.removeItem(KEY); } catch {} pw = ""; login(); } }, "Log out"), h("a", { class: "b g", href: "/", style: "text-decoration:none" }, "View site")),
      h("div", { class: "tabs" }, Object.entries(tabs).map(([k, [label]]) => h("button", { class: k === tab ? "on" : "", onclick: () => { tab = k; show(); } }, label))),
      tabs[tab][1]());
  }

  addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });

  if (pw) {
    call("/api/login", { method: "POST" }).then(async () => { try { const fr = await fetch("/api/site?fresh=1", { cache: "no-store" }); if (fr.ok) window.setSite(await fr.json()); } catch {} data = JSON.parse(JSON.stringify(window.getSite())); show(); }).catch((e) => login(e.message === "Wrong password" ? "" : e.message));
  } else login();
};
