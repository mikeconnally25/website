import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { listRecentChatters } from "./kick-chat-archive.js";
import { fetchAffiliateRoster } from "./leaderboard-handlers.js";
import { getUsersByKickIds } from "./users.js";
import { botReply } from "./bot-replies.js";
import { sendKickChatMessage } from "./kick-chat.js";
import { getStreamStatus } from "./stream-status.js";

const DATA_DIR = path.resolve("data");
const STATE_FILE = path.join(DATA_DIR, "aff-drop-bot.json");
const STATE_KEY = "giveaways:aff-drop-bot";
const CLAIM_KEY = `${STATE_KEY}:claim`;

export const AFF_DROP_MIN_INTERVAL_MINUTES = 5;
export const AFF_DROP_MAX_INTERVAL_MINUTES = 25;
/** @deprecated Prefer random 5–25m intervals via randomIntervalMs(). */
export const AFF_DROP_INTERVAL_MS =
  AFF_DROP_MIN_INTERVAL_MINUTES * 60 * 1000;
export const AFF_DROP_MIN_AMOUNT = 1;
export const AFF_DROP_MAX_AMOUNT = 15;
/** Winner must have chatted this recently (seconds). */
export const AFF_DROP_CHATTER_WINDOW_SECONDS = 10;
/** @deprecated Use AFF_DROP_CHATTER_WINDOW_SECONDS. */
export const AFF_DROP_CHATTER_WINDOW_MINUTES =
  AFF_DROP_CHATTER_WINDOW_SECONDS / 60;
const CLAIM_LOCK_SECONDS = 45;
const HISTORY_LIMIT = 24;

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!url || !token) {
    return null;
  }

  return { url: url.replace(/\/$/, ""), token };
}

async function redisGet(key) {
  const config = getRedisConfig();
  if (!config) return null;

  const response = await fetch(`${config.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${config.token}` },
    cache: "no-store",
  });
  if (!response.ok) return null;
  const data = await response.json().catch(() => ({}));
  const raw = data.result;
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    try {
      return JSON.parse(decodeURIComponent(raw));
    } catch {
      return null;
    }
  }
}

async function redisSet(key, value) {
  const config = getRedisConfig();
  if (!config) return false;

  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(["SET", key, JSON.stringify(value)]),
    cache: "no-store",
  });
  if (!response.ok) return false;
  const data = await response.json().catch(() => ({}));
  return data.result === "OK";
}

async function redisSetNxEx(key, value, expireSeconds) {
  const config = getRedisConfig();
  if (!config) return false;

  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify([
      "SET",
      key,
      String(value),
      "NX",
      "EX",
      Math.max(1, Math.floor(expireSeconds)),
    ]),
    cache: "no-store",
  });
  if (!response.ok) return false;
  const data = await response.json().catch(() => ({}));
  return data.result === "OK";
}

function normalizePick(raw) {
  if (!raw || typeof raw !== "object") return null;
  const username = String(raw.username || "").trim();
  const kickUserId = String(raw.kickUserId || "").trim();
  const amount = Number(raw.amount);
  if (!username || !kickUserId || !Number.isFinite(amount)) return null;

  return {
    id: String(raw.id || crypto.randomBytes(8).toString("hex")),
    username,
    kickUserId,
    profilePicture: raw.profilePicture || null,
    stakeUsername: String(raw.stakeUsername || "").trim() || null,
    amount: Math.round(amount),
    pickedAt: raw.pickedAt || new Date().toISOString(),
    eligibleCount: Number(raw.eligibleCount) || 0,
    source: String(raw.source || "auto"),
  };
}

function defaultState() {
  return {
    enabled: false,
    requireLive: true,
    announceInChat: true,
    lastPickAt: null,
    nextPickAt: null,
    nextIntervalMs: null,
    current: null,
    lastError: null,
    history: [],
  };
}

function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== "object") return base;

  const history = Array.isArray(raw.history)
    ? raw.history.map(normalizePick).filter(Boolean).slice(0, HISTORY_LIMIT)
    : [];

  const nextIntervalMs = Number(raw.nextIntervalMs);
  return {
    enabled: Boolean(raw.enabled),
    requireLive: raw.requireLive !== false,
    announceInChat: raw.announceInChat !== false,
    lastPickAt: raw.lastPickAt || null,
    nextPickAt: raw.nextPickAt || null,
    nextIntervalMs:
      Number.isFinite(nextIntervalMs) && nextIntervalMs > 0
        ? nextIntervalMs
        : null,
    current: normalizePick(raw.current),
    lastError: raw.lastError ? String(raw.lastError) : null,
    history,
  };
}

async function readState() {
  const fromRedis = await redisGet(STATE_KEY);
  if (fromRedis) return normalizeState(fromRedis);

  if (process.env.VERCEL === "1") {
    return normalizeState(null);
  }

  try {
    const raw = await fs.readFile(STATE_FILE, "utf8");
    return normalizeState(JSON.parse(raw));
  } catch {
    return normalizeState(null);
  }
}

