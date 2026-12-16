import {
  buildAuthorizeUrl,
  createPkcePair,
  exchangeCodeForToken,
  fetchKickUser,
} from "../lib/kick-auth.js";
import { ensureKickConfig, getKickConfig } from "../lib/config.js";
import {
  adminAccessKeyRequired,
  createAdminProof,
  isKickAdmin,
  sessionHasAdminAccess,
  verifyAdminAccessKey,
} from "../lib/admins.js";
import {
  appendSetCookies,
  buildSessionCookie,
  clearCookie,
  clearSession,
  consumeOAuthState,
  createOAuthCookie,
  createSignedOAuthState,
  getBotOAuthState,
  getOAuthState,
  getRawSession,
} from "../lib/session.js";

import {
  ensureUserRecord,
  getUserByKickId,
  maybeUnlinkAllStakeUsernamesMigration,
  setUserBanned,
  upsertKickUser,
  withLiveUserBadges,
} from "../lib/users.js";
import { getClientGeo, getClientIp, getUserAgent } from "../lib/client-ip.js";
import { detectVpnOrProxy, getVpnBlockMessage } from "../lib/vpn-check.js";
import { handleKickBotCallback } from "./kick-bot-auth-handlers.js";

function buildBonusHuntBotRedirect(params) {
  const url = new URL("/bonus-hunt/", "http://local");
  Object.entries(params).forEach(([key, value]) => {
    url.searchParams.set(key, value);
  });
  return `${url.pathname}${url.search}`;
}

function redirect(res, location, cookies) {
  if (cookies) {
    appendSetCookies(res, cookies);
  }
  res.statusCode = 302;
  res.setHeader("Location", location);
  res.end();
}

function requestHostname(req) {
  return String(req.headers.host || "")
    .split(",")[0]
    .trim()
    .replace(/:\d+$/, "")
    .toLowerCase();
}

/**
 * Kick's registered redirect is the other Vercel project. That project does
 * not share this site's sign-in secret, so forward the callback home.
 */
function bounceOAuthToPublicSite(req, res) {
  const host = requestHostname(req);
  if (!host.endsWith(".vercel.app")) return false;

  const incoming = new URL(req.url, "https://local");
  if (
    !incoming.searchParams.get("code") &&
    !incoming.searchParams.get("state") &&
    !incoming.searchParams.get("error")
  ) {
    return false;
  }

  const dest = new URL("/api/auth/callback", "https://www.CaptainBonk.com");
  for (const [key, value] of incoming.searchParams) {
    dest.searchParams.append(key, value);
  }
  redirect(res, dest.toString());
  return true;
}

function authErrorMessage({ code, state, oauth }) {
  if (!code) {
    return "Kick did not return an authorization code. Check that your redirect URI matches exactly in Kick developer settings.";
  }
  if (!state) {
    return "Kick did not return OAuth state. Try signing in again.";
  }
  if (!oauth) {
    return "Sign-in could not be verified. Please try again.";
  }
  return "Missing authorization data";
}

function sanitizeReturnTo(value) {
  if (!value || typeof value !== "string") return "/";
  if (!value.startsWith("/") || value.startsWith("//")) return "/";
  try {
    const url = new URL(value, "http://local");
    if (url.origin !== "http://local") return "/";
    url.searchParams.delete("auth");
    url.searchParams.delete("message");
    url.searchParams.delete("kickBot");
    const qs = url.searchParams.toString();
    return `${url.pathname}${qs ? `?${qs}` : ""}`;
  } catch {
    return "/";
  }
}

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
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
  if (req.body && typeof req.body === "object") return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function buildAuthSessionPayload(
  session,
  { isAdmin, adminProof = null, username, profilePicture } = {}
) {
  return {
    kickUserId: session.kickUserId,
    username: username || session.username,
    profilePicture: profilePicture || session.profilePicture,
    isNew: Boolean(session.isNew),
    isAdmin: Boolean(isAdmin),
    ...(adminProof ? { adminProof } : {}),
  };
}

