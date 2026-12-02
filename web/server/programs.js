import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { maxSumAssignment } from "../lib/bundles.js";
import { EXACT_LIMIT_MS, LIMITS } from "../lib/elicit.js";

let compilerPath = "";
const compiling = new Map();

function fail(message, statusCode = 500) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

export function repoRoot() {
  const candidates = [path.resolve(process.cwd(), ".."), process.cwd()];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "mnw.cpp")) && fs.existsSync(path.join(candidate, "round_robin.py"))) {
      return candidate;
    }
  }
  throw fail("Could not find mnw.cpp and round_robin.py.");
}

function fromPath(name) {
  const suffix = process.platform === "win32" ? ".exe" : "";
  for (const folder of (process.env.PATH || "").split(path.delimiter)) {
    if (!folder) continue;
    const candidate = path.join(folder, `${name}${suffix}`);
    if (fs.existsSync(candidate)) return candidate;
  }
  return "";
}

function findFile(dir, name, depth) {
  if (depth < 0 || !fs.existsSync(dir)) return "";
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return "";
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase() === name) return path.join(dir, entry.name);
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = findFile(path.join(dir, entry.name), name, depth - 1);
    if (found) return found;
  }
  return "";
}

function locateCompiler() {
  if (process.env.MNW_CXX && fs.existsSync(process.env.MNW_CXX)) return process.env.MNW_CXX;
  const onPath = fromPath("g++");
  if (onPath) return onPath;
  const fixed = [
    "C:\\mingw64\\bin\\g++.exe",
    "C:\\msys64\\ucrt64\\bin\\g++.exe",
    "C:\\msys64\\mingw64\\bin\\g++.exe",
    "C:\\WinLibs\\mingw64\\bin\\g++.exe",
  ];
  for (const candidate of fixed) {
    if (fs.existsSync(candidate)) return candidate;
  }
  const local = process.env.LOCALAPPDATA || "";
  const roots = [
    path.join(local, "Microsoft", "WinGet", "Packages"),
    "C:\\Program Files\\WinLibs",
    "C:\\Program Files\\mingw64",
  ];
  for (const root of roots) {
    const found = findFile(root, "g++.exe", 5);
    if (found) return found;
  }
  return "";
}

function runProcess(command, args, input, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      env: options.env || process.env,
      windowsHide: true,
    });
    const out = [];
    const err = [];
    const timer = setTimeout(() => {
      child.kill();
      const error = fail(options.timeoutMessage || "The program did not finish before the time limit.");
      error.timedOut = true;
      reject(error);
    }, options.timeoutMs || 20000);
    child.stdout.on("data", (chunk) => out.push(chunk));
    child.stderr.on("data", (chunk) => err.push(chunk));
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(out).toString("utf8"),
        stderr: Buffer.concat(err).toString("utf8"),
      });
    });
    if (input) child.stdin.write(input);
    child.stdin.end();
  });
}

function ensureCompiler() {
  if (compilerPath && fs.existsSync(compilerPath)) return compilerPath;
  compilerPath = locateCompiler();
  if (!compilerPath) throw fail("g++ was not found on this computer, so mnw.cpp and nsw_approx.cpp cannot be compiled and run.");
  return compilerPath;
}

async function compileNative(name) {
  const root = repoRoot();
  const compiler = ensureCompiler();
  const source = path.join(root, `${name}.cpp`);
  const exe = path.join(root, `${name}.exe`);
  if (fs.existsSync(exe) && fs.statSync(exe).mtimeMs >= fs.statSync(source).mtimeMs) return { exe, compiler };
  const attempts = [
    ["-O3", "-std=c++17", "-static", "-static-libgcc", "-static-libstdc++", "-o", exe, source],
    ["-O3", "-std=c++17", "-o", exe, source],
  ];
  let last = "";
  for (const args of attempts) {
    const result = await runProcess(compiler, args, "", {
      cwd: root,
      timeoutMs: 120000,
      timeoutMessage: `Compiling ${name}.cpp exceeded the time limit.`,
    });
    if (result.code === 0 && fs.existsSync(exe)) return { exe, compiler };
    last = (result.stderr || result.stdout).trim();
  }
  throw fail(`Failed to compile ${name}.cpp: ${last || "g++ left no error message."}`);
}

function ensureExe(name) {
  if (!compiling.has(name)) {
    compiling.set(
      name,
      compileNative(name).catch((error) => {
        compiling.delete(name);
        throw error;
      }),
    );
  }
  return compiling.get(name);
}

function nativeEnv(compiler) {
  const env = { ...process.env };
  env.PATH = `${path.dirname(compiler)}${path.delimiter}${env.PATH || ""}`;
  return env;
}

function batchInput(values) {
  return `${[`${values.length} ${values[0].length}`, ...values.map((row) => row.join(" "))].join("\n")}\n`;
}

export function validateMatrix(values) {
  if (!Array.isArray(values) || values.length < LIMITS.minPeople) {
    throw fail(`This page needs at least ${LIMITS.minPeople} people.`, 400);
  }
  const width = Array.isArray(values[0]) ? values[0].length : 0;
  if (width < LIMITS.minItems) {
    throw fail(`This page needs at least ${LIMITS.minItems} item.`, 400);
  }
  for (const row of values) {
    if (!Array.isArray(row) || row.length !== width) throw fail("Every person needs a score for every item.", 400);
    for (const value of row) {
      if (!Number.isInteger(value) || value < 0) throw fail("Scores must be non-negative integers.", 400);
    }
  }
}

