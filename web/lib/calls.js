import { decodeOutcome } from "./nativeResult.js";

async function readBody(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

export async function fetchMnw(values, signal) {
  const response = await fetch("/api/mnw", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ values }),
    signal,
  });
  const data = await readBody(response);
  if (!response.ok) throw new Error(data.error || "mnw.cpp did not return a result.");
  return {
    exact: data.exact !== false,
    limitMs: data.limitMs,
    approximation: data.approximation || null,
    pruned: decodeOutcome(data.pruned),
    full: data.full ? decodeOutcome(data.full) : null,
    greedy: data.greedy,
  };
}

export async function fetchRoundRobin(body, signal) {
  const response = await fetch("/api/rr", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await readBody(response);
  if (!response.ok) throw new Error(data.error || "round_robin.py did not finish.");
  return data;
}
