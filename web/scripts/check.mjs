import { SEED_EXAMPLES } from "../lib/seedExamples.js";
import PRESETS, { MNW_PRESETS, RR_PRESETS } from "../lib/presets.js";
import {
  anotherMaxSumAssignment,
  anotherNashAssignment,
  dominates,
  enumerate,
  envy,
  maxSumAssignment,
  moveEffects,
  nashKey,
  paretoImprovement,
  utilitiesOf,
} from "../lib/bundles.js";
import { describeCommitted, describeImprovement, describeMove } from "../lib/narration.js";
import { assignmentFromPicks, compareBlockReason, favoriteItem, favoriteRankItem, finishRankPicks, sincerePicks } from "../lib/roundRobin.js";
import { chooseRule, ranksToValues, validateEntry } from "../lib/elicit.js";
import { geometricGap, orderRange, scoreSpread } from "../lib/compare.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

for (const preset of PRESETS) {
  const expect = preset.expect;
  const greedy = maxSumAssignment(preset.values);
  assert(greedy.join(",") === expect.greedy.join(","), `${preset.id} greedy ${greedy}`);
  assert(envy(preset.values, expect.assignment).ef1 === expect.ef1, `${preset.id} ef1`);
  assert(envy(preset.values, greedy).ef1 === expect.greedyEf1, `${preset.id} greedy ef1`);
}

function paretoOptimal(values, assignment) {
  const cloud = enumerate(values);
  assert(cloud, "this example should be small enough to list");
  const target = utilitiesOf(values, assignment);
  return !cloud.points.some((point) => dominates(point.utilities, target));
}

const examples = [
  { title: "ef-po", valuations: [[8, 2], [3, 5]], assignment: [0, 1], ef: true, ef1: true, po: true },
  { title: "ef1-po", valuations: [[1, 1, 1], [1, 1, 1]], assignment: [0, 0, 1], ef: false, ef1: true, po: true },
  { title: "ef1-not-po", valuations: [[3, 1], [1, 3]], assignment: [1, 0], ef: false, ef1: true, po: false },
  { title: "not-ef1-po", valuations: [[5, 4, 3], [5, 4, 3]], assignment: [0, 0, 0], ef: false, ef1: false, po: true },
];

for (const example of examples) {
  const report = envy(example.valuations, example.assignment);
  assert((report.pairs.length === 0) === example.ef, `${example.title} ef ${report.pairs.length === 0}`);
  assert(report.ef1 === example.ef1, `${example.title} ef1 ${report.ef1}`);
  assert(paretoOptimal(example.valuations, example.assignment) === example.po, `${example.title} po`);
}

const rescue = [
  [6, 5, 5],
  [5, 1, 1],
];
assert(favoriteItem(rescue, 0, [0, 1, 2]) === 0, "A prefers the poster");
const sincere = sincerePicks(rescue, [0, 1]);
assert(assignmentFromPicks(3, sincere).join(",") === "0,1,0", `sincere assignment ${assignmentFromPicks(3, sincere)}`);
assert(envy(rescue, assignmentFromPicks(3, sincere)).ef1 === true, "sincere rescue round-robin is EF1");

const lex = PRESETS[0].values;
const lexPicks = sincerePicks(lex, [0, 1]);
const lexAssignment = assignmentFromPicks(3, lexPicks);
assert(envy(lex, lexAssignment).ef1 === true, "sincere lex round-robin is EF1");

const lexGreedy = envy(lex, [0, 0, 0]);
const lexMnw = envy(lex, [0, 0, 1]);
assert(lexGreedy.pairs.length === 1 && lexGreedy.pairs[0].from === 1 && lexGreedy.pairs[0].to === 0, "lex greedy arrow");
assert(lexGreedy.pairs[0].repaired === false, "lex greedy arrow survives");
assert(lexMnw.pairs.length === 1 && lexMnw.pairs[0].repaired === true, "lex mnw arrow clears");