function explainMnwFailure(text) {
  const message = text.trim();
  if (message.includes("128 bits")) return "mnw.cpp found a product or total beyond 128 bits and did not return an allocation. Use smaller scores.";
  return `mnw.cpp did not return a result: ${message || "it left no error message."}`;
}

function batchFields(text, program) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s+/);
    map.set(parts[0], parts.slice(1));
  }
  const required = (key) => {
    if (!map.has(key)) throw fail(`${program} output is missing ${key}.`);
    return map.get(key);
  };
  return { map, required };
}

function parseBatch(text) {
  const { map, required } = batchFields(text, "mnw.cpp");
  const outcome = (label) => ({
    assignment: required(`${label}_assignment`).map(Number),
    utilities: required(`${label}_utilities`),
    count: Number(required(`${label}_count`)[0]),
    product: required(`${label}_product`)[0],
    nodes: Number(required(`${label}_nodes`)[0]),
  });
  const pruned = outcome("pruned");
  if (pruned.assignment.some((owner) => !Number.isInteger(owner))) throw fail("mnw.cpp returned an allocation that could not be read.");
  return {
    pruned,
    full: map.has("full_skipped") ? null : outcome("full"),
    greedy: required("greedy_assignment").map(Number),
  };
}

// When the exact search passes `limitMs`, it is stopped and the
// 2-approximation answers instead. That answer is labelled exact: false,
// because it is Pareto optimal but not guaranteed to be EF1.
export async function runMnw(values, { limitMs = EXACT_LIMIT_MS } = {}) {
  validateMatrix(values);
  // Compile the approximation now, so a timeout does not also wait for g++.
  ensureExe("nsw_approx").catch(() => {});
  const { exe, compiler } = await ensureExe("mnw");
  const root = repoRoot();
  let result;
  try {
    result = await runProcess(exe, ["--batch"], batchInput(values), {
      cwd: root,
      env: nativeEnv(compiler),
      timeoutMs: limitMs,
      timeoutMessage: "mnw.cpp did not finish before the time limit.",
    });
  } catch (error) {
    if (!error.timedOut) throw error;
    return runApproximation(values, limitMs);
  }
  if (result.code !== 0) throw fail(explainMnwFailure(result.stdout || result.stderr));
  return { exact: true, limitMs, ...parseBatch(result.stdout) };
}

function parseApproximation(text, values) {
  const { required } = batchFields(text, "nsw_approx.cpp");
  const assignment = required("assignment").map(Number);
  const utilities = required("utilities");
  if (
    assignment.length !== values[0].length ||
    assignment.some((owner) => !Number.isInteger(owner) || owner < 0 || owner >= values.length) ||
    utilities.length !== values.length
  ) {
    throw fail("nsw_approx.cpp returned an allocation that could not be read.");
  }
  const positive = utilities.filter((utility) => BigInt(utility) > 0n);
  const product = positive.reduce((total, utility) => total * BigInt(utility), 1n);
  return {
    pruned: { assignment, utilities, count: positive.length, product: positive.length ? String(product) : "0", nodes: 0 },
    approximation: {
      cleared: required("cleared")[0] === "1",
      prop1: required("prop1")[0] === "1",
      ms: Number(required("ms")[0]),
    },
  };
}

async function runApproximation(values, limitMs) {
  const { exe, compiler } = await ensureExe("nsw_approx");
  const result = await runProcess(exe, ["--batch"], batchInput(values), {
    cwd: repoRoot(),
    env: nativeEnv(compiler),
    timeoutMs: 20000,
    timeoutMessage: "The exact search ran out of time, and nsw_approx.cpp did not finish either.",
  });
  if (result.code !== 0) {
    throw fail(`nsw_approx.cpp did not finish: ${(result.stdout || result.stderr).trim() || "it left no error message."}`);
  }
  const { pruned, approximation } = parseApproximation(result.stdout, values);
  return {
    exact: false,
    limitMs,
    pruned,
    full: null,
    greedy: maxSumAssignment(values),
    approximation,
  };
}

function pythonExecutable() {
  return fromPath("python") || fromPath("py") || "python";
}

export async function runRoundRobin(payload) {
  validateMatrix(payload.values);
  const mode = payload.mode || "check";
  if (!["check", "step", "all"].includes(mode)) throw fail("Mode must be check, step, or all.", 400);
  if (!Array.isArray(payload.order) || !Array.isArray(payload.picks)) throw fail("The order and the picks must be lists.", 400);
  const root = repoRoot();
  const script = path.join(root, "round_robin.py");
  const env = { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" };
  const result = await runProcess(pythonExecutable(), ["-X", "utf8", script, "--json"], JSON.stringify(payload), {
    cwd: root,
    env,
    timeoutMs: 20000,
    timeoutMessage: "round_robin.py did not finish before the time limit.",
  });
  let data = null;
  try {
    data = JSON.parse(result.stdout);
  } catch {
    throw fail(`round_robin.py did not leave a readable result: ${(result.stderr || result.stdout).trim()}`);
  }
  if (result.code !== 0 || data.error) throw fail(`round_robin.py did not finish: ${data.error || "it left no error message."}`);
  return data;
}
