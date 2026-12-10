import { handleUsersUnlinkAllStake } from "../../lib/user-handlers.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Allow", "POST");
    return res.end("Method not allowed");
  }

  return handleUsersUnlinkAllStake(req, res);
}