function buildAuthRedirect(returnTo, params) {
  const path = sanitizeReturnTo(returnTo);
  const url = new URL(path, "http://local");
  Object.entries(params).forEach(([key, val]) => {
    url.searchParams.set(key, val);
  });
  return `${url.pathname}${url.search}`;
}

export async function handleLogin(req, res) {
  const config = getKickConfig(req);
  ensureKickConfig(config);

  const loginUrl = new URL(req.url, config.baseUrl);
  const returnTo = sanitizeReturnTo(loginUrl.searchParams.get("returnTo"));

  const { codeVerifier, codeChallenge } = createPkcePair();
  // Signed state carries PKCE verifier so callbacks work without cookies/Redis.
  const state = await createSignedOAuthState({
    codeVerifier,
    returnTo,
    kind: "user",
  });

  const oauthCookie = await createOAuthCookie({ state, codeVerifier, returnTo });

  const authorizeUrl = buildAuthorizeUrl({
    clientId: config.clientId,
    redirectUri: config.redirectUri,
    scopes: ["user:read"],
    state,
    codeChallenge,
  });

  redirect(res, authorizeUrl, [oauthCookie, clearCookie("kick_bot_oauth")]);
}

export async function handleCallback(req, res) {
  const config = getKickConfig(req);
  ensureKickConfig(config);

  const url = new URL(req.url, config.baseUrl);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");
  const errorDescription = url.searchParams.get("error_description");

  if (bounceOAuthToPublicSite(req, res)) {
    return;
  }

  const oauth = await getOAuthState(req, state);
  const botOAuth = await getBotOAuthState(req, state);

  const returnTo = sanitizeReturnTo(oauth?.returnTo);

  if (error) {
    if (botOAuth) {
      redirect(
        res,
        buildBonusHuntBotRedirect({
          kickBot: "error",
          message: errorDescription || error,
        }),
        clearCookie("kick_bot_oauth")
      );
      return;
    }

    redirect(
      res,
      buildAuthRedirect(returnTo, {
        auth: "error",
        message: errorDescription || error,
      })
    );
    return;
  }

  if (botOAuth && state === botOAuth.state) {
    return handleKickBotCallback(req, res, { code, state, oauth: botOAuth });
  }

  if (!code || !state || !oauth) {
    redirect(
      res,
      buildAuthRedirect(returnTo, {
        auth: "error",
        message: authErrorMessage({ code, state, oauth }),
      })
    );
    return;
  }

  if (state !== oauth.state) {
    redirect(
      res,
      buildAuthRedirect(returnTo, {
        auth: "error",
        message: "Invalid OAuth state",
      })
    );
    return;
  }

  try {
    const tokens = await exchangeCodeForToken({
      code,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: config.redirectUri,
      codeVerifier: oauth.codeVerifier,
    });

    const kickUser = await fetchKickUser(tokens.access_token);
    const kickUserId = String(
      kickUser?.user_id ?? kickUser?.id ?? kickUser?.userId ?? ""
    );
    const adminLogin = isKickAdmin(kickUser);

    if (kickUserId) {
      const existing = await getUserByKickId(kickUserId);
      if (existing?.banned && !adminLogin) {
        const altMessage =
          String(existing.banReason || "") === "alt"
            ? "This account was permanently banned as an alt. It cannot register or sign in again."
            : "This account has been banned.";
        await consumeOAuthState(state);
        redirect(
          res,
          buildAuthRedirect(oauth.returnTo, {
            auth: "error",
            message: altMessage,
          }),
          clearCookie("kick_oauth")
        );
        return;
      }
      if (existing?.banned && adminLogin) {
        await setUserBanned(kickUserId, false);
      }
    }

    if (!adminLogin) {
      const vpn = await detectVpnOrProxy(getClientIp(req));
      if (vpn.blocked) {
        await consumeOAuthState(state);
        redirect(
          res,
          buildAuthRedirect(oauth.returnTo, {
            auth: "error",
            message: vpn.message || getVpnBlockMessage(),
          }),
          clearCookie("kick_oauth")
        );
        return;
      }
    }

    const geo = getClientGeo(req);
    try {
      await maybeUnlinkAllStakeUsernamesMigration();
    } catch (error) {
      console.error("LIQD username unlink migration failed:", error.message);
    }

    const user = await upsertKickUser(kickUser, {
      ip: getClientIp(req),
      userAgent: getUserAgent(req),
      city: geo?.city || null,
      region: geo?.region || null,
      country: geo?.country || null,
    });

    if (user?.banned && !isKickAdmin(kickUser)) {
      const altMessage =
        String(user.banReason || "") === "alt"
          ? "This account was permanently banned as an alt. It cannot register or sign in again."
          : "This account has been banned.";
      await consumeOAuthState(state);
      redirect(
        res,
        buildAuthRedirect(oauth.returnTo, {
          auth: "error",
          message: altMessage,
        }),
        clearCookie("kick_oauth")
      );
      return;
    }

    if (user?.banned && isKickAdmin(kickUser)) {
      await setUserBanned(user.kickUserId, false);
    }

    // Website admin requires ADMIN_ACCESS_KEY unlock when configured.
    // Kick chat/bot commands still use the allowlist via isKickAdmin().
    const allowlisted = isKickAdmin(kickUser);
    const sessionCookie = await buildSessionCookie({
      kickUserId: user.kickUserId,
      username: user.username,
      profilePicture: user.profilePicture,
      isNew: user.isNew,
      isAdmin: allowlisted && !adminAccessKeyRequired(),
    });

    const redirectFlag = user.isNew ? "created" : "signed-in";
    await consumeOAuthState(state);

    // New accounts — and any sign-in still missing LIQD — finish setup first.
    const needsLIQDLink = Boolean(
      user.isNew || !String(user.stakeUsername || "").trim()
    );
    if (needsLIQDLink) {
      const next = sanitizeReturnTo(oauth.returnTo);
      const linkUrl = new URL("/link-liqd/", "http://local");
      linkUrl.searchParams.set("auth", redirectFlag);
      if (
        next &&
        next !== "/" &&
        next !== "/link-liqd" &&
        next !== "/link-liqd/" &&
        !next.startsWith("/link-liqd?")
      ) {
        linkUrl.searchParams.set("returnTo", next);
      }
      redirect(res, `${linkUrl.pathname}${linkUrl.search}`, [
        sessionCookie,
        clearCookie("kick_oauth"),
      ]);
      return;
    }

    redirect(res, buildAuthRedirect(oauth.returnTo, { auth: redirectFlag }), [
      sessionCookie,
      clearCookie("kick_oauth"),
    ]);
  } catch (err) {
    console.error("OAuth callback failed:", err);
    redirect(
      res,
      buildAuthRedirect(oauth.returnTo, {
        auth: "error",
        message: err.message,
      })
    );
  }
}

