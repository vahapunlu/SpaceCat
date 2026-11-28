/**
 * SPACE CAT launch-alert bot — @spacecatwatch
 * Cron: every 15 min. RocketLaunch.Live's public feed is schedule authority;
 * Launch Library 2 is an opt-in verification/status channel (disabled by default).
 * Each mission becomes one X thread, opened with a deterministic SPACE CAT mission card.
 * Later countdown/status messages are replies, keeping the public feed readable.
 * Posts remain linkless (the terminal URL lives in the profile).
 */

const RLL_PRIMARY = "https://spacecat.watch/api/launches/upcoming?schema=3";
const RLL_STANDBY = "https://fdo.rocketlaunch.live/json/launches/next/5";
const LL2_VERIFY = "https://ll.thespacedevs.com/2.3.0/launches/upcoming/?limit=12";
const UA = "spacecat-bot/1.0 (spacecat.watch)";
const PRIMARY_CACHE_KEY = "rll:primary:v4";
const STANDBY_CACHE_KEY = "rll:prod";
const VERIFY_CACHE_KEY = "ll2:verify:v1";
const HEALTH_KEY = "upstream:health";
const SNAPSHOT_TTL_SECONDS = 86400;
const HEALTH_TTL_SECONDS = 2592000;
const THREAD_TTL_SECONDS = 1209600;

function parseJson(raw, fallback = null) {
  if (!raw) return fallback;
  try { return JSON.parse(raw); } catch { return fallback; }
}

function minutesSince(timestamp) {
  return timestamp ? (Date.now() - timestamp) / 60000 : Infinity;
}

function closestLaunchMinutes(data) {
  const launches = (data && data.results) || [];
  const distances = launches
    .map((launch) => Math.abs((new Date(launch.net).getTime() - Date.now()) / 60000))
    .filter(Number.isFinite);
  return distances.length ? Math.min(...distances) : Infinity;
}

function adaptiveRefreshMinutes(data) {
  const distance = closestLaunchMinutes(data);
  if (distance <= 240) return 15;
  if (distance <= 720) return 30;
  if (distance <= 2880) return 60;
  return 180;
}

function ll2AllowedKinds(ageMinutes) {
  const allowed = new Set();
  if (ageMinutes < 180) {
    allowed.add("t180");
    allowed.add("success");
    allowed.add("failure");
  }
  if (ageMinutes < 75) allowed.add("t60");
  if (ageMinutes < 30) allowed.add("t10");
  return allowed;
}

function retryMinutes(status, consecutiveFailures, retryAfter) {
  const headerSeconds = Number(retryAfter);
  if (Number.isFinite(headerSeconds) && headerSeconds > 0)
    return Math.min(360, Math.max(15, Math.ceil(headerSeconds / 60)));
  const base = status === 429 ? 30 : 15;
  return Math.min(360, base * (2 ** Math.min(4, Math.max(0, consecutiveFailures - 1))));
}

async function readHealth(env) {
  return parseJson(await env.STATE.get(HEALTH_KEY), {
    consecutiveLl2Failures: 0,
    nextLl2AttemptAt: 0,
  });
}

async function writeHealth(env, health) {
  await env.STATE.put(HEALTH_KEY, JSON.stringify(health), {
    expirationTtl: HEALTH_TTL_SECONDS,
  });
}

async function fetchJson(url) {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": UA, Accept: "application/json" },
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        retryAfter: response.headers.get("retry-after"),
      };
    }
    return { ok: true, status: response.status, data: await response.json() };
  } catch (error) {
    return { ok: false, status: 0, error: String(error) };
  }
}

/* ── OAuth 1.0a (HMAC-SHA1) ─────────────────────────────────────── */
function pe(s) {
  return encodeURIComponent(s).replace(/[!*'()]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}
async function hmacSha1(key, base) {
  const k = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(key), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(base));
  return btoa(String.fromCharCode(...new Uint8Array(sig)));
}
async function oauthHeader(env, method, url) {
  const oauth = {
    oauth_consumer_key: env.X_CONSUMER_KEY,
    oauth_nonce: crypto.randomUUID().replace(/-/g, ""),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: env.X_ACCESS_TOKEN,
    oauth_version: "1.0",
  };
  const params = Object.keys(oauth).sort().map((k) => `${pe(k)}=${pe(oauth[k])}`).join("&");
  const base = [method.toUpperCase(), pe(url), pe(params)].join("&");
  const signingKey = `${pe(env.X_CONSUMER_SECRET)}&${pe(env.X_ACCESS_SECRET)}`;
  oauth.oauth_signature = await hmacSha1(signingKey, base);
  return "OAuth " + Object.keys(oauth).sort().map((k) => `${pe(k)}="${pe(oauth[k])}"`).join(", ");
}

async function signedRequest(env, method, url, init = {}) {
  const header = await oauthHeader(env, method, url);
  try {
    const r = await fetch(url, {
      ...init,
      method,
      headers: { ...(init.headers || {}), Authorization: header },
      signal: AbortSignal.timeout(12000),
    });
    return { status: r.status, body: await r.text() };
  } catch (error) {
    return { status: 0, body: `network error: ${String(error).slice(0, 160)}` };
  }
}

async function postTweet(env, text, options = {}) {
  const payload = { text };
  if (options.replyTo) payload.reply = { in_reply_to_tweet_id: options.replyTo };
  if (options.mediaId) payload.media = { media_ids: [options.mediaId] };
  const response = await signedRequest(env, "POST", "https://api.twitter.com/2/tweets", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const parsed = parseJson(response.body, {});
  return {
    ...response,
    id: parsed && parsed.data && parsed.data.id ? String(parsed.data.id) : null,
  };
}

async function uploadMissionCard(env, bytes, altText) {
  const url = "https://upload.twitter.com/1.1/media/upload.json";
  const form = new FormData();
  form.append("media_category", "tweet_image");
  form.append("media", new Blob([bytes], { type: "image/png" }), "spacecat-mission.png");
  const upload = await signedRequest(env, "POST", url, { body: form });
  if (upload.status !== 200) return { ...upload, id: null };
  const parsed = parseJson(upload.body, {});
  const id = parsed.media_id_string || parsed.media_id;
  if (!id) return { ...upload, id: null };

  // Alt text failure must never suppress a launch alert, but the attempt is made
  // for every generated card so the visual channel remains accessible.
  const metadataUrl = "https://upload.twitter.com/1.1/media/metadata/create.json";
  await signedRequest(env, "POST", metadataUrl, {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      media_id: String(id),
      alt_text: { text: trunc(altText, 900) },
    }),
  });
  return { ...upload, id: String(id) };
}

async function safeSecretEqual(actual, expected) {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(actual))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(expected))),
  ]);
  const a = new Uint8Array(left);
  const b = new Uint8Array(right);
  let mismatch = 0;
  for (let i = 0; i < a.length; i += 1) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}

