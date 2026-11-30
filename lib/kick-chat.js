import { getKickBotAccessToken } from "./kick-bot-tokens.js";
import { cleanEnv } from "./config.js";
import { requestKickToken } from "./kick-auth.js";

const KICK_CHAT_URL = "https://api.kick.com/public/v1/chat";

export const KICK_WEBHOOK_EVENTS = [
  { name: "chat.message.sent", version: 1 },
  { name: "channel.subscription.new", version: 1 },
  { name: "channel.subscription.renewal", version: 1 },
  { name: "channel.subscription.gifts", version: 1 },
  { name: "channel.followed", version: 1 },
  { name: "livestream.status.updated", version: 1 },
];

let cachedAppToken = null;
let cachedAppTokenExpiresAt = 0;

export function getKickChannelSlug() {
  return (process.env.KICK_CHANNEL_SLUG || "captainbonk").toLowerCase();
}

export function getKickChannelSlugAliases() {
  const aliases = new Set([
    "captainbonk",
    "vzqie",
    getKickChannelSlug(),
  ]);

  for (const value of String(process.env.KICK_CHANNEL_SLUG_ALIASES || "").split(",")) {
    const slug = value.trim().toLowerCase();
    if (slug) aliases.add(slug);
  }

  return [...aliases];
}

export function getKickBroadcasterUserId() {
  const value = process.env.KICK_BROADCASTER_USER_ID;
  return value ? Number(value) : null;
}

/**
 * Accept the configured channel slug aliases and/or broadcaster user id.
 * After Kick renames, webhooks may still briefly send the old slug.
 */
export function isExpectedKickBroadcaster(broadcaster) {
  if (!broadcaster || typeof broadcaster !== "object") {
    return true;
  }

  const expectedId = getKickBroadcasterUserId();
  const incomingId = Number(
    broadcaster.user_id ?? broadcaster.id ?? broadcaster.userId ?? NaN
  );
  if (expectedId && Number.isFinite(incomingId) && incomingId === expectedId) {
    return true;
  }

  const slug = String(broadcaster.channel_slug || "")
    .trim()
    .toLowerCase();
  if (!slug) {
    return true;
  }

  return getKickChannelSlugAliases().includes(slug);
}

async function fetchAppAccessToken() {
  const clientId = cleanEnv(process.env.KICK_CLIENT_ID);
  const clientSecret = cleanEnv(process.env.KICK_CLIENT_SECRET);

  if (!clientId || !clientSecret) {
    throw new Error("Kick client credentials are not configured.");
  }

  return requestKickToken({ grant_type: "client_credentials" }, clientId, clientSecret);
}

export async function getKickAccessToken() {
  const botToken = await getKickBotAccessToken();
  if (botToken) {
    return botToken;
  }

  if (cachedAppToken && Date.now() < cachedAppTokenExpiresAt) {
    return cachedAppToken;
  }

  const data = await fetchAppAccessToken();
  cachedAppToken = data.access_token;
  cachedAppTokenExpiresAt =
    Date.now() + Math.max(60, Number(data.expires_in || 3600) - 60) * 1000;

  return cachedAppToken;
}

export async function sendKickChatMessage(content) {
  const accessToken = await getKickAccessToken();
  const broadcasterUserId = getKickBroadcasterUserId();

  const payload = {
    content: String(content).slice(0, 500),
    type: "bot",
  };

  if (broadcasterUserId) {
    payload.broadcaster_user_id = broadcasterUserId;
  }

  const response = await fetch(KICK_CHAT_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.message || "Could not send Kick chat message.");
  }

  return data;
}

export async function subscribeToKickWebhookEvents() {
  const tokenData = await fetchAppAccessToken();
  const accessToken = tokenData.access_token;
  const broadcasterUserId = getKickBroadcasterUserId();

  if (!broadcasterUserId) {
    throw new Error("Set KICK_BROADCASTER_USER_ID to subscribe to Kick events.");
  }

  const response = await fetch("https://api.kick.com/public/v1/events/subscriptions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      broadcaster_user_id: broadcasterUserId,
      method: "webhook",
      events: KICK_WEBHOOK_EVENTS,
    }),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.message || "Could not subscribe to Kick webhook events.";
    if (/unauthorized/i.test(message)) {
      const siteUrl = String(process.env.SITE_URL || "").trim().replace(/\/$/, "");
      const hint = siteUrl
        ? `${siteUrl}/api/kick/webhook`
        : "https://YOUR-DOMAIN/api/kick/webhook";
      throw new Error(
        `Kick rejected the event subscription. Enable webhooks in your Kick app settings and set the URL to ${hint}`
      );
    }
    throw new Error(message);
  }

  return data;
}

export async function subscribeToKickChatEvents() {
  return subscribeToKickWebhookEvents();
}

export function getSubscriptionEventName(entry) {
  const raw = entry?.event ?? entry?.name ?? "";
  if (raw && typeof raw === "object") {
    return String(raw.name || raw.event || "").toLowerCase();
  }
  return String(raw || "").toLowerCase();
}

export function hasChatMessageSubscription(subscriptions) {
  return (subscriptions || []).some(
    (entry) => getSubscriptionEventName(entry) === "chat.message.sent"
  );
}

function hasAllKickWebhookSubscriptions(subscriptions) {
  const subscribed = new Set(subscriptions.map(getSubscriptionEventName));
  return KICK_WEBHOOK_EVENTS.every((event) =>
    subscribed.has(event.name.toLowerCase())
  );
}

export async function ensureKickChatSubscription() {
  const { subscriptions, error: listError } = await listKickChatSubscriptions();

  if (hasAllKickWebhookSubscriptions(subscriptions)) {
    return { ok: true, alreadySubscribed: true, subscriptions };
  }

  try {
    const data = await subscribeToKickWebhookEvents();
    return { ok: true, alreadySubscribed: false, data, subscriptions };
  } catch (error) {
    if (/already|exist|duplicate|subscribed/i.test(error.message)) {
      return { ok: true, alreadySubscribed: true, subscriptions };
    }

    if (listError) {
      throw new Error(`${error.message} (${listError})`);
    }

    throw error;
  }
}

export async function ensureKickWebhookSubscriptions() {
  return ensureKickChatSubscription();
}

export async function listKickChatSubscriptions() {
  const tokenData = await fetchAppAccessToken();
  const broadcasterUserId = getKickBroadcasterUserId();

  if (!broadcasterUserId) {
    return { subscriptions: [], error: "KICK_BROADCASTER_USER_ID is not set." };
  }

  const response = await fetch(
    `https://api.kick.com/public/v1/events/subscriptions?broadcaster_user_id=${broadcasterUserId}`,
    {
      headers: {
        Authorization: `Bearer ${tokenData.access_token}`,
        Accept: "application/json",
      },
      cache: "no-store",
    }
  );

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    return {
      subscriptions: [],
      error: data?.message || "Could not list Kick chat subscriptions.",
    };
  }

  const subscriptions = Array.isArray(data?.data)
    ? data.data
    : Array.isArray(data)
      ? data
      : [];

  return { subscriptions };
}
