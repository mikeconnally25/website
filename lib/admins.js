import crypto from "crypto";

/**
 * Admin access:
 * - Kick chat / bot commands: allowlist only (usernames / user IDs from env).
 * - Website session admin: when ADMIN_ACCESS_KEY is set, require a valid
 *   HMAC admin proof created only after unlocking with that key. The proof
 *   cannot be forged with SESSION_SECRET alone.
 */

const DEFAULT_ADMIN_USERNAMES = [
  "captainbonk",
  "vzqie",
  "lautaro_arg12",
  "poopooloverboy",
];
const DEFAULT_ADMIN_USER_IDS = ["18635"];

function getAdminUsernames() {
  const fromEnv = String(process.env.ADMIN_KICK_USERNAMES || "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  return [...new Set([...DEFAULT_ADMIN_USERNAMES, ...fromEnv])];
}

function getAdminUserIds() {
  const fromEnv = String(process.env.ADMIN_KICK_USER_IDS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  const broadcaster = String(process.env.KICK_BROADCASTER_USER_ID || "").trim();

  return [
    ...new Set([
      ...DEFAULT_ADMIN_USER_IDS,
      ...fromEnv,
      ...(broadcaster ? [broadcaster] : []),
    ]),
  ];
}

export function isKickAdmin(kickProfile) {
  if (!kickProfile || typeof kickProfile !== "object") return false;

  const username = String(
    kickProfile.name || kickProfile.username || ""
  )
    .trim()
    .toLowerCase();
  const userId = String(
    kickProfile.user_id ||
      kickProfile.kickUserId ||
      kickProfile.id ||
      kickProfile.userId ||
      ""
  ).trim();

  return (
    (userId && getAdminUserIds().includes(userId)) ||
    (username && getAdminUsernames().includes(username))
  );
}

/** True when website admin elevation requires the encrypted access key. */
export function adminAccessKeyRequired() {
  return Boolean(String(process.env.ADMIN_ACCESS_KEY || "").trim());
}

function getAdminAccessKey() {
  return String(process.env.ADMIN_ACCESS_KEY || "").trim();
}

function timingSafeEqualText(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length) {
    // Still compare to keep timing flatter on length mismatch.
    crypto.timingSafeEqual(left, left);
    return false;
  }
  return crypto.timingSafeEqual(left, right);
}

/** Constant-time check of the admin unlock key from env. */
export function verifyAdminAccessKey(rawKey) {
  const expected = getAdminAccessKey();
  if (!expected) return false;
  return timingSafeEqualText(String(rawKey || "").trim(), expected);
}

function adminProofMaterial(kickUserId) {
  return `admin:v1:${String(kickUserId || "").trim()}`;
}

/**
 * HMAC proof bound to ADMIN_ACCESS_KEY + Kick user id.
 * Stored in the signed session cookie after a successful unlock.
 */
export function createAdminProof(kickUserId) {
  const key = getAdminAccessKey();
  const id = String(kickUserId || "").trim();
  if (!key || !id) return null;
  return crypto
    .createHmac("sha256", key)
    .update(adminProofMaterial(id))
    .digest("hex");
}

export function verifyAdminProof(kickUserId, proof) {
  const expected = createAdminProof(kickUserId);
  if (!expected || !proof) return false;
  return timingSafeEqualText(String(proof), expected);
}

/**
 * Website session admin gate.
 * - With ADMIN_ACCESS_KEY: allowlisted account + valid HMAC proof only.
 * - Without key (local/dev): allowlist or legacy session.isAdmin flag.
 */
export function sessionHasAdminAccess(session) {
  if (!session || typeof session !== "object") return false;

  const profile = {
    name: session.username,
    username: session.username,
    user_id: session.kickUserId,
    kickUserId: session.kickUserId,
  };
  const allowlisted = isKickAdmin(profile);

  if (adminAccessKeyRequired()) {
    return (
      allowlisted &&
      verifyAdminProof(session.kickUserId, session.adminProof)
    );
  }

  return Boolean(session.isAdmin) || allowlisted;
}
