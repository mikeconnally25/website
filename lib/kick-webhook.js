import crypto from "crypto";
import {
  addOneVOneEntry,
  assignDrawnViewerSlot,
  ONE_V_ONE_KEYWORD,
  parseOneVOneBetCommand,
  placeOneVOneBet,
} from "./one-v-one.js";
import {
  averageXTeamList,
  parseAverageXBetCommand,
  placeAverageXBet,
  publicAverageX,
  rangeForTeam,
} from "./average-x.js";
import {
  submitSlotRequest,
  senderHasSubscriberBadge,
} from "./slot-request-service.js";
import { areSlotRequestsOpen } from "./slot-request-state.js";
import { addGiveawayEntry } from "./giveaway-entries.js";
import { getGiveawayState } from "./giveaway-state.js";
import {
  appendWinnerChatMessage,
  messageMatchesWinner,
} from "./giveaway-winner-chat.js";
import {
  appendKickChatArchiveMessage,
  findRecentChatterByUsername,
  listRecentChatters,
} from "./kick-chat-archive.js";
import {
  ensureUserRecord,
  findUserByUsername,
  getUserByKickId,
  withLiveUserBadges,
  isParticipationBlocked,
} from "./users.js";
import { isKickAdmin } from "./admins.js";
import {
  awardPoints,
  awardPointsBulk,
  findPointsBalanceByUsername,
} from "./points.js";
import {
  ensureKickChatSubscription,
  sendKickChatMessage,
  getKickChannelSlug,
  isExpectedKickBroadcaster,
} from "./kick-chat.js";
import {
  upsertKickSubscriber,
  upsertKickSubscribersFromGift,
  resolveSubscriptionExpiresAt,
  chatSubscriberExpiresAt,
  isActiveKickSubscriber,
} from "./kick-subscribers.js";
import { appendKickWebhookLog } from "./kick-webhook-log.js";
import {
  botReply,
  getBotConfig,
  matchCommandTrigger,
  matchCustomCommand,
  formatBotReply,
} from "./bot-replies.js";
import { creditChatEngagement } from "./chat-engagement.js";
import {
  tryHandleBuiltinChatCommand,
  handlePointsBalanceLookup,
} from "./chat-builtin-commands.js";
import { recordChannelFollow } from "./kick-follows.js";
import { applyLivestreamStatusEvent } from "./stream-status.js";

