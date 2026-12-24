import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cep, CepOptions, runAction } from "vite-cep-plugin";
import cepConfig from "./cep.config";
import child_process from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { extendscriptConfig } from "./vite.es.config";
import { scanPresetsFromDisk } from "./src/js/lib/presetDiscovery";
import { scanSystemFontsSync } from "./src/js/lib/fontScanner";

const extensions = [".js", ".ts", ".tsx"];

const devDist = "dist";
const cepDist = "cep";

const src = path.resolve(__dirname, "src");
const root = path.resolve(src, "js");
const outDir = path.resolve(__dirname, "dist", cepDist);
const presetsRoot = path.resolve(__dirname, "..", "runtime", "presets");

const MIME_BY_EXT: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

function presetDevServerPlugin(): Plugin {
  let fontList: ReturnType<typeof scanSystemFontsSync> = [];
  return {
    name: "darijacap-preset-dev-middleware",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || "";
        const urlPath = rawUrl.split("?")[0];

        if (urlPath === "/__presets/catalog") {
          const catalog = scanPresetsFromDisk(
            presetsRoot,
            fs,
            path,
            (group, filename) =>
              `/__presets/media/${group}/${encodeURIComponent(filename)}`,
            zlib
          );
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify(catalog));
          return;
        }

        if (urlPath === "/__fonts") {
          fontList = scanSystemFontsSync({
            fs,
            path,
            env: process.env,
            homeDir: os.homedir(),
            spawnSync: child_process.spawnSync,
          });
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(JSON.stringify(fontList));
          return;
        }

        // Only files of fonts found by the scan above can be read.
        if (urlPath.startsWith("/__fonts/file/")) {
          const name = decodeURIComponent(urlPath.slice("/__fonts/file/".length));
          const file = fontList.find((f) => f.postScriptName === name)?.filePath;
          res.statusCode = file ? 200 : 404;
          res.end(file ? fs.readFileSync(file) : "Font not found");
          return;
        }

        if (urlPath.startsWith("/__presets/media/")) {
          const rel = urlPath.slice("/__presets/media/".length);
          const slashIdx = rel.indexOf("/");
          if (slashIdx === -1) {
            res.statusCode = 400;
            res.end("Invalid media path");
            return;
          }

          const group = rel.slice(0, slashIdx);
          if (group !== "base" && group !== "hero") {
            res.statusCode = 403;
            res.end("Forbidden group");
            return;
          }

          let decodedFilename = "";
          try {
            decodedFilename = path.basename(
              decodeURIComponent(rel.slice(slashIdx + 1))
            );
          } catch {
            res.statusCode = 400;
            res.end("Malformed filename");
            return;
          }

          const groupDir = path.resolve(presetsRoot, group);
          const filePath = path.resolve(groupDir, decodedFilename);
          if (
            !filePath.startsWith(groupDir + path.sep) ||
            !fs.existsSync(filePath)
          ) {
            res.statusCode = 404;
            res.end("Preset media not found");
            return;
          }

          const stat = fs.statSync(filePath);
          const ext = path.extname(filePath).toLowerCase();
          const contentType =
            MIME_BY_EXT[ext] || "application/octet-stream";
          const rangeHeader = req.headers.range;

          res.setHeader("Accept-Ranges", "bytes");
          res.setHeader("Content-Type", contentType);
          res.setHeader("Cache-Control", "no-store");

          if (rangeHeader) {
            const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
            if (!match) {
              res.statusCode = 416;
              res.setHeader("Content-Range", `bytes */${stat.size}`);
              res.end();
              return;
            }
            const start = match[1] ? parseInt(match[1], 10) : 0;
            const end = match[2]
              ? Math.min(parseInt(match[2], 10), stat.size - 1)
              : stat.size - 1;

            if (start >= stat.size || end < start) {
              res.statusCode = 416;
              res.setHeader("Content-Range", `bytes */${stat.size}`);
              res.end();
              return;
            }

            res.statusCode = 206;
            res.setHeader(
              "Content-Range",
              `bytes ${start}-${end}/${stat.size}`
            );
            res.setHeader("Content-Length", String(end - start + 1));
            fs.createReadStream(filePath, { start, end }).pipe(res);
            return;
          }

          res.statusCode = 200;
          res.setHeader("Content-Length", String(stat.size));
          fs.createReadStream(filePath).pipe(res);
          return;
        }

        next();
      });
    },
  };
}

const debugReact = process.env.DEBUG_REACT === "true";
const isProduction = process.env.NODE_ENV === "production";
const isMetaPackage = process.env.ZIP_PACKAGE === "true";
const isPackage = process.env.ZXP_PACKAGE === "true" || isMetaPackage;
const isServe = process.env.SERVE_PANEL === "true";
const action = process.env.BOLT_ACTION;

let input: { [key: string]: string } = {};
cepConfig.panels.map((panel) => {
  input[panel.name] = path.resolve(root, panel.mainPath);
});

const config: CepOptions = {
  cepConfig,
  isProduction,
  isPackage,
  isMetaPackage,
  isServe,
  debugReact,
  dir: `${__dirname}/${devDist}`,
  cepDist: cepDist,
  zxpOutput: `${__dirname}/${devDist}/zxp/${cepConfig.id}`,
  zipOutput: `${__dirname}/${devDist}/zip/${cepConfig.displayName}_${cepConfig.version}`,
  packages: cepConfig.installModules || [],
};

if (action) runAction(config, action);

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [presetDevServerPlugin(), react(), cep(config)],
  resolve: {
    alias: [{ find: "@esTypes", replacement: path.resolve(__dirname, "src") }],
  },
  root,
  clearScreen: false,
  server: {
    port: cepConfig.port,
  },
  preview: {
    port: cepConfig.servePort,
  },

  build: {
    sourcemap: isPackage ? cepConfig.zxp.sourceMap : cepConfig.build?.sourceMap,
    watch: {
      include: "src/jsx/**",
    },
    rollupOptions: {
      input,
      output: {
        manualChunks: {},
        preserveModules: false,
        format: "cjs",
        entryFileNames: "assets/[name]-[hash].cjs",
        chunkFileNames: "assets/[name]-[hash].cjs",
      },
    },
    target: "chrome74",
    outDir,
  },
});

// rollup es3 build
const outPathExtendscript = path.join("dist", cepDist, "jsx", "index.js");
extendscriptConfig(
  `src/jsx/index.ts`,
  outPathExtendscript,
  cepConfig,
  extensions,
  isProduction,
  isPackage
);
