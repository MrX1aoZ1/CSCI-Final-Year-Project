import PRESETS from "../lib/presets.js";
import { decodeFairness } from "../lib/nativeResult.js";
import { initialOrder, sincerePicks } from "../lib/roundRobin.js";
import { runMnw, runRoundRobin } from "../server/programs.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

for (const preset of PRESETS) {
  const mnw = await runMnw(preset.values);
  const expect = preset.expect;
  assert(mnw.exact === true, `${preset.id} should finish the exact search`);
  assert(mnw.pruned.assignment.join(",") === expect.assignment.join(","), `${preset.id} assignment ${mnw.pruned.assignment}`);
  assert(mnw.pruned.product === String(expect.product), `${preset.id} product ${mnw.pruned.product}`);
  assert(mnw.pruned.count === expect.count, `${preset.id} count`);
  assert(mnw.pruned.utilities.join(",") === expect.utilities.map(String).join(","), `${preset.id} utilities`);
  if (mnw.full) {
    assert(mnw.full.assignment.join(",") === mnw.pruned.assignment.join(","), `${preset.id} full assignment`);
  }
  assert(mnw.greedy.join(",") === expect.greedy.join(","), `${preset.id} greedy ${mnw.greedy}`);

  const order = initialOrder(preset.names.length);
  const round = await runRoundRobin({ values: preset.values, order, picks: [], mode: "all" });
  const expected = sincerePicks(preset.values, order);
  assert(JSON.stringify(round.picks) === JSON.stringify(expected), `${preset.id} sincere picks ${JSON.stringify(round.picks)}`);
  assert(round.complete && round.described.every((record) => record.favorite), `${preset.id} favorites`);
  assert(round.fairness && typeof round.fairness.ef1 === "boolean", `${preset.id} fairness`);
}

const rescue = {
  values: [
    [6, 5, 5],
    [5, 1, 1],
  ],
};
const bad = await runRoundRobin({
  values: rescue.values,
  order: [0, 1],
  picks: [{ user: 0, item: 1 }],
  mode: "check",
});
assert(bad.described[0].favorite === false, "rescue bad pick should not be a favorite");
assert(bad.described[0].better.join(",") === "0", `better items ${bad.described[0].better}`);

const crossed = await runRoundRobin({
  values: [
    [3, 1],
    [1, 3],
  ],
  order: [0, 1],
  picks: [
    { user: 0, item: 1 },
    { user: 1, item: 0 },
  ],
  mode: "check",
});
const crossedPareto = decodeFairness(crossed.fairness).pareto;
assert(crossedPareto.checked && crossedPareto.optimal === false, "crossed picks are not Pareto optimal");
assert(crossedPareto.assignment && crossedPareto.assignment.join(",") === "0,1", `crossed witness ${crossedPareto.assignment}`);
const sincere = await runRoundRobin({ values: rescue.values, order: [0, 1], picks: [], mode: "all" });
assert(decodeFairness(sincere.fairness).pareto.assignment === null, "a Pareto optimal outcome has no witness");

const flat = Array.from({ length: 6 }, (_, user) => Array.from({ length: 12 }, (_, item) => 4 + ((user + item) % 2)));
const fallback = await runMnw(flat, { limitMs: 300 });
assert(fallback.exact === false, "a flat 6x12 instance should run out of 300 ms");
assert(fallback.pruned.assignment.length === 12 && fallback.pruned.count === 6, `fallback ${fallback.pruned.assignment}`);
assert(fallback.approximation.cleared === true, "the approximation market should clear");
assert(fallback.approximation.prop1 === true, "the approximation should be Prop-1");
const fallbackProduct = fallback.pruned.utilities.reduce((total, utility) => total * BigInt(utility), 1n);
assert(fallback.pruned.product === String(fallbackProduct), `fallback product ${fallback.pruned.product}`);
assert(fallback.greedy.length === 12 && fallback.full === null, "fallback keeps the maximum total and skips the full search");

console.log("mnw.cpp, nsw_approx.cpp, and round_robin.py checks passed");