export async function handleMe(req, res) {
  const session = await getRawSession(req);

  if (!session) {
    res.statusCode = 401;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ authenticated: false }));
    return;
  }

  try {
    await maybeUnlinkAllStakeUsernamesMigration();
  } catch (error) {
    console.error("LIQD username unlink migration failed:", error.message);
  }

  const storedUser = await getUserByKickId(session.kickUserId);
  const sessionIsAdmin = sessionHasAdminAccess(session);
  const canUnlockAdmin =
    adminAccessKeyRequired() &&
    !sessionIsAdmin &&
    isKickAdmin({
      name: session.username,
      username: session.username,
      user_id: session.kickUserId,
      kickUserId: session.kickUserId,
    });

  if (storedUser?.banned && sessionIsAdmin) {
    await setUserBanned(session.kickUserId, false);
  } else if (storedUser?.banned) {
    clearSession(res);
    res.statusCode = 401;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        authenticated: false,
        error: "This account has been banned.",
      })
    );
    return;
  }

  const { isParticipationBlocked } = await import("./users.js");
  if (await isParticipationBlocked(session.kickUserId)) {
    clearSession(res);
    res.statusCode = 401;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        authenticated: false,
        error: "This account is blocked and cannot participate.",
      })
    );
    return;
  }

  try {
    await ensureUserRecord({
      kickUserId: session.kickUserId,
      username: session.username,
      profilePicture: session.profilePicture,
    });
  } catch (err) {
    console.error("Could not persist user record:", err);
  }

  const refreshedUser = (await getUserByKickId(session.kickUserId)) || storedUser;
  const user = await withLiveUserBadges({
    ...session,
    stakeUsername: refreshedUser?.stakeUsername ?? null,
    stakeLinkedAt: refreshedUser?.stakeLinkedAt ?? null,
    stakeCodeVerified: refreshedUser?.stakeCodeVerified ?? false,
    stakeCodeVerifiedAt: refreshedUser?.stakeCodeVerifiedAt ?? null,
    affGranted: Boolean(refreshedUser?.affGranted),
    isAdmin: sessionIsAdmin,
  });

  // Sliding session: extend cookie so active users stay signed in.
  try {
    const sessionCookie = await buildSessionCookie(
      buildAuthSessionPayload(session, {
        isAdmin: sessionIsAdmin,
        adminProof: sessionIsAdmin ? session.adminProof : null,
        username: user.username || session.username,
        profilePicture: user.profilePicture || session.profilePicture,
      })
    );
    appendSetCookies(res, sessionCookie);
  } catch (err) {
    console.error("Could not refresh session cookie:", err.message);
  }

  const needsStakeLink = !String(user.stakeUsername || "").trim();

  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.end(
    JSON.stringify({
      authenticated: true,
      needsStakeLink,
      adminKeyRequired: adminAccessKeyRequired(),
      canUnlockAdmin,
      user: {
        ...user,
        isAdmin: sessionIsAdmin,
        canUnlockAdmin,
        needsStakeLink,
        isNew: Boolean(session.isNew),
      },
    })
  );
}

