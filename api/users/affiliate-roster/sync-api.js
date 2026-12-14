import { handleAffiliateRosterSyncApi } from "../../../lib/user-handlers.js";

export default function handler(req, res) {
  if (req.method === "POST") {
    return handleAffiliateRosterSyncApi(req, res);
  }

  res.statusCode = 405;
  return res.end("Method not allowed");
}
