import { agentNames, itemNames } from "./labels.js";
import { APPROX_VALUES } from "./approxValues.js";
import { SEED_EXAMPLES } from "./seedExamples.js";

function shelfRanks(people, perPerson) {
  const width = people * perPerson;
  return Array.from({ length: people }, (_, person) =>
    Array.from({ length: width }, (_, item) => (Math.floor(item / perPerson) === person ? 1 : 2))
  );
}

const lex = {
  id: "lex",
  label: "Two people: all three start with Agent 1",
  rrLabel: "Two people: every item is tied",
  start: "greedy",
  names: agentNames(2),
  items: itemNames(3),
  values: [
    [5, 5, 5],
    [1, 1, 1],
  ],
  blurb:
    "Right now all three items go to Agent 1. Agent 1's utility is 15 and Agent 2's is 0. That maximizes the total, but Agent 2 is left out. The ring marks the allocation found first: Item 3 goes to Agent 2 and the utilities become 10 and 1. The product is only 10, smaller than 15 alone, but two people have something they value, so this one wins. Still, Agent 2 thinks Agent 1's bundle is better because of Item 1; hide Item 1 and Agent 2 no longer feels shortchanged. The product-10 curve passes through both (10, 1) and (5, 2), and both are answers for the rule. Apply the rule's answer can show either shape.",
  rrBlurb:
    "Both people rank every item 1. A tie is a favorite, and the earliest item is taken. These ranks are the order of the scores on MNW, so once every item has an owner this round can be compared there.",
  expect: {
    assignment: [0, 0, 1],
    utilities: [10, 1],
    count: 2,
    product: 10,
    greedy: [0, 0, 0],
    ef1: true,
    greedyEf1: false,
  },
};

const ef1 = {
  id: "ef1",
  label: "Two people: hiding one item removes the envy",
  start: "greedy",
  names: agentNames(2),
  items: ["X", "Y", "Z"],
  values: [
    [3, 2, 2],
    [0, 5, 5],
  ],
  blurb:
    "For this instance the rule's answer and the maximum total are the same allocation: X to Agent 1, Y and Z to Agent 2, utilities 3 and 10, product 30. Agent 1 values Agent 2's bundle at 4 and still envies Agent 2. Click the arrow and Y fades; what Agent 1 sees drops to 2. Drag Y onto Agent 1 and the envy disappears, but the product falls to 25. Removing the envy does not make that the rule's answer.",
  expect: {
    assignment: [0, 1, 1],
    utilities: [3, 10],
    count: 2,
    product: 30,
    greedy: [0, 1, 1],
    ef1: true,
    greedyEf1: true,
  },
};

const watch = {
  id: "watch",
  label: "Two siblings: the watch",
  start: "mnw",
  names: ["Alice", "Bob"],
  items: ["Watch", "Camera", "Books", "Lamp"],
  values: [
    [100, 8, 3, 1],
    [10, 9, 6, 2],
  ],
  blurb:
    "Alice scores the watch, the camera, the books, and the lamp at 100, 8, 3, and 1. Bob scores them at 10, 9, 6, and 2. The maximum total and the rule's answer are the same allocation: the watch to Alice and the other three to Bob, utilities 100 and 17, product 1,700. Bob values Alice's bundle at 10, and Alice values Bob's at 12, so neither envies the other. What the scores change is a round of favorites. If Bob picks first, the utilities are 9 and 16 and the typical utility is about 71% lower. If Alice picks first, they are 103 and 11, about 18% lower. Both of those rounds are EF1. The table under the chart compares the two orders.",
  expect: {
    assignment: [0, 1, 1, 1],
    utilities: [100, 17],
    count: 2,
    product: 1700,
    greedy: [0, 1, 1, 1],
    ef1: true,
    greedyEf1: true,
  },
};

const swap = {
  id: "swap",
  label: "Three people: swap blue and green",
  start: "mnw",
  names: agentNames(3),
  items: ["Red", "Blue", "Green"],
  values: [
    [5, 9, 1],
    [0, 4, 4],
    [0, 4, 4],
  ],
  blurb:
    "This one opens on the rule's answer: red to Agent 1, blue to Agent 2, and green to Agent 3, utilities 5, 4, and 4, product 80. Agent 1 envies Agent 2. Swap blue and green and all three utilities, and the product, stay the same, while Agent 1 now envies Agent 3. Both are answers. Apply the rule's answer can swap blue and green. The ring keeps the one found first.",
  expect: {
    assignment: [0, 1, 2],
    utilities: [5, 4, 4],
    count: 3,
    product: 80,
    greedy: [0, 0, 1],
    ef1: true,
    greedyEf1: true,
  },
};

const flat = {
  id: "flat",
  label: "Eight people, seven equal scores",
  start: "greedy",
  names: agentNames(8),
  items: itemNames(7),
  values: [
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1],
  ],
  blurb:
    "Eight people and seven items, and every score is 1. Right now every item goes to Agent 1. Ties are broken toward the earliest person, and every allocation has the same total of 7. Agent 1's utility is 7 and the other seven people have 0. Hide one item and Agent 1 still holds six, so the envy remains. Seven items cannot give all eight people a positive utility. The ring marks the allocation found first: Item 1 goes to Agent 1, Item 2 to Agent 2, Item 3 to Agent 3, Item 4 to Agent 4, Item 5 to Agent 5, Item 6 to Agent 6, and Item 7 to Agent 7. The remaining person, Agent 8, receives nothing. Those seven utilities are 1, and the product is 1. There are 8 ways to choose who is left out, and 7! ways to hand the items to the other seven people, so 40,320 allocations share this count and product. Apply the rule's answer draws one of them. The ring keeps the one found first. While an item remains, the bound still counts all eight people, and no finished allocation reaches a count of eight, so no branch is cut. Pruning and the full search both visit 2,396,745 nodes.",
  expect: {
    assignment: [0, 1, 2, 3, 4, 5, 6],
    utilities: [1, 1, 1, 1, 1, 1, 1, 0],
    count: 7,
    product: 1,
    greedy: [0, 0, 0, 0, 0, 0, 0],
    ef1: true,
    greedyEf1: false,
  },
};

