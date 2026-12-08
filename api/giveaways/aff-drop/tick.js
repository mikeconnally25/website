import { handleAffDropTick } from "../../../lib/aff-drop-handlers.js";

export default function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    return res.end("Method not allowed");
  }

  return handleAffDropTick(req, res);
}
