#!/usr/bin/env node
/* ---------------------------------------------------------------
   Static file server plus the gear lookup service.

   The browser can't fetch manufacturer sites directly — cross-origin rules
   block it — so the lookup runs here instead. It searches, pulls the two or
   three most promising pages, strips them to text, and hands that to the same
   inference engine the browser uses. If the search or the fetches fail, the
   engine still runs on the garment name alone, so the button always returns
   something and always says where the numbers came from.

     node server.js [port]
----------------------------------------------------------------*/

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const dns = require("dns").promises;
const net = require("net");
const {inferGarment} = require("./insulation.js");

const PORT = +(process.argv[2] || process.env.PORT || 8765);
// Behind a reverse proxy, bind to the loopback so the Node process isn't
// reachable from outside on its own — see INSTALL.md.
const HOST = process.env.HOST || "0.0.0.0";
const ROOT = __dirname;

/* Where the synced copy of the gear list and ride history lives.

   Deliberately NOT inside the app directory by default under systemd: the unit
   mounts that read-only, which is worth keeping. StateDirectory= hands the
   service a writable /var/lib/cycling-weather-matrix and the unit points
   STATE_DIR at it. Locally it falls back to alongside the app, which is what
   you want when running it by hand.

   Nothing here is servable as a static file — the allow-list below admits no
   .json at all — so state.json cannot be fetched over HTTP by accident. */
const STATE_DIR = process.env.STATE_DIR || __dirname;
const STATE_FILE = path.join(STATE_DIR, "state.json");
const STATE_PREV = path.join(STATE_DIR, "state.prev.json");
const STATE_MAX_BYTES = 4 * 1024 * 1024;

/* --- Where backups live, and why it is its own directory ---------

   state.prev.json is one step of insurance and no more: it holds the version
   before the last write, which is the wrong thing entirely when what you want
   is the gear list as it stood in March. So backups are kept as dated files,
   and they are kept somewhere an update cannot reach.

   That last part is the whole point of a separate directory. Updating this app
   means replacing the files in its own directory -- a git pull, a fresh clone,
   a rebuilt container -- and anything sitting among them is at the mercy of
   that. A directory of its own, listed in .gitignore, is never tracked and
   never checked out over.

   Under systemd it is already outside the app: StateDirectory= hands the
   service a writable /var/lib/cycling-weather-matrix that survives updates and
   STATE_DIR points at it, so backups land in there. Running by hand it falls
   back to a backups/ directory beside the app, which is still separate from
   everything git manages. BACKUP_DIR overrides both -- point it at an external
   disk or a synced folder and nothing else changes. */
const BACKUP_DIR = process.env.BACKUP_DIR || path.join(STATE_DIR, "backups");
const SCHEDULE_FILE = path.join(BACKUP_DIR, "schedule.json");

/* Retention is a plain count: the newest KEEP files survive and the rest are
   pruned oldest-first. Nothing cleverer, because anything cleverer has to be
   explained before it can be trusted, and a month of daily copies is what this
   is actually for. A restore takes its safety copy first, which makes that
   copy the newest file in the directory and so never the one pruned. */
const KEEP_DEFAULT = 30, KEEP_MAX = 500;
const BACKUP_LIST_MAX = 500;

/* How often the scheduler wakes up to see whether a backup is due. Well under
   the shortest interval it will accept, so a due backup is never late by more
   than this. */
const SCHEDULE_TICK_MS = 5 * 60 * 1000;
const EVERY_HOURS_MIN = 1, EVERY_HOURS_MAX = 24 * 30;

/* The lookup endpoint makes outbound requests on someone else's behalf, which
   is worth a limit before it faces a network. A handful per minute is far more
   than a person editing their wardrobe will ever need. */
/* Who is calling, for rate-limiting purposes.

   X-Forwarded-For is a list the client starts and each proxy appends to, so
   the FIRST entry is whatever the caller chose to put there and the LAST is
   the one the nearest trusted proxy added. Reading the first entry means the
   limit is keyed on a value the attacker controls — a different fake header
   on each request buys unlimited lookups. Both supplied configs append this
   way: nginx via $proxy_add_x_forwarded_for, Caddy by default.

   So: only believe the header at all when the connection itself came from a
   proxy we trust, and then count back TRUST_PROXY_HOPS from the end. One hop
   is the supplied setup (nginx or Caddy on the same box). Put something else
   in front of that — Cloudflare, a load balancer — and raise it to match, or
   every visitor shares one bucket. */
const TRUST_HOPS = Math.max(1, +(process.env.TRUST_PROXY_HOPS || 1));

function isLocalPeer(ip){
  if (!ip) return false;
  const s = String(ip).replace(/^::ffff:/, "");
  return s === "::1" || s === "127.0.0.1" || /^127\./.test(s);
}

function clientIP(req){
  const peer = req.socket.remoteAddress || "unknown";
  // A direct connection has no proxy to have written the header, so anything
  // in it is the caller's own invention.
  if (!isLocalPeer(peer)) return peer;
  const chain = String(req.headers["x-forwarded-for"] || "")
    .split(",").map(s => s.trim()).filter(Boolean);
  if (!chain.length) return peer;
  const i = chain.length - TRUST_HOPS;
  return i >= 0 ? chain[i] : chain[0];
}

const RATE = {max: +(process.env.LOOKUP_RATE || 12), windowMs: 60_000, hits: new Map()};

/* Backup actions get a bucket of their own, and finding out why is what
   testing this was for. Sharing the lookup's twelve a minute meant a handful
   of gear lookups could leave a RESTORE refused -- the one operation in the
   app that must not be blocked, since you are reaching for it precisely when
   something has already gone wrong. Different resource, different limit:
   these are local disk writes rather than outbound requests to someone else's
   site, so the cap is there to stop a runaway loop and nothing more. */
const BACKUP_RATE = {max: +(process.env.BACKUP_RATE || 60), windowMs: 60_000, hits: new Map()};

function rateLimited(ip, bucket){
  const b = bucket || RATE;
  const now = Date.now();
  const seen = (b.hits.get(ip) || []).filter(t => now - t < b.windowMs);
  if (seen.length >= b.max){ b.hits.set(ip, seen); return true; }
  seen.push(now);
  b.hits.set(ip, seen);
  if (b.hits.size > 5000) b.hits.clear();   // crude, but this is one process
  return false;
}
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 " +
           "(KHTML, like Gecko) Chrome/126.0 Safari/537.36";

const MIME = {
  ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8",
  ".css":"text/css; charset=utf-8", ".json":"application/json; charset=utf-8",
  ".svg":"image/svg+xml", ".ico":"image/x-icon", ".png":"image/png",
  ".webmanifest":"application/manifest+json; charset=utf-8"
};

/* --- Fetching --------------------------------------------------- */

