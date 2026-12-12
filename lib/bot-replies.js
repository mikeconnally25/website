import fs from "fs/promises";
import path from "path";
import crypto from "crypto";

const DATA_DIR = path.resolve("data");
const REPLIES_FILE = path.join(DATA_DIR, "bot-replies.json");
const REPLIES_KEY = "bh:bot-replies";
const MAX_CUSTOM_COMMANDS = 100;

/** Official Thrill signup / referral link used in chat and site CTAs. */
export const THRILL_SIGNUP_URL =
  "https://thrill.com/?r=7FCD9EFF-1764190841";

const LEGACY_THRILL_SIGNUP_URLS = [
  "https://thrill.com/?invite=CaptainBonk",
  "https://liqd.com/?invite=CaptainBonk",
  "https://www.thrill.com/?invite=CaptainBonk",
  "https://www.liqd.com/?invite=CaptainBonk",
];

function rewriteLiqdBrand(text) {
  return String(text || "")
    .replace(/liqd\.com/gi, "thrill.com")
    .replace(/\bliqd\b/gi, "Thrill");
}

function rewriteThrillSignupUrls(text) {
  let next = rewriteLiqdBrand(text);
  for (const oldUrl of LEGACY_THRILL_SIGNUP_URLS) {
    next = next.split(oldUrl).join(THRILL_SIGNUP_URL);
  }
  return next;
}

