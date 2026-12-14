import {
  handleChallengeCreate,
  handleChallengesGet,
} from "../../lib/challenge-handlers.js";

export default function handler(req, res) {
  if (req.method === "GET") {
    return handleChallengesGet(req, res);
  }
  if (req.method === "POST") {
    return handleChallengeCreate(req, res);
  }

  res.statusCode = 405;
  return res.end("Method not allowed");
}
