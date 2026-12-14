import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";
import { randomUUID } from "crypto";
import { fetchLiqdPartnerWagersForRange } from "./leaderboard-handlers.js";
import { getUserByKickId } from "./users.js";

const DATA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "data");
const CHALLENGES_FILE = path.join(DATA_DIR, "challenges.json");
const CHALLENGES_KEY = "bj:challenges-v1";
const CHALLENGE_ZONE = "America/New_York";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (!url || !token) return null;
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

function emptyState() {
  return { challenges: [], claims: [] };
}

function normalizeState(raw) {
  const state = raw && typeof raw === "object" ? raw : {};
  return {
    challenges: Array.isArray(state.challenges) ? state.challenges : [],
    claims: Array.isArray(state.claims) ? state.claims : [],
  };
}

async function readState() {
  const config = getRedisConfig();
  if (config) {
    const result = await redisCommand(config, ["GET", CHALLENGES_KEY]);
    if (result == null) return emptyState();
    const parsed = typeof result === "string" ? JSON.parse(result) : result;
    return normalizeState(parsed);
  }

  if (process.env.VERCEL === "1") {
    return emptyState();
  }

  try {
    const raw = await fs.readFile(CHALLENGES_FILE, "utf8");
    return normalizeState(JSON.parse(raw));
  } catch (error) {
    if (error.code === "ENOENT") return emptyState();
    throw error;
  }
}

async function writeState(state) {
  const next = normalizeState(state);
  const config = getRedisConfig();
  if (config) {
    await redisCommand(config, ["SET", CHALLENGES_KEY, JSON.stringify(next)]);
    return next;
  }

  if (process.env.VERCEL === "1") {
    throw new Error("Challenges need shared storage. Add Upstash Redis in Vercel.");
  }

  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(CHALLENGES_FILE, JSON.stringify(next, null, 2));
  return next;
}

function zoneOffsetMs(utcMs, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const map = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second)
  );
  return asUtc - utcMs;
}

function zonedLocalToUtcMs(dateStr, hour, minute, second, ms) {
  const [year, month, day] = dateStr.split("-").map(Number);
  const wall = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  let utc = wall - zoneOffsetMs(wall, CHALLENGE_ZONE);
  utc = wall - zoneOffsetMs(utc, CHALLENGE_ZONE);
  return utc;
}

export function challengeBounds(startsOn, endsOn) {
  return {
    startMs: zonedLocalToUtcMs(startsOn, 0, 0, 0, 0),
    endMs: zonedLocalToUtcMs(endsOn, 23, 59, 59, 999),
  };
}

function cleanText(value, max) {
  return String(value || "").trim().slice(0, max);
}

function parseDate(value, label) {
  const date = String(value || "").trim();
  if (!DATE_RE.test(date)) {
    throw new Error(`${label} must be a date.`);
  }
  const [year, month, day] = date.split("-").map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`${label} is not a real date.`);
  }
  return date;
}

function daySpan(startsOn, endsOn) {
  const start = Date.parse(`${startsOn}T00:00:00Z`);
  const end = Date.parse(`${endsOn}T00:00:00Z`);
  return Math.round((end - start) / 86400000) + 1;
}

export function normalizeChallengeInput(input = {}) {
  const title = cleanText(input.title, 80);
  if (title.length < 2) {
    throw new Error("Give the challenge a title.");
  }

  const startsOn = parseDate(input.startsOn, "Start date");
  const endsOn = parseDate(input.endsOn, "End date");
  if (endsOn < startsOn) {
    throw new Error("End date must be on or after the start date.");
  }
  if (daySpan(startsOn, endsOn) > 366) {
    throw new Error("A challenge can cover at most 366 days.");
  }

  const targetWagered = Number(input.targetWagered);
  if (!Number.isFinite(targetWagered) || targetWagered <= 0) {
    throw new Error("Set a wager target above $0.");
  }
  if (targetWagered > 10000000) {
    throw new Error("Wager target is too large.");
  }

  const claimLimit = Number(input.claimLimit);
  if (!Number.isInteger(claimLimit) || claimLimit < 1) {
    throw new Error("Set how many people can claim this challenge.");
  }
  if (claimLimit > 10000) {
    throw new Error("Claim quantity is too large.");
  }

  return {
    title,
    description: cleanText(input.description, 400),
    reward: cleanText(input.reward, 80),
    startsOn,
    endsOn,
    targetWagered: Math.round(targetWagered * 100) / 100,
    claimLimit,
  };
}

