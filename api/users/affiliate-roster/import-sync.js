import { handleAffiliateRosterImportSync } from "../../../lib/user-handlers.js";

export default function handler(req, res) {
  if (req.method === "OPTIONS") {
    return handleAffiliateRosterImportSync(req, res);
  }

  if (req.method !== "POST") {
    res.statusCode = 405;
    return res.end("Method not allowed");
  }

  return handleAffiliateRosterImportSync(req, res);
}
