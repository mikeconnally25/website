const ROSTER_CACHE_TTL_MS = 60 * 1000;
const PARTNER_ROSTER_TTL_MS = 10 * 60 * 1000;
const ROSTER_REDIS_KEY = "bj:affiliate-roster-v2";
const PARTNER_LEADERBOARD_URL =
  "https://liqd.com/api/partner/v1/leaderboard";
const LEADERBOARD_CACHE_CONTROL =
  "public, max-age=0, s-maxage=60, stale-while-revalidate=60";

let cachedRoster = null;
let cachedRosterAt = 0;
let rosterInFlight = null;

function cleanEnv(value) {
  return String(value || "").trim();
}

export function getAffiliateCode() {
  return cleanEnv(process.env.AFFILIATE_CODE) || "CaptainBonk";
}

export function getAffiliateSite() {
  return cleanEnv(process.env.AFFILIATE_SITE).toLowerCase() || "liqd";
}

function getConfiguredRosterUrl() {
  const direct = cleanEnv(process.env.AFFILIATE_ROSTER_URL);
  if (direct) return direct;

  const sheetId = cleanEnv(process.env.AFFILIATE_SHEET_ID);
  const sheetGid = cleanEnv(process.env.AFFILIATE_SHEET_GID) || "0";
  if (!sheetId) return null;

  return `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:json&gid=${sheetGid}`;
}

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!url || !token) {
    return null;
  }

  return { url: url.replace(/\/$/, ""), token };
}

async function redisCommand(config, command) {
  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || "Redis command failed.");
  }
  return data.result;
}

function sendJson(res, statusCode, payload, cacheControl = "no-store") {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", cacheControl);
  res.end(JSON.stringify(payload));
}

function parseGvizResponse(text) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1) {
    throw new Error("Invalid affiliate roster response.");
  }

  return JSON.parse(text.slice(start, end + 1));
}

function cellValue(cell) {
  if (!cell) {
    return null;
  }

  if (cell.v !== null && cell.v !== undefined) {
    return cell.v;
  }

  return cell.f ?? null;
}

function cellLabel(cell) {
  if (!cell) {
    return "";
  }

  return cell.f ?? String(cell.v ?? "");
}

const SHEET_MONTHS = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

/** Sheet dates are Eastern wall times, including a trailing "12:00 am". */
export function parseLeaderboardSheetDate(value, timeZone = "America/New_York") {
  const match = String(value || "")
    .trim()
    .match(/^(\d{1,2})-([A-Za-z]{3})-(\d{2})(?:\s+(\d{1,2}):(\d{2})\s*([ap]m))?/i);
  if (!match) return null;
  const month = SHEET_MONTHS[match[2].toLowerCase()];
  if (month === undefined) return null;

  const day = Number(match[1]);
  const year = 2000 + Number(match[3]);
  let hour = 0;
  let minute = 0;
  if (match[4]) {
    hour = Number(match[4]) % 12;
    if (String(match[6]).toLowerCase() === "pm") hour += 12;
    minute = Number(match[5]);
  }

  const utcDate = new Date(Date.UTC(year, month, day, hour, minute, 0));
  const parts = {};
  for (const part of new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(utcDate)) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }

  const asUTC = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    parts.hour === "24" ? 0 : Number(parts.hour),
    Number(parts.minute),
    Number(parts.second)
  );
  return new Date(utcDate.getTime() - (asUTC - utcDate.getTime()));
}

function normalizeRosterEntry(raw, index = 0) {
  if (!raw || typeof raw !== "object") return null;
  const nested =
    raw.user && typeof raw.user === "object"
      ? raw.user
      : raw.player && typeof raw.player === "object"
        ? raw.player
        : null;
  const username = String(
    raw.username ||
      raw.userName ||
      raw.name ||
      (typeof raw.user === "string" ? raw.user : "") ||
      (typeof raw.player === "string" ? raw.player : "") ||
      nested?.username ||
      nested?.userName ||
      nested?.name ||
      raw.playerName ||
      raw.nickname ||
      ""
  ).trim();
  if (!username) return null;
  return {
    rank: Number(raw.rank) || index + 1,
    username,
    wagered:
      Number(
        raw.wagered ??
          raw.wageredUsdc ??
          raw.wager ??
          raw.totalWagered ??
          raw.weightedWagered ??
          raw.amount ??
          0
      ) || 0,
    wageredLabel:
      raw.wageredLabel != null
        ? String(raw.wageredLabel)
        : Number(raw.wagered ?? raw.wageredUsdc ?? raw.wager ?? raw.totalWagered)
          ? String(raw.wagered ?? raw.wageredUsdc ?? raw.wager ?? raw.totalWagered)
          : "",
  };
}