const approx = {
  id: "approx",
  label: "Eight people, 32 items: the approximation",
  start: "mnw",
  names: agentNames(8),
  items: itemNames(32),
  values: APPROX_VALUES,
  blurb:
    "Eight people and thirty-two items. The scores come from the benchmark generator at its flattest setting: seed 2027, no shared taste, power 0.5, then scaled to integers from 1 to 100. The spread of this table is 0.33, which the report counts as flat. The exact search does not finish within 7 seconds, so the page shows the 2-approximation. On this table that answer still has five envies, and hiding one item removes each of them.",
};

function seedPreset(example) {
  return {
    id: example.id,
    label: `Seed 2027: ${example.band} scores, ${example.taste}`,
    start: "mnw",
    names: agentNames(4),
    items: itemNames(8),
    values: example.values,
    blurb: `Four people and eight items from the benchmark generator, seed 2027, share ${example.share}, power ${example.power}, index ${example.index}. The spread is ${example.spread.toFixed(2)}, so these scores are ${example.band}, and agreement is ${example.agreement.toFixed(2)}, so ${example.taste}. This is a size where the exact search finishes.`,
  };
}

const worse = {
  id: "worse",
  label: "Two people: a worse pick drops the guarantee",
  start: "greedy",
  names: agentNames(2),
  items: ["X", "Y", "Z"],
  ranks: [
    [1, 2, 2],
    [3, 1, 1],
  ],
  rrBlurb:
    "Agent 1 ranks X first, then Y and Z together. Agent 2 ranks Y and Z first and X last. Finish with favorites and every pick is a favorite at the time. If Agent 1 takes Y first, that pick is not a favorite, and the guarantee no longer applies. MNW has no scores for this ranking.",
  blurb:
    "This ranking has no scores. Agent 1 ranks X first, then Y and Z together. Agent 2 ranks Y and Z first and X last.",
};

const turns = {
  id: "turns",
  label: "Two people: whoever goes first takes the watch",
  start: "greedy",
  names: ["Alice", "Bob"],
  items: ["Watch", "Camera", "Books", "Lamp"],
  ranks: [
    [1, 2, 3, 4],
    [1, 2, 3, 4],
  ],
  rrBlurb:
    "Alice and Bob both rank Watch, then Camera, then Books, then Lamp. Whoever goes first takes the watch. This page has the ranking only. The scores, and how much the typical utility changes with that order, are the MNW example Two siblings: the watch.",
  blurb: "Alice and Bob rank the same four items. This page has the ranking only, so MNW has no scores to multiply.",
};

const opposite = {
  id: "opposite",
  label: "Two people: opposite rankings",
  start: "greedy",
  names: agentNames(2),
  items: itemNames(4),
  ranks: [
    [1, 2, 3, 4],
    [4, 3, 2, 1],
  ],
  rrBlurb:
    "Agent 1 ranks the four items from first to last. Agent 2 ranks them the other way. The first pick of each person is the item the other ranks last. MNW has no scores for this ranking.",
  blurb: "The two rankings run in opposite directions. MNW has no scores for them.",
};

const pairs = {
  id: "pairs",
  label: "Four people, twelve items: two opposite pairs",
  start: "greedy",
  names: agentNames(4),
  items: itemNames(12),
  ranks: [
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
    [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
  ],
  rrBlurb:
    "Agent 1 and Agent 2 rank Item 1 through Item 12 from first to last. Agent 3 and Agent 4 rank them the other way. The two pairs want opposite ends, so they do not take each other's favorites. With the opening order, Agent 1 takes Item 1, Item 3, and Item 5, and Agent 2 takes Item 2, Item 4, and Item 6. Agent 3 takes Item 12, Item 10, and Item 8, and Agent 4 takes Item 11, Item 9, and Item 7. Moving someone earlier in their pair gives them the items that pair ranks higher. Every one of those picks is a favorite. MNW has no scores for this ranking, so Compare stays off.",
  blurb:
    "Four people and twelve items, ranking only. Agent 1 and Agent 2 rank Item 1 through Item 12 from first to last. Agent 3 and Agent 4 rank them the other way. MNW has no scores for this ranking.",
};

const shelves = {
  id: "shelves",
  label: "Sixteen people, 64 items",
  start: "greedy",
  names: agentNames(16),
  items: itemNames(64),
  ranks: shelfRanks(16, 4),
  rrBlurb:
    "Sixteen people and sixty-four items. Each person ranks four items 1 and every other item 2: Agent 1 ranks Item 1 through Item 4 first, Agent 2 ranks Item 5 through Item 8 first, and so on. Each person takes four turns. Every round of favorites gives each person those four items, in any turn order. Finish with favorites returns at once. MNW has no scores here, so Compare stays off.",
  blurb:
    "Sixteen people and sixty-four items, ranking only. Each person ranks four items first. MNW has no scores for this ranking.",
};

export const MNW_PRESETS = [lex, ef1, watch, swap, flat, ...SEED_EXAMPLES.map(seedPreset), approx];
export const RR_PRESETS = [lex, worse, turns, opposite, pairs, shelves];

const catalog = new Map();
for (const preset of [...MNW_PRESETS, ...RR_PRESETS]) catalog.set(preset.id, preset);

export function findPreset(id) {
  return catalog.get(id) || null;
}

const checked = MNW_PRESETS.filter((preset) => preset.expect);
export default checked;
