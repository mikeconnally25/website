import { refreshAffiliateRosterFromPartner, getLiqdAffKey } from "../../lib/leaderboard-handlers.js";
import { syncAffiliateBadgesFromRoster } from "../../lib/users.js";

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function isAuthorized(req) {
  const secret = String(process.env.CRON_SECRET || "").trim();
  const auth = String(req.headers.authorization || "");
  const vercelCron = Boolean(req.headers["x-vercel-cron"]);

  if (process.env.VERCEL === "1") {
    if (secret && auth === `Bearer ${secret}`) return true;
    return vercelCron;
  }

  if (secret) {
    return auth === `Bearer ${secret}`;
  }
  return true;
}

export default async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    return res.end("Method not allowed");
  }

  if (!isAuthorized(req)) {
    return sendJson(res, 401, { error: "Unauthorized." });
  }

  if (!getLiqdAffKey()) {
    return sendJson(res, 200, { ok: true, skipped: true, reason: "LIQD_AFF is not set." });
  }

  try {
    const roster = await refreshAffiliateRosterFromPartner();
    let badgesUpdated = 0;
    try {
      const badgeSync = await syncAffiliateBadgesFromRoster(roster);
      badgesUpdated = badgeSync.updatedCount || 0;
    } catch (error) {
      console.error("LIQD roster badge sync failed:", error.message);
    }
    sendJson(res, 200, {
      ok: true,
      count: roster.entries.length,
      source: roster.source,
      updatedAt: roster.updatedAt,
      badgesUpdated,
    });
  } catch (error) {
    console.error("LIQD roster cron failed:", error.message);
    sendJson(res, 500, {
      error: error.message || "Could not refresh the LIQD roster.",
    });
  }
}
