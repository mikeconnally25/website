import { getSession } from "./session.js";
import {
  clearGiveawayWinner,
  clearGiveawayWinnerBlocks,
  getGiveawayState,
  revealGiveawayWinner,
  setGiveawayAffiliatesOnly,
  setGiveawaySubscribersOnly,
  setGiveawayKeyword,
  setGiveawaysOpen,
} from "./giveaway-state.js";
import {
  clearGiveawayEntries,
  listGiveawayEntriesDetailed,
} from "./giveaway-entries.js";
import {
  ensureKickChatSubscription,
  getKickBroadcasterUserId,
  getKickChannelSlug,
  getKickChannelSlugAliases,
  hasChatMessageSubscription,
  listKickChatSubscriptions,
} from "./kick-chat.js";
import { listWinnerChatMessages } from "./giveaway-winner-chat.js";
import { listKickChatArchiveForUser } from "./kick-chat-archive.js";
import { getUserByKickId } from "./users.js";

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === "object") {
    return req.body;
  }

  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString();
  if (!raw) return {};

  return JSON.parse(raw);
}

function getKickWebhookUrl(req) {
  const host = req.headers?.["x-forwarded-host"] || req.headers?.host;
  const proto =
    req.headers?.["x-forwarded-proto"] ||
    (host?.includes("localhost") ? "http" : "https");

  if (!host) {
    return "/api/kick/webhook";
  }

  return `${proto}://${host}/api/kick/webhook`;
}

async function toPublicWinner(winner) {
  if (!winner) return null;

  let stakeUsername = null;
  const kickUserId = String(winner.kickUserId || "").trim();
  if (kickUserId) {
    try {
      const user = await getUserByKickId(kickUserId);
      stakeUsername = String(user?.stakeUsername || "").trim() || null;
    } catch {
      stakeUsername = null;
    }
  }

  return {
    id: winner.id,
    username: winner.username,
    stakeUsername,
    revealedAt: winner.revealedAt || null,
  };
}

function isViewerWinner(session, winner) {
  if (!session || !winner) return false;

  const sessionKickId = String(session.kickUserId || "").trim();
  const winnerKickId = String(winner.kickUserId || "").trim();
  if (sessionKickId && winnerKickId) {
    return sessionKickId === winnerKickId;
  }

  const sessionName = String(session.username || "").trim().toLowerCase();
  const winnerName = String(winner.username || "").trim().toLowerCase();
  return Boolean(sessionName && winnerName && sessionName === winnerName);
}

async function listWinnerPanelMessages(winner) {
  if (!winner) {
    return [];
  }

  const kickUserId = String(winner.kickUserId || "").trim();
  const archived = kickUserId
    ? await listKickChatArchiveForUser(kickUserId, {
        username: winner.username,
        days: 7,
      })
    : [];
  const live = await listWinnerChatMessages();

  const byId = new Map();
  for (const message of [...archived, ...live]) {
    if (!message?.id) continue;
    byId.set(String(message.id), message);
  }

  return [...byId.values()].sort(
    (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
  );
}

async function enrichEntriesForStatus(rawEntries) {
  const entries = Array.isArray(rawEntries) ? rawEntries : [];
  if (!entries.length) {
    return { entries: [], eligibleCount: 0 };
  }

  const { getAltSoftBlockIndex, getStakeLinkedKickUserIds, getUserByKickId } =
    await import("./users.js");
  const softBlockIndex = await getAltSoftBlockIndex();
  const stakeLinkedIds = await getStakeLinkedKickUserIds();
  const state = await getGiveawayState();
  const blockedIds = new Set(state.blockedKickUserIds || []);

  let eligibleCount = 0;
  const publicEntries = [];

  for (const entry of entries) {
    const kickUserId = String(entry.kickUserId || "").trim();
    let eligible = false;
    if (kickUserId && stakeLinkedIds.has(kickUserId) && !blockedIds.has(kickUserId)) {
      const softBlocked = softBlockIndex.get(kickUserId)?.softBlocked;
      if (!softBlocked) {
        const user = await getUserByKickId(kickUserId);
        eligible = !user?.banned;
      }
    }
    if (eligible) eligibleCount += 1;
    publicEntries.push({
      id: entry.id,
      username: entry.username,
      enteredAt: entry.enteredAt,
      eligible,
    });
  }

  return { entries: publicEntries, eligibleCount };
}

async function readKickChatHealth(req) {
  let kickChatSubscribed = false;
  let kickChatError = null;

  try {
    const { subscriptions, error } = await listKickChatSubscriptions();
    kickChatSubscribed = hasChatMessageSubscription(subscriptions);
    kickChatError = error || null;
  } catch (error) {
    kickChatError = error.message;
  }

  return {
    kickChatSubscribed,
    kickChatError,
    kickChannelSlug: getKickChannelSlug(),
    kickChannelAliases: getKickChannelSlugAliases(),
    kickBroadcasterUserId: getKickBroadcasterUserId(),
    webhookUrl: getKickWebhookUrl(req),
  };
}

async function buildStatusPayload(session, extras = {}, req = null) {
  const state = await getGiveawayState();
  const detailedEntries = await listGiveawayEntriesDetailed();
  const { entries, eligibleCount } = await enrichEntriesForStatus(detailedEntries);
  const open = Boolean(state.open);
  const keyword = state.keyword || "";
  const viewerWins = isViewerWinner(session, state.winner);
  const canSeeWinnerChat = Boolean(viewerWins || session?.isAdmin);

  const payload = {
    open,
    keyword: open || session?.isAdmin ? keyword : "",
    affiliatesOnly: Boolean(state.affiliatesOnly),
    subscribersOnly: Boolean(state.subscribersOnly),
    entryCount: entries.length,
    eligibleCount,
    entries,
    winner: await toPublicWinner(state.winner),
    viewerIsWinner: viewerWins,
    canSeeWinnerChat,
    winnerMessages:
      canSeeWinnerChat && state.winner
        ? await listWinnerPanelMessages(state.winner)
        : [],
    ...extras,
  };

  if (session?.isAdmin && req) {
    const health = await readKickChatHealth(req);
    return {
      ...payload,
      ...health,
      ...extras,
    };
  }

  return payload;
}

export async function handleGiveawayStatus(req, res) {
  try {
    const session = await getSession(req);
    const payload = await buildStatusPayload(session, {}, req);
    sendJson(res, 200, payload);
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not load giveaway status.",
    });
  }
}