const DEFAULT_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAq/+l1WnlRrGSolDMA+A8
6rAhMbQGmQ2SapVcGM3zq8ANXjnhDWocMqfWcTd95btDydITa10kDvHzw9WQOqp2
MZI7ZyrfzJuz5nhTPCiJwTwnEtWft7nV14BYRDHvlfqPUaZ+1KR4OCaO/wWIk/rQ
L/TjY0M70gse8rlBkbo2a8rKhu69RQTRsoaf4DVhDPEeSeI5jVrRDGAMGL3cGuyY
6CLKGdjVEM78g3JfYOvDU/RvfqD7L89TZ3iN94jrmWdGz34JNlEI5hqK8dd7C5EF
BEbZ5jgB8s8ReQV8H+MkuffjdAj3ajDDX3DOJMIut1lBrUVD1AaSrGCKHooWoL2e
twIDAQAB
-----END PUBLIC KEY-----`;

let cachedPublicKey = process.env.KICK_WEBHOOK_PUBLIC_KEY || DEFAULT_PUBLIC_KEY;
let cachedPublicKeyFetchedAt = 0;

async function trackSubscriberFromChatBadge(sender) {
  if (!senderHasSubscriberBadge(sender)) {
    return false;
  }

  const kickUserId = sender?.user_id;
  if (!kickUserId) {
    return false;
  }

  try {
    await upsertKickSubscriber({
      kickUserId,
      username: sender.username,
      expiresAt: chatSubscriberExpiresAt(35),
      source: "chat-badge",
    });
    return true;
  } catch (error) {
    console.error("Could not track Kick subscriber from chat:", error.message);
    return false;
  }
}

function getHeader(req, name) {
  const headers = req.headers || {};
  const direct = headers[name] ?? headers[name.toLowerCase()];
  if (direct) {
    return Array.isArray(direct) ? direct[0] : direct;
  }

  const normalized = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === normalized) {
      return Array.isArray(value) ? value[0] : value;
    }
  }

  return undefined;
}

function readStreamBody(req) {
  return new Promise((resolve, reject) => {
    if (!req || typeof req.on !== "function") {
      resolve("");
      return;
    }

    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    });
    req.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

async function readRawBody(req) {
  // Prefer an untouched raw body for Kick RSA verification.
  if (Buffer.isBuffer(req.body)) {
    return { rawBody: req.body.toString("utf8"), preParsed: false, parsedBody: null };
  }

  if (typeof req.body === "string" && req.body.length) {
    return { rawBody: req.body, preParsed: false, parsedBody: null };
  }

  if (typeof req.rawBody === "string" && req.rawBody.length) {
    return { rawBody: req.rawBody, preParsed: false, parsedBody: null };
  }

  if (Buffer.isBuffer(req.rawBody)) {
    return {
      rawBody: req.rawBody.toString("utf8"),
      preParsed: false,
      parsedBody: null,
    };
  }

  // Some Vercel Node runtimes force JSON parsing and leave the stream empty.
  // Reconstruct compact JSON immediately — do not wait on a consumed stream.
  // Signature verification still runs against these bytes before handling.
  if (req.body && typeof req.body === "object") {
    return {
      rawBody: JSON.stringify(req.body),
      preParsed: true,
      parsedBody: req.body,
    };
  }

  const chunks = [];
  try {
    for await (const chunk of req) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
    }
  } catch {
    // Stream may already be consumed on some serverless runtimes.
  }

  let streamed = Buffer.concat(chunks).toString("utf8");
  if (!streamed) {
    streamed = await Promise.race([
      readStreamBody(req),
      new Promise((resolve) => setTimeout(() => resolve(""), 50)),
    ]);
  }

  if (streamed) {
    return { rawBody: streamed, preParsed: false, parsedBody: null };
  }

  throw new Error("Missing webhook body.");
}

function headersFromRequest(reqOrHeaders) {
  if (!reqOrHeaders) return {};
  if (typeof reqOrHeaders.get === "function") {
    const out = {};
    for (const [key, value] of reqOrHeaders.entries()) {
      out[key] = value;
    }
    return out;
  }
  return reqOrHeaders.headers || reqOrHeaders;
}

function readHeaderMap(headers, name) {
  if (!headers) return undefined;
  if (typeof headers.get === "function") {
    return headers.get(name) || headers.get(name.toLowerCase()) || undefined;
  }
  return getHeader({ headers }, name);
}

async function processKickWebhookPayload({
  method,
  rawBody,
  parsedBody = null,
  preParsed = false,
  headers,
}) {
  const normalizedMethod = String(method || "POST").toUpperCase();
  if (normalizedMethod === "GET" || normalizedMethod === "HEAD") {
    return {
      statusCode: 200,
      contentType: "text/plain",
      body: "ok",
    };
  }

  if (normalizedMethod !== "POST") {
    return {
      statusCode: 405,
      contentType: "application/json",
      body: JSON.stringify({ error: "Method not allowed." }),
    };
  }

  if (!rawBody) {
    await appendKickWebhookLog({
      stage: "read-body",
      ok: false,
      error: "Missing webhook body.",
      preParsed,
    });
    return {
      statusCode: 400,
      contentType: "application/json",
      body: JSON.stringify({ error: "Invalid webhook body." }),
    };
  }

  const messageId = readHeaderMap(headers, "kick-event-message-id");
  const timestamp = readHeaderMap(headers, "kick-event-message-timestamp");
  const signature = readHeaderMap(headers, "kick-event-signature");
  const eventType = readHeaderMap(headers, "kick-event-type");
  const publicKey = await refreshKickPublicKey();

  const verified = verifyKickWebhookSignature({
    messageId,
    timestamp,
    rawBody,
    signatureHeader: signature,
    publicKey,
  });

  if (!verified) {
    await appendKickWebhookLog({
      stage: "verify",
      ok: false,
      eventType: eventType || null,
      preParsed,
      error: "Invalid webhook signature.",
    });
    return {
      statusCode: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "Invalid webhook signature." }),
    };
  }

  let rawEvent = parsedBody;
  if (!rawEvent || typeof rawEvent !== "object") {
    try {
      rawEvent = JSON.parse(rawBody);
    } catch {
      await appendKickWebhookLog({
        stage: "parse",
        ok: false,
        eventType,
        preParsed,
        error: "Invalid JSON body.",
      });
      return {
        statusCode: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      };
    }
  }

  let result = { handled: false, reason: "unknown" };
  try {
    result = await routeKickWebhookEvent(eventType, rawEvent);
  } catch (error) {
    console.error("Kick webhook handler failed:", error.message);
    await appendKickWebhookLog({
      stage: "command",
      ok: false,
      eventType,
      preParsed,
      error: error.message,
    });
    return {
      statusCode: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    };
  }

  await appendKickWebhookLog({
    stage: "command",
    ok: true,
    eventType,
    preParsed,
    ...result,
  });

  ensureKickChatSubscription().catch((error) => {
    console.error("Kick chat subscription refresh failed:", error.message);
  });

  return {
    statusCode: 200,
    contentType: "application/json",
    body: JSON.stringify({ ok: true }),
  };
}

async function refreshKickPublicKey() {
  if (process.env.KICK_WEBHOOK_PUBLIC_KEY) {
    return cachedPublicKey;
  }

  if (Date.now() - cachedPublicKeyFetchedAt < 60 * 60 * 1000) {
    return cachedPublicKey;
  }

  try {
    const response = await fetch("https://api.kick.com/public/v1/public-key", {
      cache: "no-store",
    });
    const data = await response.json().catch(() => ({}));
    const key = data?.data?.public_key || data?.public_key;
    if (response.ok && key) {
      cachedPublicKey = key;
      cachedPublicKeyFetchedAt = Date.now();
    }
  } catch {
    // Keep the default key.
  }

  return cachedPublicKey;
}

function verifyKickWebhookSignature({
  messageId,
  timestamp,
  rawBody,
  signatureHeader,
  publicKey,
}) {
  // Never skip verification in production / on Vercel.
  const allowSkip =
    process.env.KICK_WEBHOOK_SKIP_VERIFY === "1" &&
    process.env.NODE_ENV !== "production" &&
    !process.env.VERCEL;

  if (allowSkip) {
    return true;
  }

  if (!messageId || !timestamp || !signatureHeader || !rawBody) {
    return false;
  }

  const signedPayload = `${messageId}.${timestamp}.${rawBody}`;
  const signature = Buffer.from(signatureHeader, "base64");

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(signedPayload);
  verifier.end();

  return verifier.verify(publicKey, signature);
}

function cleanChatContent(content) {
  return String(content || "")
    .replace(/\[emote:\d+:[^\]]+\]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export const KICK_SLOT_COMMAND = "!s";

export async function parseSlotRequestCommand(content) {
  const text = cleanChatContent(content);
  const config = await getBotConfig();
  const matched = matchCommandTrigger(text, config.triggers.slot);
  if (!matched) {
    return null;
  }

  return {
    slotQuery: matched.args || "",
  };
}

export function parsePointsAwardArgs(argsText) {
  const tokens = String(argsText || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  let targetUsername = "";
  let amount = null;

  for (const token of tokens) {
    if (amount === null && /^-?\d+$/.test(token)) {
      amount = Number(token);
      continue;
    }
    if (!targetUsername) {
      targetUsername = token.replace(/^@+/, "");
    }
  }

  return {
    targetUsername,
    amount,
  };
}

export async function parsePointsAwardCommand(content) {
  const text = cleanChatContent(content);
  const config = await getBotConfig();

  if (matchCommandTrigger(text, config.triggers.pointsAll)) {
    return null;
  }

  const matched = matchCommandTrigger(text, config.triggers.points);
  if (!matched) {
    return null;
  }

  return parsePointsAwardArgs(matched.args);
}

function senderCanAwardPoints(sender) {
  if (
    isKickAdmin({
      username: sender?.username,
      name: sender?.username,
      user_id: sender?.user_id,
    })
  ) {
    return true;
  }

  const badges = sender?.identity?.badges;
  if (!Array.isArray(badges)) {
    return false;
  }

  return badges.some((badge) => {
    const type = String(badge?.type || "").toLowerCase();
    return type === "broadcaster" || type === "moderator";
  });
}

async function resolveKickUserForPointsAward(rawUsername) {
  const target = String(rawUsername || "")
    .trim()
    .replace(/^@+/, "");
  if (!target) {
    return null;
  }

  const signedIn = await findUserByUsername(target);
  if (signedIn?.kickUserId) {
    return {
      kickUserId: String(signedIn.kickUserId),
      username: signedIn.username || target,
      source: "site",
    };
  }

  const balance = await findPointsBalanceByUsername(target);
  if (balance?.kickUserId) {
    return {
      kickUserId: String(balance.kickUserId),
      username: balance.username || target,
      source: "points",
    };
  }

  const chatter = await findRecentChatterByUsername(target);
  if (chatter?.kickUserId) {
    return {
      kickUserId: String(chatter.kickUserId),
      username: chatter.username || target,
      source: "chat",
    };
  }

  return null;
}

export async function parsePointsAllCommand(content) {
  const text = cleanChatContent(content);
  const config = await getBotConfig();
  const matched = matchCommandTrigger(text, config.triggers.pointsAll);
  if (!matched) {
    return null;
  }

  const argsMatch = matched.args.match(/^(?:(-?\d+))?(?:\s+(\d+))?$/i);
  return {
    amount: argsMatch?.[1] !== undefined ? Number(argsMatch[1]) : null,
    withinMinutes: argsMatch?.[2] !== undefined ? Number(argsMatch[2]) : 15,
  };
}

async function handlePointsAwardCommand({ sender, targetUsername, amount }) {
  const adminName = sender?.username || "admin";
  const adminId = sender?.user_id;

  // No amount → viewer/self balance lookup (works for everyone).
  if (!Number.isFinite(amount)) {
    await handlePointsBalanceLookup({
      sender,
      targetUsername,
      replyToChat,
    });
    return;
  }

  if (!senderCanAwardPoints(sender)) {
    await replyToChat(adminName, await botReply("pointsAdminOnly"));
    return;
  }

  if (!targetUsername || amount === 0) {
    await replyToChat(adminName, await botReply("pointsUsage"));
    return;
  }

  try {
    const found = await resolveKickUserForPointsAward(targetUsername);
    if (!found?.kickUserId) {
      await replyToChat(
        adminName,
        await botReply("pointsUserNotFound", {
          username: targetUsername.replace(/^@+/, ""),
        })
      );
      return;
    }

    try {
      await ensureUserRecord({
        kickUserId: found.kickUserId,
        username: found.username,
      });
    } catch (error) {
      console.error("Could not ensure user record for points award:", error.message);
    }

    const balance = await awardPoints({
      kickUserId: found.kickUserId,
      username: found.username,
      amount,
      note: "Chat award",
      actorKickUserId: adminId,
      actorUsername: adminName,
    });

    const verb = amount > 0 ? "Awarded" : "Adjusted";
    const signedAmount = `${amount > 0 ? "+" : ""}${amount}`;
    await replyToChat(
      adminName,
      await botReply("pointsAwarded", {
        verb,
        amount: signedAmount,
        username: found.username,
        balance: balance.points,
      })
    );
  } catch (error) {
    await replyToChat(
      adminName,
      error.message || "Could not update FunCoins."
    );
  }
}

async function handlePointsAllCommand({ sender, amount, withinMinutes }) {
  const adminName = sender?.username || "admin";
  const adminId = sender?.user_id;

  if (!senderCanAwardPoints(sender)) {
    await replyToChat(adminName, await botReply("pointsAdminOnly"));
    return;
  }

  if (!Number.isFinite(amount) || amount === 0) {
    await replyToChat(adminName, await botReply("pointsAllUsage"));
    return;
  }

  try {
    const minutes = Math.max(1, Math.min(120, Number(withinMinutes) || 15));
    const chatters = await listRecentChatters({ withinMinutes: minutes });
    const result = await awardPointsBulk({
      users: chatters,
      amount,
      note: `Chat bulk award (${minutes}m)`,
      actorKickUserId: adminId,
      actorUsername: adminName,
    });

    const signedAmount = `${amount > 0 ? "+" : ""}${amount}`;
    await replyToChat(
      adminName,
      await botReply("pointsAllAwarded", {
        amount: signedAmount,
        count: result.awarded,
        minutes,
      })
    );
  } catch (error) {
    await replyToChat(
      adminName,
      error.message || "Could not award FunCoins to chat."
    );
  }
}

export function normalizeKickChatSender(sender) {
  if (!sender || typeof sender !== "object") {
    return null;
  }

  const userId = sender.user_id ?? sender.id ?? sender.userId;
  if (userId === undefined || userId === null || userId === "") {
    return null;
  }

  return {
    ...sender,
    user_id: userId,
    username: sender.username || sender.slug || sender.name || "viewer",
  };
}

export function normalizeKickChatBroadcaster(broadcaster) {
  if (!broadcaster || typeof broadcaster !== "object") {
    return null;
  }

  const userId =
    broadcaster.user_id ?? broadcaster.id ?? broadcaster.userId ?? null;

  return {
    ...broadcaster,
    user_id: userId,
    channel_slug: String(
      broadcaster.channel_slug || broadcaster.slug || broadcaster.username || ""
    ).trim(),
  };
}

export function normalizeKickChatEvent(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const event =
    raw.content !== undefined || raw.sender !== undefined
      ? raw
      : raw.data && typeof raw.data === "object"
        ? raw.data
        : raw;

  return {
    content: event.content ?? event.message ?? "",
    sender: normalizeKickChatSender(event.sender ?? event.user),
    broadcaster: normalizeKickChatBroadcaster(event.broadcaster),
  };
}

async function replyToChat(username, message) {
  const text = String(message || "").trim();
  if (!text) {
    return;
  }
  const mention = username ? `@${username} ` : "";
  try {
    await sendKickChatMessage(`${mention}${text}`);
  } catch (error) {
    console.error("Kick chat reply failed:", error.message);
  }
}

async function handleSlotRequestCommand({ sender, slotQuery }) {
  const username = sender?.username || "viewer";
  const kickUserId = sender?.user_id;

  if (!kickUserId) {
    return;
  }

  if (!slotQuery) {
    await replyToChat(username, await botReply("slotUsage"));
    return;
  }

  try {
    const assigned = await assignDrawnViewerSlot({ kickUserId, slotQuery });
    if (assigned) {
      await replyToChat(username, `your 1v1 slot is ${assigned.slot.slotName}.`);
      return;
    }
  } catch (error) {
    await replyToChat(username, error.message);
    return;
  }

  if (!(await areSlotRequestsOpen())) {
    await replyToChat(username, await botReply("slotClosed"));
    return;
  }

  try {
    const request = await submitSlotRequest({
      kickUserId,
      username,
      slotQuery,
      knownSubscriber: senderHasSubscriberBadge(sender),
    });

    if (request.groupSlug === "pending") {
      await replyToChat(
        username,
        await botReply("slotSuccessPending", { slot: request.slotName })
      );
    } else {
      await replyToChat(
        username,
        await botReply("slotSuccess", {
          slot: request.slotName,
          group: request.groupLabel,
        })
      );
    }
  } catch (error) {
    await replyToChat(username, error.message);
  }
}

function matchesGiveawayKeyword(content, keyword) {
  const cleaned = cleanChatContent(content)
    // Strip zero-width / BOM characters chat clients sometimes inject.
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .toLowerCase();
  const target = String(keyword || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

  return Boolean(cleaned && target && cleaned === target);
}

async function captureWinnerChatMessage({ sender, content }) {
  try {
    const state = await getGiveawayState();
    const winner = state.winner;
    if (!winner) {
      return null;
    }

    const kickUserId = sender?.user_id;
    const username = sender?.username || "viewer";
    if (
      !messageMatchesWinner(winner, {
        kickUserId,
        username,
      })
    ) {
      return null;
    }

    const text = cleanChatContent(content);
    if (!text) {
      return null;
    }

    return await appendWinnerChatMessage({
      kickUserId,
      username,
      text,
    });
  } catch (error) {
    console.error("Winner chat capture failed:", error.message);
    return null;
  }
}

async function handleAverageXBetCommand({ sender, content }) {
  const parsed = parseAverageXBetCommand(content);
  if (!parsed) return { handled: false };

  let state;
  try {
    state = await publicAverageX(null);
  } catch {
    return { handled: false };
  }
  if (state.status !== "open") return { handled: false };

  const username = sender?.username || "viewer";
  const kickUserId = sender?.user_id;
  const range = parsed.invalid ? null : rangeForTeam(state.ranges, parsed.team);
  if (!kickUserId || !range) {
    await replyToChat(
      username,
      await botReply("averageXHelp", {
        teams: averageXTeamList(state.ranges),
        closed: "",
      })
    );
    return { handled: true, reason: "average-x-bet-usage", username };
  }

  try {
    await placeAverageXBet({
      kickUserId,
      username,
      rangeId: range.id,
      amount: parsed.amount,
    });
    await replyToChat(
      username,
      `You're in for ${parsed.amount} FunCoins on team ${parsed.team} (${range.label}).`
    );
    return { handled: true, reason: "average-x-bet", username };
  } catch (error) {
    await replyToChat(username, error.message || "Could not place that bet.");
    return { handled: true, reason: "average-x-bet-error", username };
  }
}

