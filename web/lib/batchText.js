function fields(text, program) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    map.set(parts[0], parts.slice(1));
  }
  const required = (key) => {
    if (!map.has(key)) throw new Error(`${program} output is missing ${key}.`);
    return map.get(key);
  };
  return { map, required };
}

export function batchInput(values) {
  return `${[`${values.length} ${values[0].length}`, ...values.map((row) => row.join(" "))].join("\n")}\n`;
}

export function explainMnwFailure(text) {
  const message = text.trim();
  if (message.includes("128 bits")) {
    return "mnw.cpp found a product or total beyond 128 bits and did not return an allocation. Use smaller scores.";
  }
  return `mnw.cpp did not return a result: ${message || "it left no error message."}`;
}

export function parseBatch(text) {
  const { map, required } = fields(text, "mnw.cpp");
  const outcome = (label) => ({
    assignment: required(`${label}_assignment`).map(Number),
    utilities: required(`${label}_utilities`),
    count: Number(required(`${label}_count`)[0]),
    product: required(`${label}_product`)[0],
    nodes: Number(required(`${label}_nodes`)[0]),
  });
  const pruned = outcome("pruned");
  if (pruned.assignment.some((owner) => !Number.isInteger(owner))) {
    throw new Error("mnw.cpp returned an allocation that could not be read.");
  }
  return {
    pruned,
    full: map.has("full_skipped") ? null : outcome("full"),
    greedy: required("greedy_assignment").map(Number),
  };
}

export function parseApproximation(text, values) {
  const { required } = fields(text, "nsw_approx.cpp");
  const assignment = required("assignment").map(Number);
  const utilities = required("utilities");
  if (
    assignment.length !== values[0].length ||
    assignment.some((owner) => !Number.isInteger(owner) || owner < 0 || owner >= values.length) ||
    utilities.length !== values.length
  ) {
    throw new Error("nsw_approx.cpp returned an allocation that could not be read.");
  }
  const positive = utilities.filter((utility) => BigInt(utility) > 0n);
  const product = positive.reduce((total, utility) => total * BigInt(utility), 1n);
  return {
    pruned: {
      assignment,
      utilities,
      count: positive.length,
      product: positive.length ? String(product) : "0",
      nodes: 0,
    },
    approximation: {
      cleared: required("cleared")[0] === "1",
      prop1: required("prop1")[0] === "1",
      ms: Number(required("ms")[0]),
    },
  };
}
