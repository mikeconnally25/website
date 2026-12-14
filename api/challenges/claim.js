import { handleChallengeClaim } from "../../lib/challenge-handlers.js";

export default function handler(req, res) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    return res.end("Method not allowed");
  }
  return handleChallengeClaim(req, res);
}