async function handleOneVOneBetCommand({ sender, content }) {
  const parsed = parseOneVOneBetCommand(content);
  if (!parsed) return { handled: false };

  const username = sender?.username || "viewer";
  const kickUserId = sender?.user_id;
  if (!kickUserId) {
    return { handled: false, reason: "missing-sender" };
  }

  if (parsed.invalid) {
    await replyToChat(username, "Bet with !bet 100 team 1 or !bet 100 team 2.");
    return { handled: true, reason: "one-v-one-bet-usage", username };
  }

  try {
    const state = await placeOneVOneBet({
      kickUserId,
      username,
      side: parsed.side,
      amount: parsed.amount,
    });
    await replyToChat(
      username,
      `You're in for ${state.myBet.amount} FunCoins on team ${state.myBet.side}. The winning team splits the pot.`
    );
    return { handled: true, reason: "one-v-one-bet", username };
  } catch (error) {
    await replyToChat(username, error.message || "Could not place that bet.");
    return { handled: true, reason: "one-v-one-bet-error", username };
  }
}

async function handleOneVOneKeywordEntry({ sender, content }) {
  const text = cleanChatContent(content).toLowerCase();
  if (text !== ONE_V_ONE_KEYWORD) {
    return { handled: false, reason: "one-v-one-mismatch" };
  }

  const username = sender?.username || "viewer";
  const kickUserId = sender?.user_id;
  if (!kickUserId) {
    return { handled: false, reason: "missing-sender" };
  }

  try {
    const result = await addOneVOneEntry({
      kickUserId,
      username,
      knownSubscriber: senderHasSubscriberBadge(sender),
    });
    if (result.closed) {
      return { handled: false, reason: "one-v-one-closed" };
    }
    if (result.rejected === "account") {
      await replyToChat(username, "Sign in on CaptainBonk.com to enter the 1v1.");
      return { handled: true, reason: "one-v-one-account", username };
    }
    if (result.rejected === "access") {
      await replyToChat(username, result.message);
      return { handled: true, reason: "one-v-one-access", username };
    }
    if (result.rejected) {
      await replyToChat(username, "This account can't enter the 1v1.");
      return { handled: true, reason: "one-v-one-blocked", username };
    }
    if (result.alreadyEntered) {
      await replyToChat(username, "You're already in the 1v1.");
      return { handled: true, reason: "one-v-one-already", username };
    }
    await replyToChat(username, "You're in the 1v1.");
    return { handled: true, reason: "one-v-one-entered", username };
  } catch (error) {
    console.error("1v1 entry failed:", error.message);
    return { handled: false, reason: "one-v-one-error" };
  }
}