export const BOT_REPLY_FIELDS = [
  {
    key: "slotUsage",
    label: "Slot command — usage help",
    group: "Bonus Hunt",
    description: "Sent when someone types the slot command without a name.",
  },
  {
    key: "slotClosed",
    label: "Slot command — requests closed",
    group: "Bonus Hunt",
    description: "Sent when slot requests are closed.",
  },
  {
    key: "slotSuccess",
    label: "Slot command — success",
    group: "Bonus Hunt",
    description: "Vars: {slot} {group}",
  },
  {
    key: "slotSuccessPending",
    label: "Slot command — success (catalog pending)",
    group: "Bonus Hunt",
    description: "Vars: {slot}",
  },
  {
    key: "slotEnterName",
    label: "Slot command — empty name",
    group: "Bonus Hunt",
    description: "When the slot name is blank.",
  },
  {
    key: "slotUnknown",
    label: "Slot command — unknown slot",
    group: "Bonus Hunt",
    description: "Slot not in the synced Thrill catalog.",
  },
  {
    key: "slotMultiple",
    label: "Slot command — multiple matches",
    group: "Bonus Hunt",
    description: "Vars: {names}",
  },
  {
    key: "slotCatalogMissing",
    label: "Slot command — catalog not loaded",
    group: "Bonus Hunt",
    description: "When the allowed slot list is empty.",
  },
  {
    key: "slotAffOnly",
    label: "Slot command — AFF only",
    group: "Bonus Hunt",
  },
  {
    key: "slotSubOnly",
    label: "Slot command — SUB only",
    group: "Bonus Hunt",
  },
  {
    key: "slotAffSubOnly",
    label: "Slot command — AFF/SUB only",
    group: "Bonus Hunt",
  },
  {
    key: "requestsOpenAnnouncement",
    label: "Requests opened announcement",
    group: "Bonus Hunt",
    description: "Vars: {hunt} {modeNote}",
  },
  {
    key: "giveawayEntered",
    label: "Giveaway — entered",
    group: "Giveaways",
  },
  {
    key: "giveawayAlreadyEntered",
    label: "Giveaway — already entered",
    group: "Giveaways",
  },
  {
    key: "giveawayAffOnly",
    label: "Giveaway — AFF only",
    group: "Giveaways",
  },
  {
    key: "giveawaySubOnly",
    label: "Giveaway — SUB only",
    group: "Giveaways",
  },
  {
    key: "giveawayAffSubOnly",
    label: "Giveaway — AFF/SUB only",
    group: "Giveaways",
  },
  {
    key: "affDropWinner",
    label: "AFF drop — winner announce",
    group: "Giveaways",
    description:
      "Posted when the AFF drop bot picks a random AFF chatter. Vars: {username} {amount} {stakeUsername}",
  },
  {
    key: "pointsAdminOnly",
    label: "FunCoins — admin only",
    group: "FunCoins",
  },
  {
    key: "pointsUsage",
    label: "FunCoins award — usage",
    group: "FunCoins",
  },
  {
    key: "pointsUserNotFound",
    label: "FunCoins award — user not found",
    group: "FunCoins",
    description: "Vars: {username}",
  },
  {
    key: "pointsAwarded",
    label: "FunCoins award — success",
    group: "FunCoins",
    description: "Vars: {verb} {amount} {username} {balance}",
  },
  {
    key: "pointsAllUsage",
    label: "FunCoins all — usage",
    group: "FunCoins",
  },
  {
    key: "pointsAllAwarded",
    label: "FunCoins all — success",
    group: "FunCoins",
    description: "Vars: {amount} {count} {minutes}",
  },
  {
    key: "chatPromo",
    label: "Thrill signup promo (every 10 min while live)",
    group: "Promo",
    description:
      "Posted automatically to Kick chat about every 10 minutes, only while the stream is live.",
  },
  {
    key: "thrillSignup",
    label: "!thrill reply",
    group: "Promo",
    description: "Signup link for !thrill in Kick chat. Vars: {username} {url}",
  },
  {
    key: "commandsList",
    label: "!commands reply",
    group: "Channel",
    description: "Vars: {username} {url}",
  },
  {
    key: "shopReply",
    label: "!shop reply",
    group: "Channel",
    description: "Vars: {username} {url}",
  },
  {
    key: "topReply",
    label: "!top reply",
    group: "Channel",
    description: "Vars: {username} {url}",
  },
  {
    key: "shoutoutReply",
    label: "!so / !promo reply",
    group: "Channel",
    description: "Vars: {name} {url}",
  },
  {
    key: "shoutoutUsage",
    label: "!so usage",
    group: "Channel",
  },
  {
    key: "shoutoutAdminOnly",
    label: "!so admin only",
    group: "Channel",
  },
  {
    key: "uptimeLive",
    label: "!uptime — live",
    group: "Channel",
    description: "Vars: {time}",
  },
  {
    key: "uptimeOffline",
    label: "!uptime — offline",
    group: "Channel",
  },
  {
    key: "pointsBalance",
    label: "!points — FunCoins balance",
    group: "FunCoins",
    description: "Vars: {username} {points}",
  },
  {
    key: "guessHelp",
    label: "!guess — how to play",
    group: "Guess the Balance",
    description: "Vars: {closed}",
  },
  {
    key: "guessSuccess",
    label: "!guess — submitted",
    group: "Guess the Balance",
    description: "Vars: {username} {amount}",
  },
  {
    key: "averageXHelp",
    label: "!avgx — how to bet",
    group: "Average X",
    description: "Vars: {teams} {closed}",
  },
  {
    key: "averageXOpen",
    label: "Average X — bets opened",
    group: "Average X",
    description: "Sent in chat when average bets open. Vars: {slot} {teams} {seconds}",
  },
  {
    key: "headToHeadHelp",
    label: "!h2h — head to head",
    group: "Average X",
    description: "Vars: {left} {right} {closed}",
  },
  {
    key: "headToHeadOpen",
    label: "Head to head — bets opened",
    group: "Average X",
    description: "Sent in chat when head to head bets open. Vars: {left} {right}",
  },
  {
    key: "hundredSpinsHelp",
    label: "!bonuses — bonuses in 100 spins",
    group: "Average X",
    description: "Vars: {slot} {teams} {closed}",
  },
  {
    key: "hundredSpinsOpen",
    label: "100 spins — bets opened",
    group: "Average X",
    description: "Sent in chat when 100 spin bets open. Vars: {slot} {teams} {seconds}",
  },
  {
    key: "followageYes",
    label: "!followage — following",
    group: "Channel",
    description: "Vars: {username} {time}",
  },
  {
    key: "followageNo",
    label: "!followage — unknown / not following",
    group: "Channel",
    description: "Vars: {username}",
  },
  {
    key: "watchtimeReply",
    label: "!watchtime reply",
    group: "Channel",
    description: "Vars: {username} {time}",
  },
  {
    key: "levelReply",
    label: "!level — has level",
    group: "Channel",
    description: "Vars: {username} {level}",
  },
  {
    key: "levelNone",
    label: "!level — no level yet",
    group: "Channel",
    description: "Vars: {username}",
  },
  {
    key: "xpReply",
    label: "!xp — progress",
    group: "Channel",
    description: "Vars: {username} {xp} {nextlvl}",
  },
  {
    key: "xpNone",
    label: "!xp — no XP yet",
    group: "Channel",
    description: "Vars: {username}",
  },
  {
    key: "addcomUsage",
    label: "!addcom usage",
    group: "Channel",
  },
  {
    key: "addcomSuccess",
    label: "!addcom success",
    group: "Channel",
    description: "Vars: {trigger}",
  },
  {
    key: "addcomExists",
    label: "!addcom already exists",
    group: "Channel",
    description: "Vars: {trigger}",
  },
  {
    key: "delcomUsage",
    label: "!delcom usage",
    group: "Channel",
  },
  {
    key: "delcomSuccess",
    label: "!delcom success",
    group: "Channel",
    description: "Vars: {trigger}",
  },
  {
    key: "delcomMissing",
    label: "!delcom not found",
    group: "Channel",
    description: "Vars: {trigger}",
  },
  {
    key: "editcomUsage",
    label: "!editcom usage",
    group: "Channel",
  },
  {
    key: "editcomSuccess",
    label: "!editcom success",
    group: "Channel",
    description: "Vars: {trigger}",
  },
  {
    key: "editcomMissing",
    label: "!editcom not found",
    group: "Channel",
    description: "Vars: {trigger}",
  },
  {
    key: "commandAdminOnly",
    label: "Mod command — admin only",
    group: "Channel",
  },
];

