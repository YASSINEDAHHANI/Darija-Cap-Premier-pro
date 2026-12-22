// Bundles a TypeScript source file so node:test can import it (esbuild ships with Vite).
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

export async function bundle(relPath, options = {}) {
  const out = await build({
    entryPoints: [path.join(root, relPath)],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    logLevel: "error",
    ...options,
  });
  return out.outputFiles[0].text;
}

export async function load(relPath) {
  const code = await bundle(relPath);
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}
