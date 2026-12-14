import { getSession } from "./session.js";
import {
  getUserByKickId,
  linkStakeUsername,
  listUsers,
  removeUser,
  setUserAffGranted,
  setUserBanned,
  syncAffiliateBadgesFromRoster,
  unlinkAllStakeUsernames,
} from "./users.js";
import { isKickAdmin } from "./admins.js";
import { getClientIp, getUserAgent } from "./client-ip.js";
import {
  fetchAffiliateRoster,
  getAffiliateCode,
  getAffiliateSite,
  refreshAffiliateRosterFromPartner,
  saveAffiliateRoster,
} from "./leaderboard-handlers.js";
import {
  assertStakeSyncToken,
  completeStakeSyncToken,
  createStakeSyncToken,
  getStakeSyncStatus,
} from "./stake-sync-token.js";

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

export async function handleStakeLink(req, res) {
  const session = await getSession(req);
  if (!session?.kickUserId) {
    sendJson(res, 401, { error: "Sign in with Kick first." });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const user = await linkStakeUsername(session.kickUserId, body.stakeUsername, {
      username: session.username,
      profilePicture: session.profilePicture,
    });
    sendJson(res, 200, {
      ok: true,
      user: {
        kickUserId: user.kickUserId,
        username: user.username,
        profilePicture: user.profilePicture,
        stakeUsername: user.stakeUsername,
        stakeLinkedAt: user.stakeLinkedAt,
        stakeCodeVerified: user.stakeCodeVerified,
        stakeCodeVerifiedAt: user.stakeCodeVerifiedAt,
        isAdmin: session.isAdmin,
      },
    });
  } catch (err) {
    sendJson(res, 400, { error: err.message || "Could not link Thrill username." });
  }
}

export async function handleUsersList(req, res) {
  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const { users, altClusters } = await listUsers();
    sendJson(res, 200, {
      users,
      altClusters,
      total: users.length,
      altClusterCount: altClusters.length,
    });
  } catch {
    sendJson(res, 500, { error: "Could not load users." });
  }
}

export async function handleUserAffGrant(req, res) {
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

  if (typeof body.granted !== "boolean") {
    sendJson(res, 400, { error: "Provide granted as true or false." });
    return;
  }

  try {
    const user = await setUserAffGranted(body.kickUserId, body.granted);
    const { users, altClusters } = await listUsers();
    sendJson(res, 200, {
      ok: true,
      user: {
        kickUserId: user.kickUserId,
        username: user.username,
        affGranted: Boolean(user.affGranted),
      },
      users,
      altClusters,
      total: users.length,
      altClusterCount: altClusters.length,
    });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not update AFF status.",
    });
  }
}

export async function handleAffiliateRosterGet(req, res) {
  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const roster = await fetchAffiliateRoster();
    sendJson(res, 200, {
      ok: true,
      affiliateCode: getAffiliateCode(),
      affiliateSite: getAffiliateSite(),
      count: roster.entries?.length || 0,
      source: roster.source || null,
      updatedAt: roster.updatedAt || null,
      entries: roster.entries || [],
    });
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not load affiliate roster.",
    });
  }
}

function refuseCrossSiteWrite(req, res) {
  const site = String(req.headers["sec-fetch-site"] || "").toLowerCase();
  if (site && site !== "same-origin" && site !== "none") {
    sendJson(res, 403, { error: "Cross-site request refused." });
    return true;
  }
  return false;
}