const lexExpect = PRESETS[0].expect;
const lexSolved = {
  assignment: lexExpect.assignment,
  count: lexExpect.count,
  product: BigInt(lexExpect.product),
  utilities: lexExpect.utilities.map((value) => BigInt(value)),
};
const lexCloud = enumerate(lex);
const opening = describeCommitted({
  names: ["A", "B"],
  values: lex,
  assignment: [0, 0, 0],
  optimal: lexSolved,
  greedy: [0, 0, 0],
  cloud: lexCloud,
  pairs: lexGreedy.pairs,
  ef1: false,
});
assert(opening.includes("This is not the allocation the rule chose"), opening);
assert(!opening.includes("You changed it"), opening);
assert(opening.includes("products are not compared"), opening);
assert(opening.includes("still not the allocation the rule chose"), opening);
assert(opening.includes("still feel shortchanged"), opening);
const answer = describeCommitted({
  names: ["A", "B"],
  values: lex,
  assignment: [0, 0, 1],
  optimal: lexSolved,
  greedy: [0, 0, 0],
  cloud: lexCloud,
  pairs: lexMnw.pairs,
  ef1: true,
});
assert(answer.startsWith("This is the allocation the rule chose"), answer);
assert(answer.includes("up and to the right"), answer);
assert(answer.includes("removes that envy"), answer);
const moved = describeCommitted({
  names: ["A", "B"],
  values: lex,
  assignment: [1, 1, 1],
  optimal: lexSolved,
  greedy: [0, 0, 0],
  cloud: lexCloud,
  pairs: envy(lex, [1, 1, 1]).pairs,
  ef1: envy(lex, [1, 1, 1]).ef1,
});
assert(moved.startsWith("You changed it"), moved);

const tiedValues = [
  [1, 1, 1],
  [1, 1, 1],
];
const tiedCloud = enumerate(tiedValues);
const tiedOptimal = {
  assignment: [0, 0, 1],
  count: 2,
  product: 2n,
  utilities: [2n, 1n],
};
const tiedNow = describeCommitted({
  names: ["A", "B"],
  values: tiedValues,
  assignment: [1, 1, 1],
  optimal: tiedOptimal,
  greedy: [0, 0, 0],
  cloud: tiedCloud,
  pairs: envy(tiedValues, [1, 1, 1]).pairs,
  ef1: envy(tiedValues, [1, 1, 1]).ef1,
});
assert(tiedNow.includes("same total of 3"), tiedNow);
assert(tiedNow.includes("earliest person"), tiedNow);
assert(!tiedNow.startsWith("You changed it"), tiedNow);

function scripted(sequence) {
  let index = 0;
  return () => sequence[index++];
}
const firstDraw = anotherMaxSumAssignment(tiedValues, [0, 0, 0], scripted([0, 0, 0, 0, 0]));
assert(firstDraw.join(",") === "1,0,0", `tied redraw ${firstDraw}`);
const secondDraw = anotherMaxSumAssignment(tiedValues, firstDraw, scripted([0.99, 0.99, 0.99]));
assert(secondDraw.join(",") !== firstDraw.join(","), `second redraw ${secondDraw}`);
assert(secondDraw.every((owner) => owner === 0 || owner === 1), `redraw stays tied ${secondDraw}`);
const unique = anotherMaxSumAssignment(
  [
    [5, 5, 5],
    [1, 1, 1],
  ],
  [1, 1, 1],
  () => 0.99,
);
assert(unique.join(",") === "0,0,0", `unique maximum total ${unique}`);

