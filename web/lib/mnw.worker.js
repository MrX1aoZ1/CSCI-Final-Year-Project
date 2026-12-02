import createMnw from "./wasm/mnw.mjs";
import createNswApprox from "./wasm/nsw_approx.mjs";

function feed(text) {
  const bytes = new TextEncoder().encode(text);
  let index = 0;
  return () => (index < bytes.length ? bytes[index++] : null);
}

async function run(factory, input) {
  const lines = [];
  const errors = [];
  const module = await factory({
    stdin: feed(input),
    print: (line) => lines.push(line),
    printErr: (line) => errors.push(line),
  });
  let code = 0;
  try {
    code = module.callMain(["--batch"]);
  } catch (error) {
    code = typeof error?.status === "number" ? error.status : 1;
    if (typeof error?.status !== "number") errors.push(error instanceof Error ? error.message : String(error));
  }
  return { code, stdout: lines.join("\n"), stderr: errors.join("\n") };
}

self.onmessage = async (event) => {
  const { program, input } = event.data;
  try {
    const result = await run(program === "approx" ? createNswApprox : createMnw, input);
    self.postMessage({ ok: true, ...result });
  } catch (error) {
    self.postMessage({ ok: false, error: error instanceof Error ? error.message : "The WebAssembly program did not start." });
  }
};