export const DEFAULT_BOT_REPLIES = {
  slotUsage:
    "Use: !r <slot name> — up to 3 games from the Thrill catalog.",
  slotClosed: "Slot requests are closed right now.",
  slotSuccess: "Requested {slot} ({group}).",
  slotSuccessPending:
    "Requested {slot} (queued — streamer is syncing the slot list).",
  slotEnterName: "Enter a slot name.",
  slotUnknown:
    "Choose a playable game from the Thrill catalog.",
  slotMultiple: "Multiple slots match that name ({names}). Be more specific.",
  slotCatalogMissing:
    "Slot list is not loaded yet. Ask the streamer to sync slots from Thrill.",
  slotAffOnly:
    "Slot requests are AFF only — sign in, link Thrill, and play on code CaptainBonk first.",
  slotSubOnly:
    "Slot requests are SUB only — you need an active Kick subscription.",
  slotAffSubOnly:
    "Slot requests are AFF/SUB only — link Thrill with code CaptainBonk or be an active Kick subscriber.",
  requestsOpenAnnouncement:
    "Requests are now open for hunt {hunt}, type !r to request a slot!{modeNote}",
  giveawayEntered: "You're entered in the giveaway!",
  giveawayAlreadyEntered: "You're already entered in the giveaway.",
  giveawayAffOnly:
    "AFF only — sign in on the site and link Thrill with code CaptainBonk first.",
  giveawaySubOnly:
    "SUB only — you need an active Kick subscription to enter.",
  giveawayAffSubOnly:
    "This giveaway is restricted. Verify Thrill with CaptainBonk or be an active Kick sub.",
  affDropWinner:
    "AFF DROP 💰 @{username} just won {amount}! Linked CaptainBonk affiliates only.",
  pointsAdminOnly: "Only admins and mods can award FunCoins.",
  pointsUsage: "Use: !points @username 100  (or !points 100 @username)",
  pointsUserNotFound:
    "Could not find @{username} — they need to chat first (or sign in on the site).",
  pointsAwarded:
    "{verb} {amount} FunCoins to @{username}. Balance: {balance}.",
  pointsAllUsage:
    "Use: !pointsall 100  (optional: !pointsall 100 15 for last 15 minutes)",
  pointsAllAwarded:
    "Awarded {amount} FunCoins to {count} chatters active in the last {minutes}m.",
  chatPromo: `Sign up on Thrill today! ${THRILL_SIGNUP_URL} Need a KYC'd Thrill account? Make a ticket in !discord for more information.`,
  thrillSignup: `Sign up on Thrill today! ${THRILL_SIGNUP_URL} Need a KYC'd Thrill account? Make a ticket in !discord for more information.`,
  commandsList: "Command list: https://CaptainBonk.com/commands/",
  shopReply:
    "Hey @{username}, check out the channel shop: https://CaptainBonk.com/store/",
  topReply: "Top supporters list: https://CaptainBonk.com/leaderboard/",
  shoutoutReply: "Go follow {name} -> https://kick.com/{name}",
  shoutoutUsage: "Use: !so username",
  shoutoutAdminOnly: "Only admins can use shoutouts.",
  uptimeLive: "This stream started {time} ago.",
  uptimeOffline: "Stream is offline.",
  pointsBalance: "@{username} has {points} FunCoins.",
  guessHelp:
    "Guess the balance: type !guess 1500 (your ending balance guess).{closed}",
  guessSuccess: "@{username} locked in ${amount}.",
  averageXHelp:
    "Avg X: !avgx 100 team 1. {teams}. Winning team splits the pool.{closed}",
  averageXOpen:
    "Average X bets are open on {slot} for {seconds} seconds! Bet FunCoins with !avgx 100 team 1. {teams}. Winning team splits the pool.",
  headToHeadHelp:
    "Head to head: !h2h 100 1 on {left}, !h2h 100 2 on {right}. Higher average wins the pool.{closed}",
  headToHeadOpen:
    "Head to head bets are open! {left} vs {right}. Type !h2h 100 1 or !h2h 100 2. Higher average wins the pool.",
  hundredSpinsHelp:
    "Bonuses on {slot}: !bonuses 100 0. Boxes: 0, 1, 2, 3, 4, 5, 6, 7, 8+.{closed}",
  hundredSpinsOpen:
    "Bonus bets are open on {slot} for {seconds} seconds! Bet FunCoins with !bonuses 100 0. Boxes: 0, 1, 2, 3, 4, 5, 6, 7, 8+. Winning count splits the pot.",
  followageYes:
    "@{username} has been following this channel for {time}!",
  followageNo: "@{username} hasn't followed this channel yet.",
  watchtimeReply: "@{username} has watched this channel for {time}.",
  levelReply: "@{username} is level {level}.",
  levelNone: "@{username} doesn't have a level yet.",
  xpReply:
    "@{username} has {xp} / {nextlvl} XP until the next level.",
  xpNone: "@{username} doesn't have a level yet.",
  addcomUsage: "Use: !addcom !trigger reply text",
  addcomSuccess: "Added command {trigger}.",
  addcomExists: "Command {trigger} already exists.",
  delcomUsage: "Use: !delcom !trigger",
  delcomSuccess: "Deleted command {trigger}.",
  delcomMissing: "Command {trigger} not found.",
  editcomUsage: "Use: !editcom !trigger new reply text",
  editcomSuccess: "Updated command {trigger}.",
  editcomMissing: "Command {trigger} not found.",
  commandAdminOnly: "Only admins can manage commands.",
};