async function writeState(state) {
  const next = normalizeState(state);
  const wrote = await redisSet(STATE_KEY, next);
  if (wrote) return next;

  if (process.env.VERCEL === "1") {
    return next;
  }

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(STATE_FILE, JSON.stringify(next, null, 2));
  return next;
}

function randomAmount() {
  return crypto.randomInt(AFF_DROP_MIN_AMOUNT, AFF_DROP_MAX_AMOUNT + 1);
}

function randomIntervalMs() {
  const minutes = crypto.randomInt(
    AFF_DROP_MIN_INTERVAL_MINUTES,
    AFF_DROP_MAX_INTERVAL_MINUTES + 1
  );
  return minutes * 60 * 1000;
}

function pickRandom(items) {
  if (!items.length) return null;
  return items[crypto.randomInt(0, items.length)];
}

function buildAffiliateNameSet(roster) {
  return new Set(
    (roster?.entries || [])
      .map((entry) => String(entry.username || "").trim().toLowerCase())
      .filter(Boolean)
  );
}

function isAffiliateEligible(user, chatter, affiliateNames) {
  if (!user) return false;
  if (user.affGranted || user.stakeCodeVerified) return true;

  const stakeUsername = String(user.stakeUsername || "")
    .trim()
    .toLowerCase();
  if (stakeUsername && affiliateNames.has(stakeUsername)) return true;

  const kickUsername = String(user.username || chatter?.username || "")
    .trim()
    .toLowerCase();
  if (kickUsername && affiliateNames.has(kickUsername)) return true;

  return false;
}

export async function listEligibleAffChatters({
  withinSeconds = AFF_DROP_CHATTER_WINDOW_SECONDS,
} = {}) {
  const chatters = await listRecentChatters({ withinSeconds });
  if (!chatters.length) {
    return { chatters: [], eligible: [], affiliateCount: 0 };
  }

  const usersById = await getUsersByKickIds(
    chatters.map((entry) => entry.kickUserId)
  );
  let affiliateNames = new Set();
  try {
    affiliateNames = buildAffiliateNameSet(await fetchAffiliateRoster());
  } catch (error) {
    console.error("AFF drop roster load failed:", error.message);
  }

  const eligible = [];
  for (const chatter of chatters) {
    const user = usersById.get(String(chatter.kickUserId)) || null;
    if (!isAffiliateEligible(user, chatter, affiliateNames)) continue;
    eligible.push({
      kickUserId: String(chatter.kickUserId),
      username: String(chatter.username || user?.username || "viewer"),
      profilePicture: user?.profilePicture || chatter.profilePicture || null,
      stakeUsername: String(user?.stakeUsername || "").trim() || null,
      lastSeenAt: chatter.lastSeenAt,
    });
  }

  return {
    chatters,
    eligible,
    affiliateCount: affiliateNames.size,
  };
}

async function announcePick(pick) {
  const message = String(
    await botReply("affDropWinner", {
      username: pick.username,
      amount: `$${pick.amount}`,
      stakeUsername: pick.stakeUsername || pick.username,
    })
  ).trim();
  if (!message) return null;
  await sendKickChatMessage(message);
  return message;
}

function scheduleNextPick(state, fromMs = Date.now()) {
  const intervalMs = randomIntervalMs();
  state.nextIntervalMs = intervalMs;
  state.nextPickAt = new Date(fromMs + intervalMs).toISOString();
  return intervalMs;
}

export async function getAffDropStatus() {
  const state = await readState();
  let eligibleCount = 0;
  try {
    const pool = await listEligibleAffChatters();
    eligibleCount = pool.eligible.length;
  } catch (error) {
    console.error("AFF drop eligible count failed:", error.message);
  }

  return {
    enabled: state.enabled,
    requireLive: state.requireLive,
    announceInChat: state.announceInChat,
    intervalMs:
      state.nextIntervalMs ||
      AFF_DROP_MIN_INTERVAL_MINUTES * 60 * 1000,
    minIntervalMinutes: AFF_DROP_MIN_INTERVAL_MINUTES,
    maxIntervalMinutes: AFF_DROP_MAX_INTERVAL_MINUTES,
    minAmount: AFF_DROP_MIN_AMOUNT,
    maxAmount: AFF_DROP_MAX_AMOUNT,
    chatterWindowSeconds: AFF_DROP_CHATTER_WINDOW_SECONDS,
    chatterWindowMinutes: AFF_DROP_CHATTER_WINDOW_SECONDS / 60,
    lastPickAt: state.lastPickAt,
    nextPickAt: state.enabled ? state.nextPickAt || null : null,
    nextIntervalMs: state.nextIntervalMs,
    current: state.current,
    lastError: state.lastError,
    history: state.history,
    eligibleCount,
  };
}