export async function handleAffiliateRosterSyncApi(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;

  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const roster = await refreshAffiliateRosterFromPartner();
    let badgeSync = { updatedCount: 0, onRosterCount: 0, rosterCount: 0 };
    try {
      badgeSync = await syncAffiliateBadgesFromRoster(roster);
    } catch (error) {
      console.error("Affiliate badge sync after partner refresh failed:", error.message);
    }

    sendJson(res, 200, {
      ok: true,
      affiliateCode: getAffiliateCode(),
      affiliateSite: getAffiliateSite(),
      count: roster.entries.length,
      source: roster.source,
      updatedAt: roster.updatedAt,
      entries: roster.entries,
      badgesUpdated: badgeSync.updatedCount,
      badgesOnRoster: badgeSync.onRosterCount,
    });
  } catch (error) {
    sendJson(res, error.keyMissing ? 409 : 502, {
      error: error.message || "Could not load the LIQD partner leaderboard.",
      keyMissing: Boolean(error.keyMissing),
    });
  }
}

export async function handleAffiliateRosterSave(req, res) {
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
    let usernames = Array.isArray(body.usernames) ? body.usernames : null;
    if (!usernames && typeof body.text === "string") {
      usernames = body.text
        .split(/[\n,]+/)
        .map((value) => value.trim())
        .filter(Boolean);
    }

    const roster = await saveAffiliateRoster({
      usernames,
      entries: body.entries,
      periodStart: body.periodStart || null,
      periodEnd: body.periodEnd || null,
      source: body.source || "manual",
    });

    let badgeSync = { updatedCount: 0, onRosterCount: 0, rosterCount: 0 };
    try {
      badgeSync = await syncAffiliateBadgesFromRoster(roster);
    } catch (error) {
      console.error("Affiliate badge sync after save failed:", error.message);
    }

    sendJson(res, 200, {
      ok: true,
      affiliateCode: getAffiliateCode(),
      affiliateSite: getAffiliateSite(),
      count: roster.entries.length,
      source: roster.source,
      updatedAt: roster.updatedAt,
      entries: roster.entries,
      badgesUpdated: badgeSync.updatedCount,
      badgesOnRoster: badgeSync.onRosterCount,
    });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not save affiliate roster.",
    });
  }
}

function isThrillSyncOrigin(origin) {
  try {
    const host = new URL(origin).hostname.toLowerCase().replace(/^www\./, "");
    return (
      host === "liqd.com" ||
      host.endsWith(".liqd.com") ||
      host === "liqd.gg" ||
      host.endsWith(".liqd.gg") ||
      host === "thrill.com" ||
      host.endsWith(".thrill.com") ||
      host === "affilka.com" ||
      host.endsWith(".affilka.com") ||
      host.includes("affilka") ||
      // SoftSwiss Affilka portals are often partners.<brand> or <brand>.partners…
      (host.includes("partner") &&
        (host.includes("liqd") ||
          host.includes("thrill") ||
          host.endsWith(".gg") ||
          host.endsWith(".com")))
    );
  } catch {
    return false;
  }
}

