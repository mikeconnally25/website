import crypto from "crypto";

/**
 * Two separate admin systems:
 *
 * 1) Kick chat / bot commands — allowlist only (`isKickAdmin`).
 *    Regular Kick sign-in never uses this for website tools.
 *
 * 2) Website admin tools — ONLY a valid HMAC admin proof created after
 *    unlocking with ADMIN_ACCESS_KEY. Only Kick accounts on the website
 *    unlock allowlist (CaptainBonk + poopooloverboy by default) may see
 *    the Admin key option or unlock. Regular viewers cannot, even if they
 *    spoof the browser. Without the access key configured, website admin
 *    stays off for everyone.
 */

const DEFAULT_ADMIN_USERNAMES = [
  "captainbonk",
  "vzqie",
  "lautaro_arg12",
  "poopooloverboy",
];
const DEFAULT_ADMIN_USER_IDS = ["18635", "164078"];

/** Website Admin-key unlock — keep this tight (IDs preferred). */
const DEFAULT_WEBSITE_UNLOCK_USERNAMES = ["captainbonk", "poopooloverboy"];
const DEFAULT_WEBSITE_UNLOCK_USER_IDS = ["18635", "164078"];

function splitCsv(value) {
  return String(value || "")
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function getAdminUsernames() {
  const fromEnv = splitCsv(process.env.ADMIN_KICK_USERNAMES).map((value) =>
    value.toLowerCase()
  );

  return [...new Set([...DEFAULT_ADMIN_USERNAMES, ...fromEnv])];
}

function getAdminUserIds() {
  const fromEnv = splitCsv(process.env.ADMIN_KICK_USER_IDS);
  const broadcaster = String(process.env.KICK_BROADCASTER_USER_ID || "").trim();

  return [
    ...new Set([
      ...DEFAULT_ADMIN_USER_IDS,
      ...fromEnv,
      ...(broadcaster ? [broadcaster] : []),
    ]),
  ];
}

function getWebsiteUnlockUsernames() {
  const fromEnv = splitCsv(process.env.ADMIN_UNLOCK_KICK_USERNAMES).map(
    (value) => value.toLowerCase()
  );
  if (fromEnv.length) return [...new Set(fromEnv)];
  return [...DEFAULT_WEBSITE_UNLOCK_USERNAMES];
}

function getWebsiteUnlockUserIds() {
  const fromEnv = splitCsv(process.env.ADMIN_UNLOCK_KICK_USER_IDS);
  if (fromEnv.length) return [...new Set(fromEnv)];
  return [...DEFAULT_WEBSITE_UNLOCK_USER_IDS];
}

function readKickProfile(kickProfile) {
  if (!kickProfile || typeof kickProfile !== "object") {
    return { username: "", userId: "" };
  }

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

  return { username, userId };
}

/** Kick chat / bot allowlist. Never grants website admin by itself. */
export function isKickAdmin(kickProfile) {
  const { username, userId } = readKickProfile(kickProfile);
  if (!username && !userId) return false;

  return (
    (userId && getAdminUserIds().includes(userId)) ||
    (username && getAdminUsernames().includes(username))
  );
}

/**
 * Who may see Admin key / unlock website admin.
 * Defaults to CaptainBonk (18635) + poopooloverboy (164078) only.
 */
export function canUnlockWebsiteAdmin(kickProfile) {
  const { username, userId } = readKickProfile(kickProfile);
  if (!username && !userId) return false;

  return (
    (userId && getWebsiteUnlockUserIds().includes(userId)) ||
    (username && getWebsiteUnlockUsernames().includes(username))
  );
}

/** True when ADMIN_ACCESS_KEY is configured for website unlock. */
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
 * Website session admin gate — unlock allowlist + key proof only.
 * Regular Kick sign-in never returns true. Allowlist alone never returns true.
 */
export function sessionHasAdminAccess(session) {
  if (!session || typeof session !== "object") return false;
  if (!adminAccessKeyRequired()) return false;

  const allowlisted = canUnlockWebsiteAdmin({
    name: session.username,
    username: session.username,
    user_id: session.kickUserId,
    kickUserId: session.kickUserId,
  });
  if (!allowlisted) return false;

  return verifyAdminProof(session.kickUserId, session.adminProof);
}