function claimLimitOf(challenge) {
  const limit = Number(challenge?.claimLimit);
  return Number.isInteger(limit) && limit > 0 ? limit : null;
}

function publicChallenge(challenge) {
  const bounds = challengeBounds(challenge.startsOn, challenge.endsOn);
  const now = Date.now();
  let status = "active";
  if (challenge.closed) status = "closed";
  else if (now < bounds.startMs) status = "upcoming";
  else if (now > bounds.endMs) status = "ended";

  return {
    id: challenge.id,
    title: challenge.title,
    description: challenge.description || "",
    reward: challenge.reward || "",
    startsOn: challenge.startsOn,
    endsOn: challenge.endsOn,
    targetWagered: Number(challenge.targetWagered) || 0,
    claimLimit: claimLimitOf(challenge),
    closed: Boolean(challenge.closed),
    status,
    createdAt: challenge.createdAt,
  };
}

function wagerForUsername(entries, username) {
  const target = String(username || "").trim().toLowerCase();
  if (!target) return 0;
  const match = (entries || []).find(
    (entry) => String(entry.username || "").trim().toLowerCase() === target
  );
  return Number(match?.wagered) || 0;
}

async function loadRangeMap(challenges) {
  const ranges = new Map();
  for (const challenge of challenges) {
    const key = `${challenge.startsOn}:${challenge.endsOn}`;
    if (!ranges.has(key)) {
      ranges.set(key, challenge);
    }
  }

  const loaded = new Map();
  const jobs = [...ranges.entries()].map(async ([key, challenge]) => {
    const bounds = challengeBounds(challenge.startsOn, challenge.endsOn);
    try {
      const roster = await fetchLiqdPartnerWagersForRange({
        startsOn: challenge.startsOn,
        endsOn: challenge.endsOn,
        startMs: bounds.startMs,
        endMs: bounds.endMs,
      });
      loaded.set(key, { entries: roster.entries, error: null });
    } catch (error) {
      loaded.set(key, {
        entries: [],
        error: error.keyMissing
          ? "LIQD wager tracking is not configured."
          : error.message || "Could not load LIQD wagers.",
      });
    }
  });
  await Promise.all(jobs);
  return loaded;
}

export async function listChallengesForViewer(session) {
  const state = await readState();
  const challenges = state.challenges
    .slice()
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));

  const user = session?.kickUserId
    ? await getUserByKickId(session.kickUserId)
    : null;
  const liqdUsername = String(user?.stakeUsername || "").trim();
  const signedIn = Boolean(session?.kickUserId);
  const isAdmin = Boolean(session?.isAdmin);

  let rangeMap = new Map();
  let progressError = null;
  if (signedIn && liqdUsername && challenges.length) {
    const started = challenges.filter((challenge) => {
      const bounds = challengeBounds(challenge.startsOn, challenge.endsOn);
      return Date.now() >= bounds.startMs;
    });
    rangeMap = await loadRangeMap(started);
  } else if (signedIn && !liqdUsername) {
    progressError = "Link your LIQD username to track challenge wagers.";
  }

  const claimsByChallenge = new Map();
  for (const claim of state.claims) {
    const list = claimsByChallenge.get(claim.challengeId) || [];
    list.push(claim);
    claimsByChallenge.set(claim.challengeId, list);
  }

  const items = challenges.map((challenge) => {
    const view = publicChallenge(challenge);
    const claim = (claimsByChallenge.get(challenge.id) || []).find(
      (entry) => String(entry.kickUserId) === String(session?.kickUserId || "")
    );
    const range = rangeMap.get(`${challenge.startsOn}:${challenge.endsOn}`);
    const wagered =
      signedIn && liqdUsername && view.status === "upcoming"
        ? 0
        : signedIn && liqdUsername && range && !range.error
          ? wagerForUsername(range.entries, liqdUsername)
          : null;
    const met = wagered != null && wagered >= view.targetWagered;
    const started = view.status !== "upcoming";
    const claimedCount = (claimsByChallenge.get(challenge.id) || []).length;
    const spotsFull =
      view.claimLimit != null && claimedCount >= view.claimLimit;

    return {
      ...view,
      wagered,
      claimedCount,
      spotsLeft:
        view.claimLimit == null
          ? null
          : Math.max(0, view.claimLimit - claimedCount),
      spotsFull,
      progressError: range?.error || null,
      claimed: Boolean(claim),
      claimedAt: claim?.claimedAt || null,
      requirementMet: met,
      canClaim: Boolean(
        signedIn &&
          liqdUsername &&
          started &&
          met &&
          !claim &&
          !spotsFull &&
          !range?.error
      ),
    };
  });

  return {
    challenges: items,
    signedIn,
    isAdmin,
    liqdUsername: liqdUsername || null,
    progressError,
    claims: isAdmin
      ? await Promise.all(
          state.claims
            .slice()
            .sort((a, b) => String(b.claimedAt || "").localeCompare(String(a.claimedAt || "")))
            .map(async (claim) => {
              let kickUsername = String(claim.kickUsername || "").trim();
              if (!kickUsername && claim.kickUserId) {
                const claimedUser = await getUserByKickId(claim.kickUserId);
                kickUsername = String(claimedUser?.username || "").trim();
              }
              return {
                id: claim.id,
                challengeId: claim.challengeId,
                challengeTitle:
                  challenges.find((challenge) => challenge.id === claim.challengeId)?.title ||
                  "Challenge",
                kickUsername: kickUsername || null,
                liqdUsername: claim.liqdUsername,
                wagered: Number(claim.wagered) || 0,
                claimedAt: claim.claimedAt || null,
              };
            })
        )
      : [],
  };
}

