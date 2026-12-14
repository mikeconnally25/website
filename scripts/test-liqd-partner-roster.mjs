import assert from "node:assert/strict";
import { parseLiqdPartnerPayload } from "../lib/leaderboard-handlers.js";

const nested = parseLiqdPartnerPayload({
  data: {
    from: "2026-12-01T00:00:00.000Z",
    to: "2027-01-01T00:00:00.000Z",
    players: [
      { username: "Alpha_1", wageredUsdc: "1200.5", ghosted: false },
      { user: { name: "bravo" }, wager: 80 },
      { player: "charlie", totalWagered: 15 },
      { username: "" },
    ],
  },
});

assert.equal(nested.source, "liqd-partner");
assert.deepEqual(
  nested.entries.map((entry) => entry.username),
  ["Alpha_1", "bravo", "charlie"]
);
assert.equal(nested.entries[0].wagered, 1200.5);
assert.equal(nested.entries[1].wagered, 80);
assert.equal(nested.periodStart, "2026-12-01T00:00:00.000Z");
assert.equal(nested.periodEnd, "2027-01-01T00:00:00.000Z");

const flat = parseLiqdPartnerPayload([
  "delta",
  { name: "echo", amount: 4 },
]);
assert.deepEqual(
  flat.entries.map((entry) => entry.username),
  ["delta", "echo"]
);

console.log("liqd partner roster parser ok");