export const DEFAULT_BOT_TRIGGERS = {
  slot: ["!r", "!s", "!slot"],
  points: ["!points"],
  pointsAll: ["!pointsall"],
  guess: ["!guess"],
  averageX: ["!avgx"],
  headToHead: ["!h2h"],
  hundredSpins: ["!bonuses", "!spins"],
  thrill: ["!thrill"],
  commandsList: ["!commands"],
  shop: ["!shop"],
  top: ["!top"],
  shoutout: ["!promo", "!so"],
  uptime: ["!uptime"],
  followage: ["!followage"],
  watchtime: ["!watchtime"],
  level: ["!level"],
  xp: ["!xp"],
  addcom: ["!addcom"],
  delcom: ["!delcom"],
  editcom: ["!editcom"],
};

export const BOT_TRIGGER_FIELDS = [
  {
    key: "slot",
    label: "Slot request command",
    description: "Comma-separated triggers, e.g. !s, !slot",
  },
  {
    key: "points",
    label: "FunCoins command (balance + admin award)",
    description: "Comma-separated triggers, e.g. !points",
  },
  {
    key: "pointsAll",
    label: "FunCoins all command",
    description: "Comma-separated triggers, e.g. !pointsall",
  },
  {
    key: "guess",
    label: "Guess the balance",
    description: "e.g. !guess",
  },
  {
    key: "averageX",
    label: "Average X bet help",
    description: "e.g. !avgx",
  },
  {
    key: "headToHead",
    label: "Head to head bet",
    description: "e.g. !h2h",
  },
  {
    key: "hundredSpins",
    label: "100 spins bet",
    description: "e.g. !bonuses",
  },
  {
    key: "thrill",
    label: "Thrill signup",
    description: "e.g. !thrill",
  },
  {
    key: "commandsList",
    label: "Commands list",
    description: "e.g. !commands",
  },
  {
    key: "shop",
    label: "Shop",
    description: "e.g. !shop",
  },
  {
    key: "top",
    label: "Top / leaderboard",
    description: "e.g. !top",
  },
  {
    key: "shoutout",
    label: "Shoutout",
    description: "e.g. !so, !promo",
  },
  {
    key: "uptime",
    label: "Uptime",
    description: "e.g. !uptime",
  },
  {
    key: "followage",
    label: "Followage",
    description: "e.g. !followage",
  },
  {
    key: "watchtime",
    label: "Watchtime",
    description: "e.g. !watchtime",
  },
  {
    key: "level",
    label: "Level",
    description: "e.g. !level",
  },
  {
    key: "xp",
    label: "XP",
    description: "e.g. !xp",
  },
  {
    key: "addcom",
    label: "Add custom command",
    description: "Admin only. e.g. !addcom",
  },
  {
    key: "delcom",
    label: "Delete custom command",
    description: "Admin only. e.g. !delcom",
  },
  {
    key: "editcom",
    label: "Edit custom command",
    description: "Admin only. e.g. !editcom",
  },
];