/* ── Deterministic mission card (pure Worker code, no render API) ─ */
const FONT_3X5 = {
  A:"010101111101101",B:"110101110101110",C:"011100100100011",D:"110101101101110",
  E:"111100110100111",F:"111100110100100",G:"011100101101011",H:"101101111101101",
  I:"111010010010111",J:"001001001101010",K:"101101110101101",L:"100100100100111",
  M:"101111111101101",N:"101111111111101",O:"010101101101010",P:"110101110100100",
  Q:"010101101111011",R:"110101110101101",S:"011100010001110",T:"111010010010010",
  U:"101101101101111",V:"101101101101010",W:"101101111111101",X:"101101010101101",
  Y:"101101010010010",Z:"111001010100111",0:"111101101101111",1:"010110010010111",
  2:"110001010100111",3:"110001010001110",4:"101101111001001",5:"111100110001110",
  6:"011100110101010",7:"111001010010010",8:"010101010101010",9:"010101011001110",
  "-":"000000111000000",":":"000010000010000",".":"000000000000010","/":"001001010100100",
  "(":"001010010010001",")":"100010010010100","+":"000010111010000","?":"110001010000010",
  " ":"000000000000000","_":"000000000000111","|":"010010010010010","#":"101111101111101",
  "=":"000111000111000","&":"010101010101011",",":"000000000010100","'":"010010000000000"
};

