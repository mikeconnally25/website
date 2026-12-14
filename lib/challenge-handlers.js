import { getSession } from "./session.js";
import {
  claimChallenge,
  createChallenge,
  listChallengesForViewer,
  setChallengeClosed,
} from "./challenges.js";

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function refuseCrossSiteWrite(req, res) {
  const site = String(req.headers["sec-fetch-site"] || "").toLowerCase();
  if (site && site !== "same-origin" && site !== "none") {
    sendJson(res, 403, { error: "Cross-site requests are not allowed." });
    return true;
  }
  return false;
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

export async function handleChallengesGet(req, res) {
  try {
    const session = await getSession(req);
    const payload = await listChallengesForViewer(session);
    sendJson(res, 200, payload);
  } catch (error) {
    sendJson(res, 500, {
      error: error.message || "Could not load challenges.",
    });
  }
}

export async function handleChallengeCreate(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;
  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const challenge = await createChallenge(body, session);
    sendJson(res, 200, { ok: true, challenge });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not add the challenge.",
    });
  }
}

export async function handleChallengeClose(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;
  const session = await getSession(req);
  if (!session?.isAdmin) {
    sendJson(res, 403, { error: "Admin access required." });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const challenge = await setChallengeClosed(body.id, body.closed !== false);
    sendJson(res, 200, { ok: true, challenge });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not update the challenge.",
    });
  }
}

export async function handleChallengeClaim(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;
  const session = await getSession(req);
  if (!session?.kickUserId) {
    sendJson(res, 401, { error: "Sign in with Kick first." });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const claim = await claimChallenge(body.id, session);
    sendJson(res, 200, { ok: true, claim });
  } catch (error) {
    sendJson(res, 400, {
      error: error.message || "Could not claim the challenge.",
    });
  }
}