async function handleGiveawayKeywordEntry({ sender, content }) {
  const username = sender?.username || "viewer";
  const kickUserId = sender?.user_id;

  if (!kickUserId) {
    return { handled: false, reason: "missing-sender" };
  }

  const state = await getGiveawayState();
  if (!state.open || !state.keyword) {
    return { handled: false, reason: "giveaway-closed" };
  }

  if (!matchesGiveawayKeyword(content, state.keyword)) {
    return { handled: false, reason: "keyword-mismatch" };
  }

  if (state.affiliatesOnly || state.subscribersOnly) {
    const storedUser = await getUserByKickId(kickUserId);
    const user = await withLiveUserBadges({
      kickUserId,
      username: storedUser?.username || username,
      stakeUsername: storedUser?.stakeUsername ?? null,
      stakeLinkedAt: storedUser?.stakeLinkedAt ?? null,
      stakeCodeVerified: storedUser?.stakeCodeVerified ?? false,
      stakeCodeVerifiedAt: storedUser?.stakeCodeVerifiedAt ?? null,
      affGranted: Boolean(storedUser?.affGranted),
    });

    const isAffiliate = Boolean(user.stakeCodeVerified);
    const isSubscriber =
      senderHasSubscriberBadge(sender) ||
      Boolean(user.kickSubActive) ||
      (await isActiveKickSubscriber(kickUserId, username));

    let allowed = false;
    if (state.affiliatesOnly && state.subscribersOnly) {
      allowed = isAffiliate || isSubscriber;
    } else if (state.affiliatesOnly) {
      allowed = isAffiliate;
    } else {
      allowed = isSubscriber;
    }

    if (!allowed) {
      let message = await botReply("giveawayAffSubOnly");
      if (state.affiliatesOnly && !state.subscribersOnly) {
        message = await botReply("giveawayAffOnly");
      } else if (state.subscribersOnly && !state.affiliatesOnly) {
        message = await botReply("giveawaySubOnly");
      }

      await replyToChat(username, message);
      return {
        handled: true,
        reason: "giveaway-access-restricted",
        username,
      };
    }
  }

  try {
    const result = await addGiveawayEntry({ kickUserId, username });

    if (result.alreadyEntered) {
      await replyToChat(username, await botReply("giveawayAlreadyEntered"));
      return {
        handled: true,
        reason: "giveaway-already-entered",
        username,
      };
    }

    await replyToChat(username, await botReply("giveawayEntered"));
    return {
      handled: true,
      reason: "giveaway-entered",
      username,
    };
  } catch (error) {
    await replyToChat(username, error.message);
    return {
      handled: true,
      reason: "giveaway-error",
      username,
      error: error.message,
    };
  }
}