function getRedisConfig() {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

  if (!url || !token) {
    return null;
  }

  return { url: url.replace(/\/$/, ""), token };
}

export function normalizeCommandTrigger(trigger) {
  let value = String(trigger || "")
    .trim()
    .replace(/\s+/g, "");
  if (!value) {
    return "";
  }

  value = value.replace(/^!+/, "");
  if (!value) {
    return "";
  }

  return `!${value}`.toLowerCase().slice(0, 32);
}

function parseTriggerList(raw, fallback) {
  // null/undefined → defaults. Explicit [] or "" → disabled (no triggers).
  if (raw === undefined || raw === null) {
    return [...fallback];
  }

  let list = [];
  if (typeof raw === "string") {
    list = raw.split(/[,\n]+/);
  } else if (Array.isArray(raw)) {
    list = raw;
  } else {
    return [...fallback];
  }

  const normalized = [];
  const seen = new Set();
  for (const entry of list) {
    const trigger = normalizeCommandTrigger(entry);
    if (!trigger || seen.has(trigger)) continue;
    seen.add(trigger);
    normalized.push(trigger);
  }

  return normalized;
}

function normalizeTriggers(raw) {
  const next = {};
  for (const key of Object.keys(DEFAULT_BOT_TRIGGERS)) {
    next[key] = parseTriggerList(raw?.[key], DEFAULT_BOT_TRIGGERS[key]);
  }
  return next;
}

function normalizeCustomCommands(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }

  const seen = new Set();
  const commands = [];

  for (const entry of raw.slice(0, MAX_CUSTOM_COMMANDS)) {
    if (!entry || typeof entry !== "object") continue;
    let trigger = normalizeCommandTrigger(entry.trigger);
    // Rename legacy !liqd custom commands to !thrill.
    if (trigger === "!liqd") {
      trigger = "!thrill";
    }
    const reply = rewriteThrillSignupUrls(String(entry.reply || "").trim()).slice(
      0,
      400
    );
    if (!trigger || !reply || seen.has(trigger)) continue;
    seen.add(trigger);

    commands.push({
      id: String(entry.id || crypto.randomUUID()),
      trigger,
      reply,
      enabled: entry.enabled !== false,
    });
  }

  return commands;
}