function mapAffiliateRow(row, index) {
  const cells = row.c || [];
  // Support either Stake-style columns or a simple username-first sheet.
  const username =
    String(cellValue(cells[2]) || cellValue(cells[0]) || "").trim() ||
    String(cellLabel(cells[2]) || cellLabel(cells[0]) || "").trim();
  if (!username) return null;

  return {
    rank: Number(cellValue(cells[4]) || cellValue(cells[1])) || index + 1,
    username,
    wagered: Number(cellValue(cells[3]) || cellValue(cells[2])) || 0,
    wageredLabel: cellLabel(cells[3]) || cellLabel(cells[2]) || "",
  };
}

function emptyRoster(source = "empty") {
  return {
    entries: [],
    periodStart: null,
    periodEnd: null,
    updatedAt: new Date().toISOString(),
    source,
    affiliateCode: getAffiliateCode(),
    affiliateSite: getAffiliateSite(),
  };
}

function rosterAgeMs(roster) {
  const stamped = Date.parse(roster?.updatedAt || "");
  if (!Number.isFinite(stamped)) {
    return Number.POSITIVE_INFINITY;
  }
  return Date.now() - stamped;
}

function rememberRoster(roster) {
  cachedRoster = roster;
  const stamped = Date.parse(roster?.updatedAt || "");
  cachedRosterAt = Number.isFinite(stamped) ? stamped : Date.now();
  return roster;
}

async function readSharedRoster() {
  const config = getRedisConfig();
  if (!config) return null;

  try {
    const result = await redisCommand(config, ["GET", ROSTER_REDIS_KEY]);
    if (result === null || result === undefined) return null;
    const roster = typeof result === "string" ? JSON.parse(result) : result;
    if (!roster || !Array.isArray(roster.entries)) return null;
    return {
      ...emptyRoster(roster.source || "redis"),
      ...roster,
      entries: (roster.entries || [])
        .map((entry, index) => normalizeRosterEntry(entry, index))
        .filter(Boolean),
    };
  } catch {
    return null;
  }
}

async function writeSharedRoster(roster) {
  const config = getRedisConfig();
  if (!config) return false;

  try {
    await redisCommand(config, [
      "SET",
      ROSTER_REDIS_KEY,
      JSON.stringify(roster),
    ]);
    return true;
  } catch {
    return false;
  }
}

function parseRemoteRosterPayload(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) {
    return emptyRoster("remote-empty");
  }

  // Google Visualization JSONP/gviz.
  if (trimmed.includes("google.visualization") || trimmed.startsWith("/*")) {
    const data = parseGvizResponse(trimmed);
    const rows = data.table?.rows || [];
    const entries = rows
      .map((row, index) => mapAffiliateRow(row, index))
      .filter(Boolean);
    const firstRow = rows[0]?.c || [];
    return {
      ...emptyRoster("gviz"),
      entries,
      periodStart: cellLabel(firstRow[5]) || null,
      periodEnd: cellLabel(firstRow[6]) || null,
      updatedAt: new Date().toISOString(),
    };
  }

  const parsed = JSON.parse(trimmed);
  if (Array.isArray(parsed)) {
    const entries = parsed
      .map((entry, index) =>
        typeof entry === "string"
          ? normalizeRosterEntry({ username: entry }, index)
          : normalizeRosterEntry(entry, index)
      )
      .filter(Boolean);
    return {
      ...emptyRoster("json"),
      entries,
      updatedAt: new Date().toISOString(),
    };
  }

  if (parsed && typeof parsed === "object") {
    const list = Array.isArray(parsed.entries)
      ? parsed.entries
      : Array.isArray(parsed.users)
        ? parsed.users
        : Array.isArray(parsed.players)
          ? parsed.players
          : [];
    const entries = list
      .map((entry, index) =>
        typeof entry === "string"
          ? normalizeRosterEntry({ username: entry }, index)
          : normalizeRosterEntry(entry, index)
      )
      .filter(Boolean);
    return {
      ...emptyRoster("json"),
      entries,
      periodStart: parsed.periodStart || null,
      periodEnd: parsed.periodEnd || null,
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  }

  throw new Error("Unsupported affiliate roster format.");
}