export async function handleGiveawayToggle(req, res) {
  const session = await getSession(req);

  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "Invalid request body." });
    return;
  }

  if (typeof body.open !== "boolean") {
    sendJson(res, 400, { error: "Provide open as true or false." });
    return;
  }

  try {
    const state = await setGiveawaysOpen(body.open);
    let kickChatSubscribed = false;
    let kickChatError = null;

    if (state.open) {
      await clearGiveawayEntries();

      try {
        await ensureKickChatSubscription();
        const { subscriptions, error } = await listKickChatSubscriptions();
        kickChatSubscribed = hasChatMessageSubscription(subscriptions);
        kickChatError = error || null;
      } catch (error) {
        kickChatError = error.message;
        console.error("Kick chat subscription failed:", error.message);
      }
    }

    sendJson(
      res,
      200,
      await buildStatusPayload(
        session,
        {
          ok: true,
          kickChatSubscribed,
          kickChatError,
          webhookUrl: getKickWebhookUrl(req),
        },
        req
      )
    );
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
}

export async function handleGiveawayAffiliatesOnly(req, res) {
  const session = await getSession(req);

  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "Invalid request body." });
    return;
  }

  if (typeof body.affiliatesOnly !== "boolean") {
    sendJson(res, 400, { error: "Provide affiliatesOnly as true or false." });
    return;
  }

  try {
    const state = await setGiveawayAffiliatesOnly(body.affiliatesOnly);
    sendJson(
      res,
      200,
      await buildStatusPayload(
        session,
        {
          ok: true,
          // Keep mutation echo explicit.
          affiliatesOnly: Boolean(state.affiliatesOnly),
        },
        req
      )
    );
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
}

export async function handleGiveawaySubscribersOnly(req, res) {
  const session = await getSession(req);

  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "Invalid request body." });
    return;
  }

  if (typeof body.subscribersOnly !== "boolean") {
    sendJson(res, 400, { error: "Provide subscribersOnly as true or false." });
    return;
  }

  try {
    const state = await setGiveawaySubscribersOnly(body.subscribersOnly);
    sendJson(
      res,
      200,
      await buildStatusPayload(
        session,
        {
          ok: true,
          subscribersOnly: Boolean(state.subscribersOnly),
        },
        req
      )
    );
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
}

export async function handleGiveawayKeyword(req, res) {
  const session = await getSession(req);

  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "Invalid request body." });
    return;
  }

  try {
    const state = await setGiveawayKeyword(body.keyword);
    let kickChatSubscribed = false;
    let kickChatError = null;

    if (state.open && state.keyword) {
      try {
        await ensureKickChatSubscription();
        const { subscriptions, error } = await listKickChatSubscriptions();
        kickChatSubscribed = hasChatMessageSubscription(subscriptions);
        kickChatError = error || null;
      } catch (error) {
        kickChatError = error.message;
        console.error("Kick chat subscription failed:", error.message);
      }
    }

    sendJson(
      res,
      200,
      await buildStatusPayload(
        session,
        {
          ok: true,
          kickChatSubscribed,
          kickChatError,
          webhookUrl: getKickWebhookUrl(req),
        },
        req
      )
    );
  } catch (error) {
    sendJson(res, 400, { error: error.message });
  }
}

export async function handleGiveawayEntriesClear(req, res) {
  const session = await getSession(req);

  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    await clearGiveawayEntries();
    await clearGiveawayWinner();
    await clearGiveawayWinnerBlocks();
    sendJson(
      res,
      200,
      await buildStatusPayload(
        session,
        {
          ok: true,
          entryCount: 0,
          entries: [],
        },
        req
      )
    );
  } catch (error) {
    sendJson(res, 500, { error: error.message });
  }
}

export async function handleGiveawayReveal(req, res) {
  const session = await getSession(req);

  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    await revealGiveawayWinner();

    sendJson(res, 200, await buildStatusPayload(session, { ok: true }, req));
  } catch (error) {
    sendJson(res, 400, { error: error.message });
  }
}