const LEGACY_BOT_REPLIES = {
  averageXHelp: [
    "Average X: !bet 100 team 1. {teams}. Winning team splits the pool.{closed}",
    "Avg X: !avgx 100 team 1. {teams}. Bonuses: !avgx 100 bonuses 0. Winning side splits the pot.{closed}",
  ],
  averageXOpen:
    "Average X bets are open on {slot}! Bet FunCoins with !avgx 100 team 1. {teams}. Winning team splits the pool.",
  hundredSpinsHelp:
    "100 spins on {slot}: !spins 100 team 1. {teams}. Winning team splits the pot.{closed}",
  hundredSpinsOpen: [
    "100 spin bets are open on {slot}! !spins 100 team 1. {teams}. Winning team splits the pot.",
    "100 spin bets are open on {slot}! Type !bonuses 100 0. Boxes: 0, 1, 2, 3, 4, 5, 6, 7, 8+. Winning count splits the pot.",
    "Bonus bets are open on {slot}! Bet FunCoins with !bonuses 100 0. Boxes: 0, 1, 2, 3, 4, 5, 6, 7, 8+. Winning count splits the pot.",
  ],
  pointsAdminOnly: "Only admins can award points.",
  pointsAwarded: "{verb} {amount} points to @{username}. Balance: {balance}.",
  pointsAllAwarded:
    "Awarded {amount} points to {count} chatters active in the last {minutes}m.",
  pointsBalance: "@{username} has {points} points.",
  chatPromo: [
    "Sign up on Thrill today! https://thrill.com/?invite=CaptainBonk Need a KYC'd Thrill account? Make a ticket in !discord for more information.",
    "Sign up on LIQD today! https://liqd.com/?invite=CaptainBonk Need a KYC'd LIQD account? Make a ticket in !discord for more information.",
    "Sign up on Liqd today! https://liqd.com/?invite=CaptainBonk Need a KYC'd Liqd account? Make a ticket in !discord for more information.",
  ],
};

function normalizeReplies(raw) {
  const next = {};
  const source = raw && typeof raw === "object" ? raw : null;

  for (const field of BOT_REPLY_FIELDS) {
    if (source && Object.prototype.hasOwnProperty.call(source, field.key)) {
      const value = source[field.key];
      const trimmed = typeof value === "string" ? value.trim().slice(0, 400) : "";
      const legacy = LEGACY_BOT_REPLIES[field.key];
      const legacyList = Array.isArray(legacy) ? legacy : legacy ? [legacy] : [];
      const resolved = legacyList.includes(trimmed)
        ? DEFAULT_BOT_REPLIES[field.key] || ""
        : trimmed;
      next[field.key] = rewriteThrillSignupUrls(resolved).slice(0, 400);
    } else {
      next[field.key] = DEFAULT_BOT_REPLIES[field.key] || "";
    }
  }

  return next;
}

function defaultConfig() {
  return {
    replies: { ...DEFAULT_BOT_REPLIES },
    triggers: normalizeTriggers(null),
    customCommands: [],
  };
}

function normalizeConfig(raw) {
  if (!raw || typeof raw !== "object") {
    return defaultConfig();
  }

  const legacyFlat = BOT_REPLY_FIELDS.some((field) =>
    Object.prototype.hasOwnProperty.call(raw, field.key)
  );
  const repliesSource =
    raw.replies && typeof raw.replies === "object"
      ? raw.replies
      : legacyFlat
        ? raw
        : {};

  return {
    replies: normalizeReplies(repliesSource),
    triggers: normalizeTriggers(raw.triggers),
    customCommands: normalizeCustomCommands(raw.customCommands),
  };
}

async function readRedisConfig() {
  const config = getRedisConfig();
  if (!config) return null;

  const response = await fetch(`${config.url}/get/${REPLIES_KEY}`, {
    headers: { Authorization: `Bearer ${config.token}` },
    cache: "no-store",
  });

  if (!response.ok) return null;

  const data = await response.json();
  if (data.result === null || data.result === undefined) {
    return null;
  }

  try {
    return normalizeConfig(JSON.parse(data.result));
  } catch {
    return null;
  }
}

async function writeRedisConfig(botConfig) {
  const config = getRedisConfig();
  if (!config) return false;

  const payload = encodeURIComponent(JSON.stringify(botConfig));
  const response = await fetch(`${config.url}/set/${REPLIES_KEY}/${payload}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${config.token}` },
    cache: "no-store",
  });

  if (!response.ok) return false;
  const data = await response.json().catch(() => ({}));
  return data.result === "OK";
}

async function readFileConfig() {
  const raw = await readFileConfigRaw();
  return raw ? normalizeConfig(raw) : null;
}

async function writeFileConfig(botConfig) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(REPLIES_FILE, JSON.stringify(botConfig, null, 2));
}

let memoryConfig = null;
let memoryLoadedAt = 0;
const MEMORY_TTL_MS = 5_000;

