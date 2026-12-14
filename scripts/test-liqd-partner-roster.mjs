import assert from "node:assert/strict";
import { parseLiqdPartnerPayload } from "../lib/leaderboard-handlers.js";

const nested = parseLiqdPartnerPayload({
  data: {
    leaderboard: [
      { rank: 1, username: "Alpha_1", wagered: 1200 },
      { user: { name: "bravo" }, wager: 80 },
      { player: "charlie", totalWagered: 15 },
      { username: "" },
    ],
    periodStart: "2026-12-01",
    periodEnd: "2026-12-31",
  },
});

assert.equal(nested.source, "liqd-partner");
assert.deepEqual(
  nested.entries.map((entry) => entry.username),
  ["Alpha_1", "bravo", "charlie"]
);
assert.equal(nested.entries[0].wagered, 1200);
assert.equal(nested.entries[1].wagered, 80);
assert.equal(nested.periodStart, "2026-12-01");
assert.equal(nested.periodEnd, "2026-12-31");

const flat = parseLiqdPartnerPayload([
  "delta",
  { name: "echo", amount: 4 },
]);
assert.deepEqual(
  flat.entries.map((entry) => entry.username),
  ["delta", "echo"]
);

console.log("liqd partner roster parser ok");