export async function handleAdminUnlock(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;

  if (!adminAccessKeyRequired()) {
    sendJson(res, 400, {
      error: "Admin access key is not configured on the server.",
    });
    return;
  }

  const session = await getRawSession(req);
  if (!session?.kickUserId) {
    sendJson(res, 401, { error: "Sign in with Kick first." });
    return;
  }

  if (
    !isKickAdmin({
      name: session.username,
      username: session.username,
      user_id: session.kickUserId,
      kickUserId: session.kickUserId,
    })
  ) {
    sendJson(res, 403, { error: "Admin access denied." });
    return;
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch {
    sendJson(res, 400, { error: "Invalid JSON body." });
    return;
  }

  if (!verifyAdminAccessKey(body?.key)) {
    sendJson(res, 403, { error: "Invalid admin key." });
    return;
  }

  const adminProof = createAdminProof(session.kickUserId);
  if (!adminProof) {
    sendJson(res, 500, { error: "Could not create admin proof." });
    return;
  }

  try {
    const sessionCookie = await buildSessionCookie(
      buildAuthSessionPayload(session, { isAdmin: true, adminProof })
    );
    appendSetCookies(res, sessionCookie);
  } catch (err) {
    sendJson(res, 500, { error: err.message || "Could not unlock admin." });
    return;
  }

  sendJson(res, 200, { ok: true, isAdmin: true });
}

export async function handleAdminLock(req, res) {
  if (refuseCrossSiteWrite(req, res)) return;

  const session = await getRawSession(req);
  if (!session?.kickUserId) {
    sendJson(res, 401, { error: "Sign in with Kick first." });
    return;
  }

  try {
    const sessionCookie = await buildSessionCookie(
      buildAuthSessionPayload(session, { isAdmin: false, adminProof: null })
    );
    appendSetCookies(res, sessionCookie);
  } catch (err) {
    sendJson(res, 500, { error: err.message || "Could not lock admin." });
    return;
  }

  sendJson(res, 200, { ok: true, isAdmin: false });
}

export async function handleLogout(req, res) {
  clearSession(res);
  res.statusCode = 200;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify({ ok: true }));
}