const paired = [
  [1, 1],
  [1, 1],
];
const swapped = anotherNashAssignment(paired, [0, 1], [0, 1], scripted([0, 0, 1, 0]));
assert(swapped.join(",") === "1,0", `nash redraw ${swapped}`);
const swappedBack = anotherNashAssignment(paired, [0, 1], swapped, scripted([1, 0, 0, 1]));
assert(swappedBack.join(",") === "0,1", `nash redraw back ${swappedBack}`);
const lexOther = anotherNashAssignment(lex, [0, 0, 1], [0, 0, 1], scripted([0, 0, 0, 1, 1, 0]));
const lexOtherKey = nashKey(utilitiesOf(lex, lexOther));
assert(lexOther.join(",") !== "0,0,1", `lex other ${lexOther}`);
assert(lexOtherKey.count === 2 && lexOtherKey.product === 10n, `lex other key ${lexOtherKey.count} ${lexOtherKey.product}`);
const sole = anotherNashAssignment([[5, 1], [1, 5]], [0, 1], [0, 1], () => 0);
assert(sole.join(",") === "0,1", `sole nash ${sole}`);
const flatValues = Array.from({ length: 8 }, () => Array(7).fill(1));
const flatSeen = new Set();
for (let draw = 0; draw < 12; draw += 1) {
  const assignment = anotherNashAssignment(flatValues, [0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4, 5, 6]);
  const key = nashKey(utilitiesOf(flatValues, assignment));
  assert(key.count === 7 && key.product === 1n, `flat draw ${assignment} ${key.count}`);
  assert(new Set(assignment).size === 7, `flat injection ${assignment}`);
  flatSeen.add(assignment.join(","));
}
assert(flatSeen.size > 1, `flat draws stayed ${[...flatSeen]}`);

const partial = envy(
  [
    [1, 1],
    [1, 1],
  ],
  [0, null]
);
assert(partial.pairs.length === 1 && partial.pairs[0].from === 1, "unassigned item stays off the graph");

const priced = chooseRule({ information: "numbers" });
assert(priced.rule === "mnw", "scores use MNW");
assert(chooseRule({ information: "order" }).rule === "rr", "rankings use round-robin");
const fromRanks = ranksToValues([
  [1, 2, 2],
  [2, 1, 3],
]);
assert(fromRanks[0].join(",") === "3,2,2", `rank utilities ${fromRanks[0]}`);
assert(fromRanks[1].join(",") === "2,3,1", `rank utilities ${fromRanks[1]}`);
const tiedRanks = ranksToValues([
  [1, 2, 3],
  [1, 1, 1],
]);
assert(tiedRanks[0].join(",") === "3,2,1", `top rank stays ${tiedRanks[0]}`);
assert(tiedRanks[1].join(",") === "3,3,3", `tied top ranks stay ${tiedRanks[1]}`);
const ranked = validateEntry({
  names: ["A", "B"],
  items: ["X", "Y", "Z"],
  grid: [
    ["1", "2", "3"],
    ["1", "1", "1"],
  ],
  kind: "rank",
});
assert(
  ranked.errors.length === 0 && ranked.ranks[1].join(",") === "1,1,1" && ranked.values == null,
  "rank entry keeps the ranking and does not invent scores"
);
const rankPicks = finishRankPicks(
  [
    [1, 2, 3],
    [1, 1, 1],
  ],
  [0, 1]
);
assert(rankPicks.map((pick) => pick.item).join(",") === "0,1,2", `rank picks follow best rank ${rankPicks.map((pick) => pick.item)}`);
assert(rankPicks.every((pick) => pick.favorite), "favorite rank picks stay favorites");
assert(favoriteRankItem([[2, 1, 1]], 0, [0, 1, 2]) === 1, "tied best ranks take the lower index");
assert(
  compareBlockReason({ values: [[1]], ranksFollowScores: false, picks: [{ user: 0, item: 0 }], itemCount: 1 }).includes("no longer"),
  "an edited ranking cannot be compared"
);
assert(compareBlockReason({ values: [[1]], ranksFollowScores: true, picks: [], itemCount: 1 }).includes("owner"), "an unfinished round cannot be compared");
assert(compareBlockReason({ values: null, ranksFollowScores: false, picks: [], itemCount: 1 }).includes("no scores"), "a ranking without scores cannot be compared");
assert(compareBlockReason({ values: [[1]], ranksFollowScores: true, picks: [{ user: 0, item: 0 }], itemCount: 1 }) === "", "a finished round on the score order can be compared");
const duplicate = validateEntry({ names: ["A", "A"], items: ["Item"], grid: [["1"], ["2"]], kind: "price" });
assert(duplicate.errors.some((error) => error.includes("unique")), "duplicate names are rejected");
const entered = validateEntry({ names: [" A ", "B"], items: [" Camera "], grid: [["4"], ["0"]], kind: "price" });
assert(entered.errors.length === 0 && entered.values[0][0] === 4 && entered.names[0] === "A", "prices are trimmed integers");
const blank = validateEntry({ names: ["A", "B"], items: ["Item"], grid: [[" "], ["1"]], kind: "price" });
assert(blank.errors.length === 1, "blank prices are rejected");

