#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PRESETS_ROOT = path.resolve(__dirname, "..", "presets");

/**
 * Extracts `definition.json` from a `.mogrt` ZIP buffer without external dependencies.
 */
export function extractDefinitionJsonFromMogrtBuffer(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // Locate End of Central Directory (0x06054b50) from tail
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("Invalid .mogrt archive: EOCD header not found.");
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");

  let cursor = cdOffset;
  for (let idx = 0; idx < totalEntries && cursor + 46 <= bytes.length; idx++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;

    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const entryName = decoder.decode(
      bytes.subarray(cursor + 46, cursor + 46 + nameLen)
    );
    cursor += 46 + nameLen + extraLen + commentLen;

    const cleanName = entryName.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    if (cleanName !== "definition.json" && !cleanName.endsWith("/definition.json")) {
      continue;
    }

    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      throw new Error("Invalid .mogrt local header for definition.json.");
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    let jsonBytes;
    if (method === 0) {
      jsonBytes = rawSlice;
    } else if (method === 8) {
      jsonBytes = zlib.inflateRawSync(rawSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method (${method}) in .mogrt.`);
    }

    let text = decoder.decode(jsonBytes);
    if (text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }
    return JSON.parse(text);
  }

  throw new Error("definition.json not found inside .mogrt archive.");
}

function pickLocalizedName(uiNameObj) {
  const db = uiNameObj?.strDB;
  if (!Array.isArray(db) || db.length === 0) return "";
  const enUs = db.find(
    (entry) =>
      entry &&
      typeof entry.str === "string" &&
      entry.str.length > 0 &&
      String(entry.localeString || "").toLowerCase() === "en_us"
  );
  if (enUs) return enUs.str;
  const firstNonEmpty = db.find(
    (entry) => entry && typeof entry.str === "string" && entry.str.length > 0
  );
  return firstNonEmpty ? firstNonEmpty.str : "";
}

function collectAllLocalizedNames(uiNameObj) {
  const db = uiNameObj?.strDB;
  if (!Array.isArray(db)) return [];
  const names = [];
  for (const entry of db) {
    if (entry && typeof entry.str === "string" && entry.str.length > 0) {
      if (!names.includes(entry.str)) names.push(entry.str);
    }
  }
  return names;
}

/**
 * Parses Essential Graphics `clientControls` (plus `capsuleparams.capParams` fallback)
 * to extract exact Source Text and Color control display names in order.
 */
export function inspectDefinitionControls(def) {
  const textPropNames = [];
  const colorPropNames = [];
  const textPropAliases = [];
  const colorPropAliases = [];
  const allControls = [];
  let fontEditEnabled = false;
  let defaultFont = "";

  const pushUnique = (arr, val) => {
    if (val && !arr.includes(val)) arr.push(val);
  };

  // Build map from capPropMatchName -> capParam metadata + extract native duration & Responsive Time flags
  const capParamById = new Map();
  const capParamsList = [];
  let nativeDurationSec = 0;
  let compDurationSec = 0;
  let hasResponsiveTime = Number(def?.responsiveDesignVersion || 0) > 0;

  const sil = def?.sourceInfoLocalized;
  if (sil && typeof sil === "object") {
    for (const locKey of Object.keys(sil)) {
      const info = sil[locKey];
      if (!compDurationSec && info?.duration?.scale) {
        compDurationSec = +(info.duration.value / info.duration.scale).toFixed(3);
      }
      if (!nativeDurationSec) {
        const workIn = info?.workinpoint?.scale
          ? info.workinpoint.value / info.workinpoint.scale
          : 0;
        const workOut = info?.workoutpoint?.scale
          ? info.workoutpoint.value / info.workoutpoint.scale
          : null;
        if (workOut !== null && workOut > workIn) {
          nativeDurationSec = +(workOut - workIn).toFixed(3);
        } else if (compDurationSec > 0) {
          nativeDurationSec = compDurationSec;
        }
      }
      if (
        info?.hasFrozenUnstretchableRegions ||
        (Array.isArray(info?.protectedRegions) && info.protectedRegions.length > 0)
      ) {
        hasResponsiveTime = true;
      }

      const params = info?.capsuleparams?.capParams;
      if (Array.isArray(params)) {
        for (const cp of params) {
          capParamsList.push(cp);
          if (cp?.capPropMatchName && !capParamById.has(cp.capPropMatchName)) {
            capParamById.set(cp.capPropMatchName, cp);
          }
        }
      }
    }
  }
  if (Array.isArray(def?.protectedRegions) && def.protectedRegions.length > 0) {
    hasResponsiveTime = true;
  }

  const visitControl = (ctrl) => {
    if (!ctrl || typeof ctrl !== "object") return;
    const capMeta = ctrl?.id ? capParamById.get(ctrl.id) : undefined;
    const primaryName =
      pickLocalizedName(ctrl?.uiName) || capMeta?.capPropUIName || "";
    const aliases = collectAllLocalizedNames(ctrl?.uiName);
    if (capMeta?.capPropUIName && !aliases.includes(capMeta.capPropUIName)) {
      aliases.push(capMeta.capPropUIName);
    }

    const isText =
      ctrl?.type === 6 ||
      capMeta?.capPropType === 0 ||
      Boolean(ctrl?.fonteditinfo) ||
      Boolean(ctrl?.value && typeof ctrl.value === "object" && Array.isArray(ctrl.value.strDB));

    const isColor =
      ctrl?.type === 4 ||
      capMeta?.capPropType === 3 ||
      (Array.isArray(ctrl?.value) && ctrl.value.length === 4);

    if (isText) {
      if (ctrl?.fonteditinfo?.capPropFontEdit || capMeta?.capPropFontEdit) {
        fontEditEnabled = true;
      }
      if (!defaultFont) {
        defaultFont =
          ctrl?.fonteditinfo?.fontEditValue ||
          (Array.isArray(capMeta?.fontEditValue) ? capMeta.fontEditValue[0] : "") ||
          "";
      }
    }

    allControls.push({
      id: ctrl?.id || "",
      type: ctrl?.type,
      kind: isText ? "text" : isColor ? "color" : "other",
      displayName: primaryName,
      aliases,
    });

    if (isText && primaryName) {
      pushUnique(textPropNames, primaryName);
      for (const a of aliases) pushUnique(textPropAliases, a);
    } else if (isColor && primaryName) {
      pushUnique(colorPropNames, primaryName);
      for (const a of aliases) pushUnique(colorPropAliases, a);
    }

    const nested = ctrl?.children || ctrl?.clientControls || ctrl?.groupItems;
    if (Array.isArray(nested)) {
      for (const child of nested) visitControl(child);
    }
  };

  const controls = Array.isArray(def?.clientControls) ? def.clientControls : [];
  if (controls.length > 0) {
    for (const ctrl of controls) visitControl(ctrl);
  } else if (capParamsList.length > 0) {
    for (const cp of capParamsList) {
      const name = cp?.capPropUIName || "";
      if (!name) continue;
      if (cp?.capPropType === 0 || typeof cp?.textEditValue === "string") {
        if (cp?.capPropFontEdit) fontEditEnabled = true;
        if (!defaultFont && Array.isArray(cp?.fontEditValue) && cp.fontEditValue[0]) {
          defaultFont = cp.fontEditValue[0];
        }
        pushUnique(textPropNames, name);
        pushUnique(textPropAliases, name);
      } else if (
        cp?.capPropType === 3 ||
        (Array.isArray(cp?.capPropDefault) && cp.capPropDefault.length === 4)
      ) {
        pushUnique(colorPropNames, name);
        pushUnique(colorPropAliases, name);
      }
    }
  }

  return {
    textPropNames,
    colorPropNames,
    textPropAliases,
    colorPropAliases,
    fontEditEnabled,
    defaultFont,
    nativeDurationSec,
    compDurationSec,
    hasResponsiveTime,
    detectedColorMode: colorPropNames.length >= 2 ? "gradient-deep" : "single",
    controls: allControls,
  };
}

export function inspectMogrtFile(filePath) {
  const buf = fs.readFileSync(filePath);
  const def = extractDefinitionJsonFromMogrtBuffer(buf);
  const result = inspectDefinitionControls(def);
  return {
    filePath,
    fileName: path.basename(filePath),
    capsuleName: def?.capsuleName || path.basename(filePath, ".mogrt"),
    ...result,
  };
}

export function inspectAllMogrts(presetsRoot = DEFAULT_PRESETS_ROOT) {
  const report = { base: [], hero: [] };
  for (const group of ["base", "hero"]) {
    const dir = path.join(presetsRoot, group);
    if (!fs.existsSync(dir)) continue;
    const files = fs
      .readdirSync(dir)
      .filter((f) => !f.startsWith(".") && path.extname(f).toLowerCase() === ".mogrt")
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    for (const file of files) {
      const abs = path.join(dir, file);
      try {
        report[group].push(inspectMogrtFile(abs));
      } catch (err) {
        report[group].push({
          filePath: abs,
          fileName: file,
          error: err instanceof Error ? err.message : String(err),
          textPropNames: [],
          colorPropNames: [],
          textPropAliases: [],
          colorPropAliases: [],
          detectedColorMode: "single",
          controls: [],
        });
      }
    }
  }
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const presetsRoot = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_PRESETS_ROOT;
  const summary = inspectAllMogrts(presetsRoot);
  console.log(JSON.stringify(summary, null, 2));
}