async function archiveChatMessage({ sender, content }) {
  try {
    const kickUserId = sender?.user_id;
    const username = sender?.username || "viewer";
    const text = cleanChatContent(content);
    if (!kickUserId || !text) {
      return null;
    }

    return await appendKickChatArchiveMessage({
      kickUserId,
      username,
      text,
    });
  } catch (error) {
    console.error("Kick chat archive failed:", error.message);
    return null;
  }
}

async function handleChatMessage(rawEvent) {
  const event = normalizeKickChatEvent(rawEvent);
  if (!event) {
    return { handled: false, reason: "unrecognized-event" };
  }

  if (!isExpectedKickBroadcaster(event.broadcaster)) {
    return {
      handled: false,
      reason: "wrong-channel",
      broadcasterSlug: event.broadcaster?.channel_slug || null,
      broadcasterUserId: event.broadcaster?.user_id ?? null,
      expectedSlug: getKickChannelSlug(),
    };
  }

  const sender = event.sender;
  const content = event.content;

  if (await isParticipationBlocked(sender?.user_id)) {
    return {
      handled: true,
      reason: "blocked-account",
      username: sender?.username || null,
    };
  }

  const trackedSubscriber = await trackSubscriberFromChatBadge(sender);
  const archived = await archiveChatMessage({ sender, content });

  creditChatEngagement({
    kickUserId: sender?.user_id,
    username: sender?.username,
  }).catch((error) => {
    console.error("Chat engagement credit failed:", error.message);
  });

  // Giveaway keywords are plain chat messages — handle them before custom
  // commands so an open drop always receives Kick chat entries.
  const giveawayEarly = await handleGiveawayKeywordEntry({ sender, content });
  if (giveawayEarly.handled) {
    const winnerChatResult = await captureWinnerChatMessage({ sender, content });
    return {
      ...giveawayEarly,
      winnerChatCaptured: Boolean(winnerChatResult),
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const pointsAllCommand = await parsePointsAllCommand(content);
  if (pointsAllCommand) {
    await handlePointsAllCommand({
      sender,
      amount: pointsAllCommand.amount,
      withinMinutes: pointsAllCommand.withinMinutes,
    });
    return {
      handled: true,
      reason: "points-award-all",
      username: sender?.username || null,
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const pointsCommand = await parsePointsAwardCommand(content);
  if (pointsCommand) {
    await handlePointsAwardCommand({
      sender,
      targetUsername: pointsCommand.targetUsername,
      amount: pointsCommand.amount,
    });
    return {
      handled: true,
      reason: Number.isFinite(pointsCommand.amount)
        ? "points-award"
        : "points-balance",
      username: sender?.username || null,
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const builtin = await tryHandleBuiltinChatCommand({
    sender,
    content: cleanChatContent(content),
    replyToChat,
  });
  if (builtin.handled) {
    return {
      ...builtin,
      username: sender?.username || null,
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const command = await parseSlotRequestCommand(content);

  if (command) {
    await handleSlotRequestCommand({
      sender,
      slotQuery: command.slotQuery,
    });

    return {
      handled: true,
      reason: "command-processed",
      slotQuery: command.slotQuery,
      username: sender?.username || null,
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const averageXBet = await handleAverageXBetCommand({ sender, content });
  if (averageXBet.handled) {
    return {
      ...averageXBet,
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const oneVOneBet = await handleOneVOneBetCommand({ sender, content });
  if (oneVOneBet.handled) {
    return {
      ...oneVOneBet,
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const customCommand = await matchCustomCommand(content);
  if (customCommand) {
    const username = sender?.username || "viewer";
    await replyToChat(
      username,
      formatBotReply(customCommand.reply, {
        username,
        args: customCommand.args || "",
      })
    );
    return {
      handled: true,
      reason: "custom-command",
      trigger: customCommand.trigger,
      username,
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const oneVOneResult = await handleOneVOneKeywordEntry({ sender, content });
  if (oneVOneResult.handled) {
    const winnerChatResult = await captureWinnerChatMessage({ sender, content });
    return {
      ...oneVOneResult,
      winnerChatCaptured: Boolean(winnerChatResult),
      trackedSubscriber,
      archived: Boolean(archived),
    };
  }

  const winnerChatResult = await captureWinnerChatMessage({ sender, content });

  return {
    handled: false,
    reason: "chat-ignored",
    winnerChatCaptured: Boolean(winnerChatResult),
    trackedSubscriber,
    archived: Boolean(archived),
  };
}

export async function processKickChatWebhookEvent(rawEvent) {
  return handleChatMessage(rawEvent);
}

function normalizeKickWebhookEvent(raw) {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  if (raw.broadcaster || raw.subscriber || raw.giftees) {
    return raw;
  }

  if (raw.data && typeof raw.data === "object") {
    return raw.data;
  }

  return raw;
}

function isExpectedBroadcaster(broadcaster) {
  return isExpectedKickBroadcaster(broadcaster);
}

async function handleSubscriptionEvent(rawEvent, eventType) {
  const event = normalizeKickWebhookEvent(rawEvent);
  if (!event) {
    return { handled: false, reason: "unrecognized-event" };
  }

  if (!isExpectedBroadcaster(event.broadcaster)) {
    return {
      handled: false,
      reason: "wrong-channel",
      broadcasterSlug: event.broadcaster?.channel_slug || null,
    };
  }

  const subscriber = normalizeKickChatSender(event.subscriber);
  if (!subscriber) {
    return { handled: false, reason: "missing-subscriber" };
  }

  const expiresAt = resolveSubscriptionExpiresAt(event);
  await upsertKickSubscriber({
    kickUserId: subscriber.user_id,
    username: subscriber.username,
    expiresAt,
    source: "subscription",
  });

  return {
    handled: true,
    reason: "subscriber-upserted",
    kickUserId: String(subscriber.user_id),
    expiresAt,
  };
}

async function handleSubscriptionGiftsEvent(rawEvent) {
  const event = normalizeKickWebhookEvent(rawEvent);
  if (!event) {
    return { handled: false, reason: "unrecognized-event" };
  }

  if (!isExpectedBroadcaster(event.broadcaster)) {
    return {
      handled: false,
      reason: "wrong-channel",
      broadcasterSlug: event.broadcaster?.channel_slug || null,
    };
  }

  const expiresAt = resolveSubscriptionExpiresAt(event);
  const saved = await upsertKickSubscribersFromGift({
    giftees: event.giftees,
    expiresAt,
  });

  return {
    handled: true,
    reason: "giftees-upserted",
    count: saved.length,
    expiresAt,
  };
}

async function handleChannelFollowedEvent(rawEvent) {
  const event = normalizeKickWebhookEvent(rawEvent);
  if (!event) {
    return { handled: false, reason: "unrecognized-event" };
  }

  if (!isExpectedBroadcaster(event.broadcaster)) {
    return {
      handled: false,
      reason: "wrong-channel",
      broadcasterSlug: event.broadcaster?.channel_slug || null,
    };
  }

  const follower = normalizeKickChatSender(event.follower || event.user);
  if (!follower) {
    return { handled: false, reason: "missing-follower" };
  }

  const saved = await recordChannelFollow({
    kickUserId: follower.user_id,
    username: follower.username,
    followedAt: Date.now(),
  });

  return {
    handled: true,
    reason: "follow-recorded",
    kickUserId: String(follower.user_id),
    followedAt: saved?.followedAt || null,
  };
}

async function handleLivestreamStatusEvent(rawEvent) {
  const status = await applyLivestreamStatusEvent(rawEvent);
  return {
    handled: true,
    reason: "livestream-status",
    isLive: status.isLive,
    startedAt: status.startedAt,
  };
}

async function routeKickWebhookEvent(eventType, rawEvent) {
  const normalizedType = String(eventType || "").toLowerCase();

  if (normalizedType === "chat.message.sent") {
    return handleChatMessage(rawEvent);
  }

  if (
    normalizedType === "channel.subscription.new" ||
    normalizedType === "channel.subscription.renewal"
  ) {
    return handleSubscriptionEvent(rawEvent, normalizedType);
  }

  if (normalizedType === "channel.subscription.gifts") {
    return handleSubscriptionGiftsEvent(rawEvent);
  }

  if (normalizedType === "channel.followed") {
    return handleChannelFollowedEvent(rawEvent);
  }

  if (normalizedType === "livestream.status.updated") {
    return handleLivestreamStatusEvent(rawEvent);
  }

  return { handled: false, reason: "ignored", eventType: normalizedType || null };
}

export async function handleKickWebhook(req, res) {
  let rawBody = "";
  let preParsed = false;
  let parsedBody = null;

  try {
    const body = await readRawBody(req);
    rawBody = body.rawBody;
    preParsed = body.preParsed;
    parsedBody = body.parsedBody;
  } catch (error) {
    console.error("Kick webhook body read failed:", error.message);
    await appendKickWebhookLog({
      stage: "read-body",
      ok: false,
      error: error.message,
    });
    res.statusCode = 400;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "Invalid webhook body." }));
    return;
  }

  const result = await processKickWebhookPayload({
    method: req.method,
    rawBody,
    parsedBody,
    preParsed,
    headers: headersFromRequest(req),
  });

  res.statusCode = result.statusCode;
  res.setHeader("Content-Type", result.contentType);
  res.end(result.body);
}

/**
 * Web Request handler for Vercel (request.text() keeps Kick's signed bytes).
 */
export async function handleKickWebhookFetch(request) {
  const method = request?.method || "GET";

  if (method === "GET" || method === "HEAD") {
    return new Response("ok", {
      status: 200,
      headers: { "Content-Type": "text/plain" },
    });
  }

  let rawBody = "";
  try {
    rawBody = await request.text();
  } catch (error) {
    console.error("Kick webhook body read failed:", error.message);
    await appendKickWebhookLog({
      stage: "read-body",
      ok: false,
      error: error.message,
    });
    return Response.json({ error: "Invalid webhook body." }, { status: 400 });
  }

  const result = await processKickWebhookPayload({
    method,
    rawBody,
    parsedBody: null,
    preParsed: false,
    headers: request.headers,
  });

  return new Response(result.body, {
    status: result.statusCode,
    headers: { "Content-Type": result.contentType },
  });
}