export function getLiqdAffKey() {
  return cleanEnv(process.env.LIQD_AFF);
}

function partnerListFrom(payload) {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];

  const candidates = [
    payload.entries,
    payload.leaderboard,
    payload.players,
    payload.users,
    payload.items,
    payload.rows,
    payload.results,
    payload.data,
    payload.data?.entries,
    payload.data?.leaderboard,
    payload.data?.players,
    payload.data?.users,
    payload.data?.items,
    payload.data?.rows,
    payload.data?.results,
    payload.data?.data,
  ];
  for (const list of candidates) {
    if (Array.isArray(list)) return list;
  }
  return [];
}

export function parseLiqdPartnerPayload(payload) {
  const list = partnerListFrom(payload);
  const entries = list
    .map((entry, index) =>
      typeof entry === "string"
        ? normalizeRosterEntry({ username: entry }, index)
        : normalizeRosterEntry(entry, index)
    )
    .filter(Boolean);

  const root = payload && typeof payload === "object" ? payload : {};
  const data = root.data && typeof root.data === "object" ? root.data : root;
  return {
    ...emptyRoster("liqd-partner"),
    entries,
    periodStart:
      data.periodStart || data.startDate || data.startsAt || data.from || null,
    periodEnd: data.periodEnd || data.endDate || data.endsAt || data.to || null,
    updatedAt: new Date().toISOString(),
  };
}

function partnerLeaderboardUrl(base, cursor = "", range = null) {
  const url = new URL(base);
  if (range?.from != null && range?.to != null) {
    url.searchParams.delete("period");
    url.searchParams.set("from", String(range.from));
    url.searchParams.set("to", String(range.to));
  } else if (!url.searchParams.get("period") && !url.searchParams.get("from")) {
    url.searchParams.set("period", "month");
  }
  if (cursor) {
    url.searchParams.set("cursor", cursor);
  }
  return url.toString();
}

function partnerErrorMessage(status, body) {
  let detail = "";
  try {
    const parsed = JSON.parse(body);
    detail =
      parsed?.errors?.[0]?.description ||
      parsed?.error ||
      parsed?.message ||
      "";
  } catch {
    detail = "";
  }
  const suffix = detail ? `: ${detail}` : "";
  return `LIQD partner leaderboard failed (HTTP ${status})${suffix}`;
}