/* --- Where this server is allowed to reach ------------------------

   The lookup fetches pages chosen by a search engine, on behalf of whoever
   called the endpoint. That is a server making requests to an address it did
   not choose, which is the shape of an SSRF: get a page ranked for a
   distinctive garment name, point it at 169.254.169.254 or at something bound
   to loopback, and the server fetches it from inside the network and hands
   back the body.

   So the destination is checked rather than trusted. Every hostname is
   resolved and every resulting address tested against the ranges that are
   only ever reachable from inside — loopback, private, link-local (which is
   where cloud metadata lives), carrier NAT, multicast and reserved space.
   Redirects are followed by hand for the same reason: a public URL that
   answers 302 to localhost would otherwise walk straight past a check done
   only on the first hop. */

const BLOCKED_V4 = [
  [[0,0,0,0], 8],           // "this network"
  [[10,0,0,0], 8],          // private
  [[100,64,0,0], 10],       // carrier-grade NAT
  [[127,0,0,0], 8],         // loopback
  [[169,254,0,0], 16],      // link-local — cloud metadata (169.254.169.254)
  [[172,16,0,0], 12],       // private
  [[192,0,0,0], 24],        // IETF protocol assignments
  [[192,168,0,0], 16],      // private
  [[198,18,0,0], 15],       // benchmarking
  [[224,0,0,0], 4],         // multicast
  [[240,0,0,0], 4]          // reserved, includes 255.255.255.255
];

function v4Blocked(ip){
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const asInt = ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
  return BLOCKED_V4.some(([base, bits]) => {
    const baseInt = ((base[0] << 24) >>> 0) + (base[1] << 16) + (base[2] << 8) + base[3];
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (asInt & mask) === (baseInt & mask);
  });
}

function isBlockedAddress(ip){
  const v = net.isIP(ip);
  if (v === 4) return v4Blocked(ip);
  if (v !== 6) return true;                       // not an address at all
  const s = ip.toLowerCase().replace(/^\[|\]$/g, "");
  // IPv4 carried inside IPv6 is still IPv4 — ::ffff:127.0.0.1 must not pass.
  const mapped = s.match(/(?:^::ffff:|^::)((?:\d{1,3}\.){3}\d{1,3})$/);
  if (mapped) return v4Blocked(mapped[1]);
  if (s === "::1" || s === "::") return true;     // loopback, unspecified
  if (/^f[cd]/.test(s)) return true;              // fc00::/7 unique local
  if (/^fe[89ab]/.test(s)) return true;           // fe80::/10 link-local
  if (/^ff/.test(s)) return true;                 // multicast
  return false;
}

/* Resolve a URL and refuse it if it points anywhere internal. Returns the
   parsed URL and the addresses that passed, so the caller connects to exactly
   what was checked.

   That last part is the point. A check that resolves the name and then hands
   the URL to something that resolves it AGAIN is a check on a different
   question: a name whose owner answers "a public address" to the first lookup
   and "127.0.0.1" to the second, with a zero TTL, passes the check and lands
   inside (DNS rebinding). So the connection below never looks the name up. */
async function checkedTarget(raw){
  let u;
  try{ u = new URL(raw); }catch(e){ return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  // A non-standard port is how you reach an internal service that happens to
  // sit on a public-looking host. Nothing we want is served off one.
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const host = u.hostname.replace(/^\[|\]$/g, "");
  // A literal address skips DNS but still gets checked.
  if (net.isIP(host)){
    return isBlockedAddress(host) ? null : {url: u, addrs: [{address: host, family: net.isIP(host)}]};
  }
  let addrs;
  try{ addrs = await dns.lookup(host, {all: true}); }
  catch(e){ return null; }
  if (!addrs.length || addrs.some(a => isBlockedAddress(a.address))) return null;
  return {url: u, addrs: addrs.map(a => ({address: a.address, family: a.family}))};
}

async function checkedURL(raw){
  const t = await checkedTarget(raw);
  return t ? t.url : null;
}

/* A lookup function for http(s).request that answers only with addresses
   checkedTarget already passed. Node may ask for every address (autoSelectFamily)
   or for one; both shapes are answered, and neither ever reaches DNS. */
function pinnedLookup(addrs){
  return (hostname, opts, cb) => {
    if (typeof opts === "function"){ cb = opts; opts = {}; }
    const want = typeof opts === "number" ? opts : (opts && opts.family) || 0;
    const list = want ? addrs.filter(a => a.family === want) : addrs;
    if (!list.length){
      const e = new Error(`no checked address for ${hostname}`); e.code = "ENOTFOUND";
      return process.nextTick(() => cb(e));
    }
    if (opts && opts.all) return process.nextTick(() => cb(null, list));
    process.nextTick(() => cb(null, list[0].address, list[0].family));
  };
}

const MAX_REDIRECTS = 4;
const MAX_PAGE_BYTES = 3 * 1024 * 1024;   // a product page, not a download

/* One request, to a checked target, no redirects followed. Uses http(s).request
   rather than fetch because fetch offers no way to say which address to
   connect to. No accept-encoding is sent, so the body arrives as plain text. */
function requestOnce(target, signal){
  const mod = target.url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(target.url, {
      method: "GET", signal,
      lookup: pinnedLookup(target.addrs),
      headers: {"user-agent": UA, "accept-language": "en-GB,en;q=0.9"}
    }, res => {
      const status = res.statusCode, headers = res.headers;
      if (status >= 300 && status < 400){ res.resume(); return resolve({status, headers, body: ""}); }
      const type = headers["content-type"] || "";
      if (status < 200 || status >= 300 || !/text\/html|text\/plain/.test(type)){
        res.resume(); return resolve({status, headers, body: null});
      }
      let size = 0; const chunks = [];
      res.on("data", c => {
        size += c.length;
        if (size > MAX_PAGE_BYTES){ req.destroy(new Error("page too large")); return; }
        chunks.push(c);
      });
      res.on("end", () => resolve({status, headers, body: Buffer.concat(chunks).toString("utf8")}));
      res.on("error", reject);
    });
    req.on("error", reject);
    req.end();
  });
}

async function get(url, timeoutMs = 8000){
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try{
    let raw = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++){
      const target = await checkedTarget(raw);
      if (!target) return null;
      // Followed by hand so each hop is checked, not just the first.
      const res = await requestOnce(target, ctrl.signal);
      if (res.status >= 300 && res.status < 400){
        const loc = res.headers.location;
        if (!loc) return null;
        raw = new URL(loc, target.url).toString();   // relative redirects resolve
        continue;
      }
      return res.body;                                // null unless a 2xx text page
    }
    return null;                                      // too many redirects
  }catch(e){
    return null;
  }finally{ clearTimeout(t); }
}

/* DuckDuckGo's lightweight endpoints tolerate a plain server-side GET where
   the major engines block it. Two shapes, because either can go down. */