function setThrillSyncCors(req, res) {
  const origin = req.headers?.origin;
  if (origin && isThrillSyncOrigin(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
}

function getRequestQuery(req) {
  if (req.query && typeof req.query === "object") {
    return req.query;
  }

  try {
    const host = req.headers?.host || "localhost";
    const url = new URL(req.url || "/", `http://${host}`);
    return Object.fromEntries(url.searchParams.entries());
  } catch {
    return {};
  }
}

const AFFILIATE_USERNAME_BLOCKLIST = new Set([
  "liqd",
  "thrill",
  "captainbonk",
  "admin",
  "profile",
  "affiliates",
  "affiliate",
  "dashboard",
  "reports",
  "statistics",
  "players",
  "player",
  "username",
  "account",
  "accounts",
  "referrals",
  "referral",
  "campaign",
  "campaigns",
  "bonus",
  "email",
  "country",
  "status",
  "date",
  "registered",
  "registration",
  "currency",
  "currencies",
  "crypto",
  "wallet",
  "balance",
  "balances",
  "fiat",
  "token",
  "tokens",
  "coin",
  "coins",
  "asset",
  "assets",
  // Currency / crypto tickers that SoftSwiss pages expose as "name"/"code".
  "usd",
  "eur",
  "gbp",
  "cad",
  "aud",
  "jpy",
  "cny",
  "inr",
  "brl",
  "mxn",
  "rub",
  "try",
  "pln",
  "sek",
  "nok",
  "dkk",
  "chf",
  "nzd",
  "zar",
  "btc",
  "xbt",
  "eth",
  "ltc",
  "bch",
  "xrp",
  "xlm",
  "ada",
  "dot",
  "sol",
  "trx",
  "doge",
  "shib",
  "matic",
  "polygon",
  "avax",
  "link",
  "uni",
  "atom",
  "near",
  "apt",
  "arb",
  "op",
  "ton",
  "sui",
  "pepe",
  "usdt",
  "usdc",
  "busd",
  "dai",
  "tusd",
  "usdd",
  "fdusd",
  "pyusd",
  "bnb",
  "matic",
  "wbtc",
  "steth",
  "cash",
  "money",
  "credit",
  "debit",
  "visa",
  "mastercard",
]);

function isAffiliateAccountUsername(value) {
  const name = String(value || "").trim();
  if (!/^[A-Za-z0-9_]{3,24}$/.test(name)) return false;
  const key = name.toLowerCase();
  if (AFFILIATE_USERNAME_BLOCKLIST.has(key)) return false;
  if (/^\d+$/.test(name)) return false;
  // All-caps short ticker-style tokens (BTC, ETH, USDT) are not Thrill usernames.
  if (/^[A-Z]{2,6}$/.test(name) && name === name.toUpperCase()) return false;
  return true;
}

function collectUsernamesFromBody(body) {
  let raw = [];
  if (Array.isArray(body?.usernames)) {
    raw = body.usernames;
  } else if (Array.isArray(body?.entries)) {
    raw = body.entries.map((entry) =>
      typeof entry === "string" ? entry : entry?.username
    );
  } else if (typeof body?.text === "string") {
    raw = body.text.split(/[\n,]+/);
  }

  const seen = new Set();
  const usernames = [];
  for (const value of raw) {
    const name = String(value || "").trim();
    if (!isAffiliateAccountUsername(name)) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    usernames.push(name);
  }
  return usernames;
}

export async function handleAffiliateRosterSyncToken(req, res) {
  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const record = await createStakeSyncToken();
    sendJson(res, 200, {
      ok: true,
      token: record.token,
      expiresAt: record.expiresAt,
      affiliateCode: getAffiliateCode(),
      affiliateSite: getAffiliateSite(),
    });
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not start Thrill affiliate sync.",
    });
  }
}

export async function handleAffiliateRosterSyncStatus(req, res) {
  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  const token = String(getRequestQuery(req).token || "").trim();
  if (!token) {
    sendJson(res, 400, { error: "Sync token is required." });
    return;
  }

  try {
    const status = await getStakeSyncStatus(token);
    sendJson(res, 200, status);
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not read sync status.",
    });
  }
}

export async function handleAffiliateRosterImportSync(req, res) {
  setThrillSyncCors(req, res);

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "Invalid request body." });
    return;
  }

  const token = String(body.token || "").trim();
  if (!token) {
    sendJson(res, 400, { error: "Sync token is required." });
    return;
  }

  try {
    await assertStakeSyncToken(token);
    const usernames = collectUsernamesFromBody(body)
      .map((value) => String(value || "").trim())
      .filter(Boolean);

    if (!usernames.length) {
      throw new Error(
        "No affiliate usernames found. Open the Affiliates tab, wait for the list to load, then run the script again."
      );
    }

    const roster = await saveAffiliateRoster({
      usernames,
      source: "liqd-sync",
    });

    let badgeSync = { updatedCount: 0, onRosterCount: 0, rosterCount: 0 };
    try {
      badgeSync = await syncAffiliateBadgesFromRoster(roster);
    } catch (error) {
      console.error("Affiliate badge sync after import failed:", error.message);
    }

    await completeStakeSyncToken(token, {
      count: roster.entries.length,
      badgesUpdated: badgeSync.updatedCount,
    });

    sendJson(res, 200, {
      ok: true,
      done: true,
      affiliateCode: getAffiliateCode(),
      affiliateSite: getAffiliateSite(),
      count: roster.entries.length,
      source: roster.source,
      updatedAt: roster.updatedAt,
      entries: roster.entries,
      badgesUpdated: badgeSync.updatedCount,
      badgesOnRoster: badgeSync.onRosterCount,
    });
  } catch (error) {
    try {
      if (token) {
        await completeStakeSyncToken(token, {
          count: 0,
          error: error.message || "Affiliate sync failed.",
        });
      }
    } catch {
      // Ignore completion write failures.
    }
    sendJson(res, 400, {
      error: error.message || "Could not import LIQD affiliate roster.",
    });
  }
}