export async function setAffDropEnabled(enabled) {
  const state = await readState();
  state.enabled = Boolean(enabled);
  state.lastError = null;
  if (state.enabled) {
    scheduleNextPick(state, Date.now());
  } else {
    state.nextPickAt = null;
    state.nextIntervalMs = null;
  }
  await writeState(state);
  return getAffDropStatus();
}

export async function clearAffDropCurrent() {
  const state = await readState();
  state.current = null;
  await writeState(state);
  return getAffDropStatus();
}

/**
 * Pick a random AFF-eligible chatter active in the last 10 seconds
 * and a $1–$15 amount, then schedule the next roll in 5–25 random minutes.
 * @param {{ force?: boolean, source?: string, skipAnnounce?: boolean }} [options]
 */
export async function runAffDropPick({
  force = false,
  source = "auto",
  skipAnnounce = false,
} = {}) {
  const state = await readState();
  const now = Date.now();

  if (!force && !state.enabled) {
    return {
      ok: false,
      reason: "disabled",
      status: await getAffDropStatus(),
    };
  }

  if (!force) {
    const nextPickMs = Date.parse(state.nextPickAt || "") || 0;
    const lastPickMs = Date.parse(state.lastPickAt || "") || 0;
    const fallbackInterval =
      state.nextIntervalMs || AFF_DROP_MIN_INTERVAL_MINUTES * 60 * 1000;
    // Prefer nextPickAt (what the overlay timer uses); fall back to lastPick + interval.
    const dueAt = nextPickMs || (lastPickMs ? lastPickMs + fallbackInterval : 0);
    if (dueAt && now + 1000 < dueAt) {
      return {
        ok: false,
        reason: "too-soon",
        nextInMs: dueAt - now,
        status: await getAffDropStatus(),
      };
    }

    if (state.requireLive) {
      const stream = await getStreamStatus({ refresh: true });
      if (!stream.isLive) {
        return {
          ok: false,
          reason: "offline",
          status: await getAffDropStatus(),
        };
      }
    }

    if (getRedisConfig()) {
      // Short lock only — interval gating uses nextPickAt so variable waits stay accurate.
      const claimed = await redisSetNxEx(CLAIM_KEY, now, CLAIM_LOCK_SECONDS);
      if (!claimed) {
        return {
          ok: false,
          reason: "too-soon",
          status: await getAffDropStatus(),
        };
      }
    }
  }

  const pool = await listEligibleAffChatters();
  if (!pool.eligible.length) {
    state.lastError =
      "No AFF chatters active in the last 10 seconds. They need the AFF pill and a fresh Kick chat message.";
    state.lastPickAt = new Date(now).toISOString();
    scheduleNextPick(state, now);
    await writeState(state);
    return {
      ok: false,
      reason: "no-eligible",
      eligibleCount: 0,
      chatterCount: pool.chatters.length,
      status: await getAffDropStatus(),
    };
  }

  const winner = pickRandom(pool.eligible);
  const pick = normalizePick({
    id: crypto.randomBytes(8).toString("hex"),
    username: winner.username,
    kickUserId: winner.kickUserId,
    profilePicture: winner.profilePicture,
    stakeUsername: winner.stakeUsername,
    amount: randomAmount(),
    pickedAt: new Date(now).toISOString(),
    eligibleCount: pool.eligible.length,
    source,
  });

  state.current = pick;
  state.lastPickAt = pick.pickedAt;
  scheduleNextPick(state, now);
  state.lastError = null;
  state.history = [pick, ...state.history].slice(0, HISTORY_LIMIT);
  await writeState(state);

  let chatMessage = null;
  if (state.announceInChat && !skipAnnounce) {
    try {
      chatMessage = await announcePick(pick);
    } catch (error) {
      console.error("AFF drop chat announce failed:", error.message);
      state.lastError = `Winner saved, but Kick chat announce failed: ${error.message}`;
      await writeState(state);
    }
  }

  return {
    ok: true,
    pick,
    chatMessage,
    eligibleCount: pool.eligible.length,
    status: await getAffDropStatus(),
  };
}

/**
 * Cron / local scheduler tick — only runs when enabled.
 */
export async function maybeRunAffDropBot({ force = false } = {}) {
  const state = await readState();
  if (!force && !state.enabled) {
    return { ok: false, reason: "disabled" };
  }
  return runAffDropPick({ force, source: force ? "manual" : "auto" });
}

export function startLocalAffDropScheduler() {
  if (process.env.VERCEL === "1") {
    return () => {};
  }

  const tick = () => {
    maybeRunAffDropBot().catch((error) => {
      console.error("AFF drop scheduler failed:", error.message);
    });
  };

  const timer = setInterval(tick, 60 * 1000);
  const startup = setTimeout(tick, 90 * 1000);

  return () => {
    clearInterval(timer);
    clearTimeout(startup);
  };
}