async function search(query){
  const q = encodeURIComponent(query);
  const endpoints = [
    `https://lite.duckduckgo.com/lite/?q=${q}`,
    `https://html.duckduckgo.com/html/?q=${q}`
  ];
  for (const url of endpoints){
    const html = await get(url);
    if (!html) continue;
    const links = [];
    // Results are wrapped in a redirect: /l/?uddg=<encoded target>
    const re = /uddg=([^"&]+)/g;
    let m;
    while ((m = re.exec(html)) !== null && links.length < 12){
      try{
        const target = decodeURIComponent(m[1]);
        if (/^https?:\/\//.test(target) && !links.includes(target)) links.push(target);
      }catch(e){}
    }
    if (links.length) return links;
  }
  return [];
}

/* Prefer the maker's own site and the retailers that publish spec tables;
   skip marketplaces and forums, which quote nothing useful. */
const SKIP = /(ebay|amazon|aliexpress|pinterest|facebook|instagram|reddit|youtube|marktplaats|vinted)\./i;
const PREFER = /(castelli|assos|rapha|gore|sportful|endura|pearlizumi|gripgrab|bioracer|agu|santini|maap|velocio|wiggle|sigmasports|bike24|bike-components|competitivecyclist|cyclingtips|road\.cc|bikeradar)/i;

function rank(urls){
  return urls.slice().sort((a, b) => (PREFER.test(b) ? 1 : 0) - (PREFER.test(a) ? 1 : 0))
             .filter(u => !SKIP.test(u));
}

function toText(html){
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&")
    .replace(/&deg;/gi, "°").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/\s+/g, " ")
    .trim();
}

async function lookup(name, slot){
  const sources = [];
  let text = "";
  let searchWorked = false;

  const urls = rank(await search(`${name} cycling temperature range fabric`));
  if (urls.length){
    searchWorked = true;
    for (const url of urls.slice(0, 3)){
      const html = await get(url);
      if (!html) continue;
      const t = toText(html).slice(0, 40000);
      if (t.length < 400) continue;
      text += " " + t;
      sources.push(url);
      if (text.length > 60000) break;
    }
  }

  const result = inferGarment({name, slot, text});
  result.sources = sources;
  result.source = sources.length ? "web" : (searchWorked ? "inference (pages unreadable)" : "inference (search unavailable)");
  if (!sources.length){
    result.confidence = result.confidence === "high" ? "medium" : result.confidence;
    result.evidence.push("No page could be read, so these are derived from the garment name and fabric words alone — check them against how the garment actually wears.");
  }
  return result;
}

/* --- Synced state ------------------------------------------------
   One document, written whole. Small enough that rewriting it costs nothing,
   and simple enough that a backup is a file copy. */

function readState(){
  try{ return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); }
  catch(e){ return null; }
}

/* Temp file then rename, because a crash halfway through a write would
   otherwise leave truncated JSON where the gear list used to be. The previous
   version is kept alongside as the cheapest possible insurance. */
function writeState(doc){
  const text = JSON.stringify(doc);
  if (Buffer.byteLength(text) > STATE_MAX_BYTES) throw new Error("state too large");
  fs.mkdirSync(STATE_DIR, {recursive: true});
  try{ if (fs.existsSync(STATE_FILE)) fs.copyFileSync(STATE_FILE, STATE_PREV); }catch(e){}
  const tmp = STATE_FILE + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, STATE_FILE);
}

/* A whole-list store (gear, favourites) in an incoming write gives way to the
   stored one when its stamp is older. A missing stamp is older than any
   stamp. Without this, a tab left open since yesterday pushes its day-old
   gear along with today's ride, and the newer list from another device is
   gone: the browser only pulls once, when it loads.

   Equal stamps let the write through (it is the same list, or the same
   browser), and so does an unstamped write over an unstamped store, which is
   how it always behaved. History is not touched here; it merges ride by ride
   in the browser. */
function keepNewerLists(stored, doc){
  const kept = [];               // which lists were held back, for the writer to be told
  if (!stored) return kept;
  for (const [key, stamp] of [["gear", "gearUpdatedAt"], ["favourites", "favouritesUpdatedAt"]]){
    if (!Array.isArray(stored[key])) continue;
    const have = String(stored[stamp] || ""), incoming = String(doc[stamp] || "");
    if (have && incoming < have){
      doc[key] = stored[key];
      doc[stamp] = stored[stamp];
      kept.push(key);
    }
  }
  return kept;
}

/* --- History, ride by ride -------------------------------------
   A browser pulls once, when it loads, and pushes its whole history after
   every change. Written whole, a tab left open since before another device
   added a ride pushed a history without it, and the server copy (and any
   backup taken in between) lost the ride until that device next synced. So
   the server merges rides the way the browser does, with the same rule
   (rideWins in history.js; a test checks the two agree), applies deletions
   carried as tombstones, and only replaces the whole list when the write
   says it is a restore (historyReplacedAt newer than the stored one). A
   writer whose stamp is older than the stored one has not seen the last
   restore, and may only add rides saved after it. */
const HISTORY_MAX = 300, TOMBS_MAX = 500;

/* The synced document's shape, as in sync.js (a test keeps them equal). A
   write is refused, not stored, when its shape is newer than this server
   understands (update the server) or older than what is stored (a page
   from before an update, which would write the old shape over the new).
   No number means 1. */
const STATE_SCHEMA = 1;
const docSchema = doc => (Number.isInteger(doc && doc.schema) && doc.schema >= 1 ? doc.schema : 1);
function schemaRefusal(stored, doc){
  const theirs = docSchema(doc), have = stored ? docSchema(stored) : 1;
  if (theirs > STATE_SCHEMA)
    return "That data comes from a newer version of the app than this server runs. Update the server.";
  if (theirs < have)
    return "This page is from an older version of the app than the data on the server. Reload it.";
  return null;
}

function rideWins(inc, existing){
  const incRated = inc.delta != null, hasRated = existing.delta != null;
  if (incRated !== hasRated) return incRated;
  if (incRated){
    const a = String(inc.ratedAt || ""), b = String(existing.ratedAt || "");
    if (a !== b) return a > b;
  }
  if (!!inc.actual !== !!existing.actual) return !!inc.actual;
  return true;
}

const cleanTombs = t => {
  const out = {};
  if (t && typeof t === "object" && !Array.isArray(t))
    for (const [id, at] of Object.entries(t)) if (id && typeof at === "string" && at) out[id] = at;
  return out;
};
const rideList = v => Array.isArray(v) ? v.filter(r => r && typeof r === "object" && typeof r.id === "string" && r.id) : [];
const buried = (ride, tombs) => !!tombs[ride.id] && !(ride.ratedAt && ride.ratedAt > tombs[ride.id]);

/* Returns true when the stored result differs from what the writer sent in
   a way the writer should see: a ride it lacks, a ride it has that is gone,
   or a ride where the server's copy won. */