assert(priced.guarantee.includes("7 seconds"), "the MNW guarantee mentions the time limit");

const treasure = [
  [100, 8, 3, 1],
  [10, 9, 6, 2],
];
const range = orderRange(treasure);
assert(range.orders === 2 && range.distinct === 2, `treasure orders ${range.orders} ${range.distinct}`);
assert(range.best.product === 1133n && range.best.order.join(",") === "0,1", `treasure best ${range.best.product}`);
assert(range.worst.product === 144n && range.worst.order.join(",") === "1,0", `treasure worst ${range.worst.product}`);
for (const order of [[0, 1], [1, 0]]) {
  assert(envy(treasure, assignmentFromPicks(4, sincerePicks(treasure, order))).ef1, `treasure order ${order} is EF1`);
}
const threeRange = orderRange([
  [9, 1, 2],
  [1, 9, 2],
  [8, 8, 1],
]);
assert(threeRange.orders === 6 && threeRange.logs.length === 6, "three people have six orders");
assert(Math.abs(geometricGap(144n, 1700n, 2) - (1 - Math.sqrt(144 / 1700))) < 1e-12, "geometric gap");
assert(geometricGap(0n, 1700n, 2) === null, "a zero product has no gap");
assert(Math.abs(scoreSpread([[10, 8, 6, 4], [100, 80, 60, 40]]) - scoreSpread([[10, 8, 6, 4], [10, 8, 6, 4]])) < 1e-12, "spread ignores scale");
assert(scoreSpread([[5, 5, 5], [2, 2, 2]]) === 0, "equal scores have no spread");

const approxOptimal = { assignment: [0, 1, 1, 1], count: 2, product: 1700n, utilities: [100n, 17n] };
const approxText = describeCommitted({
  names: ["A", "B"],
  values: treasure,
  assignment: [0, 1, 1, 1],
  optimal: approxOptimal,
  greedy: [0, 0, 0, 0],
  cloud: enumerate(treasure),
  pairs: envy(treasure, [0, 1, 1, 1]).pairs,
  ef1: envy(treasure, [0, 1, 1, 1]).ef1,
  approximate: { limitMs: 7000, cleared: true },
});
assert(approxText.startsWith("The exact search did not finish within 7 seconds"), approxText);
assert(approxText.includes("at least half"), approxText);
const approxBetter = describeCommitted({
  names: ["A", "B"],
  values: treasure,
  assignment: [0, 1, 1, 1],
  optimal: { assignment: [1, 0, 1, 0], count: 2, product: 144n, utilities: [9n, 16n] },
  greedy: [0, 0, 0, 0],
  cloud: null,
  pairs: [],
  ef1: true,
  approximate: { limitMs: 7000, cleared: true },
});
assert(approxBetter.includes("higher count or product than the approximate answer"), approxBetter);

