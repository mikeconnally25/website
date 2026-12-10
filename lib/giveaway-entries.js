import crypto from "crypto";
import fs from "fs/promises";
import path from "path";

const DATA_DIR = path.resolve("data");
const ENTRIES_FILE = path.join(DATA_DIR, "giveaway-entries.json");
const ENTRIES_KEY = "giveaways:entries";
const ENTRIES_HASH_KEY = "giveaways:entries:hash";

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!url || !token) {
    return null;
  }

  return { url: url.replace(/\/$/, ""), token };
}

function toPublicEntry(entry, extras = {}) {
  return {
    id: entry.id,
    username: entry.username,
    enteredAt: entry.enteredAt,
    ...extras,
  };
}

function sortEntries(entries) {
  return [...entries].sort(
    (a, b) => new Date(a.enteredAt) - new Date(b.enteredAt)
  );
}

function normalizeEntry(raw, fallbackUserId = "") {
  if (!raw || typeof raw !== "object") return null;
  const kickUserId = String(raw.kickUserId || fallbackUserId || "").trim();
  const id = String(raw.id || "").trim();
  const username = String(raw.username || "viewer").trim() || "viewer";
  const enteredAt = raw.enteredAt || new Date().toISOString();
  if (!kickUserId || !id) return null;
  return { id, kickUserId, username, enteredAt };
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

function parseHashEntries(result) {
  const entries = [];
  if (!Array.isArray(result)) {
    return entries;
  }

  for (let i = 0; i + 1 < result.length; i += 2) {
    const kickUserId = String(result[i] || "").trim();
    let raw = result[i + 1];
    if (typeof raw === "string") {
      try {
        raw = JSON.parse(raw);
      } catch {
        continue;
      }
    }
    const entry = normalizeEntry(raw, kickUserId);
    if (entry) entries.push(entry);
  }

  return entries;
}

async function readLegacyRedisEntries(config) {
  try {
    const legacy = await redisCommand(config, ["GET", ENTRIES_KEY]);
    if (legacy === null || legacy === undefined) {
      return [];
    }
    const parsed = typeof legacy === "string" ? JSON.parse(legacy) : legacy;
    return Array.isArray(parsed?.entries)
      ? parsed.entries.map((entry) => normalizeEntry(entry)).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

async function migrateLegacyEntriesToHash(config, entries) {
  if (!entries.length) return;
  const command = ["HSET", ENTRIES_HASH_KEY];
  for (const entry of entries) {
    command.push(entry.kickUserId, JSON.stringify(entry));
  }
  await redisCommand(config, command);
  await redisCommand(config, ["DEL", ENTRIES_KEY]);
}

async function readRedisEntries() {
  const config = getRedisConfig();
  if (!config) return null;

  try {
    const hashResult = await redisCommand(config, ["HGETALL", ENTRIES_HASH_KEY]);
    let entries = parseHashEntries(hashResult);

    if (!entries.length) {
      const legacyEntries = await readLegacyRedisEntries(config);
      if (legacyEntries.length) {
        await migrateLegacyEntriesToHash(config, legacyEntries);
        entries = legacyEntries;
      }
    }

    return { entries };
  } catch (error) {
    console.error("Giveaway entries Redis read failed:", error.message);
    return null;
  }
}

async function readFileStore() {
  await fs.mkdir(DATA_DIR, { recursive: true });

  try {
    await fs.access(ENTRIES_FILE);
  } catch {
    await fs.writeFile(ENTRIES_FILE, JSON.stringify({ entries: [] }, null, 2));
  }

  const raw = await fs.readFile(ENTRIES_FILE, "utf8");
  const parsed = JSON.parse(raw);
  const entries = Array.isArray(parsed.entries)
    ? parsed.entries.map((entry) => normalizeEntry(entry)).filter(Boolean)
    : [];
  return { entries };
}

async function writeFileStore(store) {
  await fs.writeFile(ENTRIES_FILE, JSON.stringify(store, null, 2));
}

async function readStore() {
  const redisStore = await readRedisEntries();
  if (redisStore) {
    return redisStore;
  }

  if (process.env.VERCEL === "1") {
    return { entries: [] };
  }

  return readFileStore();
}

export async function listGiveawayEntries() {
  const store = await readStore();
  return sortEntries(store.entries).map((entry) => toPublicEntry(entry));
}

export async function listGiveawayEntriesDetailed() {
  const store = await readStore();
  return sortEntries(store.entries);
}

export async function listGiveawayUserProfiles() {
  const store = await readStore();
  const profiles = new Map();

  for (const entry of store.entries) {
    const kickUserId = String(entry.kickUserId || "").trim();
    if (!kickUserId) continue;

    const seenAt = entry.enteredAt || new Date().toISOString();
    const existing = profiles.get(kickUserId);

    if (!existing) {
      profiles.set(kickUserId, {
        kickUserId,
        username: entry.username,
        profilePicture: null,
        firstSeenAt: seenAt,
        lastSeenAt: seenAt,
      });
      continue;
    }

    if (new Date(seenAt) > new Date(existing.lastSeenAt)) {
      existing.lastSeenAt = seenAt;
      existing.username = entry.username || existing.username;
    }

    if (new Date(seenAt) < new Date(existing.firstSeenAt)) {
      existing.firstSeenAt = seenAt;
    }
  }

  return [...profiles.values()];
}

export async function countGiveawayEntries() {
  const store = await readStore();
  return store.entries.length;
}

export async function addGiveawayEntry({ kickUserId, username }) {
  const userId = String(kickUserId || "").trim();
  if (!userId) {
    throw new Error("Kick user id is required.");
  }

  const { assertCanParticipate } = await import("./users.js");
  await assertCanParticipate(userId);

  const { isGiveawayEntrantBlocked } = await import("./giveaway-state.js");
  if (await isGiveawayEntrantBlocked(userId)) {
    throw new Error(
      "You already won this giveaway. Wait for a new keyword before entering again."
    );
  }

  const entry = {
    id: crypto.randomUUID(),
    kickUserId: userId,
    username: String(username || "viewer").trim() || "viewer",
    enteredAt: new Date().toISOString(),
  };

  const config = getRedisConfig();
  if (config) {
    // Per-user HSET avoids lost updates when many viewers enter at once.
    const exists = await redisCommand(config, [
      "HEXISTS",
      ENTRIES_HASH_KEY,
      userId,
    ]);
    if (Number(exists) === 1) {
      const raw = await redisCommand(config, ["HGET", ENTRIES_HASH_KEY, userId]);
      let existing = null;
      try {
        existing = normalizeEntry(
          typeof raw === "string" ? JSON.parse(raw) : raw,
          userId
        );
      } catch {
        existing = null;
      }
      return {
        alreadyEntered: true,
        entry: toPublicEntry(existing || entry),
      };
    }

    await redisCommand(config, [
      "HSET",
      ENTRIES_HASH_KEY,
      userId,
      JSON.stringify(entry),
    ]);

    return {
      alreadyEntered: false,
      entry: toPublicEntry(entry),
    };
  }

  if (process.env.VERCEL === "1") {
    throw new Error(
      "Giveaway entries need shared storage. Add Upstash Redis in Vercel."
    );
  }

  const store = await readFileStore();
  const existing = store.entries.find((item) => item.kickUserId === userId);
  if (existing) {
    return {
      alreadyEntered: true,
      entry: toPublicEntry(existing),
    };
  }

  store.entries.push(entry);
  await writeFileStore(store);

  return {
    alreadyEntered: false,
    entry: toPublicEntry(entry),
  };
}

export async function removeGiveawayEntryByKickUserId(kickUserId) {
  const userId = String(kickUserId || "").trim();
  if (!userId) return { removed: false };

  const config = getRedisConfig();
  if (config) {
    const removed = await redisCommand(config, [
      "HDEL",
      ENTRIES_HASH_KEY,
      userId,
    ]);
    return { removed: Number(removed) > 0 };
  }

  if (process.env.VERCEL === "1") {
    throw new Error(
      "Giveaway entries need shared storage. Add Upstash Redis in Vercel."
    );
  }

  const store = await readFileStore();
  const next = store.entries.filter(
    (entry) => String(entry.kickUserId || "").trim() !== userId
  );
  if (next.length === store.entries.length) {
    return { removed: false };
  }
  await writeFileStore({ entries: next });
  return { removed: true };
}

export async function clearGiveawayEntries() {
  const config = getRedisConfig();
  if (config) {
    await redisCommand(config, ["DEL", ENTRIES_HASH_KEY]);
    await redisCommand(config, ["DEL", ENTRIES_KEY]);
    return { cleared: true };
  }

  if (process.env.VERCEL === "1") {
    throw new Error(
      "Giveaway entries need shared storage. Add Upstash Redis in Vercel."
    );
  }

  await writeFileStore({ entries: [] });
  return { cleared: true };
}

export async function pickRandomGiveawayEntry() {
  const store = await readStore();
  const entries = sortEntries(store.entries);
  if (!entries.length) {
    throw new Error("No eligible entrants to reveal.");
  }

  // Dynamic import avoids a circular dependency with users.js.
  const { getAltSoftBlockIndex, getStakeLinkedKickUserIds, getUserByKickId } =
    await import("./users.js");
  const softBlockIndex = await getAltSoftBlockIndex();
  const stakeLinkedIds = await getStakeLinkedKickUserIds();

  const { getGiveawayState } = await import("./giveaway-state.js");
  const giveawayState = await getGiveawayState();
  const blockedIds = new Set(giveawayState.blockedKickUserIds || []);

  const eligible = [];
  for (const entry of entries) {
    const kickUserId = String(entry.kickUserId || "").trim();
    if (!kickUserId) continue;
    if (softBlockIndex.get(kickUserId)?.softBlocked) continue;
    if (!stakeLinkedIds.has(kickUserId)) continue;
    if (blockedIds.has(kickUserId)) continue;
    eligible.push(entry);
  }

  // Also drop permanently banned accounts (manual or alt) even if they somehow entered.
  const stillEligible = [];
  for (const entry of eligible) {
    const user = await getUserByKickId(entry.kickUserId);
    if (user?.banned) continue;
    stillEligible.push(entry);
  }

  if (!stillEligible.length) {
    throw new Error(
      "No eligible entrants to reveal. Winners need a linked Thrill account, and blocked/alt accounts are excluded."
    );
  }

  return stillEligible[crypto.randomInt(0, stillEligible.length)];
}
