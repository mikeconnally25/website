const KICK_USERNAME = "captainbonk";
const KICK_CHANNEL_URL = `https://kick.com/api/v2/channels/${KICK_USERNAME}`;
const WEB_VIDEOS_URL = (channelId) =>
  `https://web.kick.com/api/v1/channels/${channelId}/videos`;
const WEB_VIDEO_URL = (channelId, videoId) =>
  `https://web.kick.com/api/v1/channels/${channelId}/videos/${videoId}`;

const CACHE_TTL_MS = 60 * 1000;
let cached = null;
let cachedAt = 0;
let inFlight = null;

function kickHeaders() {
  return {
    Accept: "application/json",
    "User-Agent":
      "Mozilla/5.0 (compatible; CaptainBonkSite/1.0; +https://www.captainbonk.com)",
    Referer: `https://kick.com/${KICK_USERNAME}`,
    Origin: "https://kick.com",
  };
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: kickHeaders(),
    cache: "no-store",
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Kick request failed (HTTP ${response.status}).`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Kick returned invalid JSON.");
  }
}

function videoList(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.videos)) return payload.videos;
  return [];
}

function isPlayableVod(entry) {
  if (!entry || typeof entry !== "object") return false;
  if (entry.is_live) return false;
  if (String(entry.status || "").toLowerCase() !== "public") return false;
  const source = String(entry.recording_url || entry.source || "").trim();
  return Boolean(source);
}

function toPublicVod(entry) {
  const source = String(entry.recording_url || entry.source || "").trim();
  return {
    id: entry.id || null,
    source,
    session_title: entry.title || entry.session_title || "Latest VOD",
    start_time: entry.start_time || entry.created_at || null,
    duration: entry.duration || null,
    thumbnail: entry.thumbnail || null,
  };
}

async function resolveChannelId() {
  const channel = await fetchJson(KICK_CHANNEL_URL);
  const id = channel?.id;
  if (!id) throw new Error("Could not resolve Kick channel id.");
  return { id, livestream: channel.livestream || null };
}

async function enrichRecordingUrl(channelId, entry) {
  if (String(entry?.recording_url || entry?.source || "").trim()) {
    return entry;
  }
  const detail = await fetchJson(WEB_VIDEO_URL(channelId, entry.id));
  const data = detail?.data && typeof detail.data === "object" ? detail.data : detail;
  return { ...entry, ...data };
}

async function loadLatestVod() {
  const { id: channelId, livestream } = await resolveChannelId();
  if (livestream) {
    return { live: true, livestream, vod: null };
  }

  const listed = videoList(await fetchJson(WEB_VIDEOS_URL(channelId)))
    .filter((entry) => entry && !entry.is_live && String(entry.status || "").toLowerCase() === "public")
    .sort((a, b) => String(b.start_time || "").localeCompare(String(a.start_time || "")));

  for (const entry of listed.slice(0, 5)) {
    try {
      const full = await enrichRecordingUrl(channelId, entry);
      if (isPlayableVod(full)) {
        return { live: false, livestream: null, vod: toPublicVod(full) };
      }
    } catch {
      // Try the next public VOD if Kick withholds a recording URL.
    }
  }

  return { live: false, livestream: null, vod: null };
}

export async function getKickPlayback() {
  const now = Date.now();
  if (cached && now - cachedAt < CACHE_TTL_MS) {
    return cached;
  }
  if (inFlight) return inFlight;

  inFlight = (async () => {
    try {
      const value = await loadLatestVod();
      cached = value;
      cachedAt = Date.now();
      return value;
    } finally {
      inFlight = null;
    }
  })();

  return inFlight;
}

export async function handleKickVodGet(_req, res) {
  try {
    const playback = await getKickPlayback();
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.setHeader(
      "Cache-Control",
      "public, max-age=0, s-maxage=60, stale-while-revalidate=60"
    );
    res.end(
      JSON.stringify({
        live: Boolean(playback.live),
        vod: playback.vod,
      })
    );
  } catch (error) {
    res.statusCode = 502;
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.end(
      JSON.stringify({
        error: error.message || "Could not load Kick VOD.",
        live: false,
        vod: null,
      })
    );
  }
}
