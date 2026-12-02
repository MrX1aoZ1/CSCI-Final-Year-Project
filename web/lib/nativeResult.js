export function decodeOutcome(raw) {
  if (!raw || !Array.isArray(raw.assignment) || !Array.isArray(raw.utilities)) {
    throw new Error("mnw.cpp returned an incomplete result.");
  }
  return {
    assignment: raw.assignment.map(Number),
    utilities: raw.utilities.map((value) => BigInt(value)),
    count: Number(raw.count),
    product: BigInt(raw.product),
    nodes: Number(raw.nodes),
  };
}

export function decodeFairness(raw) {
  return {
    ef: Boolean(raw.ef),
    ef1: Boolean(raw.ef1),
    pairs: raw.pairs.map((pair) => ({
      from: pair.from,
      to: pair.to,
      own: BigInt(pair.own),
      other: BigInt(pair.other),
      witness: pair.witness,
      witnessValue: BigInt(pair.witnessValue),
      after: BigInt(pair.after),
      repaired: Boolean(pair.repaired),
    })),
    pareto: {
      ...raw.pareto,
      assignment: Array.isArray(raw.pareto?.assignment) ? raw.pareto.assignment.map(Number) : null,
    },
  };
}