async function persistMigratedBotConfig(config) {
  memoryConfig = config;
  memoryLoadedAt = Date.now();
  const redisOk = await writeRedisConfig(config).catch(() => false);
  await writeFileConfig(config).catch(() => {});
  if (getRedisConfig() && !redisOk) {
    console.error("Could not persist Thrill signup bot-command migration.");
  }
}

function configNeedsThrillSignupPersist(raw, normalized) {
  if (!raw || typeof raw !== "object") return false;

  const rawCustoms = Array.isArray(raw.customCommands) ? raw.customCommands : [];
  if (
    rawCustoms.some(
      (entry) => normalizeCommandTrigger(entry?.trigger) === "!liqd"
    )
  ) {
    return true;
  }

  const blob = JSON.stringify(raw);
  if (LEGACY_THRILL_SIGNUP_URLS.some((url) => blob.includes(url))) {
    return true;
  }
  if (/liqd/i.test(blob)) {
    return true;
  }

  const rawReplies =
    raw.replies && typeof raw.replies === "object" ? raw.replies : raw;
  const legacyChatPromo = LEGACY_BOT_REPLIES.chatPromo || [];
  if (
    typeof rawReplies?.chatPromo === "string" &&
    legacyChatPromo.includes(rawReplies.chatPromo.trim())
  ) {
    return true;
  }

  // Ensure new thrillSignup reply / !thrill trigger land in stored config.
  if (!raw.triggers?.thrill && normalized?.triggers?.thrill) {
    return true;
  }
  if (
    rawReplies &&
    !Object.prototype.hasOwnProperty.call(rawReplies, "thrillSignup") &&
    normalized?.replies?.thrillSignup
  ) {
    return true;
  }

  return false;
}

export async function getBotConfig() {
  if (memoryConfig && Date.now() - memoryLoadedAt < MEMORY_TTL_MS) {
    return memoryConfig;
  }

  const redis = await readRedisConfig();
  if (redis) {
    // readRedisConfig already normalized; re-read raw for migration detect.
    const config = getRedisConfig();
    let raw = null;
    if (config) {
      try {
        const response = await fetch(`${config.url}/get/${REPLIES_KEY}`, {
          headers: { Authorization: `Bearer ${config.token}` },
          cache: "no-store",
        });
        if (response.ok) {
          const data = await response.json();
          if (typeof data.result === "string") {
            raw = JSON.parse(data.result);
          }
        }
      } catch {
        raw = null;
      }
    }

    if (raw && configNeedsThrillSignupPersist(raw, redis)) {
      await persistMigratedBotConfig(redis);
      return redis;
    }

    memoryConfig = redis;
    memoryLoadedAt = Date.now();
    return redis;
  }

  const fileRaw = await readFileConfigRaw();
  const file = fileRaw ? normalizeConfig(fileRaw) : null;
  if (file) {
    if (fileRaw && configNeedsThrillSignupPersist(fileRaw, file)) {
      await persistMigratedBotConfig(file);
      return file;
    }
    memoryConfig = file;
    memoryLoadedAt = Date.now();
    return file;
  }

  memoryConfig = defaultConfig();
  memoryLoadedAt = Date.now();
  return memoryConfig;
}