export async function handleUsersUnlinkAllStake(req, res) {
  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const result = await unlinkAllStakeUsernames();
    const { users, altClusters } = await listUsers();
    sendJson(res, 200, {
      ok: true,
      ...result,
      users,
      altClusters,
      total: users.length,
      altClusterCount: altClusters.length,
    });
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not unlink Thrill usernames.",
    });
  }
}

export async function handleUserSetStake(req, res) {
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

  const kickUserId = String(body.kickUserId || "").trim();
  if (!kickUserId) {
    sendJson(res, 400, { error: "Provide a kickUserId." });
    return;
  }

  try {
    const user = await linkStakeUsername(kickUserId, body.stakeUsername);
    const { users, altClusters } = await listUsers();
    sendJson(res, 200, {
      ok: true,
      user: {
        kickUserId: user.kickUserId,
        username: user.username,
        stakeUsername: user.stakeUsername,
        stakeLinkedAt: user.stakeLinkedAt,
        stakeCodeVerified: user.stakeCodeVerified,
      },
      users,
      altClusters,
      total: users.length,
      altClusterCount: altClusters.length,
    });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not update Thrill username.",
    });
  }
}

async function assertAdminCanModerateTarget(session, kickUserId) {
  const userId = String(kickUserId || "").trim();
  if (!userId) {
    throw new Error("Provide a kickUserId.");
  }

  if (String(session.kickUserId) === userId) {
    throw new Error("You cannot ban or remove your own account.");
  }

  const target = await getUserByKickId(userId);
  if (!target) {
    throw new Error("User not found.");
  }

  if (
    isKickAdmin({
      name: target.username,
      username: target.username,
      user_id: target.kickUserId,
    })
  ) {
    throw new Error("Cannot ban or remove an admin account.");
  }

  return target;
}

export async function handleUserBan(req, res) {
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

  if (typeof body.banned !== "boolean") {
    sendJson(res, 400, { error: "Provide banned as true or false." });
    return;
  }

  try {
    if (body.banned) {
      await assertAdminCanModerateTarget(session, body.kickUserId);
    }
    const user = await setUserBanned(body.kickUserId, body.banned);
    const { users, altClusters } = await listUsers();
    sendJson(res, 200, {
      ok: true,
      user: {
        kickUserId: user.kickUserId,
        username: user.username,
        banned: Boolean(user.banned),
        bannedAt: user.bannedAt || null,
        banReason: user.banReason || null,
      },
      users,
      altClusters,
      total: users.length,
      altClusterCount: altClusters.length,
    });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not update ban status.",
    });
  }
}

export async function handleUserRemove(req, res) {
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
    await assertAdminCanModerateTarget(session, body.kickUserId);
    const removed = await removeUser(body.kickUserId);
    const { users, altClusters } = await listUsers();
    sendJson(res, 200, {
      ok: true,
      removed,
      users,
      altClusters,
      total: users.length,
      altClusterCount: altClusters.length,
    });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not remove account.",
    });
  }
}

export { getClientIp, getUserAgent };