const crossed = [
  [3, 1],
  [1, 3],
];
const swapBack = paretoImprovement(crossed, [1, 0]);
assert(swapBack.witness && swapBack.witness.join(",") === "0,1" && swapBack.moves === 2, `crossed witness ${swapBack.witness}`);
const swapText = describeImprovement({ names: ["A", "B"], items: ["X", "Y"], values: crossed, assignment: [1, 0], witness: swapBack.witness });
assert(swapText === "For example, move X from B to A and Y from A to B: A goes from 1 to 3 and B goes from 1 to 3.", swapText);
const settled = paretoImprovement([[8, 2], [3, 5]], [0, 1]);
assert(settled.witness === null && settled.complete, "a Pareto optimal allocation has no witness");
for (const preset of PRESETS) {
  const found = paretoImprovement(preset.values, preset.expect.assignment);
  assert(found.witness === null, `${preset.id}: the MNW answer has no improving reallocation`);
}
const flat = PRESETS.find((preset) => preset.id === "flat");
assert(paretoImprovement(flat.values, flat.expect.assignment).complete === false, "8^7 allocations exceed the search budget");
const idle = Array.from({ length: 6 }, (_, person) => Array.from({ length: 12 }, (_, item) => (person === 0 && item === 0 ? 0 : 1)));
const idleAssignment = Array.from({ length: 12 }, (_, item) => item % 6);
const idleFound = paretoImprovement(idle, idleAssignment);
assert(idleFound.witness && idleFound.moves === 1 && idleFound.witness[0] !== 0, "an item worth 0 to its owner moves in one step");
let seed = 2027;
const draw = (limit) => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return Math.floor((seed / 2147483648) * limit);
};
for (let trial = 0; trial < 300; trial += 1) {
  const people = 2 + draw(2);
  const goods = 3 + draw(3);
  const scores = Array.from({ length: people }, () => Array.from({ length: goods }, () => draw(5) + (trial % 2)));
  const owners = Array.from({ length: goods }, () => draw(people));
  const base = utilitiesOf(scores, owners);
  let fewest = Infinity;
  const other = Array(goods).fill(0);
  for (let code = 0; code < people ** goods; code += 1) {
    for (let item = 0, rest = code; item < goods; item += 1, rest = Math.floor(rest / people)) other[item] = rest % people;
    if (dominates(utilitiesOf(scores, other), base)) {
      fewest = Math.min(fewest, other.filter((owner, item) => owner !== owners[item]).length);
    }
  }
  const found = paretoImprovement(scores, owners);
  const label = `random ${JSON.stringify(scores)} ${owners}`;
  if (fewest === Infinity) {
    assert(found.witness === null && found.complete, `${label}: no improving reallocation`);
  } else {
    assert(found.witness && dominates(utilitiesOf(scores, found.witness), base), `${label}: witness dominates`);
    assert(found.moves === fewest, `${label}: ${found.moves} moves, fewest is ${fewest}`);
    assert(found.witness.filter((owner, item) => owner !== owners[item]).length === fewest, `${label}: witness move count`);
  }
}

const crossedText = describeCommitted({
  names: ["A", "B"],
  items: ["X", "Y"],
  values: crossed,
  assignment: [1, 0],
  optimal: { assignment: [0, 1], count: 2, product: 9n, utilities: [3n, 3n] },
  greedy: [0, 1],
  cloud: enumerate(crossed),
  pairs: envy(crossed, [1, 0]).pairs,
  ef1: envy(crossed, [1, 0]).ef1,
  improvement: swapBack,
});
assert(crossedText.includes("another one leaves everyone at least as well off") && crossedText.includes(swapText), crossedText);

const rescueMnw = {
  names: ["Agent 1", "Agent 2"],
  items: ["Poster", "Paint", "Brush"],
  values: [
    [6, 5, 5],
    [5, 1, 1],
  ],
  expect: { assignment: [1, 0, 0] },
};
const forB = moveEffects(rescueMnw.values, rescueMnw.expect.assignment, 1);
assert(forB.map((effect) => effect.item).join(",") === "1,2", `B's offers ${forB.map((effect) => effect.item)}`);
const paintText = describeMove({ names: rescueMnw.names, items: rescueMnw.items, person: 1, effect: forB[0] });
assert(paintText === "Paint is with Agent 1. Agent 2 would go from 5 to 6, and Agent 1 from 10 to 5. The product of utilities would be 40% lower.", paintText);
const posterText = describeMove({
  names: rescueMnw.names,
  items: rescueMnw.items,
  person: 0,
  effect: moveEffects(rescueMnw.values, rescueMnw.expect.assignment, 0)[0],
});
assert(posterText.endsWith("Only 1 person would have something they value, instead of 2, so the rule would not compare the products."), posterText);