export async function createChallenge(input, session) {
  const fields = normalizeChallengeInput(input);
  const state = await readState();
  if (state.challenges.length >= 40) {
    throw new Error("Close or remove older challenges before adding another.");
  }

  const challenge = {
    id: randomUUID(),
    ...fields,
    closed: false,
    createdAt: new Date().toISOString(),
    createdBy: String(session?.username || "").trim() || null,
  };
  state.challenges.push(challenge);
  await writeState(state);
  return publicChallenge(challenge);
}

export async function setChallengeClosed(id, closed) {
  const challengeId = String(id || "").trim();
  const state = await readState();
  const challenge = state.challenges.find((entry) => entry.id === challengeId);
  if (!challenge) {
    throw new Error("Challenge not found.");
  }
  challenge.closed = Boolean(closed);
  await writeState(state);
  return publicChallenge(challenge);
}

export async function claimChallenge(challengeId, session) {
  if (!session?.kickUserId) {
    throw new Error("Sign in with Kick first.");
  }

  const user = await getUserByKickId(session.kickUserId);
  const liqdUsername = String(user?.stakeUsername || "").trim();
  if (!liqdUsername) {
    throw new Error("Link your LIQD username before claiming.");
  }

  const state = await readState();
  const challenge = state.challenges.find(
    (entry) => entry.id === String(challengeId || "").trim()
  );
  if (!challenge) {
    throw new Error("Challenge not found.");
  }

  const existing = state.claims.find(
    (claim) =>
      claim.challengeId === challenge.id &&
      String(claim.kickUserId) === String(session.kickUserId)
  );
  if (existing) {
    throw new Error("You already claimed this challenge.");
  }

  const claimLimit = claimLimitOf(challenge);
  const claimedCount = state.claims.filter(
    (claim) => claim.challengeId === challenge.id
  ).length;
  if (claimLimit != null && claimedCount >= claimLimit) {
    throw new Error("Every claim spot for this challenge is taken.");
  }

  const bounds = challengeBounds(challenge.startsOn, challenge.endsOn);
  if (Date.now() < bounds.startMs) {
    throw new Error("This challenge has not started yet.");
  }

  const roster = await fetchLiqdPartnerWagersForRange({
    startsOn: challenge.startsOn,
    endsOn: challenge.endsOn,
    startMs: bounds.startMs,
    endMs: bounds.endMs,
  });
  const wagered = wagerForUsername(roster.entries, liqdUsername);
  if (wagered < Number(challenge.targetWagered)) {
    throw new Error("Your LIQD wager for these dates has not reached the target yet.");
  }

  const claim = {
    id: randomUUID(),
    challengeId: challenge.id,
    kickUserId: String(session.kickUserId),
    kickUsername: String(session.username || user?.username || "").trim(),
    liqdUsername,
    wagered,
    claimedAt: new Date().toISOString(),
  };
  state.claims.push(claim);
  await writeState(state);

  if (claimLimit != null) {
    const saved = await readState();
    const savedCount = saved.claims.filter(
      (entry) => entry.challengeId === challenge.id
    ).length;
    if (savedCount > claimLimit) {
      saved.claims = saved.claims.filter((entry) => entry.id !== claim.id);
      await writeState(saved);
      throw new Error("Every claim spot for this challenge is taken.");
    }
  }

  return {
    id: claim.id,
    challengeId: claim.challengeId,
    wagered: claim.wagered,
    claimedAt: claim.claimedAt,
  };
}