async function readFileConfigRaw() {
  try {
    const raw = await fs.readFile(REPLIES_FILE, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function getBotReplies() {
  const config = await getBotConfig();
  return config.replies;
}

export async function saveBotConfig( partial = {}) {
  const current = await getBotConfig();
  const next = normalizeConfig({
    replies: partial.replies ?? current.replies,
    triggers: partial.triggers ?? current.triggers,
    customCommands: partial.customCommands ?? current.customCommands,
  });

  memoryConfig = next;
  memoryLoadedAt = Date.now();

  const redisOk = await writeRedisConfig(next).catch(() => false);
  await writeFileConfig(next).catch(() => {});

  if (getRedisConfig() && !redisOk) {
    throw new Error("Could not save bot commands to Redis.");
  }

  return next;
}

/** @deprecated use saveBotConfig */
export async function saveBotReplies(partial) {
  return saveBotConfig({ replies: partial });
}

export function formatBotReply(template, vars = {}) {
  return String(template || "").replace(/\{(\w+)\}/g, (_, key) => {
    if (vars[key] === undefined || vars[key] === null) {
      return "";
    }
    return String(vars[key]);
  });
}

export async function botReply(key, vars = {}) {
  const replies = await getBotReplies();
  // Empty string is intentional (deleted/silenced reply); only fall back when missing.
  const template =
    Object.prototype.hasOwnProperty.call(replies, key)
      ? replies[key]
      : DEFAULT_BOT_REPLIES[key] || "";
  return formatBotReply(template, vars);
}

export function listBotReplyFields() {
  return BOT_REPLY_FIELDS.map((field) => ({
    ...field,
    defaultValue: DEFAULT_BOT_REPLIES[field.key] || "",
  }));
}

export function listBotTriggerFields() {
  return BOT_TRIGGER_FIELDS.map((field) => ({
    ...field,
    defaultValue: (DEFAULT_BOT_TRIGGERS[field.key] || []).join(", "),
  }));
}

export function matchCommandTrigger(text, triggers) {
  const cleaned = String(text || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) {
    return null;
  }

  const list = [...(triggers || [])]
    .map(normalizeCommandTrigger)
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);

  const lower = cleaned.toLowerCase();
  for (const trigger of list) {
    if (lower === trigger) {
      return { trigger, args: "" };
    }
    if (lower.startsWith(`${trigger} `)) {
      return {
        trigger,
        args: cleaned.slice(trigger.length).trim(),
      };
    }
  }

  return null;
}

export async function matchCustomCommand(content) {
  const config = await getBotConfig();
  const cleaned = String(content || "")
    .replace(/\[emote:\d+:[^\]]+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const matched = matchCommandTrigger(
    cleaned,
    config.customCommands.filter((entry) => entry.enabled).map((entry) => entry.trigger)
  );
  if (!matched) {
    return null;
  }

  const command = config.customCommands.find(
    (entry) => entry.enabled && entry.trigger === matched.trigger
  );
  if (!command) {
    return null;
  }

  return {
    ...command,
    args: matched.args,
  };
}

export async function addCustomCommand({ trigger, reply }) {
  const config = await getBotConfig();
  const normalizedTrigger = normalizeCommandTrigger(trigger);
  const normalizedReply = String(reply || "").trim().slice(0, 400);
  if (!normalizedTrigger || !normalizedReply) {
    throw new Error("Trigger and reply are required.");
  }
  if (config.customCommands.length >= MAX_CUSTOM_COMMANDS) {
    throw new Error(`Custom command limit reached (${MAX_CUSTOM_COMMANDS}).`);
  }
  if (
    config.customCommands.some((entry) => entry.trigger === normalizedTrigger)
  ) {
    const error = new Error("Command already exists.");
    error.code = "exists";
    error.trigger = normalizedTrigger;
    throw error;
  }

  const next = [
    ...config.customCommands,
    {
      id: crypto.randomUUID(),
      trigger: normalizedTrigger,
      reply: normalizedReply,
      enabled: true,
    },
  ];
  await saveBotConfig({ customCommands: next });
  return normalizedTrigger;
}

export async function deleteCustomCommand(trigger) {
  const config = await getBotConfig();
  const normalizedTrigger = normalizeCommandTrigger(trigger);
  const exists = config.customCommands.some(
    (entry) => entry.trigger === normalizedTrigger
  );
  if (!exists) {
    const error = new Error("Command not found.");
    error.code = "missing";
    error.trigger = normalizedTrigger;
    throw error;
  }

  const next = config.customCommands.filter(
    (entry) => entry.trigger !== normalizedTrigger
  );
  await saveBotConfig({ customCommands: next });
  return normalizedTrigger;
}

export async function editCustomCommand({ trigger, reply }) {
  const config = await getBotConfig();
  const normalizedTrigger = normalizeCommandTrigger(trigger);
  const normalizedReply = String(reply || "").trim().slice(0, 400);
  if (!normalizedTrigger || !normalizedReply) {
    throw new Error("Trigger and reply are required.");
  }

  const index = config.customCommands.findIndex(
    (entry) => entry.trigger === normalizedTrigger
  );
  if (index < 0) {
    const error = new Error("Command not found.");
    error.code = "missing";
    error.trigger = normalizedTrigger;
    throw error;
  }

  const next = config.customCommands.map((entry, i) =>
    i === index ? { ...entry, reply: normalizedReply, enabled: true } : entry
  );
  await saveBotConfig({ customCommands: next });
  return normalizedTrigger;
}