function cardSeed(value) {
  let hash = 2166136261;
  for (const char of String(value || "SPACE CAT")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function asciiText(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 .,:/()+'#=_&|-]/g, "?");
}

function wrapCardText(value, width, lines = 2) {
  const words = asciiText(value).split(/\s+/).filter(Boolean);
  const out = [];
  let row = "";
  for (const word of words) {
    const next = row ? `${row} ${word}` : word;
    if (next.length <= width) row = next;
    else {
      if (row) out.push(row);
      row = word.slice(0, width);
      if (out.length >= lines - 1) break;
    }
  }
  if (row && out.length < lines) out.push(row);
  if (words.join(" ").length > out.join(" ").length && out.length) {
    out[out.length - 1] = `${out[out.length - 1].slice(0, Math.max(0, width - 3))}...`;
  }
  return out;
}

function concatBytes(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

function uint32(value) {
  return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const kind = new TextEncoder().encode(type);
  const payload = concatBytes([kind, data]);
  return concatBytes([uint32(data.length), payload, uint32(crc32(payload))]);
}

async function encodePng(width, height, rgba) {
  const scan = new Uint8Array(height * (width * 4 + 1));
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 4 + 1);
    scan[row] = 0;
    scan.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), row + 1);
  }
  const compressed = new Uint8Array(await new Response(
    new Blob([scan]).stream().pipeThrough(new CompressionStream("deflate"))
  ).arrayBuffer());
  const ihdr = concatBytes([uint32(width), uint32(height), new Uint8Array([8, 6, 0, 0, 0])]);
  return concatBytes([
    new Uint8Array([137,80,78,71,13,10,26,10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", new Uint8Array()),
  ]);
}

function countdownLabel(mins) {
  const total = Math.max(0, Math.round(Number(mins) || 0));
  const hours = Math.floor(total / 60);
  const minutes = String(total % 60).padStart(2, "0");
  return hours ? `T-${String(hours).padStart(2, "0")}:${minutes}` : `T-${minutes} MIN`;
}

function canonicalStatus(value) {
  const text = String(value || "TBC").toLowerCase();
  if (text.includes("partial")) return "Partial Failure";
  if (text.includes("failure") || text.includes("abort")) return "Failure";
  if (text.includes("success")) return "Success";
  if (text.includes("flight") || text.includes("liftoff")) return "In Flight";
  if (text.includes("scrub") || text.includes("cancel")) return "Scrubbed";
  if (text.includes("hold")) return "Hold";
  if (/\bgo\b/.test(text)) return "Go";
  return "TBC";
}

function effectiveStatus(mission) {
  const primary = canonicalStatus(mission.status);
  const verify = canonicalStatus(mission.verifyStatus);
  if (["Success", "Failure", "Partial Failure", "Scrubbed"].includes(primary)) return primary;
  if (["Go", "Hold", "Scrubbed", "In Flight", "Success", "Failure", "Partial Failure"].includes(verify)) return verify;
  return primary;
}

function statusLine(mission) {
  const state = effectiveStatus(mission).toUpperCase();
  if (mission.authority === "standby") return `${state} // RLL STANDBY`;
  if (mission.sourceLock) return `${state} // SOURCE LOCK 2/2`;
  if (mission.verifyStatus) return `${state} // LL2 VERIFY / RLL T-0`;
  return `${state} // RLL PRIMARY`;
}

function weatherLine(mission) {
  const weather = mission && mission.t0wx;
  if (!weather) return "PAD WX // NO FORECAST LOCK";
  const kind = asciiText(weather.kind || "UNKNOWN");
  const wind = Number.isFinite(Number(weather.wind)) ? `${Math.round(Number(weather.wind))} KM/H` : "--";
  const cloud = Number.isFinite(Number(weather.cloud)) ? `${Math.round(Number(weather.cloud))}% CLOUD` : "";
  return `PAD WX // ${kind} // WIND ${wind}${cloud ? ` // ${cloud}` : ""}`;
}

// Conservative editorial classes, not inferred payload specifications.
function missionTheme(mission) {
  const name = cleanCopy(mission.name).toLowerCase();
  const detail = cleanCopy(mission.desc).toLowerCase();
  const hay = `${name} ${detail}`;
  if (/\b(crew-\d+|crewed mission|astronauts|cosmonauts|taikonauts)\b/.test(hay)
      && !/\b(uncrewed|unmanned|cargo|without crew)\b/.test(hay)) return "CREW";
  if (/\b(lunar|moon|artemis)\b/.test(hay)) return "LUNAR";
  if (/\b(telescope|observatory|science|scientific|probe)\b/.test(hay)) return "SCIENCE";
  if (/\b(starlink|oneweb|kuiper|o3b|mpower|communications|communication)\b/.test(hay)) return "COMMS";
  return "MISSION";
}

function cleanCopy(value) {
  return String(value || "").replace(/https?:\/\/\S+/gi, "")
    .replace(/<[^>]*>/g, "").replace(/[@#]/g, "")
    .replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ").trim();
}

// Conservative X budget: ASCII 1, all other code points 2. Never cut a surrogate.
function copyWeight(value) {
  return Array.from(String(value)).reduce((n, c) => n + (c.codePointAt(0) > 127 ? 2 : 1), 0);
}
function fitCopy(value, budget) {
  const text = cleanCopy(value);
  if (copyWeight(text) <= budget) return text;
  let out = "";
  for (const char of text) {
    if (copyWeight(out + char) > budget - 3) break;
    out += char;
  }
  return out.trimEnd() + "...";
}

function scheduleStamp(mission) {
  const date = new Date(mission.net || NaN);
  return Number.isFinite(date.getTime())
    ? date.toISOString().slice(0, 16).replace("T", " ") + " UTC"
    : "TIME UNCONFIRMED";
}

function cardPhase(kind) {
  return ({ t180: "LAUNCH WATCH", t60: "LAUNCH WATCH", t10: "FINAL COUNT",
    liftoff: "FLIGHT REPORTED", hold: "COUNT ON HOLD", scrubbed: "LAUNCH SCRUBBED",
    success: "SUCCESS REPORTED", failure: "ANOMALY REPORTED" })[kind] || "MISSION WATCH";
}

async function renderMissionCard(mission, kind, mins) {
  const width = 1200;
  const height = 675;
  const rgba = new Uint8Array(width * height * 4);
  const bg = [2, 8, 7, 255];
  const green = [11, 232, 143, 255];
  const dim = [22, 91, 68, 255];
  const amber = [242, 170, 77, 255];
  const ink = [190, 210, 201, 255];
  const muted = [94, 117, 108, 255];

  function pixel(x, y, color) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const offset = (y * width + x) * 4;
    rgba.set(color, offset);
  }
  function rect(x, y, w, h, color) {
    const left = Math.max(0, Math.floor(x));
    const top = Math.max(0, Math.floor(y));
    const right = Math.min(width, Math.ceil(x + w));
    const bottom = Math.min(height, Math.ceil(y + h));
    for (let py = top; py < bottom; py += 1) for (let px = left; px < right; px += 1) pixel(px, py, color);
  }
  function line(x0, y0, x1, y1, color, thickness = 2) {
    let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    let dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let error = dx + dy;
    while (true) {
      rect(x0 - thickness / 2, y0 - thickness / 2, thickness, thickness, color);
      if (x0 === x1 && y0 === y1) break;
      const twice = 2 * error;
      if (twice >= dy) { error += dy; x0 += sx; }
      if (twice <= dx) { error += dx; y0 += sy; }
    }
  }
  function text(value, x, y, scale, color, spacing = 1) {
    let cursor = x;
    for (const character of asciiText(value)) {
      const glyph = FONT_3X5[character] || FONT_3X5["?"];
      for (let row = 0; row < 5; row += 1) for (let col = 0; col < 3; col += 1) {
        if (glyph[row * 3 + col] === "1") rect(cursor + col * scale, y + row * scale, scale, scale, color);
      }
      cursor += (3 + spacing) * scale;
    }
  }

  rect(0, 0, width, height, bg);
  for (let y = 1; y < height; y += 4) rect(0, y, width, 1, [0, 18, 13, 255]);
  rect(30, 30, width - 60, 3, green); rect(30, height - 33, width - 60, 3, green);
  rect(30, 30, 3, height - 60, green); rect(width - 33, 30, 3, height - 60, green);
  rect(52, 70, 12, 12, amber);
  text("SPACE CAT // MISSION CHANNEL", 82, 62, 4, ink);
  text(cardPhase(kind), 52, 112, 5, amber);

  const title = wrapCardText(mission.name, 27, 2);
  title.forEach((row, index) => text(row, 52, 165 + index * 48, 7, green));
  text(scheduleStamp(mission), 52, 278, 5, amber);
  const counting = ["t180", "t60", "t10"].includes(kind);
  text(counting ? `${countdownLabel(mins)} AT POSTING / SUBJECT TO CHANGE` : cardPhase(kind), 52, 320, 3, ink);
  wrapCardText(missionHook(mission), 45, 2).forEach((row, index) => text(row, 52, 367 + index * 27, 4, ink));
  text(`VEHICLE / ${asciiText(mission.rocket || "UNCONFIRMED").slice(0, 32)}`, 52, 446, 4, ink);
  text(`PAD / ${asciiText(mission.pad || mission.loc || "UNCONFIRMED").slice(0, 35)}`, 52, 483, 4, ink);
  text(statusLine(mission), 52, 528, 3, muted);
  text("SPACECAT.WATCH // TERMINAL IN BIO", 52, 580, 4, green);

  let seed = cardSeed(mission.name);
  for (let i = 0; i < 55; i += 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const x = 805 + (seed % 320);
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const y = 70 + (seed % 445);
    rect(x, y, seed % 7 === 0 ? 3 : 2, seed % 7 === 0 ? 3 : 2, dim);
  }
  // Category illustrations are decorative: never a measured orbit or vehicle drawing.
  const theme = missionTheme(mission);
  function circle(cx, cy, radius, color) {
    for (let a = 0; a < 360; a += 1) {
      const r = a * Math.PI / 180;
      rect(cx + Math.cos(r) * radius, cy + Math.sin(r) * radius, 3, 3, color);
    }
  }
  if (theme === "COMMS") {
    circle(975, 345, 96, dim);
    for (let y = 300; y <= 390; y += 30) line(900, y, 1050, y, dim, 2);
    rect(951, 210, 48, 55, green);
    rect(867, 215, 74, 42, ink); rect(1009, 215, 74, 42, ink);
    line(975, 265, 975, 298, amber, 3);
    line(960, 280, 975, 298, amber, 3); line(990, 280, 975, 298, amber, 3);
  } else if (theme === "LUNAR") {
    circle(975, 295, 101, ink);
    circle(937, 266, 22, dim); circle(1011, 331, 30, dim); circle(1002, 235, 13, dim);
    line(857, 430, 1090, 170, green, 3);
    rect(1050, 196, 14, 14, amber);
  } else if (theme === "SCIENCE") {
    line(903, 321, 1011, 213, ink, 12); line(937, 355, 1045, 247, green, 12);
    line(903, 321, 937, 355, amber, 5); line(1011, 213, 1045, 247, amber, 5);
    rect(882, 358, 53, 38, ink); rect(983, 277, 53, 38, ink);
    line(1057, 197, 1085, 169, amber, 3);
  } else if (theme === "CREW") {
    line(927, 338, 951, 225, ink, 5); line(951, 225, 999, 225, ink, 5);
    line(999, 225, 1023, 338, ink, 5); line(927, 338, 1023, 338, amber, 5);
    circle(975, 276, 19, green);
    line(941, 359, 1009, 359, dim, 4); line(953, 380, 997, 380, dim, 3);
  } else {
  line(975, 145, 975, 390, green, 4);
  line(955, 180, 975, 135, ink, 4); line(995, 180, 975, 135, ink, 4);
  line(955, 180, 955, 355, ink, 4); line(995, 180, 995, 355, ink, 4);
  line(955, 355, 930, 390, ink, 4); line(995, 355, 1020, 390, ink, 4);
  line(930, 390, 1020, 390, amber, 5);
  // A countdown/hold card must not depict ignition as an observed event.
  if (kind === "liftoff") {
    line(963, 398, 947, 445, amber, 4); line(975, 398, 975, 468, amber, 5); line(987, 398, 1003, 445, amber, 4);
  }
  }
  line(860, 470, 1085, 470, dim, 3); line(835, 500, 1110, 500, dim, 2);
  text(theme + " / SYMBOLIC", 835, 535, 3, muted);

  return encodePng(width, height, rgba);
}

function missionCardAlt(mission, kind, mins) {
  return `SPACE CAT terminal-style mission card for ${cleanCopy(mission.name)}. ${cardPhase(kind)}. Published schedule: ${scheduleStamp(mission)}; subject to change. ${["t180", "t60", "t10"].includes(kind) ? countdownLabel(mins) + " at posting. " : ""}${statusLine(mission)}. ${missionHook(mission)} Vehicle ${cleanCopy(mission.rocket) || "unconfirmed"}. Pad ${cleanCopy(mission.pad || mission.loc) || "unconfirmed"}. ${missionTheme(mission)} illustration is symbolic, not live telemetry.`;
}

/* ── Alert copy (linkless by design) ────────────────────────────── */
function trunc(s, n) { return s && s.length > n ? s.slice(0, n - 1) + "…" : (s || ""); }

function missionHook(mission) {
  // Use a source sentence only when it says more than the feed's generated launch blurb.
  const description = cleanCopy(mission.desc);
  const fact = description.split(/(?<=[.!?])\s+/).find(sentence =>
    /\b(study|measure|observe|investigate|deliver|carry|deploy|provide|test)\w*\b/i.test(sentence)
    && !/\b(will launch|scheduled|https|www\.)\b/i.test(sentence));
  if (fact) return fitCopy(fact, 86);
  return ({CREW:"Crew transport is the mission.", LUNAR:"A mission with the Moon in its sights.",
    SCIENCE:"A science payload on the launch schedule.", COMMS:"Communications infrastructure, heading for space."})[missionTheme(mission)]
    || "Payload details not confirmed. Keeping watch on the schedule.";
}

function postStatus(mission) {
  const state = effectiveStatus(mission).toUpperCase();
  if (mission.authority === "standby") return `${state} · RLL STANDBY`;
  if (mission.sourceLock) return `${state} · SOURCE LOCK 2/2`;
  if (mission.verifyStatus) return `${state} · LL2 VERIFY / RLL T−0`;
  return `${state} · RLL PRIMARY`;
}

function padWeatherPost(mission) {
  const weather = mission && mission.t0wx;
  if (!weather) return null;
  const bits = [String(weather.kind || "").toUpperCase()];
  if (Number.isFinite(Number(weather.wind))) bits.push(`wind ${Math.round(Number(weather.wind))} km/h`);
  if (Number.isFinite(Number(weather.cloud))) bits.push(`cloud ${Math.round(Number(weather.cloud))}%`);
  return `PAD WX · ${bits.join(" · ")}`;
}

function alertText(kind, m, mins) {
  const name = fitCopy(m.name || "Unnamed mission", 48);
  const vehicle = fitCopy(m.rocket || m.agency || "Vehicle unconfirmed", 22);
  const pad = fitCopy(m.pad || m.loc || "Pad unconfirmed", 22);
  const schedule = `Scheduled: ${scheduleStamp(m)}`;
  const status = effectiveStatus(m);
  if (kind === "t180" || kind === "t60") {
    const head = `${name}\n${vehicle} / ${pad}\n${schedule}\n${status.toUpperCase()} / time may change`;
    const footer = "\n\n> track | terminal in bio";
    return `${fitCopy(missionHook(m), 280 - copyWeight(head + footer) - 2)}\n\n${head}${footer}`;
  }
  if (kind === "t10") return `FINAL COUNT // ${name}\n\n${schedule}\nAbout ${Math.max(1, Math.round(mins))} min at posting. Source reports GO; timing can change.\n\n> track | terminal in bio`;
  if (kind === "liftoff") return `FLIGHT REPORTED // ${name}\n\nThe source now reports the vehicle in flight. Following the mission, not assuming its outcome.\n\n> track | terminal in bio`;
  if (kind === "hold") return `COUNT ON HOLD // ${name}\n\nThe source reports a hold. The scheduled time is not a confirmed liftoff.\n\nWaiting for a source update.`;
  if (kind === "scrubbed") return `LAUNCH SCRUBBED // ${name}\n\nThe source reports a scrub or cancellation. Waiting for a revised schedule.\n\nNo flight assumed.`;
  if (kind === "success") return `FLIGHT RECORD // ${name}\n\nMission success reported by the source. This does not independently confirm booster recovery or every payload operation.\n\nThe terminal keeps watch.`;
  if (kind === "failure") return `MISSION UPDATE // ${name}\n\nThe source reports ${status === "Partial Failure" ? "a partial failure" : "a failure"}. Cause and vehicle recovery are not inferred from this status.\n\nAwaiting further confirmed information.`;
  return null;
}

/* ── RLL public primary + LL2 verification ────────────────────────
   The website exposes the free next-five feed as a reduced, cached schema.
   The bot consumes that endpoint as schedule authority. LL2 never
   moves RLL's T-0; it may add a fresh GO/HOLD/flight/result signal and a 2/2
   source-lock marker. Shared Cloudflare egress can hit LL2's public quota, so
   verification is optional, cached and exponentially backed off. */
function normalizeRllStandby(data) {
  return {
    results: ((data && data.result) || [])
      .filter((launch) => launch && launch.t0 && Number.isFinite(Date.parse(launch.t0)))
      .map((launch) => ({
        id: `rll-${launch.id}`,
        name: launch.name || "Unknown mission",
        net: new Date(launch.t0).toISOString(),
        status: "TBC",
        statusName: "Scheduled",
        agency: (launch.provider && launch.provider.name) || "—",
        rocket: (launch.vehicle && launch.vehicle.name) || "—",
        pad: (launch.pad && launch.pad.name) || "—",
        loc: "—",
        desc: launch.launch_description || "",
        source: "RocketLaunch.Live standby",
        authority: "standby",
      }))
      .sort((a, b) => Date.parse(a.net) - Date.parse(b.net))
      .slice(0, 5),
  };
}

function normalizePrimary(data) {
  const rows = Array.isArray(data && data.results) ? data.results : [];
  return {
    results: rows
      .filter((launch) => launch && Number.isFinite(Date.parse(launch.net)))
      .map((launch) => ({
        ...launch,
        id: String(launch.id || missionFingerprint(launch)),
        name: String(launch.name || "Unknown mission"),
        net: new Date(launch.net).toISOString(),
        status: canonicalStatus(launch.status),
        agency: String(launch.agency || "—"),
        rocket: String(launch.rocket || "—"),
        pad: String(launch.pad || "—"),
        loc: String(launch.loc || "—"),
        source: String(launch.source || data.source || "RocketLaunch.Live"),
        authority: "primary",
      }))
      .sort((a, b) => Date.parse(a.net) - Date.parse(b.net))
      .slice(0, 5),
  };
}

async function getPrimaryData(env, health, log) {
  const cached = parseJson(await env.STATE.get(PRIMARY_CACHE_KEY));
  const cacheAge = cached ? minutesSince(cached.t) : Infinity;
  const response = await fetchJson(RLL_PRIMARY);
  health.lastRllAttemptAt = Date.now();
  health.lastRllStatus = response.status;

  if (response.ok) {
    const normalized = normalizePrimary(response.data);
    if (normalized.results.length) {
      const snapshot = { t: Date.now(), d: normalized };
      await env.STATE.put(PRIMARY_CACHE_KEY, JSON.stringify(snapshot), { expirationTtl: SNAPSHOT_TTL_SECONDS });
      health.lastRllSuccessAt = snapshot.t;
      health.lastRllSource = "public-primary";
      await writeHealth(env, health);
      log.push("rll-primary: public schedule ok");
      return { data: normalized, source: "rll-primary", degraded: false };
    }
  }

  if (cached && cacheAge < 360) {
    log.push(`rll-primary: ${response.status || "network error"}; cache ${cacheAge.toFixed(0)}min`);
    await writeHealth(env, health);
    return { data: cached.d, source: "rll-primary-cache", degraded: false };
  }

  const standbyCached = parseJson(await env.STATE.get(STANDBY_CACHE_KEY));
  const standbyAge = standbyCached ? minutesSince(standbyCached.t) : Infinity;
  const standby = await fetchJson(RLL_STANDBY);
  if (standby.ok) {
    const normalized = normalizeRllStandby(standby.data);
    const snapshot = { t: Date.now(), d: normalized };
    await env.STATE.put(STANDBY_CACHE_KEY, JSON.stringify(snapshot), { expirationTtl: SNAPSHOT_TTL_SECONDS });
    health.lastRllStandbySuccessAt = snapshot.t;
    await writeHealth(env, health);
    log.push("rll-primary: shared endpoint unavailable; public standby ok");
    return { data: normalized, source: "rll-standby", degraded: true };
  }
  await writeHealth(env, health);
  if (standbyCached && standbyAge < 60) {
    log.push(`rll-primary: all live paths unavailable; standby cache ${standbyAge.toFixed(0)}min`);
    return { data: standbyCached.d, source: "rll-standby-cache", degraded: true };
  }
  log.push("rll-primary: no trustworthy schedule");
  return null;
}

function ll2VerificationEnabled(env) {
  return env.LL2_VERIFY_ENABLED === "true";
}

async function getVerificationData(env, health, primaryData, log, force = false) {
  // This interlock precedes BOTH cache reads and fetches. Manual force cannot
  // enable a disabled provider, and historical GO/flight records cannot leak in.
  if (!ll2VerificationEnabled(env)) {
    log.push("ll2-verify: disabled by configuration (cache ignored)");
    return null;
  }
  const cached = parseJson(await env.STATE.get(VERIFY_CACHE_KEY));
  const cacheAge = cached ? minutesSince(cached.t) : Infinity;
  const refreshMinutes = closestLaunchMinutes(primaryData) <= 240 ? 15
    : closestLaunchMinutes(primaryData) <= 2880 ? 60 : 180;
  const now = Date.now();
  if (!force && cached && cacheAge < refreshMinutes) {
    log.push(`ll2-verify: cache ${cacheAge.toFixed(1)}min`);
    return { data: cached.d, ageMinutes: cacheAge, source: "ll2-verify-cache" };
  }
  if (!force && health.nextLl2AttemptAt > now) {
    const wait = Math.ceil((health.nextLl2AttemptAt - now) / 60000);
    log.push(`ll2-verify: backoff ${wait}min`);
    return cached && cacheAge < 360
      ? { data: cached.d, ageMinutes: cacheAge, source: "ll2-verify-cache" }
      : null;
  }

  const response = await fetchJson(LL2_VERIFY);
  health.lastLl2AttemptAt = now;
  health.lastLl2Status = response.status;
  if (response.ok && Array.isArray(response.data && response.data.results)) {
    const snapshot = { t: Date.now(), d: response.data };
    await env.STATE.put(VERIFY_CACHE_KEY, JSON.stringify(snapshot), { expirationTtl: SNAPSHOT_TTL_SECONDS });
    health.lastLl2SuccessAt = snapshot.t;
    health.consecutiveLl2Failures = 0;
    health.nextLl2AttemptAt = snapshot.t + refreshMinutes * 60000;
    delete health.lastLl2Error;
    await writeHealth(env, health);
    log.push(`ll2-verify: live ok; next ${refreshMinutes}min`);
    return { data: response.data, ageMinutes: 0, source: "ll2-verify-live" };
  }

  health.consecutiveLl2Failures = (health.consecutiveLl2Failures || 0) + 1;
  const waitMinutes = retryMinutes(response.status, health.consecutiveLl2Failures, response.retryAfter);
  health.nextLl2AttemptAt = now + waitMinutes * 60000;
  health.lastLl2Error = response.error || `HTTP ${response.status}`;
  await writeHealth(env, health);
  log.push(`ll2-verify: ${response.status || "network error"}; backoff ${waitMinutes}min`);
  return cached && cacheAge < 360
    ? { data: cached.d, ageMinutes: cacheAge, source: "ll2-verify-cache" }
    : null;
}

function matchTokens(value) {
  return new Set(String(value || "").toLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !["group","mission","launch","flight","the","tbd"].includes(token)));
}

function verificationMatch(primary, candidates) {
  const primaryTokens = matchTokens(primary.name);
  let best = null;
  let bestScore = -Infinity;
  for (const candidate of candidates) {
    const verifyNet = Date.parse(candidate && candidate.net);
    const primaryNet = Date.parse(primary.net);
    if (!Number.isFinite(verifyNet) || !Number.isFinite(primaryNet)) continue;
    const deltaMinutes = Math.abs(verifyNet - primaryNet) / 60000;
    if (deltaMinutes > 360) continue;
    const candidateTokens = matchTokens(candidate.name);
    const overlap = [...primaryTokens].filter((token) => candidateTokens.has(token)).length;
    const exactClock = deltaMinutes <= 2;
    if (!exactClock && overlap === 0) continue;
    const score = overlap * 100 + (exactClock ? 60 : 0) - deltaMinutes;
    if (score > bestScore) { best = candidate; bestScore = score; }
  }
  return best;
}

function applyVerification(primaryData, verification) {
  const candidates = verification && verification.data && Array.isArray(verification.data.results)
    ? verification.data.results : [];
  return {
    results: primaryData.results.map((mission) => {
      const match = verificationMatch(mission, candidates);
      if (!match) return mission;
      const verifyNet = new Date(match.net).toISOString();
      const deltaSeconds = Math.round((Date.parse(verifyNet) - Date.parse(mission.net)) / 1000);
      return {
        ...mission,
        verifyStatus: canonicalStatus(match.status && (match.status.abbrev || match.status.name || match.status)),
        verifyStatusName: String(match.status && (match.status.name || match.status.abbrev || match.status) || ""),
        verifyNet,
        verifyAgeMinutes: verification.ageMinutes,
        sourceLock: Math.abs(deltaSeconds) <= 120,
        sourceDeltaSeconds: deltaSeconds,
      };
    }),
  };
}

async function getLaunchData(env, log, force = false) {
  const health = await readHealth(env);
  const primary = await getPrimaryData(env, health, log);
  if (!primary) return null;
  const verification = await getVerificationData(env, health, primary.data, log, force);
  return {
    data: applyVerification(primary.data, verification),
    source: verification ? `${primary.source}+${verification.source}` : primary.source,
    degraded: primary.degraded,
  };
}

/* ── Core check ─────────────────────────────────────────────────── */
function missionFingerprint(mission) {
  const rawName = String(mission.name || mission.id || "unknown");
  const missionName = rawName.includes("|")
    ? rawName.split("|").at(-1).trim()
    : rawName;
  const name = missionName
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\bgroup\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  // Keep established named threads stable; anonymous missions must never share a thread.
  if (!name || /^(tbd|tbc|unknown|unnamed)(-|$)/.test(name)) {
    if (mission.id) return `id-${encodeURIComponent(String(mission.id))}`;
    // No reliable source ID: isolate by schedule/site instead of the shared "tbd" key.
    return `anonymous-${encodeURIComponent([mission.net, mission.agency, mission.pad].join('|'))}`;
  }
  return name;
}

function candidateAlerts(mission, diffMin, degraded = false) {
  const state = effectiveStatus(mission);
  const openWindow = !["Success", "Failure", "Partial Failure", "Scrubbed"].includes(state);
  const candidates = [];
  if (openWindow && diffMin > 150 && diffMin <= 195) candidates.push(["t180", Math.round(diffMin)]);
  if (openWindow && diffMin > 45 && diffMin <= 70) candidates.push(["t60", Math.round(diffMin)]);
  if (!degraded && state === "Go" && diffMin > 1 && diffMin <= 20) candidates.push(["t10", Math.round(diffMin)]);
  if (!degraded && state === "Hold" && diffMin > -30 && diffMin <= 180) candidates.push(["hold", Math.max(0, Math.round(diffMin))]);
  if (!degraded && state === "Scrubbed" && diffMin > -720 && diffMin <= 720) candidates.push(["scrubbed", Math.max(0, Math.round(diffMin))]);
  if (!degraded && state === "In Flight" && diffMin < 10 && diffMin > -30) candidates.push(["liftoff", 0]);
  if (!degraded && state === "Success" && diffMin < -2 && diffMin > -360) candidates.push(["success", 0]);
  if (!degraded && (state === "Failure" || state === "Partial Failure") && diffMin < -2 && diffMin > -360)
    candidates.push(["failure", 0]);
  return candidates;
}

const SCHEDULE_CHANGE_MINUTES = 15;
const SCHEDULE_CONFIRM_MS = 10 * 60000;
const SCHEDULE_COOLDOWN_MS = 6 * 3600000;
const SCHEDULE_RETRY_MS = 3600000;

function scheduleRecordKey(m) {
  return `schedule:v1:${encodeURIComponent(String(m.id || missionFingerprint(m)))}`;
}

function scheduleUpdateText(m, previousNet) {
  const previous = Date.parse(previousNet || "");
  const title = Number.isFinite(previous) ? "SCHEDULE UPDATED" : "LATEST SCHEDULE";
  return `${title} // ${fitCopy(m.name, 48)}\n\n` +
    (Number.isFinite(previous) ? `Previously: ${scheduleStamp({net:previousNet})}\n` : "") +
    `Now scheduled: ${scheduleStamp(m)}\n\nSource: RocketLaunch.Live. Timing remains subject to change; this is not a liftoff confirmation.`;
}

async function rememberPublishedSchedule(env, m, rootId) {
  const key = scheduleRecordKey(m);
  const old = parseJson(await env.STATE.get(key), {});
  await env.STATE.put(key, JSON.stringify({
    rootId, announcedNet: m.net,
    lastCorrectionAt: old.rootId === rootId ? old.lastCorrectionAt || 0 : 0,
  }), {expirationTtl: THREAD_TTL_SECONDS});
}

async function updateThreadSchedule(env, m, source, dry, log) {
  // Never turn a cache/fallback or a terminal flight result into a new countdown.
  const now = Date.now(), net = Date.parse(m.net);
  if (String(source.source).split("+")[0] !== "rll-primary" || source.degraded || !Number.isFinite(net) || net <= now
      || !["TBC", "Go", "Hold"].includes(effectiveStatus(m))) return false;
  // Old threads are name-keyed. Do not attach anonymous payloads to another TBD.
  if (/^(tbd|unknown|unnamed)\b/i.test(cleanCopy(m.name))) return false;
  const rootId = await env.STATE.get(`thread:v1:${missionFingerprint(m)}`);
  if (!rootId) return false; // A correction never opens a new thread.
  const key = scheduleRecordKey(m);
  let record = parseJson(await env.STATE.get(key), {});
  if (record.rootId !== rootId) record = {rootId};
  const previous = Date.parse(record.announcedNet || "");
  const changed = !Number.isFinite(previous) || Math.abs(net - previous) >= SCHEDULE_CHANGE_MINUTES * 60000;
  if (!changed) {
    if (record.pendingNet && !dry) {
      delete record.pendingNet; delete record.pendingSince;
      await env.STATE.put(key, JSON.stringify(record), {expirationTtl: THREAD_TTL_SECONDS});
    }
    return false;
  }
  const pendingMatches = Date.parse(record.pendingNet || "") === net;
  if (!pendingMatches) {
    log.push(`${dry ? "DRY would confirm" : "confirming"} schedule ${m.name}: ${scheduleStamp(m)}`);
    if (!dry) await env.STATE.put(key, JSON.stringify({...record, pendingNet:m.net, pendingSince:now}),
      {expirationTtl: THREAD_TTL_SECONDS});
    return false;
  }
  if (now - record.pendingSince < SCHEDULE_CONFIRM_MS
      || (record.lastCorrectionAt && now - record.lastCorrectionAt < SCHEDULE_COOLDOWN_MS)
      || (record.lastAttemptAt && now - record.lastAttemptAt < SCHEDULE_RETRY_MS)) return false;
  const text = scheduleUpdateText(m, record.announcedNet);
  if (dry) {
    log.push(`DRY would post [schedule] REPLY TO ${rootId}:\n${text}`);
    return true;
  }
  // Reserve the attempt before calling X; failed/ambiguous responses cannot retry
  // every cron tick. Existing isolate-level coalescing also covers this path.
  record.lastAttemptAt = now;
  await env.STATE.put(key, JSON.stringify(record), {expirationTtl: THREAD_TTL_SECONDS});
  const result = await postTweet(env, text, {replyTo:rootId});
  log.push(`post schedule ${m.name} -> ${result.status} reply`);
  if (result.status === 201 && result.id) {
    await env.STATE.put(key, JSON.stringify({rootId, announcedNet:m.net,
      lastCorrectionAt:now, lastCorrectionId:result.id}), {expirationTtl: THREAD_TTL_SECONDS});
  } else {
    log.push(`schedule retry deferred for 60min: ${result.status}`);
  }
  return true; // Avoid another countdown post for this mission in the same run.
}

async function runCheck(env, dry, force = false) {
  const log = [];
  const source = await getLaunchData(env, log, force);
  if (!source) return { error: "Launch data unavailable", log };
  const j = source.data;
  log.push(`source: ${source.source}`);
  const launches = (j.results || []).map((L) => ({
    ...L,
    id: L.id,
    name: L.name || "Unknown mission",
    net: L.net,
    status: canonicalStatus(typeof L.status === "string" ? L.status : ((L.status && L.status.abbrev) || "TBC")),
    statusName: L.statusName || ((L.status && L.status.name) || ""),
    agency: L.agency || ((L.launch_service_provider && L.launch_service_provider.name) || "—"),
    rocket: L.rocket || (L.rocket_configuration && L.rocket_configuration.full_name) || "—",
    pad: typeof L.pad === "string" ? L.pad : ((L.pad && L.pad.name) || "—"),
  }));

  for (const m of launches) {
    if (await updateThreadSchedule(env, m, source, dry, log)) continue;
    const diffMin = (new Date(m.net).getTime() - Date.now()) / 60000; // + = future
    const state = effectiveStatus(m);
    const candidates = candidateAlerts(m, diffMin, source.degraded);

    for (const [kind, mins] of candidates) {
      const fingerprint = missionFingerprint(m);
      const key = `sent:v2:${fingerprint}:${kind}`;
      const legacyKey = `sent:${m.id}:${kind}`;
      if (await env.STATE.get(key) || await env.STATE.get(legacyKey)) {
        log.push(`skip ${kind} ${m.name} (already sent)`);
        continue;
      }
      const text = alertText(kind, m, mins);
      if (!text) continue;
      const threadKey = `thread:v1:${fingerprint}`;
      const threadId = await env.STATE.get(threadKey);
      const opensThread = !threadId;
      if (dry) {
        log.push(`DRY would post [${kind}] ${opensThread ? "ROOT + MISSION CARD" : `REPLY TO ${threadId}`}:\n${text}`);
        continue;
      }

      let mediaId = null;
      if (opensThread) {
        try {
          const image = await renderMissionCard(m, kind, mins);
          const upload = await uploadMissionCard(env, image, missionCardAlt(m, kind, mins));
          mediaId = upload.id;
          log.push(`mission card ${m.name} -> ${upload.status}${mediaId ? " ready" : " text fallback"}`);
        } catch (error) {
          log.push(`mission card ${m.name} -> render/upload fallback: ${String(error).slice(0, 120)}`);
        }
      }

      const res = await postTweet(env, text, { replyTo: threadId || null, mediaId });
      log.push(`post ${kind} ${m.name} -> ${res.status}${threadId ? " reply" : " root"}`);
      if (res.status === 201 && res.id) {
        const rootId = threadId || res.id;
        if (!threadId) await env.STATE.put(threadKey, rootId, { expirationTtl: THREAD_TTL_SECONDS });
        const sentRecord = JSON.stringify({ at: new Date().toISOString(), id: res.id, rootId, kind });
        await env.STATE.put(key, sentRecord, { expirationTtl: THREAD_TTL_SECONDS });
        await env.STATE.put(legacyKey, sentRecord, { expirationTtl: THREAD_TTL_SECONDS });
        if (["t180", "t60", "t10"].includes(kind)) await rememberPublishedSchedule(env, m, rootId);
      } else {
        log.push(`body: ${res.body.slice(0, 200)}`);
      }
    }
    log.push(`checked: ${m.name} · ${state} · T${diffMin >= 0 ? "-" : "+"}${Math.abs(Math.round(diffMin))}min`);
  }
  return { ok: true, source: source.source, log };
}

let activeProductionRun = null;
function runProductionCheck(env, force = false) {
  if (!activeProductionRun) {
    activeProductionRun = runCheck(env, false, force)
      .finally(() => { activeProductionRun = null; });
  }
  return activeProductionRun;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runProductionCheck(env).then((r) => console.log(JSON.stringify(r.log))));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "POST")
      return new Response("SPACE CAT BOT · standing by 🐈🚀", { status: 200 });
    const authorization = request.headers.get("authorization") || "";
    if (!env.RUN_KEY || !(await safeSecretEqual(authorization, `Bearer ${env.RUN_KEY}`)))
      return new Response("Unauthorized", {
        status: 401,
        headers: { "cache-control": "no-store" },
      });
    if (url.searchParams.get("debug") === "1") {
      const primaryCache = await env.STATE.get(PRIMARY_CACHE_KEY);
      const standbyCache = await env.STATE.get(STANDBY_CACHE_KEY);
      const verifyCache = await env.STATE.get(VERIFY_CACHE_KEY);
      const health = await readHealth(env);
      const primarySnapshot = parseJson(primaryCache);
      const standbySnapshot = parseJson(standbyCache);
      const verifySnapshot = parseJson(verifyCache);
      const [sentKeys, threadKeys] = await Promise.all([
        env.STATE.list({ prefix: "sent:v2:", limit: 20 }),
        env.STATE.list({ prefix: "thread:v1:", limit: 20 }),
      ]);
      return new Response(JSON.stringify({
        architecture: ll2VerificationEnabled(env)
          ? "RLL public primary / LL2 verification / one mission thread"
          : "RLL public primary / LL2 disabled / one mission thread",
        ll2VerificationEnabled: ll2VerificationEnabled(env),
        verificationMode: ll2VerificationEnabled(env) ? "enabled" : "disabled; historical cache and health are not active verification",
        primaryCacheLen: primaryCache ? primaryCache.length : null,
        primaryCacheT: primarySnapshot ? primarySnapshot.t : null,
        primaryCacheAgeMin: primarySnapshot ? Math.round((Date.now() - primarySnapshot.t) / 60000) : null,
        standbyCacheAgeMin: standbySnapshot ? Math.round((Date.now() - standbySnapshot.t) / 60000) : null,
        verifyCacheAgeMin: verifySnapshot ? Math.round((Date.now() - verifySnapshot.t) / 60000) : null,
        upstreamHealth: health,
        recentSentKeys: (sentKeys.keys || []).map((item) => item.name),
        activeThreadKeys: (threadKeys.keys || []).map((item) => item.name),
        now: Date.now(),
      }), { headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      } });
    }
    // HTTP/manual runs are dry by default. A production post requires an
    // explicit second interlock in addition to the Bearer credential.
    const dry = url.searchParams.get("dry") === "1" || url.searchParams.get("post") !== "confirm";
    const force = url.searchParams.get("force") === "1";
    const result = dry ? await runCheck(env, true, force) : await runProductionCheck(env, force);
    return new Response(JSON.stringify(result, null, 2), {
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  },
};