function mergeHistory(stored, doc){
  const theirs = rideList(doc.history), mine = stored ? rideList(stored.history) : [];
  const sent = new Set(theirs.map(r => r.id));
  let serverWon = false;
  const replaced = String(doc.historyReplacedAt || ""), had = String((stored && stored.historyReplacedAt) || "");
  if (!stored || (replaced && replaced > had)){
    doc.history = theirs;
    doc.deletedRides = cleanTombs(doc.deletedRides);
    doc.historyReplacedAt = replaced || had;
    return false;
  }
  const tombs = cleanTombs(stored.deletedRides);
  for (const [id, at] of Object.entries(cleanTombs(doc.deletedRides))) if (!tombs[id] || at > tombs[id]) tombs[id] = at;

  const byId = new Map();
  mine.forEach(r => { if (!buried(r, tombs)) byId.set(r.id, r); });
  /* A writer that has not seen the last restore still holds the rides it
     undid. It may add rides it saved after that restore, and update rides the
     server has; it may not bring back the ones the restore removed. */
  const behind = had && replaced < had;
  theirs.forEach(r => {
    if (buried(r, tombs)) return;
    const ex = byId.get(r.id);
    if (!ex && behind && !(typeof r.savedAt === "string" && r.savedAt > had)) return;
    if (!ex || rideWins(r, ex)) byId.set(r.id, ex ? Object.assign({}, ex, r) : r);
    else serverWon = true;
  });
  // Newest rides last, as the browser keeps them, and the same cap.
  const merged = [...byId.values()].sort((a, b) => String(a.startISO || "").localeCompare(String(b.startISO || "")));
  doc.history = merged.slice(-HISTORY_MAX);
  doc.deletedRides = Object.fromEntries(Object.entries(tombs).sort((a, b) => a[1].localeCompare(b[1])).slice(-TOMBS_MAX));
  doc.historyReplacedAt = had;
  const result = new Set(doc.history.map(r => r.id));
  return serverWon || result.size !== sent.size || [...result].some(id => !sent.has(id));
}

/* --- intervals.icu ----------------------------------------------
   The rider's own account, read with a personal API key: recorded rides (to
   learn from without uploading each file), planned workouts (to fill in the
   Ride tab), routes (to keep as favourites), and a comment written back to a
   ride once it is rated.

   The key lives in the environment (INTERVALS_API_KEY) and nowhere else: it is
   never sent to the browser, never written to state, never in a backup. Each
   route below answers with the few fields the app uses, not intervals.icu's
   own objects, so nothing it adds later leaks through by accident.

   The host is fixed, but the request still goes through checkedTarget and a
   pinned connection like every outbound request here, with a browser user
   agent because intervals.icu sits behind Cloudflare, which challenges
   library defaults. The transport can be replaced (setIcuTransport) so the
   tests can answer for intervals.icu, and a test harness can route through a
   proxy where direct connections are not allowed.

   Athlete id "0" means "the owner of this key". */
const ICU_BASE = "https://intervals.icu/api/v1";
const ICU_KEY = () => process.env.INTERVALS_API_KEY || "";
const ICU_ATHLETE = () => (/^i?\d+$/.test(process.env.INTERVALS_ATHLETE_ID || "") ? process.env.INTERVALS_ATHLETE_ID : "0");
const ICU_RATE = {max: 60, windowMs: 60_000, hits: new Map()};
const ICU_MAX_BYTES = 8 * 1024 * 1024;

