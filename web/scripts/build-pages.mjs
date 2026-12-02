import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const webRoot = process.cwd();
const apiDir = path.join(webRoot, "app", "api");
const hiddenDir = path.join(webRoot, "app", "_api");
const stage = path.join(webRoot, ".pages-build");

if (!fs.existsSync(apiDir)) {
  throw new Error("app/api is missing, so the static export cannot hide the server routes.");
}

function runBuild(cwd) {
  const env = { ...process.env, GITHUB_PAGES: "1" };
  delete env.NEXT_DIST_DIR;
  return new Promise((resolve, reject) => {
    const child = spawn("npx", ["next", "build"], {
      cwd,
      env,
      stdio: "inherit",
      shell: true,
    });
    child.on("error", reject);
    child.on("close", (status) => resolve(status ?? 1));
  });
}

function copyTree(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (from === webRoot && (entry.name === "node_modules" || entry.name === "out" || entry.name === ".pages-build" || entry.name.startsWith(".next"))) {
      continue;
    }
    const src = path.join(from, entry.name);
    const dest = path.join(to, entry.name);
    if (entry.isDirectory()) copyTree(src, dest);
    else if (entry.isFile()) fs.copyFileSync(src, dest);
  }
}

async function buildFromCopy() {
  fs.rmSync(stage, { recursive: true, force: true });
  copyTree(webRoot, stage);
  fs.rmSync(path.join(stage, "app", "api"), { recursive: true, force: true });
  fs.symlinkSync(path.join(webRoot, "node_modules"), path.join(stage, "node_modules"), "junction");
  const code = await runBuild(stage);
  const stagedOut = path.join(stage, "out");
  const out = path.join(webRoot, "out");
  if (code === 0 && fs.existsSync(stagedOut)) {
    fs.rmSync(out, { recursive: true, force: true });
    fs.cpSync(stagedOut, out, { recursive: true });
  }
  fs.rmSync(stage, { recursive: true, force: true });
  return code;
}

let code = 1;
let moved = false;
try {
  try {
    if (fs.existsSync(hiddenDir)) throw new Error("app/_api already exists. Move it aside before building the static site.");
    fs.renameSync(apiDir, hiddenDir);
    moved = true;
  } catch (error) {
    if (!["EPERM", "EACCES", "EBUSY", "ENOTEMPTY"].includes(error.code)) throw error;
    code = await buildFromCopy();
  }
  if (moved) code = await runBuild(webRoot);
} finally {
  if (moved && !fs.existsSync(apiDir) && fs.existsSync(hiddenDir)) fs.renameSync(hiddenDir, apiDir);
}

if (code !== 0) process.exit(code);
fs.writeFileSync(path.join(webRoot, "out", ".nojekyll"), "");
