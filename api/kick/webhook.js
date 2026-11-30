import {
  handleKickWebhook,
  handleKickWebhookFetch,
} from "../../lib/kick-webhook.js";

export const config = {
  api: {
    bodyParser: false,
  },
};

function isWebRequest(req) {
  return Boolean(
    req &&
      typeof req === "object" &&
      typeof req.text === "function" &&
      typeof req.headers?.get === "function"
  );
}

async function handler(req, res) {
  // Prefer Web Request (raw body via request.text()) when the runtime provides it.
  if (isWebRequest(req)) {
    return handleKickWebhookFetch(req);
  }
  return handleKickWebhook(req, res);
}

// Platforms that look for the Web fetch export.
handler.fetch = handleKickWebhookFetch;

export default handler;