async function icuPinnedTransport(method, url, headers, body){
  const target = await checkedTarget(url);
  if (!target) throw new Error("intervals.icu could not be reached from this server");
  return new Promise((resolve, reject) => {
    const req = https.request(target.url, {method, headers, lookup: pinnedLookup(target.addrs), timeout: 20000}, res => {
      let size = 0; const chunks = [];
      res.on("data", c => {
        size += c.length;
        if (size > ICU_MAX_BYTES){ req.destroy(new Error("intervals.icu answer too large")); return; }
        chunks.push(c);
      });
      res.on("end", () => resolve({status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8")}));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("intervals.icu did not answer in time")));
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}
let icuTransport = icuPinnedTransport;
function setIcuTransport(fn){ icuTransport = fn || icuPinnedTransport; }

/* One call. Answers the parsed JSON (or text, for a GPX), or throws an Error
   whose message is fit to show the rider. */
async function icuCall(method, path, query, body){
  const key = ICU_KEY();
  if (!key) throw Object.assign(new Error("intervals.icu is not set up on this server (INTERVALS_API_KEY)."), {status: 503});
  const u = new URL(ICU_BASE + path);
  for (const [k, v] of Object.entries(query || {})) if (v != null && v !== "") u.searchParams.set(k, String(v));
  const headers = {
    authorization: "Basic " + Buffer.from("API_KEY:" + key).toString("base64"),
    accept: "application/json, application/gpx+xml;q=0.9, */*;q=0.5",
    "user-agent": UA
  };
  let payload = null;
  if (body != null){ payload = JSON.stringify(body); headers["content-type"] = "application/json"; headers["content-length"] = Buffer.byteLength(payload); }
  let r;
  try{ r = await icuTransport(method, u.toString(), headers, payload); }
  catch(e){ throw Object.assign(new Error(`intervals.icu could not be reached: ${e.message}`), {status: 502}); }
  if (r.status === 401 || r.status === 403)
    throw Object.assign(new Error("intervals.icu refused the API key. Check INTERVALS_API_KEY on the server."), {status: 502});
  if (r.status === 429){
    const after = parseInt((r.headers || {})["retry-after"], 10);
    throw Object.assign(new Error(`intervals.icu's request limit is used up${after ? `; try again in ${Math.ceil(after / 60)} minutes` : ""}.`), {status: 429});
  }
  if (r.status === 404) throw Object.assign(new Error("intervals.icu has no such item."), {status: 404});
  if (r.status < 200 || r.status >= 300)
    throw Object.assign(new Error(`intervals.icu answered ${r.status}.`), {status: 502});
  const type = String((r.headers || {})["content-type"] || "");
  if (/json/.test(type)){
    try{ return JSON.parse(r.body); }catch(e){ throw Object.assign(new Error("intervals.icu sent something unreadable."), {status: 502}); }
  }
  return r.body;
}

const ICU_DAY = /^\d{4}-\d{2}-\d{2}$/;
const ICU_ACTIVITY_ID = /^i?\d{1,15}$/;
// Outdoor rides only: a session on the trainer has no weather to learn from.
const ICU_RIDE_TYPES = new Set(["Ride", "GravelRide", "MountainBikeRide", "EBikeRide", "EMountainBikeRide"]);
const num = v => (Number.isFinite(+v) ? +v : null);
const str = (v, n) => (typeof v === "string" ? v.slice(0, n || 200) : null);

const icuRide = a => ({
  id: String(a.id), name: str(a.name, 120), start: str(a.start_date_local, 19),
  distanceKm: a.distance != null ? Math.round(num(a.distance) / 10) / 100 : null,
  movingH: a.moving_time != null ? Math.round(num(a.moving_time) / 36) / 100 : null,
  speedKmh: a.average_speed != null ? Math.round(num(a.average_speed) * 36) / 10 : null,
  hasGps: Array.isArray(a.stream_types) ? a.stream_types.includes("latlng") : null,
  routeId: a.route_id != null ? String(a.route_id) : null
});
const icuPlanned = e => ({
  id: String(e.id), name: str(e.name, 120), start: str(e.start_date_local, 19),
  hours: e.moving_time ? Math.round(num(e.moving_time) / 36) / 100 : null,
  distanceKm: e.distance ? Math.round(num(e.distance) / 10) / 100 : null,
  load: num(e.icu_training_load)
});

async function icuRoute(req, url, res){
  const send = (code, obj) => { res.writeHead(code); res.end(JSON.stringify(obj)); };
  const q = k => url.searchParams.get(k) || "";
  const action = url.pathname.replace(/.*\/api\/intervals\/?/, "");
  if (action === "status") return send(200, {configured: !!ICU_KEY()});
  if (rateLimited(clientIP(req), ICU_RATE)) return send(429, {error: "Too many intervals.icu requests from this browser; wait a minute."});
  const athlete = ICU_ATHLETE();
  const days = () => {
    const oldest = q("oldest"), newest = q("newest");
    if (!ICU_DAY.test(oldest) || (newest && !ICU_DAY.test(newest))) throw Object.assign(new Error("Dates as YYYY-MM-DD."), {status: 400});
    return {oldest, newest};
  };
  try{
    if (req.method === "GET" && action === "rides"){
      const list = await icuCall("GET", `/athlete/${athlete}/activities`, days());
      return send(200, (Array.isArray(list) ? list : [])
        .filter(a => a && a.id != null && ICU_RIDE_TYPES.has(a.type) && !a.trainer).map(icuRide));
    }
    if (req.method === "GET" && action === "ride-gpx"){
      const id = q("id");
      if (!ICU_ACTIVITY_ID.test(id)) return send(400, {error: "No such ride id."});
      const gpx = await icuCall("GET", `/activity/${id}/gpx-file`);
      if (typeof gpx !== "string" || !/<gpx[\s>]/.test(gpx)) return send(502, {error: "intervals.icu sent no GPX for that ride."});
      res.setHeader("content-type", "application/gpx+xml; charset=utf-8");
      res.writeHead(200); return res.end(gpx);
    }
    if (req.method === "GET" && action === "planned"){
      const list = await icuCall("GET", `/athlete/${athlete}/events.json`, Object.assign({category: "WORKOUT"}, days()));
      return send(200, (Array.isArray(list) ? list : [])
        .filter(e => e && e.id != null && ICU_RIDE_TYPES.has(e.type)).map(icuPlanned));
    }
    if (req.method === "GET" && action === "routes"){
      const list = await icuCall("GET", `/athlete/${athlete}/routes`);
      return send(200, (Array.isArray(list) ? list : []).filter(r => r && r.route_id != null && !r.replaced_by_route_id).map(r => ({
        id: String(r.route_id), name: str(r.name, 120) || "Unnamed route",
        distanceKm: r.distance != null ? Math.round(num(r.distance) / 10) / 100 : null,
        rides: num(r.activity_count), commute: !!r.commute
      })));
    }
    if (req.method === "GET" && action === "route"){
      const id = q("id");
      if (!/^\d{1,15}$/.test(id)) return send(400, {error: "No such route id."});
      const r = await icuCall("GET", `/athlete/${athlete}/routes/${id}`, {includePath: true});
      const path = (r && Array.isArray(r.latlngs) ? r.latlngs : [])
        .filter(p => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1])).map(p => [+p[0], +p[1]]);
      return send(200, {id, name: str(r && r.name, 120) || "Unnamed route", path});
    }
    if (req.method === "POST" && action === "comment"){
      // Writes to the rider's intervals.icu account, not to this server, so
      // it asks for an Origin rather than only refusing a foreign one.
      if (!sameOriginStrict(req)) return send(403, {error: "This write only comes from the app in a browser."});
      const b = JSON.parse(await readBody(req, 8 * 1024) || "{}");
      if (!ICU_ACTIVITY_ID.test(String(b.id || ""))) return send(400, {error: "No such ride id."});
      const text = typeof b.text === "string" ? b.text.trim().slice(0, 1000) : "";
      if (!text) return send(400, {error: "Nothing to write."});
      await icuCall("POST", `/activity/${b.id}/messages`, null, {content: text});
      return send(200, {ok: true});
    }
    return send(404, {error: "No such intervals.icu action."});
  }catch(e){
    return send(e.status || 500, {error: String(e.message || e)});
  }
}

/* Is this write coming from the app itself rather than from some other page
   the browser happens to have open?

   Absent Origin (curl, a script, the app's own sendBeacon) passes; a present
   and foreign one does not. Every route that writes goes through this one
   function, so a route added later cannot quietly skip it. */
function sameOrigin(req){
  const origin = req.headers.origin;
  if (!origin) return true;
  try{ return new URL(origin).host === req.headers.host; }
  catch(e){ return false; }
}

/* The same check, but an absent Origin is refused too.

   sameOrigin lets a request with no Origin through on purpose: sendBeacon on
   the way out may send none, and everything it guards writes to this server's
   own state, which anyone who can reach the server could read anyway. One
   route is not like that. /api/intervals/comment writes to the rider's
   intervals.icu ACCOUNT, outside this machine and outside any backup, and
   curl sends no Origin either -- so on an instance with a key set, anything
   that could reach the port could post as the rider.

   Requiring one costs nothing here: the page posts this with fetch, and a
   browser always sends Origin on a POST, same-origin included (measured, not
   assumed -- see the commit). Reads are left on sameOrigin; they expose no
   more than /api/state already does. */
function sameOriginStrict(req){
  return !!req.headers.origin && sameOrigin(req);
}

function readBody(req, limit){
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", c => {
      size += c.length;
      if (size > limit){ reject(new Error("too large")); req.destroy(); return; }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/* --- Backups -----------------------------------------------------

   A backup is one JSON file holding the whole synced document -- the gear list
   and every ride -- inside a small envelope that says when it was taken and
   why. The envelope earns its place on the way back in: a restore can check
   that a file is actually one of these before it overwrites anything, rather
   than trusting a filename.

   Filenames are dated so that sorting them by name sorts them by time, and
   carry no colons, because a colon is illegal in a Windows filename and a
   nuisance in a shell.
----------------------------------------------------------------*/

const BACKUP_REASONS = new Set(["manual", "scheduled", "pre-restore"]);

/* The one shape a backup file may have. Anything else is refused rather than
   half-read: a partial restore is worse than a failed one. */
const BACKUP_NAME = /^backup-\d{8}-\d{6}(?:-\d+)?-(?:manual|scheduled|pre-restore)\.json$/;

const stamp = d => d.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

/* Any name that arrives from a client is checked twice: it has to match the
   pattern this writes, AND it has to be a file that is actually in the backup
   directory. The pattern alone would be enough to stop ../../etc/passwd, but
   the listing check means a name can only ever address something this put
   there -- no symlink, no leftover, nothing outside. */
function backupPath(name){
  if (typeof name !== "string" || !BACKUP_NAME.test(name)) return null;
  if (name.includes("/") || name.includes("\\") || name.includes("..")) return null;
  let entries = [];
  try{ entries = fs.readdirSync(BACKUP_DIR); }catch(e){ return null; }
  if (!entries.includes(name)) return null;
  return path.join(BACKUP_DIR, name);
}

function listBackups(){
  let names = [];
  try{ names = fs.readdirSync(BACKUP_DIR); }catch(e){ return []; }
  return names
    .filter(n => BACKUP_NAME.test(n))
    .sort()
    .reverse()                              // dated names, so this is newest first
    .slice(0, BACKUP_LIST_MAX)
    .map(name => {
      const full = path.join(BACKUP_DIR, name);
      const out = {name, bytes: 0, at: null, reason: null, rides: null, items: null};
      try{ out.bytes = fs.statSync(full).size; }catch(e){}
      /* The counts come from inside the file rather than from its name, so a
         file that has been truncated or hand-edited shows what it actually
         holds. A file that will not parse is listed as unreadable instead of
         being hidden -- you want to know it is there and broken. */
      try{
        const doc = JSON.parse(fs.readFileSync(full, "utf8"));
        out.at = doc.backupAt || null;
        out.reason = doc.reason || null;
        out.rides = Array.isArray(doc.state && doc.state.history) ? doc.state.history.length : null;
        out.items = Array.isArray(doc.state && doc.state.gear) ? doc.state.gear.length : null;
      }catch(e){ out.unreadable = true; }
      return out;
    });
}

/* Oldest first out the door, and only ever files this wrote. */
function pruneBackups(keep){
  const limit = Math.max(1, Math.min(KEEP_MAX, keep || KEEP_DEFAULT));
  let names = [];
  try{ names = fs.readdirSync(BACKUP_DIR); }catch(e){ return []; }
  const mine = names.filter(n => BACKUP_NAME.test(n)).sort();   // oldest first
  const doomed = mine.slice(0, Math.max(0, mine.length - limit));
  const gone = [];
  doomed.forEach(n => {
    try{ fs.unlinkSync(path.join(BACKUP_DIR, n)); gone.push(n); }catch(e){}
  });
  return gone;
}

/* Write one, temp-then-rename for the same reason writeState does it. Returns
   null when there is nothing to back up: an empty state is not worth a file,
   and neither is a state identical to the newest backup already held --
   a scheduler left running for a fortnight of not riding should not fill a
   directory with the same document thirty times. */
function writeBackup(reason, opts){
  const why = BACKUP_REASONS.has(reason) ? reason : "manual";
  const state = readState();
  if (!state || (!Array.isArray(state.gear) && !Array.isArray(state.history))) return null;

  fs.mkdirSync(BACKUP_DIR, {recursive: true});

  const text = JSON.stringify({
    app: "cycling-weather-matrix", version: 1,
    backupAt: new Date().toISOString(), reason: why,
    state
  });
  if (Buffer.byteLength(text) > STATE_MAX_BYTES) throw new Error("too large");

  if (opts && opts.skipIfUnchanged){
    const newest = listBackups()[0];
    if (newest && !newest.unreadable){
      try{
        const prev = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, newest.name), "utf8"));
        // savedAt is stamped by the state endpoint on every write, so comparing
        // the documents without it asks the right question: has anything the
        // rider owns actually changed?
        const strip = d => { const c = Object.assign({}, d); delete c.savedAt; return JSON.stringify(c); };
        if (strip(prev.state) === strip(state)) return null;
      }catch(e){}
    }
  }

  const base = `backup-${stamp(new Date())}`;
  let name = `${base}-${why}.json`, n = 1;
  while (fs.existsSync(path.join(BACKUP_DIR, name))) name = `${base}-${++n}-${why}.json`;

  const full = path.join(BACKUP_DIR, name);
  const tmp = full + ".tmp";
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, full);
  return name;
}

/* --- The schedule ------------------------------------------------
   Server-side on purpose. A backup that only happens when a browser tab is
   open is not a schedule, it is a coincidence -- and the mornings you most
   want yesterday's copy are the ones you never opened the app. Off until it
   is asked for, because writing files on someone's disk uninvited is not the
   sort of thing an app should decide for itself.
----------------------------------------------------------------*/
const SCHEDULE_OFF = {enabled: false, everyHours: 24, keep: KEEP_DEFAULT, lastAt: null};

const clampHours = v => Math.max(EVERY_HOURS_MIN, Math.min(EVERY_HOURS_MAX, Math.round(+v || 24)));
const clampKeep  = v => Math.max(1, Math.min(KEEP_MAX, Math.round(+v || KEEP_DEFAULT)));

function readSchedule(){
  try{
    const doc = JSON.parse(fs.readFileSync(SCHEDULE_FILE, "utf8"));
    return {
      enabled: !!doc.enabled,
      everyHours: clampHours(doc.everyHours),
      keep: clampKeep(doc.keep),
      lastAt: typeof doc.lastAt === "string" ? doc.lastAt : null
    };
  }catch(e){ return Object.assign({}, SCHEDULE_OFF); }
}

function writeSchedule(next){
  const doc = {
    enabled: !!next.enabled,
    everyHours: clampHours(next.everyHours),
    keep: clampKeep(next.keep),
    lastAt: typeof next.lastAt === "string" ? next.lastAt : null
  };
  fs.mkdirSync(BACKUP_DIR, {recursive: true});
  const tmp = SCHEDULE_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(doc, null, 2));
  fs.renameSync(tmp, SCHEDULE_FILE);
  return doc;
}

/* Due if it has never run, or if the interval has elapsed. A clock that has
   gone backwards -- a laptop waking up, a container with no RTC -- would
   otherwise park a backup forever in the future, so a lastAt later than now is
   treated as due rather than trusted. */
function backupDue(sched, now){
  if (!sched.enabled) return false;
  if (!sched.lastAt) return true;
  const last = Date.parse(sched.lastAt);
  if (!Number.isFinite(last)) return true;
  if (last > now) return true;
  return now - last >= sched.everyHours * 3600 * 1000;
}

/* The scheduled run that is currently failing, if one is.

   This used to be a bare `catch(e){ return null; }`, and null is also what
   "nothing due" returns — so the ticker could not tell a failure from a quiet
   tick, its own "Scheduled backup failed" log line could never fire, and a
   backup directory that went unwritable (an external disk unplugged or full, a
   bind mount with the wrong owner) stopped every scheduled backup without a
   single trace anywhere. The Backup tab went on saying the schedule was on.

   For a backup that is the worst failure there is, because you only find out
   when you need the file that was never written. So a failure is now held
   here, logged when it starts and again only if the reason changes (the tick
   retries every five minutes and a line per tick would bury it), logged again
   when it recovers, and reported to the Backup tab through /api/backups.

   lastAt deliberately does not advance on failure. The run stays due, so it
   retries every tick and succeeds the moment the disk is back, rather than
   waiting out a full interval with nothing written. */
let scheduleFailure = null;
const lastScheduleFailure = () => scheduleFailure;

function runScheduledBackup(now){
  const sched = readSchedule();
  if (!backupDue(sched, now == null ? Date.now() : now)) return null;
  let name = null;
  try{
    name = writeBackup("scheduled", {skipIfUnchanged: true});
    pruneBackups(sched.keep);
  }catch(e){
    const message = String((e && e.message) || e);
    const at = new Date().toISOString();
    if (!scheduleFailure || scheduleFailure.message !== message){
      console.error(`Scheduled backup failed, retrying every ${SCHEDULE_TICK_MS / 60000} min: `
                  + `${message} (backup directory ${BACKUP_DIR})`);
    }
    scheduleFailure = {since: scheduleFailure ? scheduleFailure.since : at, at, message, dir: BACKUP_DIR};
    return null;
  }
  if (scheduleFailure){
    console.log(`Scheduled backup working again; it had been failing since ${scheduleFailure.since}.`);
    scheduleFailure = null;
  }
  /* The clock moves on whether or not a file was written. Otherwise an
     unchanged state means "not due" is never satisfied and the scheduler
     re-checks, re-reads and re-compares the whole document every tick. */
  writeSchedule(Object.assign({}, sched, {lastAt: new Date().toISOString()}));
  return name;
}

/* --- Server ----------------------------------------------------- */

/* Which files this may hand out.

   The app directory is also a git checkout, a set of deploy templates and this
   file. Serving the whole directory means a public deployment answers
   /.git/config with its own remote, and /.git/index and the packed objects
   behind it — enough to reconstruct every version of everything. So this is an
   allow-list: dotted paths are refused outright, a few server-side files are
   named, and what is left has to look like something a browser asked for. */
const SERVABLE = /\.(html|css|js|svg|ico|png|jpe?g|webp|woff2?|webmanifest)$/i;
const NEVER = new Set(["server.js", "package.json", "package-lock.json", "Dockerfile"]);

function isServable(rel){
  const parts = rel.split(path.sep).filter(Boolean);
  if (!parts.length) return false;
  if (parts.some(p => p.startsWith("."))) return false;            // .git, .env, .gitignore
  /* backups/ holds every version of the gear list and ride history. The
     extension allow-list below already refuses .json, so this is a second
     lock rather than the only one -- but a directory whose whole contents are
     personal data deserves naming rather than relying on a suffix test. */
  if (parts.some(p => p === "deploy" || p === "node_modules" || p === "backups" || p === "ui-test")) return false;
  const base = parts[parts.length - 1];
  if (NEVER.has(base)) return false;
  return SERVABLE.test(base);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);

  // Matched by suffix so the app still works when mounted under a sub-path.
  if (url.pathname.endsWith("/api/state")){
    res.setHeader("content-type", "application/json; charset=utf-8");

    if (req.method === "GET"){
      const doc = readState();
      res.writeHead(200);
      return res.end(JSON.stringify(doc || {empty: true}));
    }

    if (req.method === "PUT"){
      /* This endpoint has no authentication of its own — it relies on the
         proxy, as INSTALL.md says. That is a deliberate limit, but it should
         at least not be drivable from another site in your browser: a page you
         happen to visit must not be able to overwrite your gear and rides
         using your session. A JSON PUT already forces a CORS preflight, so
         this is a second lock rather than the only one, and it costs nothing.
         Absent Origin (curl, a script, the app's own sendBeacon) is allowed
         through; a present and foreign one is not. */
      if (!sameOrigin(req)){
        res.writeHead(403);
        return res.end(JSON.stringify({error: "Cross-origin writes are refused."}));
      }
      try{
        const body = await readBody(req, STATE_MAX_BYTES);
        const doc = JSON.parse(body);
        if (!doc || typeof doc !== "object" || Array.isArray(doc))
          throw new Error("expected an object");
        const stored = readState();
        const refusal = schemaRefusal(stored, doc);
        if (refusal){
          res.writeHead(409);
          return res.end(JSON.stringify({error: refusal}));
        }
        doc.schema = docSchema(doc);
        const kept = keepNewerLists(stored, doc);
        const historyChanged = mergeHistory(stored, doc);
        doc.savedAt = new Date().toISOString();
        writeState(doc);
        res.writeHead(200);
        // What was not taken as sent, so the page can fetch it and say so.
        return res.end(JSON.stringify({ok: true, savedAt: doc.savedAt, kept, historyChanged}));
      }catch(e){
        res.writeHead(e.message === "too large" ? 413 : 400);
        return res.end(JSON.stringify({error: String(e.message || e)}));
      }
    }

    res.writeHead(405);
    return res.end(JSON.stringify({error: "GET to read, PUT to write."}));
  }

  /* One version's contents, for a restore or a download. Read-only, and it can
     only ever name a file backupPath approves. */
  if (url.pathname.endsWith("/api/backup")){
    res.setHeader("content-type", "application/json; charset=utf-8");
    if (req.method !== "GET"){
      res.writeHead(405);
      return res.end(JSON.stringify({error: "GET only."}));
    }
    const full = backupPath(url.searchParams.get("name"));
    if (!full){
      res.writeHead(404);
      return res.end(JSON.stringify({error: "No such backup."}));
    }
    try{
      res.writeHead(200);
      return res.end(fs.readFileSync(full, "utf8"));
    }catch(e){
      res.writeHead(500);
      return res.end(JSON.stringify({error: "That backup could not be read."}));
    }
  }

  if (url.pathname.endsWith("/api/backups")){
    res.setHeader("content-type", "application/json; charset=utf-8");

    if (req.method === "GET"){
      res.writeHead(200);
      return res.end(JSON.stringify({
        ok: true,
        dir: BACKUP_DIR,
        schedule: readSchedule(),
        // Null when scheduled backups are healthy (or off); otherwise why they
        // are not being written, so the Backup tab can say so.
        scheduleFailure,
        keepMax: KEEP_MAX, everyHoursMin: EVERY_HOURS_MIN, everyHoursMax: EVERY_HOURS_MAX,
        backups: listBackups()
      }));
    }

    if (req.method === "POST"){
      if (!sameOrigin(req)){
        res.writeHead(403);
        return res.end(JSON.stringify({error: "Cross-origin writes are refused."}));
      }
      /* Writing and deleting files is worth the same limit the outbound
         lookup gets. Nothing here is expensive, but nothing here should be
         drivable in a loop either. */
      if (rateLimited(clientIP(req), BACKUP_RATE)){
        res.writeHead(429);
        return res.end(JSON.stringify({
          error: `More than ${BACKUP_RATE.max} backup actions in a minute — that is a runaway `
               + `script rather than a person, so this one is refused. Try again shortly.`}));
      }
      try{
        const body = await readBody(req, 64 * 1024);
        const req_ = body ? JSON.parse(body) : {};
        const action = String(req_.action || "");

        if (action === "create"){
          const sched = readSchedule();
          /* A client may say why it is asking -- a copy taken to make a file
             restore undoable is a pre-restore copy, and labelling it "manual"
             in the list told the reader the wrong story. It may not claim to
             be "scheduled", though: that label means the server wrote it on
             its own, and only the scheduler gets to say so. */
          const why = req_.reason === "pre-restore" ? "pre-restore" : "manual";
          const name = writeBackup(why);
          if (!name){
            res.writeHead(409);
            return res.end(JSON.stringify({error: "Nothing to back up yet — no gear or rides have reached the server."}));
          }
          const pruned = pruneBackups(sched.keep);
          res.writeHead(200);
          return res.end(JSON.stringify({ok: true, name, pruned, backups: listBackups()}));
        }

        if (action === "restore"){
          const full = backupPath(req_.name);
          if (!full){
            res.writeHead(404);
            return res.end(JSON.stringify({error: "No such backup."}));
          }
          const doc = JSON.parse(fs.readFileSync(full, "utf8"));
          if (!doc || !doc.state || typeof doc.state !== "object")
            throw new Error("that file is not a backup of this app");
          if (docSchema(doc.state) > STATE_SCHEMA)
            throw new Error("that backup was written by a newer version of the app than this server runs");
          /* The safety copy comes first, and a failure to take it stops the
             restore. Overwriting the current state with no way back is the one
             outcome this feature exists to prevent. */
          const safety = writeBackup("pre-restore");
          writeState(Object.assign({}, doc.state, {restoredFrom: req_.name}));
          pruneBackups(readSchedule().keep);
          res.writeHead(200);
          return res.end(JSON.stringify({ok: true, restored: req_.name, safety,
                                         state: readState(), backups: listBackups()}));
        }

        if (action === "delete"){
          const full = backupPath(req_.name);
          if (!full){
            res.writeHead(404);
            return res.end(JSON.stringify({error: "No such backup."}));
          }
          fs.unlinkSync(full);
          res.writeHead(200);
          return res.end(JSON.stringify({ok: true, deleted: req_.name, backups: listBackups()}));
        }

        if (action === "schedule"){
          const sched = writeSchedule({
            enabled: req_.enabled,
            everyHours: req_.everyHours,
            keep: req_.keep,
            // Turning the schedule ON starts its clock now rather than
            // firing immediately, so enabling it is not itself a backup.
            lastAt: req_.enabled ? (readSchedule().lastAt || new Date().toISOString()) : null
          });
          const pruned = pruneBackups(sched.keep);
          res.writeHead(200);
          return res.end(JSON.stringify({ok: true, schedule: sched, pruned, backups: listBackups()}));
        }

        res.writeHead(400);
        return res.end(JSON.stringify({error: "Unknown action."}));
      }catch(e){
        res.writeHead(e.message === "too large" ? 413 : 400);
        return res.end(JSON.stringify({error: String(e.message || e)}));
      }
    }

    res.writeHead(405);
    return res.end(JSON.stringify({error: "GET to list, POST to act."}));
  }

  if (/\/api\/intervals(\/|$)/.test(url.pathname)){
    res.setHeader("content-type", "application/json; charset=utf-8");
    return icuRoute(req, url, res);
  }

  if (url.pathname.endsWith("/api/lookup")){
    const name = (url.searchParams.get("name") || "").trim().slice(0, 120);
    const slot = (url.searchParams.get("slot") || "mid").trim();
    res.setHeader("content-type", "application/json; charset=utf-8");
    if (!name){
      res.writeHead(400); return res.end(JSON.stringify({error:"Give the garment a name first."}));
    }
    const ip = clientIP(req);
    if (rateLimited(ip)){
      res.writeHead(429);
      return res.end(JSON.stringify({error:`Too many lookups — limit is ${RATE.max} a minute.`}));
    }
    try{
      const out = await lookup(name, slot);
      res.writeHead(200); res.end(JSON.stringify(out));
    }catch(e){
      res.writeHead(500); res.end(JSON.stringify({error: String(e && e.message || e)}));
    }
    return;
  }

  // Static files, confined to this directory AND to the files a browser needs.
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/" ) rel = "/index.html";
  const file = path.join(ROOT, path.normalize(rel).replace(/^(\.\.[/\\])+/, ""));
  if (!file.startsWith(ROOT)){ res.writeHead(403); return res.end("Forbidden"); }
  if (!isServable(path.relative(ROOT, file))){ res.writeHead(404); return res.end("Not found"); }

  fs.readFile(file, (err, buf) => {
    if (err){ res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] || "application/octet-stream",
      // The gear editor is edited live; stale JS is worse than a re-fetch.
      "cache-control": "no-cache"
    });
    res.end(buf);
  });
});

