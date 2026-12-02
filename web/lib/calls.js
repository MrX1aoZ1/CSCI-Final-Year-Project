import { maxSumAssignment } from "./bundles";
import { batchInput, explainMnwFailure, parseApproximation, parseBatch } from "./batchText";
import { decodeOutcome } from "./nativeResult.js";
import { EXACT_LIMIT_MS } from "./elicit";

const APPROX_LIMIT_MS = 20000;

function runProgram(program, input, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const worker = new Worker(new URL("./mnw.worker.js", import.meta.url));
    let settled = false;
    const finish = (settle) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      settle();
    };
    const onAbort = () => finish(() => reject(new DOMException("Aborted", "AbortError")));
    const timer = setTimeout(() => finish(() => resolve({ timedOut: true })), timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    worker.onmessage = (event) => {
      finish(() => {
        if (!event.data?.ok) reject(new Error(event.data?.error || "mnw.cpp did not return a result."));
        else resolve(event.data);
      });
    };
    worker.onerror = (event) => {
      finish(() => reject(new Error(event.message || "mnw.cpp did not start in this browser.")));
    };
    worker.postMessage({ program, input });
  });
}

function present(parsed, extra) {
  return {
    exact: extra.exact,
    limitMs: extra.limitMs,
    approximation: parsed.approximation || null,
    pruned: decodeOutcome(parsed.pruned),
    full: parsed.full ? decodeOutcome(parsed.full) : null,
    greedy: extra.greedy ?? parsed.greedy,
  };
}

async function readBody(response) {
  try {
    return await response.json();
  } catch {
    return {};
  }
}

async function fetchNative(values, signal) {
  const response = await fetch("/api/mnw", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ values }),
    signal,
  });
  const data = await readBody(response);
  if (!response.ok) {
    const error = new Error(data.error || "mnw.cpp did not return a result.");
    error.statusCode = response.status;
    throw error;
  }
  return {
    exact: data.exact !== false,
    limitMs: data.limitMs,
    approximation: data.approximation || null,
    pruned: decodeOutcome(data.pruned),
    full: data.full ? decodeOutcome(data.full) : null,
    greedy: data.greedy,
  };
}

async function fetchWasm(values, signal) {
  const input = batchInput(values);
  const exact = await runProgram("mnw", input, EXACT_LIMIT_MS, signal);
  if (exact.timedOut) {
    const approx = await runProgram("approx", input, APPROX_LIMIT_MS, signal);
    if (approx.timedOut) throw new Error("The exact search ran out of time, and nsw_approx.cpp did not finish either.");
    if (approx.code !== 0) {
      throw new Error(`nsw_approx.cpp did not finish: ${(approx.stdout || approx.stderr).trim() || "it left no error message."}`);
    }
    const parsed = parseApproximation(approx.stdout, values);
    return present(parsed, { exact: false, limitMs: EXACT_LIMIT_MS, greedy: maxSumAssignment(values) });
  }
  if (exact.code !== 0) throw new Error(explainMnwFailure(exact.stdout || exact.stderr));
  return present(parseBatch(exact.stdout), { exact: true, limitMs: EXACT_LIMIT_MS });
}

export async function fetchMnw(values, signal) {
  try {
    return await fetchNative(values, signal);
  } catch (error) {
    if (signal?.aborted || error?.name === "AbortError" || error?.statusCode === 400) throw error;
    return fetchWasm(values, signal);
  }
}

export async function fetchRoundRobin(body, signal) {
  const response = await fetch("/api/rr", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }
  if (!response.ok) throw new Error(data.error || "round_robin.py did not finish.");
  return data;
}