assert(
  MNW_PRESETS.map((preset) => preset.id).join(",") ===
    "lex,ef1,watch,swap,flat,flatApart,flatAgree,mildApart,mildAgree,concApart,concAgree,approx",
  "MNW examples",
);
const SPREAD_BANDS = { flat: [0, 0.4], mild: [0.4, 0.8], concentrated: [0.8, 1.2] };
for (const example of SEED_EXAMPLES) {
  const preset = MNW_PRESETS.find((item) => item.id === example.id);
  const measured = scoreSpread(example.values);
  const [low, high] = SPREAD_BANDS[example.band];
  assert(preset && preset.values[0][0] === example.values[0][0], `${example.id} is on the MNW menu`);
  assert(example.values.length === 4 && example.values.every((row) => row.length === 8), `${example.id} is 4 by 8`);
  assert(measured >= low && measured < high, `${example.id} spread ${measured} is ${example.band}`);
  assert(Math.abs(measured - example.spread) < 0.005, `${example.id} keeps the recorded spread`);
}
assert(RR_PRESETS.map((preset) => preset.id).join(",") === "lex,worse,turns,opposite,pairs,shelves", "round-robin examples");
const pairs = RR_PRESETS.find((preset) => preset.id === "pairs");
const pairOwners = (order) => assignmentFromPicks(12, finishRankPicks(pairs.ranks, order));
const openingOwners = pairOwners([0, 1, 2, 3]);
assert(finishRankPicks(pairs.ranks, [0, 1, 2, 3]).every((pick) => pick.favorite), "the twelve-item round finishes on favorites");
assert(openingOwners.join(",") === "0,1,0,1,0,1,3,2,3,2,3,2", `pair owners ${openingOwners}`);
const swappedOwners = pairOwners([1, 0, 3, 2]);
assert(swappedOwners.join(",") === "1,0,1,0,1,0,2,3,2,3,2,3", `swapped pair owners ${swappedOwners}`);
const pairOrders = [0, 1, 2, 3].flatMap((first) =>
  [0, 1, 2, 3]
    .filter((second) => second !== first)
    .flatMap((second) =>
      [0, 1, 2, 3]
        .filter((third) => third !== first && third !== second)
        .map((third) => [first, second, third, [0, 1, 2, 3].find((fourth) => fourth !== first && fourth !== second && fourth !== third)])
    )
);
assert(pairOrders.length === 24, "four people have 24 orders");
for (const order of pairOrders) {
  const owners = pairOwners(order);
  const picks = finishRankPicks(pairs.ranks, order);
  assert(picks.every((pick) => pick.favorite), `favorites in order ${order}`);
  assert(owners.slice(0, 6).every((owner) => owner < 2) && owners.slice(6).every((owner) => owner >= 2), `ends stay split in order ${order}`);
  const earlierFront = order.indexOf(0) < order.indexOf(1) ? 0 : 1;
  const earlierBack = order.indexOf(2) < order.indexOf(3) ? 2 : 3;
  assert([0, 2, 4].every((item) => owners[item] === earlierFront), `front pair in order ${order}`);
  assert([11, 9, 7].every((item) => owners[item] === earlierBack), `back pair in order ${order}`);
}
const shelves = RR_PRESETS.find((preset) => preset.id === "shelves");
const shelfOrder = shelves.names.map((_, index) => index);
const shelfPicks = finishRankPicks(shelves.ranks, shelfOrder);
const shelfOwners = assignmentFromPicks(shelves.items.length, shelfPicks);
assert(shelfPicks.length === 64 && shelfPicks.every((pick) => pick.favorite), "the shelf round finishes on favorites");
assert(shelfOwners.every((owner, item) => owner === Math.floor(item / 4)), `shelf owners ${shelfOwners}`);
const reversedOwners = assignmentFromPicks(64, finishRankPicks(shelves.ranks, shelfOrder.slice().reverse()));
assert(reversedOwners.join(",") === shelfOwners.join(","), "shelf bundles stay the same when the order is reversed");
const approx = MNW_PRESETS.find((preset) => preset.id === "approx");
assert(approx.values.length === 8 && approx.values.every((row) => row.length === 32), "the approximation example is 8 by 32");
assert(!approx.expect && approx.values[0][0] === 94 && approx.values[7][27] === 9, "the approximation example keeps the seed 2027 table");
assert(PRESETS.every((preset) => preset.expect && preset.values), "the checked list is the scored examples with a known answer");

console.log("web lib checks passed");