/* Listen only when this file is the program. Required as a module — which is
   what the tests do — it hands over its internals and binds nothing. */
if (require.main === module){
  server.listen(PORT, HOST, () => {
    const sched = readSchedule();
    console.log(`Cycling Weather Effect Matrix on http://${HOST === "0.0.0.0" ? "localhost" : HOST}:${PORT}`);
    console.log(`Gear lookup at /api/lookup?name=...&slot=...  (max ${RATE.max}/min per client)`);
    console.log(`Synced state in ${STATE_FILE}`);
    console.log(`Backups in ${BACKUP_DIR}` + (sched.enabled
      ? ` — every ${sched.everyHours} h, keeping ${sched.keep}`
      : " — scheduled backup off; turn it on from the Backup tab"));
  });

  /* The scheduler only runs when this file is the program, so requiring the
     module in a test writes nothing to anybody's disk. unref() so a pending
     tick never holds the process open on its own. */
  const ticker = setInterval(() => {
    try{
      const made = runScheduledBackup();
      if (made) console.log(`Scheduled backup written: ${made}`);
    }catch(e){ console.error("Scheduled backup failed:", e.message); }
  }, SCHEDULE_TICK_MS);
  ticker.unref();
  // And once at startup, for a machine that was off when one came due.
  try{ runScheduledBackup(); }catch(e){}
}

module.exports = {server, isServable, isBlockedAddress, checkedURL, checkedTarget, pinnedLookup, requestOnce, get, clientIP,
                  rateLimited, RATE, BACKUP_RATE, toText, rank, sameOrigin, sameOriginStrict, keepNewerLists, mergeHistory, rideWins, STATE_SCHEMA, schemaRefusal,
                  icuCall, setIcuTransport, ICU_RATE,
                  BACKUP_DIR, BACKUP_NAME, backupPath, listBackups, pruneBackups, writeBackup,
                  readSchedule, writeSchedule, backupDue, runScheduledBackup, lastScheduleFailure,
                  KEEP_DEFAULT, KEEP_MAX, EVERY_HOURS_MIN, EVERY_HOURS_MAX};
