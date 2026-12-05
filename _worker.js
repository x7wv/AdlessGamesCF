// Cloudflare Pages worker: static site + tiny admin API.
// Bindings needed (Pages > Settings > Bindings / Variables):
//   SITE            KV namespace (stores site data + uploaded pictures)
//   ADMIN_PASSWORD  Secret (the editor password)

const MAX_IMG = 4 * 1024 * 1024;
const MAX_SITE = 2 * 1024 * 1024;
const MAX_GAME = 5 * 1024 * 1024;
const GKEY = /^[a-z0-9_-]{1,130}$/;
const IMG_TYPES = { "image/png": 1, "image/jpeg": 1, "image/webp": 1, "image/gif": 1 };
const SAFE_URL = /^https?:\/\/[^\s"'<>]+$/i;
const SAFE_IMG = /^(https?:\/\/[^\s"'<>]+|\/api\/img\/[a-f0-9]{16}|\/(gimg|cimg|aimg)\/[a-z0-9._-]+)$/i;
const TYPES = ["game", "app", "movie", "show", "anime"];

// ---------- game proxy ----------
// Only hosts the owner has set up (games switched to proxy in the editor, or the extra hosts list) can be reached, so this is not an open proxy.
const HOST_OK = /^(?=.{3,200}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,24}$/;
const NEVER = /(^|\.)(drive\.google\.com|youtube\.com|youtu\.be|googlevideo\.com)$/;

// an allow-list entry is either a plain hostname, or "*.base" meaning base + any subdomain of it
const isWildHost = (h) => h.startsWith("*.");
const hostEntryOk = (h) => (isWildHost(h) ? HOST_OK.test(h.slice(2)) : HOST_OK.test(h));
const hostEntryBase = (h) => (isWildHost(h) ? h.slice(2) : h);
function hostAllowed(host, hosts) {
  if (hosts.has(host)) return true;
  for (const h of hosts) {
    if (isWildHost(h)) {
      const base = h.slice(2);
      if (host === base || host.endsWith("." + base)) return true;
    }
  }
  return false;
}
const TEXTY = /^(text\/(html|css|javascript|plain|xml)|application\/(javascript|x-javascript|json|xml)|image\/svg\+xml)/i;
const SANDBOX = "sandbox allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-forms allow-modals allow-downloads";

// ---------- built-in ad blocker ----------
// A best-effort filter, not a guarantee: it strips known ad-network embeds out of the
// HTML before it reaches the visitor, and blocks pop-up/pop-under windows. It can't catch
// every ad (some sites deliberately disguise ads as ordinary game files), so it's one more
// layer on top of the proxy, not a replacement for it.
const AD_HOSTS = [
  "doubleclick.net", "googlesyndication.com", "googleadservices.com", "googletagservices.com",
  "adservice.google.com", "imasdk.googleapis.com", "pagead2.googlesyndication.com",
  "amazon-adsystem.com", "2mdn.net", "adnxs.com", "adsrvr.org", "pubmatic.com", "rubiconproject.com",
  "openx.net", "smartadserver.com", "adform.net", "criteo.com", "criteo.net", "media.net", "yieldmo.com",
  "sharethrough.com", "teads.tv", "moatads.com",
  "taboola.com", "outbrain.com", "revcontent.com", "mgid.com", "zedo.com",
  "propellerads.com", "propellerclick.com", "popads.net", "poper.ads", "popmyads.com", "popcash.net",
  "exoclick.com", "juicyads.com", "trafficjunky.net", "adsterra.com", "hilltopads.net",
  "clickadu.com", "adcash.com", "bidvertiser.com", "adroll.com", "chartboost.com",
  "applovin.com", "vungle.com", "ironsrc.com", "unityads.unity3d.com", "ads.yahoo.com",
  "advertising.com", "adtech.de", "serving-sys.com", "contextweb.com", "casalemedia.com",
  "adsymptotic.com", "adk2.com", "adsafeprotected.com", "ad-score.com",
  // ad networks common on browser-game sites
  "adinplay.com", "playwire.com", "venatusmedia.com", "aniview.com", "vidoomy.com", "primis.tech",
  "springserve.com", "spotxchange.com", "spotx.tv", "fwmrm.net", "33across.com", "lijit.com",
  "sovrn.com", "indexww.com", "gumgum.com", "yieldlove.com", "admixer.net", "a-ads.com",
  "coinzilla.com", "highperformanceformat.com", "profitablecpmrate.com", "effectivegatecpm.com",
  "monetag.com", "adsco.re", "onclickads.net", "onclkds.com", "richads.com", "galaksion.com",
  "adskeeper.com", "adskeeper.co.uk", "admaven.com", "ad-maven.com", "infolinks.com",
  "undertone.com", "kargo.com", "triplelift.com", "3lift.com", "bidswitch.net", "smaato.net",
  "inmobi.com", "adcolony.com", "mopub.com", "startapp.com", "aditude.io", "freestar.com",
  "pubfuture.com", "pubfuture-ad.com", "adpushup.com", "ezoic.net", "ezojs.com", "mediavine.com",
  "adthrive.com", "raptive.com", "snigelweb.com", "nitropay.com", "rumble.com/embedjs",
];
// trackers: blocked inside proxied games too, but on their own they don't make a game worth proxying
const TRACKER_HOSTS = [
  "google-analytics.com", "googletagmanager.com", "analytics.google.com", "scorecardresearch.com",
  "quantserve.com", "bluekai.com", "hotjar.com", "clarity.ms", "mixpanel.com", "segment.io",
  "segment.com", "amplitude.com", "yandex.ru/metrika", "mc.yandex.ru", "facebook.net", "connect.facebook.net",
  "hs-analytics.net", "newrelic.com", "nr-data.net", "histats.com", "statcounter.com",
];
const BLOCK_HOSTS = [...AD_HOSTS, ...TRACKER_HOSTS].filter((h) => !h.includes("/"));

// one combined pattern for "this src points at a blocked host", built once at startup
const AD_HOST_ALT = BLOCK_HOSTS.map((h) => h.replace(/\./g, "\\.")).join("|");
const AD_HOST_MATCH = "(?:https?:)?//(?:[a-z0-9-]+\\.)*(?:" + AD_HOST_ALT + ")(?=[/\"'?#)\\s<>]|$)";
const AD_SCRIPT_RE = new RegExp("<script\\b[^>]*\\bsrc\\s*=\\s*([\"'])" + AD_HOST_MATCH + "[^\"']*\\1[^>]*>\\s*<\\/script\\s*>", "gi");
const AD_IFRAME_RE = new RegExp("<iframe\\b[^>]*\\bsrc\\s*=\\s*([\"'])" + AD_HOST_MATCH + "[^\"']*\\1[^>]*>\\s*<\\/iframe\\s*>", "gi");
const AD_IMG_RE = new RegExp("<img\\b[^>]*\\bsrc\\s*=\\s*([\"'])" + AD_HOST_MATCH + "[^\"']*\\1[^>]*\\/?>", "gi");

// Runs first thing inside every proxied / pasted game page. Ad scripts that get added *after*
// the page loads (very common: a loader script injects the real ad SDK) are caught here: any
// script/iframe/img pointed at a blocked host, and any fetch/XHR/beacon to one, just fails — the
// same thing a normal browser ad blocker does, so games that cope with ad blockers keep working.
const RUNTIME_GUARD =
  "try{var AD=new RegExp(" + JSON.stringify("^(?:https?:)?//(?:[a-z0-9-]+\\.)*(?:" + AD_HOST_ALT + ")(?:[/:?#]|$)") + ",'i');" +
  "var bad=function(u){try{return typeof u==='string'?AD.test(u):(u&&typeof u.href==='string'?AD.test(u.href):false);}catch(e){return false;}};" +
  "var DEAD='https://ad-blocked.invalid/';" +
  "['HTMLScriptElement','HTMLIFrameElement','HTMLImageElement','HTMLSourceElement','HTMLLinkElement'].forEach(function(n){var C=window[n];if(!C)return;var key=n==='HTMLLinkElement'?'href':'src';var d=Object.getOwnPropertyDescriptor(C.prototype,key);if(!d||!d.set)return;" +
  "Object.defineProperty(C.prototype,key,{configurable:true,enumerable:d.enumerable,get:d.get,set:function(v){d.set.call(this,bad(String(v))?(n==='HTMLIFrameElement'?'about:blank':DEAD):v);}});});" +
  "var sa=Element.prototype.setAttribute;Element.prototype.setAttribute=function(k,v){if(typeof k==='string'&&/^(src|href)$/i.test(k)&&bad(String(v)))v=this.tagName==='IFRAME'?'about:blank':DEAD;return sa.call(this,k,v);};" +
  "var of=window.fetch;if(of)window.fetch=function(u,o){if(bad(typeof u==='string'?u:(u&&u.url)))return Promise.reject(new TypeError('Failed to fetch'));return of.apply(this,arguments);};" +
  "var xo=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){if(bad(String(u)))arguments[1]=DEAD;return xo.apply(this,arguments);};" +
  "if(navigator.sendBeacon){var sb=navigator.sendBeacon.bind(navigator);navigator.sendBeacon=function(u,d){return bad(String(u))?true:sb(u,d);};}" +
  "}catch(e){}";

// what /api/adscan looks for in a game page: plain indexOf on the lowercased text (fast, and no
// regex backtracking risk on a big page); a hit only counts at a hostname boundary
function findHosts(lower, list) {
  const out = [];
  for (const h of list) {
    let i = lower.indexOf(h);
    while (i !== -1) {
      const before = i === 0 ? "/" : lower[i - 1];
      const after = lower[i + h.length] || "/";
      if (/[./"'\s=(`]/.test(before) && !/[a-z0-9-]/.test(after)) { out.push(h); break; }
      i = lower.indexOf(h, i + 1);
    }
  }
  return out;
}

// strip known ad/tracker <script>/<iframe>/<img> embeds, add the runtime guard, and block
// pop-up/pop-under windows. proxyPrefix (e.g. "/px/1games.io"), when given, also patches
// fetch()/XHR so a root-relative request like "/api/x" from the proxied page goes back through
// the proxy instead of silently hitting our own site's root.
function stripAds(text, proxyPrefix) {
  text = text.replace(AD_SCRIPT_RE, "");
  text = text.replace(AD_IFRAME_RE, "");
  text = text.replace(AD_IMG_RE, "");
  const popupGuard = "try{window.open=function(){return null;};}catch(e){}";
  const fixGuard = proxyPrefix
    ? "try{var P=" + JSON.stringify(proxyPrefix) + ";" +
      "function px_fix(u){try{if(typeof u!=='string'||u.length<2)return u;if(u.charAt(0)==='/'&&u.charAt(1)!=='/'&&u.indexOf(P+'/')!==0&&u!==P)return P+u;return u;}catch(e){return u;}}" +
      "var px_open=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){arguments[1]=px_fix(u);return px_open.apply(this,arguments);};" +
      "var px_fetch=window.fetch;if(px_fetch)window.fetch=function(u,o){try{if(typeof u==='string')u=px_fix(u);else if(u&&typeof u.url==='string')u=new Request(px_fix(u.url),u);}catch(e){}return px_fetch.call(this,u,o);};" +
      "}catch(e){}"
    : "";
  const guard = "<script>(function(){" + popupGuard + RUNTIME_GUARD + fixGuard + "})();</script>";
  if (/<head[^>]*>/i.test(text)) text = text.replace(/<head[^>]*>/i, (m) => m + guard);
  else if (/<html[^>]*>/i.test(text)) text = text.replace(/<html[^>]*>/i, (m) => m + guard);
  else text = guard + text;
  return text;
}


async function allowedHosts(env, request) {
  const site = await loadSite(env, request);
  const set = new Set(site.proxyHosts || []);
  for (const it of site.items || []) {
    try { if (it.url && it.proxy) set.add(new URL(it.url).hostname.toLowerCase()); } catch {}
  }
  for (const h of [...set]) if (NEVER.test(hostEntryBase(h)) || !hostEntryOk(h)) set.delete(h);
  return set;
}

async function proxy(request, env, url) {
  const method = request.method;
  if (method !== "GET" && method !== "HEAD" && method !== "POST") return new Response("Method not allowed", { status: 405 });
  const m = url.pathname.match(/^\/px\/([^/]+)(\/.*)?$/);
  if (!m) return new Response("Not found", { status: 404 });
  const host = m[1].toLowerCase();
  const hosts = await allowedHosts(env, request);
  // truffled.lol cover pictures always go through (see picUrl in app.js), even if no truffled game is proxied
  const coverPic = host === "truffled.lol" && /^\/png\//.test(m[2] || "");
  if (!coverPic && !hostAllowed(host, hosts)) return new Response("That host isn't set up for the proxy.", { status: 403 });

  const target = "https://" + host + (m[2] || "/") + url.search;
  const hdr = new Headers();
  for (const k of ["range", "accept", "accept-language", "if-none-match", "if-modified-since", "content-type"]) {
    const v = request.headers.get(k); if (v) hdr.set(k, v);
  }
  hdr.set("user-agent", request.headers.get("user-agent") || "Mozilla/5.0");
  const body = method === "POST" ? await request.arrayBuffer() : undefined;
  let up;
  try { up = await fetch(target, { method, headers: hdr, body, redirect: "manual" }); }
  catch (e) { return new Response("Couldn't reach " + host, { status: 502 }); }

  // jsDelivr refuses files from some GitHub users ("User x is blocked"), which silently breaks every game
  // that loads its emulator from them. Fetch the same file straight from GitHub instead, and give it the
  // file type jsDelivr would have (GitHub serves everything as plain text, which browsers won't run).
  let forcedType = "";
  if (up.status === 403 && host === "cdn.jsdelivr.net" && method === "GET") {
    const g = (m[2] || "").match(/^\/gh\/([^/@]+)\/([^/@]+)(?:@([^/]+))?\/(.+)$/);
    if (g) {
      try {
        const r2 = await fetch("https://raw.githubusercontent.com/" + g[1] + "/" + g[2] + "/" + (g[3] || "HEAD") + "/" + g[4], { headers: hdr, redirect: "follow" });
        if (r2.ok) {
          up = r2;
          const ext = (g[4].split("?")[0].match(/\.([a-z0-9]+)$/i) || [])[1] || "";
          forcedType = ({ js: "text/javascript", mjs: "text/javascript", json: "application/json", html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", css: "text/css", wasm: "application/wasm", svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", mp3: "audio/mpeg", ogg: "audio/ogg", wav: "audio/wav", txt: "text/plain" })[ext.toLowerCase()] || "application/octet-stream";
        }
      } catch {}
    }
  }

  const out = new Headers();
  for (const k of ["content-type", "content-length", "content-range", "accept-ranges", "etag", "last-modified", "cache-control", "content-disposition"]) {
    const v = up.headers.get(k); if (v) out.set(k, v);
  }
  if (forcedType) out.set("content-type", forcedType);
  out.set("access-control-allow-origin", "*");
  out.set("cross-origin-resource-policy", "cross-origin");
  out.set("x-content-type-options", "nosniff");

  if (up.status >= 300 && up.status < 400 && up.headers.get("location")) {
    try {
      const to = new URL(up.headers.get("location"), target);
      const th = to.hostname.toLowerCase();
      if (!hostAllowed(th, hosts)) return new Response("Redirected to a host that isn't set up for the proxy: " + th, { status: 502 });
      out.set("location", "/px/" + th + to.pathname + to.search);
      return new Response(null, { status: up.status, headers: out });
    } catch { return new Response("Bad redirect", { status: 502 }); }
  }

  const ctype = (out.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const isHtml = ctype === "text/html" || ctype === "application/xhtml+xml";
  if (isHtml) out.set("content-security-policy", SANDBOX);
  if (!TEXTY.test(ctype) || request.method === "HEAD") {
    return new Response(request.method === "HEAD" ? null : up.body, { status: up.status, headers: out });
  }
  let text = await up.text();
  if (isHtml) text = stripAds(text, "/px/" + host);
  text = rewrite(text, hosts, host, isHtml, ctype);
  out.delete("content-length"); out.delete("etag"); out.delete("content-range");
  return new Response(text, { status: up.status, headers: out });
}

// point links that go to proxied hosts (or, when host is given, to the page's own host root)
// back through /px/. host is the hostname the page itself is currently being proxied as
// (e.g. serving /px/1games.io/...) — omit it (null/undefined) when there is no single such
// host, as for a pasted raw-HTML game, which isn't itself served under /px/ and may reference
// several different external hosts; in that case only the absolute/protocol-relative pass runs.
function rewrite(text, hosts, host, isHtml, ctype) {
  for (const h of hosts) {
    if (isWildHost(h)) {
      const escBase = h.slice(2).replace(/\./g, "\\.");
      const re = new RegExp("(?:https?:)?(\\\\?/)\\\\?/((?:[a-z0-9-]+\\.)*" + escBase + ")(?=[/\\\\\"'?#)\\s<>]|$)", "gi");
      text = text.replace(re, (_m, sl, mh) => "/px/".replace(/\//g, sl) + mh.toLowerCase());
    } else {
      const esc = h.replace(/\./g, "\\.");
      text = text.replace(new RegExp("(?:https?:)?(\\\\?/)\\\\?/" + esc + "(?=[/\\\\\"'?#)\\s<>]|$)", "gi"), (_m, sl) => "/px/".replace(/\//g, sl) + h);
    }
  }
  if (host) {
    const pre = "/px/" + host;
    if (isHtml) {
      text = text.replace(/(\s(?:src|href|action|data-src|poster)\s*=\s*["'])\/(?!\/|px\/)/gi, "$1" + pre + "/");
      text = text.replace(/(<meta[^>]+content\s*=\s*["']\d+;\s*url=)\/(?!\/|px\/)/gi, "$1" + pre + "/");
    }
    if (isHtml || ctype === "text/css") {
      text = text.replace(/url\(\s*(["']?)\/(?!\/|px\/)/gi, "url($1" + pre + "/");
    }
  }
  return text;
}

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...extra },
  });

async function sha(s) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}
async function authed(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const given = request.headers.get("x-admin-password") || "";
  const [a, b] = await Promise.all([sha(given), sha(env.ADMIN_PASSWORD)]);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

const str = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");

const REPORT_REASONS = ["wont-load", "black-screen", "laggy", "blocked", "controls", "other"];
const spaces = (u) => u.replace(/\s/g, "%20");

function clean(body) {
  if (!body || typeof body !== "object") throw new Error("Bad data");
  const out = { genres: [], items: [], updates: [], credits: [] };
  out.genres = (Array.isArray(body.genres) ? body.genres : []).slice(0, 100).map((g) => str(g, 60)).filter(Boolean);
  const seen = new Set();
  for (const it of (Array.isArray(body.items) ? body.items : []).slice(0, 3000)) {
    const type = TYPES.includes(it.type) ? it.type : "game";
    const slug = str(it.slug, 120).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
    if (!slug || seen.has(type + "/" + slug)) continue;
    seen.add(type + "/" + slug);
    // spaces are common in copied links (".../bfdia 5b/index.html"); they just mean %20, so fix them instead of refusing
    const url = spaces(str(it.url, 2000).trim());
    const img = spaces(str(it.img, 2000).trim());
    if (url && !SAFE_URL.test(url)) throw new Error(`"${slug}": game URL must start with http(s):// and can't contain quotes or < >`);
    if (img && !SAFE_IMG.test(img)) throw new Error(`"${slug}": bad picture URL`);
    out.items.push({
      id: str(it.id, 80) || `${type[0]}-${slug}`,
      type, slug,
      title: str(it.title, 200) || slug,
      url, img, html: it.html === true, proxy: it.proxy === true,
      episodes: (Array.isArray(it.episodes) ? it.episodes : []).slice(0, 600).map((e) => {
        const u = spaces(str(e && e.url, 2000).trim());
        if (u && !SAFE_URL.test(u)) throw new Error(`"${slug}": episode link must start with http(s)://`);
        return { season: str(e && e.season, 60), title: str(e && e.title, 160), url: u };
      }).filter((e) => e.url),
      genres: (Array.isArray(it.genres) ? it.genres : []).slice(0, 20).map((g) => str(g, 60)).filter((g) => out.genres.includes(g)),
    });
  }
  out.updates = (Array.isArray(body.updates) ? body.updates : []).slice(0, 500).map((u) => ({ date: str(u.date, 80), text: str(u.text, 5000) }));
  out.credits = (Array.isArray(body.credits) ? body.credits : []).slice(0, 100).map((c) => ({
    name: str(c.name, 100),
    youtube: /^[\w-]{6,20}$/.test(c.youtube || "") ? c.youtube : "",
  }));
  out.proxyHosts = (Array.isArray(body.proxyHosts) ? body.proxyHosts : []).slice(0, 100)
    .map((x) => str(x, 200).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[\/:?#].*$/, ""))
    .filter((x) => hostEntryOk(x));
  for (const k of ["discord", "addGameForm", "addMovieForm"]) {
    const v = str(body[k], 500).trim();
    if (v && !SAFE_URL.test(v)) throw new Error(`${k} must be an http(s) link`);
    out[k] = v;
  }
  return out;
}

async function loadSite(env, request) {
  if (env.SITE) {
    const v = await env.SITE.get("site", "json");
    if (v) return v;
  }
  const r = await env.ASSETS.fetch(new URL("/seed.json", request.url));
  return r.json();
}

async function api(request, env, url) {
  const path = url.pathname;
  const method = request.method;

  if (path === "/api/site" && method === "GET") {
    // visitors may see data up to a minute old; the admin editor asks with ?fresh=1 and always gets the live copy
    const fresh = url.searchParams.has("fresh");
    return json(await loadSite(env, request), 200, fresh ? {} : { "cache-control": "public, max-age=30, stale-while-revalidate=600" });
  }
  if (path === "/api/login" && method === "POST") {
    if (!env.ADMIN_PASSWORD) return json({ error: "ADMIN_PASSWORD is not set on the server yet." }, 503);
    if (await authed(request, env)) return json({ ok: true, kv: !!env.SITE });
    await new Promise((r) => setTimeout(r, 700));
    return json({ error: "Wrong password" }, 401);
  }
  if (path.startsWith("/api/img/") && method === "GET") {
    if (!env.SITE) return new Response("Not found", { status: 404 });
    const id = path.slice(9);
    if (!/^[a-f0-9]{16}$/.test(id)) return new Response("Not found", { status: 404 });
    const { value, metadata } = await env.SITE.getWithMetadata("img:" + id, "arrayBuffer");
    if (!value) return new Response("Not found", { status: 404 });
    return new Response(value, {
      headers: {
        "content-type": metadata?.type || "application/octet-stream",
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'",
      },
    });
  }

  if (path.startsWith("/api/game/") && method === "GET") {
    const key = path.slice(10);
    if (!env.SITE || !GKEY.test(key)) return new Response("Not found", { status: 404 });
    const v = await env.SITE.get("game:" + key);
    if (v === null) return new Response("Not found", { status: 404 });
    let out = stripAds(v);
    // if this pasted game is marked "load through the proxy", also route any of its absolute
    // references to allowed hosts (the admin's extra-hosts list) back through /px/, so a CDN
    // or font host it loads from can be reached even when it's blocked directly
    const site = await loadSite(env, request);
    const it = (site.items || []).find((x) => x.type + "-" + x.slug === key);
    if (it && it.proxy) {
      const hosts = await allowedHosts(env, request);
      out = rewrite(out, hosts, null, true, "text/html");
    }
    return new Response(out, {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache",
        // runs the pasted game in an isolated origin: it can't touch the site or the editor
        "content-security-policy": "sandbox allow-scripts allow-pointer-lock allow-popups allow-forms allow-modals allow-downloads",
      },
    });
  }

  // ---- "this game doesn't work" reports (public, no password) ----
  if (path === "/api/report" && method === "POST") {
    if (!env.SITE) return json({ error: "Reports aren't set up on the server yet." }, 503);
    const raw = await request.text();
    if (raw.length > 2000) return json({ error: "Too long" }, 413);
    let b; try { b = JSON.parse(raw); } catch { return json({ error: "Bad data" }, 400); }
    const type = str(b.type, 10), slug = str(b.slug, 120);
    const reason = REPORT_REASONS.includes(b.reason) ? b.reason : "";
    const note = str(b.note, 200).replace(/[\u0000-\u001f]/g, " ").trim();
    const ep = str(b.ep, 80).replace(/[\u0000-\u001f]/g, " ").trim();
    if (!reason) return json({ error: "Pick what's wrong" }, 400);
    const site = await loadSite(env, request);
    if (!(site.items || []).some((x) => x.type === type && x.slug === slug)) return json({ error: "Unknown game" }, 404);
    // who's asking, as a short hash (the raw IP is never stored)
    const ip = request.headers.get("cf-connecting-ip") || "?";
    const who = [...(await sha("adless-report:" + ip))].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
    const rlKey = "rl:" + who;
    const n = +((await env.SITE.get(rlKey)) || 0);
    if (n >= 20) return json({ error: "You've sent a lot of reports. Try again in an hour." }, 429);
    await env.SITE.put(rlKey, String(n + 1), { expirationTtl: 3600 });
    // the same person reporting the same game again within 6 hours only counts once
    const dKey = "rd:" + who + ":" + type + "-" + slug;
    if (await env.SITE.get(dKey)) return json({ ok: true });
    await env.SITE.put(dKey, "1", { expirationTtl: 21600 });
    const at = Date.now();
    const id = "rep:" + type + "-" + slug + ":" + at.toString(36) + "-" + crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
    // KV metadata is capped at 1024 bytes, so trim the note if fancy characters push it over
    const meta = { t: type, s: slug, r: reason, n: note, e: ep, at };
    while (new TextEncoder().encode(JSON.stringify(meta)).length > 1000 && meta.n) meta.n = meta.n.slice(0, -10);
    if (new TextEncoder().encode(JSON.stringify(meta)).length > 1000) meta.e = "";
    await env.SITE.put(id, "", { expirationTtl: 60 * 86400, metadata: meta });
    return json({ ok: true });
  }

  // everything below needs the password
  if (!(await authed(request, env))) {
    await new Promise((r) => setTimeout(r, 700));
    return json({ error: "Not allowed" }, 401);
  }
  if (!env.SITE) return json({ error: "KV namespace 'SITE' is not bound to this project yet." }, 503);

  if (path === "/api/site" && method === "PUT") {
    const raw = await request.text();
    if (raw.length > MAX_SITE) return json({ error: "Too much data" }, 413);
    let data;
    try { data = clean(JSON.parse(raw)); } catch (e) { return json({ error: e.message }, 400); }
    await env.SITE.put("site", JSON.stringify(data));
    return json({ ok: true, items: data.items.length });
  }
  if (path.startsWith("/api/game/") && (method === "PUT" || method === "DELETE")) {
    const key = path.slice(10);
    if (!GKEY.test(key)) return json({ error: "Bad game id" }, 400);
    if (method === "DELETE") { await env.SITE.delete("game:" + key); return json({ ok: true }); }
    const raw = await request.text();
    if (!raw.trim()) return json({ error: "Empty HTML" }, 400);
    if (raw.length > MAX_GAME) return json({ error: "That HTML is over 5 MB" }, 413);
    await env.SITE.put("game:" + key, raw);
    return json({ ok: true, size: raw.length });
  }
  if (path === "/api/img" && method === "POST") {
    const type = (request.headers.get("content-type") || "").split(";")[0].trim();
    if (!IMG_TYPES[type]) return json({ error: "Only PNG, JPG, WebP or GIF pictures" }, 400);
    const buf = await request.arrayBuffer();
    if (buf.byteLength > MAX_IMG) return json({ error: "Picture is over 4 MB" }, 413);
    if (!buf.byteLength) return json({ error: "Empty file" }, 400);
    const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const name = str(decodeURIComponent(request.headers.get("x-filename") || ""), 120);
    await env.SITE.put("img:" + id, buf, { metadata: { type, name, size: buf.byteLength, at: Date.now() } });
    return json({ ok: true, id, url: "/api/img/" + id });
  }
  if (path === "/api/imgs" && method === "GET") {
    const out = [];
    let cursor;
    do {
      const l = await env.SITE.list({ prefix: "img:", cursor });
      for (const k of l.keys) out.push({ id: k.name.slice(4), url: "/api/img/" + k.name.slice(4), ...(k.metadata || {}) });
      cursor = l.list_complete ? undefined : l.cursor;
    } while (cursor);
    return json(out.sort((a, b) => (b.at || 0) - (a.at || 0)));
  }
  if (path.startsWith("/api/img/") && method === "DELETE") {
    const id = path.slice(9);
    if (!/^[a-f0-9]{16}$/.test(id)) return json({ error: "Bad id" }, 400);
    await env.SITE.delete("img:" + id);
    return json({ ok: true });
  }
  // ---- ad scan: fetch one game page (plus up to 2 frames it embeds) and list ad / tracker hosts ----
  if (path === "/api/adscan" && method === "POST") {
    let b; try { b = await request.json(); } catch { return json({ error: "Bad data" }, 400); }
    const start = str(b.url, 2000).trim();
    if (!SAFE_URL.test(start)) return json({ error: "Bad URL" }, 400);
    const grab = async (u) => {
      const ac = new AbortController();
      const t = setTimeout(() => ac.abort(), 8000);
      try {
        const r = await fetch(u, { headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", accept: "text/html,*/*" }, redirect: "follow", signal: ac.signal });
        const ct = (r.headers.get("content-type") || "").toLowerCase();
        if (!/html|javascript|text\/plain/.test(ct)) return { status: r.status, url: r.url || u, text: "" };
        // read at most ~1.5 MB
        const reader = r.body.getReader(); const dec = new TextDecoder(); let text = "", n = 0;
        while (n < 1.5e6) { const { done, value } = await reader.read(); if (done) break; n += value.length; text += dec.decode(value, { stream: true }); }
        try { reader.cancel(); } catch {}
        return { status: r.status, url: r.url || u, text };
      } finally { clearTimeout(t); }
    };
    let main;
    try { main = await grab(start); } catch (e) { return json({ ok: false, error: e.name === "AbortError" ? "Timed out" : "Couldn't reach it" }); }
    const ads = new Set(), trackers = new Set();
    const scan = (text) => { const l = text.toLowerCase(); findHosts(l, AD_HOSTS).forEach((h) => ads.add(h)); findHosts(l, TRACKER_HOSTS).forEach((h) => trackers.add(h)); };
    scan(main.text);
    // games are often an iframe of another page; peek one level in (max 2 frames)
    const frames = [...main.text.matchAll(/<iframe\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map((m) => { try { return new URL(m[1], main.url).href; } catch { return ""; } })
      .filter((u) => /^https?:/i.test(u) && !findHosts(u.toLowerCase(), BLOCK_HOSTS).length).slice(0, 2);
    for (const f of frames) { try { scan((await grab(f)).text); } catch {} }
    const hash = [...(await sha(main.text))].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
    return json({ ok: main.status < 400, status: main.status, ads: [...ads], trackers: [...trackers], frames, hash });
  }
  if (path === "/api/reports" && method === "GET") {
    const out = [];
    let cursor;
    for (let page = 0; page < 10; page++) {
      const l = await env.SITE.list({ prefix: "rep:", cursor });
      for (const k of l.keys) { const m = k.metadata || {}; out.push({ key: k.name, type: m.t, slug: m.s, reason: m.r, note: m.n || "", ep: m.e || "", at: m.at || 0 }); }
      if (l.list_complete) break;
      cursor = l.cursor;
    }
    return json(out.sort((a, b) => b.at - a.at));
  }
  if (path === "/api/reports" && method === "DELETE") {
    let b; try { b = await request.json(); } catch { return json({ error: "Bad data" }, 400); }
    const keys = (Array.isArray(b.keys) ? b.keys : []).filter((k) => typeof k === "string" && k.startsWith("rep:") && k.length < 300).slice(0, 500);
    await Promise.all(keys.map((k) => env.SITE.delete(k)));
    return json({ ok: true, deleted: keys.length });
  }
  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/px/")) {
      try { return await proxy(request, env, url); }
      catch (e) { return new Response("Proxy error: " + e.message, { status: 500 }); }
    }
    if (url.pathname.startsWith("/api/")) {
      try { return await api(request, env, url); }
      catch (e) { return json({ error: "Server error: " + e.message }, 500); }
    }
    // safety net: a script on a proxied page sometimes asks for a root-relative path (like
    // "/some.ajax") that our own patching in stripAds() didn't catch in time; if that request's
    // Referer shows it came from one of our /px/<host>/ pages, send it back through the proxy
    // for that host instead of falling through to the site itself.
    if (url.pathname !== "/" && !url.pathname.startsWith("/px/") && (request.method === "GET" || request.method === "POST")) {
      const ref = request.headers.get("referer") || "";
      try {
        const refUrl = new URL(ref);
        if (refUrl.origin === url.origin) {
          const rm = refUrl.pathname.match(/^\/px\/([^/]+)\//);
          if (rm) {
            const fixedUrl = new URL(url.toString());
            fixedUrl.pathname = "/px/" + rm[1] + url.pathname;
            try { return await proxy(request, env, fixedUrl); }
            catch (e) { /* fall through to normal handling below */ }
          }
        }
      } catch {}
    }

    let res = await env.ASSETS.fetch(request);
    // single-page-app fallback: unknown paths without a file extension get the app shell
    if (res.status === 404 && request.method === "GET" && !/\.[a-z0-9]{2,5}$/i.test(url.pathname)) {
      res = await env.ASSETS.fetch(new URL("/index.html", request.url));
    }
    // browser caching for static files (pictures keep a week, code a few minutes then refresh in the background)
    if (res.status === 200 && request.method === "GET") {
      const p = url.pathname;
      const cc = /\.(png|jpe?g|gif|webp|svg|ico|woff2?)$/i.test(p) ? "public, max-age=604800"
        : /\.(js|css)$/i.test(p) ? "public, max-age=300, stale-while-revalidate=86400" : null;
      if (cc) { res = new Response(res.body, res); res.headers.set("cache-control", cc); }
    }
    return res;
  },
};
