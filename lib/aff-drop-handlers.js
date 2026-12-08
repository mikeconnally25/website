import { getSession } from "./session.js";
import {
  clearAffDropCurrent,
  getAffDropStatus,
  maybeRunAffDropBot,
  setAffDropEnabled,
} from "./aff-drop-bot.js";

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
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

/** Block cross-site state-changing requests when Sec-Fetch-Site is present. */
function refuseCrossSiteWrite(req, res) {
  const site = String(req.headers["sec-fetch-site"] || "").toLowerCase();
  if (site && site !== "same-origin" && site !== "none") {
    sendJson(res, 403, { error: "Cross-site requests are not allowed." });
    return true;
  }
  return false;
}

export async function handleAffDropStatus(req, res) {
  try {
    const status = await getAffDropStatus();
    sendJson(res, 200, { ok: true, ...status });
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not load AFF drop status.",
    });
  }
}

export async function handleAffDropToggle(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;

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
    const status = await setAffDropEnabled(Boolean(body.enabled));
    sendJson(res, 200, {
      ok: true,
      ...status,
      message: status.enabled
        ? "AFF drop bot on — random AFF chatter from the last 10 seconds, next roll in 5–25 minutes while live."
        : "AFF drop bot off.",
    });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not update AFF drop bot.",
    });
  }
}

export async function handleAffDropPick(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;

  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const result = await maybeRunAffDropBot({ force: true });
    if (!result.ok) {
      sendJson(res, 400, {
        error:
          result.reason === "no-eligible"
            ? "No AFF chatters active in the last 10 seconds. They need the AFF pill and a fresh Kick chat message."
            : result.reason || "Could not pick a winner.",
        ...result,
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      pick: result.pick,
      chatMessage: result.chatMessage,
      ...result.status,
      message: `@${result.pick.username} wins $${result.pick.amount}`,
    });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not run AFF drop pick.",
    });
  }
}

/**
 * Public tick used by the OBS overlay when the countdown hits zero.
 * Only rolls if the bot is enabled and due — never force-picks.
 */
export async function handleAffDropTick(req, res) {
  try {
    const result = await maybeRunAffDropBot({ force: false });
    const status = result.status || (await getAffDropStatus());
    sendJson(res, 200, {
      ok: Boolean(result.ok),
      reason: result.reason || null,
      pick: result.pick || null,
      chatMessage: result.chatMessage || null,
      ...status,
    });
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not tick AFF drop bot.",
    });
  }
}

export async function handleAffDropClear(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;

  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const status = await clearAffDropCurrent();
    sendJson(res, 200, {
      ok: true,
      ...status,
      message: "Cleared the AFF drop overlay winner.",
    });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not clear AFF drop.",
    });
  }
}