async function fetchLiqdPartnerPages(range = null) {
  const key = getLiqdAffKey();
  if (!key) {
    const error = new Error("LIQD_AFF is not set on the server.");
    error.keyMissing = true;
    throw error;
  }

  const base = cleanEnv(process.env.LIQD_AFF_URL) || PARTNER_LEADERBOARD_URL;
  const players = [];
  let periodStart = null;
  let periodEnd = null;
  let cursor = "";

  for (let page = 0; page < 20; page += 1) {
    const response = await fetch(partnerLeaderboardUrl(base, cursor, range), {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${key}`,
      },
      cache: "no-store",
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error(partnerErrorMessage(response.status, body));
    }

    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw new Error("LIQD partner leaderboard returned invalid JSON.");
    }

    const roster = parseLiqdPartnerPayload(parsed);
    players.push(...roster.entries);
    periodStart = periodStart || roster.periodStart;
    periodEnd = periodEnd || roster.periodEnd;

    const next = parsed?.data?.nextCursor;
    if (!next || next === cursor) break;
    cursor = String(next);
  }

  const seen = new Set();
  const entries = [];
  for (const entry of players) {
    const id = entry.username.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    entries.push({ ...entry, rank: entries.length + 1 });
  }

  return {
    ...emptyRoster("liqd-partner"),
    entries,
    periodStart,
    periodEnd,
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchLiqdPartnerRoster() {
  return fetchLiqdPartnerPages();
}

function addUtcDays(dateStr, days) {
  const [year, month, day] = String(dateStr).split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

function isoTimestamp(ms) {
  return new Date(ms).toISOString();
}

function currentUtcMonth() {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const last = new Date(next.getTime() - 24 * 60 * 60 * 1000);
  return {
    startsOn: start.toISOString().slice(0, 10),
    endsOn: last.toISOString().slice(0, 10),
  };
}

function partnerRangeAttempts(startsOn, endsOn, startMs, endMs) {
  const now = Date.now();
  const queryEndMs = Math.min(endMs, now);
  const exclusiveEndMs = queryEndMs + 1;
  const utcFrom = `${startsOn}T00:00:00.000Z`;
  const utcTo = `${addUtcDays(endsOn, 1)}T00:00:00.000Z`;
  const attempts = [];
  const add = (range) => {
    if (range.from == null || range.to == null) return;
    if (String(range.from) >= String(range.to) && typeof range.from === typeof range.to) {
      return;
    }
    const key = `${range.from}|${range.to}`;
    if (attempts.some((item) => `${item.from}|${item.to}` === key)) return;
    attempts.push(range);
  };

  // The partner board reports from/to as ISO timestamps. An open challenge
  // counts only through now, because a future end is rejected.
  add({ from: isoTimestamp(startMs), to: isoTimestamp(exclusiveEndMs) });
  add({ from: utcFrom, to: Date.parse(utcTo) > now ? isoTimestamp(now) : utcTo });
  add({
    from: Math.floor(startMs / 1000),
    to: Math.ceil(exclusiveEndMs / 1000),
  });
  add({ from: startMs, to: exclusiveEndMs });
  add({ from: startsOn, to: addUtcDays(endsOn, 1) });
  return attempts;
}

function canUseCurrentMonth(startsOn, endsOn) {
  const month = currentUtcMonth();
  const today = new Date().toISOString().slice(0, 10);
  return startsOn === month.startsOn && endsOn >= today && endsOn <= month.endsOn;
}

const partnerRangeCache = new Map();
const PARTNER_RANGE_TTL_MS = 60 * 1000;

export async function fetchLiqdPartnerWagersForRange({
  startsOn,
  endsOn,
  startMs,
  endMs,
}) {
  const cacheKey = `${startsOn}:${endsOn}`;
  const cached = partnerRangeCache.get(cacheKey);
  if (cached && Date.now() - cached.at < PARTNER_RANGE_TTL_MS) {
    return cached.value;
  }

  let lastError = null;
  for (const range of partnerRangeAttempts(startsOn, endsOn, startMs, endMs)) {
    try {
      const roster = await fetchLiqdPartnerPages(range);
      const value = {
        entries: roster.entries,
        periodStart: roster.periodStart,
        periodEnd: roster.periodEnd,
        updatedAt: roster.updatedAt,
      };
      partnerRangeCache.set(cacheKey, { at: Date.now(), value });
      return value;
    } catch (error) {
      lastError = error;
      if (error.keyMissing) throw error;
      const message = String(error.message || "");
      if (!/HTTP 400/.test(message)) throw error;
      console.error("LIQD challenge range rejected", {
        startsOn,
        endsOn,
        from: range.from,
        to: range.to,
        message,
      });
    }
  }

  if (canUseCurrentMonth(startsOn, endsOn)) {
    try {
      const roster = await fetchLiqdPartnerPages();
      const value = {
        entries: roster.entries,
        periodStart: roster.periodStart,
        periodEnd: roster.periodEnd,
        updatedAt: roster.updatedAt,
      };
      partnerRangeCache.set(cacheKey, { at: Date.now(), value });
      return value;
    } catch (error) {
      lastError = error;
      if (error.keyMissing) throw error;
    }
  }

  throw lastError || new Error("Could not load LIQD wagers for that date range.");
}

export async function refreshAffiliateRosterFromPartner() {
  const remote = await fetchLiqdPartnerRoster();
  if (!remote.entries.length) {
    const error = new Error(
      "LIQD partner leaderboard returned no usernames, so the roster was left unchanged."
    );
    error.empty = true;
    throw error;
  }
  return saveAffiliateRoster(remote);
}

async function fetchRemoteRoster(url) {
  const response = await fetch(url, {
    headers: { Accept: "application/json,text/plain,*/*" },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(
      `Could not load affiliate roster (HTTP ${response.status}).`
    );
  }

  const text = await response.text();
  return parseRemoteRosterPayload(text);
}

export async function saveAffiliateRoster(input = {}) {
  const list = Array.isArray(input.entries)
    ? input.entries
    : Array.isArray(input.usernames)
      ? input.usernames
      : [];

  const entries = list
    .map((entry, index) =>
      typeof entry === "string"
        ? normalizeRosterEntry({ username: entry }, index)
        : normalizeRosterEntry(entry, index)
    )
    .filter(Boolean);

  const source = String(input.source || "manual").trim() || "manual";
  const roster = {
    ...emptyRoster(source),
    entries,
    periodStart: input.periodStart || null,
    periodEnd: input.periodEnd || null,
    updatedAt: new Date().toISOString(),
  };

  rememberRoster(roster);
  const saved = await writeSharedRoster(roster);
  if (!saved && !getRedisConfig()) {
    // Local/dev without Redis still keeps the in-memory roster for this process.
    return roster;
  }
  if (!saved && getRedisConfig()) {
    throw new Error("Could not save affiliate roster to Redis.");
  }
  return roster;
}

export async function fetchAffiliateRoster() {
  const now = Date.now();
  if (cachedRoster && now - cachedRosterAt < ROSTER_CACHE_TTL_MS) {
    return cachedRoster;
  }

  if (rosterInFlight) {
    return rosterInFlight;
  }

  rosterInFlight = (async () => {
    const remoteUrl = getConfiguredRosterUrl();

    if (getLiqdAffKey()) {
      const shared = await readSharedRoster();
      const partnerFresh =
        shared?.source === "liqd-partner" &&
        rosterAgeMs(shared) < PARTNER_ROSTER_TTL_MS;
      if (partnerFresh) {
        return rememberRoster(shared);
      }
      try {
        return await refreshAffiliateRosterFromPartner();
      } catch (error) {
        console.error("LIQD partner roster fetch failed:", error.message);
        if (shared) {
          return rememberRoster(shared);
        }
        if (!remoteUrl) {
          throw error;
        }
      }
    }

    // Prefer a configured roster URL when the partner key is unavailable.
    if (remoteUrl) {
      try {
        const remote = await fetchRemoteRoster(remoteUrl);
        rememberRoster(remote);
        await writeSharedRoster(remote);
        return remote;
      } catch (error) {
        console.error("Affiliate roster remote fetch failed:", error.message);
        const shared = await readSharedRoster();
        if (shared?.entries?.length) {
          return rememberRoster(shared);
        }
        throw error;
      }
    }

    const shared = await readSharedRoster();
    if (shared) {
      return rememberRoster(shared);
    }

    return rememberRoster(emptyRoster("unconfigured"));
  })();

  try {
    return await rosterInFlight;
  } finally {
    rosterInFlight = null;
  }
}

export async function isUsernameOnAffiliateCode(username) {
  const target = String(username || "").trim().toLowerCase();
  if (!target) {
    return false;
  }

  const roster = await fetchAffiliateRoster();
  return (roster.entries || []).some(
    (entry) => String(entry.username || "").trim().toLowerCase() === target
  );
}

/** @deprecated Use isUsernameOnAffiliateCode — kept for call-site compatibility. */
export async function isStakeUsernameOnAffiliateCode(stakeUsername) {
  return isUsernameOnAffiliateCode(stakeUsername);
}

export async function fetchLeaderboardTop(limit = 10) {
  const roster = await fetchAffiliateRoster();
  const ranked = (roster.entries || [])
    .filter((entry) => String(entry?.username || "").trim())
    .slice()
    .sort((a, b) => (Number(b.wagered) || 0) - (Number(a.wagered) || 0));

  const entries = ranked.slice(0, limit).map((entry, index) => ({
    rank: index + 1,
    username: String(entry.username).trim(),
    wagered: Number(entry.wagered) || 0,
    wageredLabel: entry.wageredLabel || "",
  }));

  const signature = entries
    .map((entry) => `${entry.rank}:${entry.username}:${entry.wagered}`)
    .join("|");

  return {
    entries,
    periodStart: roster.periodStart || null,
    periodEnd: roster.periodEnd || null,
    signature: signature || "0",
    updatedAt: roster.updatedAt || new Date().toISOString(),
    disabled: false,
    source: roster.source || null,
    affiliateCode: getAffiliateCode(),
    affiliateSite: getAffiliateSite(),
  };
}

export async function handleLeaderboardGet(req, res) {
  try {
    const data = await fetchLeaderboardTop(10);
    sendJson(res, 200, data, LEADERBOARD_CACHE_CONTROL);
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not load leaderboard.",
    });
  }
}
