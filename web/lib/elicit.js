export const LIMITS = { minPeople: 2, minItems: 1 };
// The overview summarizes a table past this size. It does not reject the instance.
export const TABLE_PREVIEW = { people: 8, items: 12 };
export const EXACT_LIMIT_MS = 7000;

const SECONDS = EXACT_LIMIT_MS / 1000;
const FALLBACK = `If the exact search has not finished after ${SECONDS} seconds, the page switches to an approximation. That answer still has no allocation that leaves everyone at least as well off and someone better off, but hiding one item is no longer guaranteed to remove the envy; the page will also provide you an alternative allocation at that moment.`;

export const QUESTIONS = [
  {
    id: "information",
    prompt: "Can everyone say how much they care?",
    options: [
      { id: "numbers", label: "Yes. Each person can give every good a relative score: a larger number means they care more." },
      { id: "order", label: "No. They can only rank what they want. They cannot say by how much." },
    ],
  },
];

export function chooseRule(answers) {
  if (answers.information === "numbers") {
    return {
      rule: "mnw",
      headline: "MNW will be used.",
      guarantee: `You have relative scores instead of just ordinal preference. It first gives more people a utility above 0, then maximizes the product of those utilities. Hiding one item removes any envy, and no other allocation leaves everyone at least as well off and someone better off. ${FALLBACK}`,
    };
  }
  return {
    rule: "rr",
    headline: "Round-Robin will be used.",
    guarantee:
      "You have ranking preference, but no strength preference. The order is randomly allocated and fixed every round. When it is a person's term, he/she takes what he/she wants most at that moment (ties count). The result guarantees that hiding one item removes the envy. It does not guarantee that no better allocation exists.",
  };
}

// Rank 1 is wanted most. With m items, rank k is worth m - k + 1, so a row of all 1s
// is worth m on every item. Ties keep the same score.
export function ranksToValues(ranks) {
  const width = ranks[0]?.length ?? 0;
  return ranks.map((row) => row.map((rank) => width - rank + 1));
}

// 1 means wanted most. Items with the same score share a rank.
export function orderRanks(values) {
  return values.map((row) => row.map((value) => 1 + row.filter((other) => other > value).length));
}

export function validateEntry({ names, items, grid, kind }) {
  const errors = [];
  const trimmedNames = names.map((name) => name.trim());
  const trimmedItems = items.map((item) => item.trim());
  if (trimmedNames.length < LIMITS.minPeople) {
    errors.push(`At least ${LIMITS.minPeople} people.`);
  }
  if (trimmedItems.length < LIMITS.minItems) {
    errors.push(`At least ${LIMITS.minItems} good.`);
  }
  if (trimmedNames.some((name) => !name)) errors.push("Every person needs a name.");
  if (new Set(trimmedNames.filter(Boolean)).size !== trimmedNames.filter(Boolean).length) errors.push("Names must be unique.");
  if (trimmedItems.some((item) => !item)) errors.push("Every good needs a name.");
  if (new Set(trimmedItems.filter(Boolean)).size !== trimmedItems.filter(Boolean).length) {
    errors.push("Good names must be unique.");
  }
  if (errors.length) return { errors, names: trimmedNames, items: trimmedItems, values: null };

  if (kind === "price") {
    for (const row of grid) {
      for (const cell of row) {
        if (!/^\d+$/.test(String(cell).trim())) {
          return {
            errors: ["Values must be 0 or a positive integer. Empty cells cannot be submitted yet."],
            names: trimmedNames,
            items: trimmedItems,
            values: null,
          };
        }
      }
    }
    return {
      errors: [],
      names: trimmedNames,
      items: trimmedItems,
      values: grid.map((row) => row.map((cell) => Number(String(cell).trim()))),
    };
  }

  const width = trimmedItems.length;
  for (const row of grid) {
    for (const cell of row) {
      if (!/^\d+$/.test(String(cell).trim())) {
        return {
          errors: ["Ranks must be positive integers. 1 means wanted most, and empty cells cannot be submitted yet."],
          names: trimmedNames,
          items: trimmedItems,
          values: null,
        };
      }
      const rank = Number(String(cell).trim());
      if (rank < 1 || rank > width) {
        return {
          errors: [`Ranks must be from 1 to ${width}. The same number may be repeated when two goods are wanted equally.`],
          names: trimmedNames,
          items: trimmedItems,
          values: null,
        };
      }
    }
  }
  const ranks = grid.map((row) => row.map((cell) => Number(String(cell).trim())));
  return {
    errors: [],
    names: trimmedNames,
    items: trimmedItems,
    values: null,
    ranks,
  };
}
