import type { SystemFontItem } from "../types/darijacap";

export interface ScannedFontItem extends SystemFontItem {
  familyName?: string;
  fileName?: string;
}

interface FontFsLike {
  existsSync: (p: string) => boolean;
  readdirSync: (p: string) => string[];
  statSync?: (p: string) => { isDirectory: () => boolean };
  openSync?: (p: string, flags: string) => number;
  readSync?: (
    fd: number,
    buffer: Uint8Array,
    offset: number,
    length: number,
    position: number
  ) => number;
  closeSync?: (fd: number) => void;
  readFileSync: (p: string) => Uint8Array;
}

interface FontPathLike {
  join: (...parts: string[]) => string;
  extname: (p: string) => string;
  basename?: (p: string) => string;
}

export interface FontScanExtra {
  osMod?: { homedir?: () => string; platform?: () => string };
  childProcessMod?: {
    spawnSync?: (
      cmd: string,
      args: string[],
      opts?: Record<string, unknown>
    ) => { status?: number | null; stdout?: string };
  };
}

const VALID_SFNT_VERSIONS = new Set([
  0x00010000, // TrueType / variable TT
  0x4f54544f, // 'OTTO' CFF/OpenType
  0x74727565, // 'true'
]);

const TTC_TAG = 0x74746366; // 'ttcf'
const SUPPORTED_FONT_EXTS = new Set([".ttf", ".otf", ".ttc"]);

let cachedFonts: ScannedFontItem[] | null = null;

function decodeNameBytes(bytes: Uint8Array, platformID: number): string {
  if (bytes.length === 0) return "";
  let out = "";
  if (platformID === 3 || platformID === 0) {
    // Big-endian UTF-16 pairs
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code > 0) out += String.fromCharCode(code);
    }
  } else {
    // Mac Roman / ASCII
    for (let i = 0; i < bytes.length; i++) {
      const code = bytes[i];
      if (code >= 0x20 && code !== 0x7f) out += String.fromCharCode(code);
    }
  }
  return out.replace(/\0/g, "").trim();
}

function scoreNameRecord(
  platformID: number,
  encodingID: number,
  languageID: number
): number {
  if (platformID === 3 && (encodingID === 1 || encodingID === 10)) {
    return languageID === 0x0409 ? 6 : 5;
  }
  if (platformID === 3) return 4;
  if (platformID === 0) return 3;
  if (platformID === 1 && languageID === 0) return 2;
  if (platformID === 1) return 1;
  return 0;
}

function sanitizePostScriptFallback(family: string, subfamily: string): string {
  const famClean = family
    .trim()
    .replace(/\s+/g, "")
    .replace(/[^\x21-\x7E]/g, "");
  if (!famClean) return "";
  const subClean = subfamily
    .trim()
    .replace(/\s+/g, "")
    .replace(/[^\x21-\x7E]/g, "");
  const raw =
    subClean && !/^regular$/i.test(subClean) ? `${famClean}-${subClean}` : famClean;
  return /^[!-~]+$/.test(raw) ? raw : "";
}

function parseSingleSfntFace(
  readRange: (offset: number, length: number) => Uint8Array | null,
  sfntOffset: number,
  fileName?: string
): ScannedFontItem | null {
  try {
    const header = readRange(sfntOffset, 12);
    if (!header || header.length < 12) return null;
    const hView = new DataView(header.buffer, header.byteOffset, header.byteLength);
    const sfnt = hView.getUint32(0, false);
    if (!VALID_SFNT_VERSIONS.has(sfnt)) return null;

    const numTables = hView.getUint16(4, false);
    if (numTables === 0 || numTables > 256) return null;

    const dirBytes = readRange(sfntOffset + 12, numTables * 16);
    if (!dirBytes || dirBytes.length < numTables * 16) return null;
    const dView = new DataView(
      dirBytes.buffer,
      dirBytes.byteOffset,
      dirBytes.byteLength
    );

    let nameOffset = -1;
    let nameLength = 0;
    for (let i = 0; i < numTables; i++) {
      const pos = i * 16;
      const tag = String.fromCharCode(
        dirBytes[pos],
        dirBytes[pos + 1],
        dirBytes[pos + 2],
        dirBytes[pos + 3]
      );
      if (tag === "name") {
        nameOffset = dView.getUint32(pos + 8, false);
        nameLength = dView.getUint32(pos + 12, false);
        break;
      }
    }

    if (nameOffset < 0 || nameLength < 6 || nameLength > 8_000_000) {
      return null;
    }

    const nameBuf = readRange(nameOffset, nameLength);
    if (!nameBuf || nameBuf.length < 6) return null;
    const nView = new DataView(
      nameBuf.buffer,
      nameBuf.byteOffset,
      nameBuf.byteLength
    );

    const count = nView.getUint16(2, false);
    const stringOffset = nView.getUint16(4, false);
    if (stringOffset > nameBuf.length) return null;

    const best: Record<number, { score: number; value: string }> = {};

    for (let i = 0; i < count; i++) {
      const recOff = 6 + i * 12;
      if (recOff + 12 > stringOffset || recOff + 12 > nameBuf.length) break;

      const platformID = nView.getUint16(recOff, false);
      const encodingID = nView.getUint16(recOff + 2, false);
      const languageID = nView.getUint16(recOff + 4, false);
      const nameID = nView.getUint16(recOff + 6, false);
      if (
        nameID !== 1 &&
        nameID !== 2 &&
        nameID !== 4 &&
        nameID !== 6 &&
        nameID !== 16 &&
        nameID !== 17
      ) {
        continue;
      }

      const strLen = nView.getUint16(recOff + 8, false);
      const strOff = nView.getUint16(recOff + 10, false);
      const start = stringOffset + strOff;
      const end = start + strLen;
      if (strLen === 0 || end > nameBuf.length) continue;

      const score = scoreNameRecord(platformID, encodingID, languageID);
      if (best[nameID] && best[nameID].score > score) continue;

      const decoded = decodeNameBytes(nameBuf.subarray(start, end), platformID);
      if (!decoded) continue;

      if (!best[nameID] || score >= best[nameID].score) {
        best[nameID] = { score, value: decoded };
      }
    }

    const typographicFamily = best[16]?.value || "";
    const fontFamily = best[1]?.value || "";
    const effectiveFamily = typographicFamily || fontFamily;
    const effectiveSubfamily = best[17]?.value || best[2]?.value || "";
    const fullName = best[4]?.value || "";
    const psRaw = (best[6]?.value || "").replace(/\0/g, "").trim();

    let postScriptName = psRaw;
    if (!postScriptName && effectiveFamily) {
      postScriptName = sanitizePostScriptFallback(
        effectiveFamily,
        effectiveSubfamily
      );
    } else if (postScriptName && /\s/.test(postScriptName)) {
      const collapsed = postScriptName.replace(/\s+/g, "-");
      if (/^[!-~]+$/.test(collapsed)) {
        postScriptName = collapsed;
      }
    }

    if (!postScriptName || !/^[!-~]+$/.test(postScriptName)) {
      return null;
    }

    const displayName =
      fullName ||
      (effectiveFamily &&
      effectiveSubfamily &&
      !/^regular$/i.test(effectiveSubfamily)
        ? `${effectiveFamily} ${effectiveSubfamily}`
        : effectiveFamily) ||
      postScriptName;

    if (
      !displayName ||
      displayName.startsWith(".") ||
      postScriptName.startsWith(".")
    ) {
      return null;
    }

    return {
      postScriptName,
      displayName,
      familyName: effectiveFamily || displayName,
      ...(fileName ? { fileName } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * Parses OpenType `name` tables for `.ttf`, `.otf`, and multi-face `.ttc` TrueType Collections
 * without loading the full font file into RAM.
 */
export function parseOpenTypeFontFaces(
  readRange: (offset: number, length: number) => Uint8Array | null,
  fileName?: string
): ScannedFontItem[] {
  try {
    const header = readRange(0, 12);
    if (!header || header.length < 12) return [];
    const hView = new DataView(header.buffer, header.byteOffset, header.byteLength);
    const tag = hView.getUint32(0, false);

    if (tag === TTC_TAG) {
      const numFonts = hView.getUint32(8, false);
      if (numFonts === 0 || numFonts > 64) return [];
      const offsetsBuf = readRange(12, numFonts * 4);
      if (!offsetsBuf || offsetsBuf.length < numFonts * 4) return [];
      const oView = new DataView(
        offsetsBuf.buffer,
        offsetsBuf.byteOffset,
        offsetsBuf.byteLength
      );
      const out: ScannedFontItem[] = [];
      for (let i = 0; i < numFonts; i++) {
        const sfntOffset = oView.getUint32(i * 4, false);
        const face = parseSingleSfntFace(readRange, sfntOffset, fileName);
        if (face) out.push(face);
      }
      return out;
    }

    const single = parseSingleSfntFace(readRange, 0, fileName);
    return single ? [single] : [];
  } catch {
    return [];
  }
}

export function parseOpenTypeFontNames(
  readRange: (offset: number, length: number) => Uint8Array | null
): SystemFontItem | null {
  return parseOpenTypeFontFaces(readRange)[0] || null;
}

function readFontsFromFile(
  filePath: string,
  fsMod: FontFsLike,
  pathMod: FontPathLike
): ScannedFontItem[] {
  const fileName = pathMod.basename
    ? pathMod.basename(filePath)
    : filePath.split(/[/\\]+/).pop() || "";

  if (fsMod.openSync && fsMod.readSync && fsMod.closeSync) {
    let fd = -1;
    try {
      fd = fsMod.openSync(filePath, "r");
      return parseOpenTypeFontFaces((offset, length) => {
        const buf = new Uint8Array(length);
        const bytesRead = fsMod.readSync!(fd, buf, 0, length, offset);
        if (bytesRead <= 0) return null;
        return bytesRead === length ? buf : buf.subarray(0, bytesRead);
      }, fileName);
    } catch {
      return [];
    } finally {
      if (fd !== -1) {
        try {
          fsMod.closeSync(fd);
        } catch {
          // ignore
        }
      }
    }
  }

  try {
    const full = fsMod.readFileSync(filePath);
    return parseOpenTypeFontFaces((offset, length) => {
      if (offset + length > full.length) return null;
      return full.subarray(offset, offset + length);
    }, fileName);
  } catch {
    return [];
  }
}

function collectFontFilesInDir(
  dir: string,
  fsMod: FontFsLike,
  pathMod: FontPathLike,
  depth: number,
  outFiles: string[]
) {
  if (!dir || !fsMod.existsSync(dir)) return;
  let entries: string[] = [];
  try {
    entries = fsMod.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries) {
    if (!name || name.startsWith(".")) continue;
    const full = pathMod.join(dir, name);
    const ext = pathMod.extname(name).toLowerCase();
    if (SUPPORTED_FONT_EXTS.has(ext)) {
      outFiles.push(full);
    } else if (depth < 2 && fsMod.statSync) {
      try {
        if (fsMod.statSync(full).isDirectory()) {
          collectFontFilesInDir(full, fsMod, pathMod, depth + 1, outFiles);
        }
      } catch {
        // ignore unreadable subdirectories
      }
    }
  }
}

function expandEnvPlaceholders(
  rawPath: string,
  env: Record<string, string | undefined> | undefined,
  homeDir: string
): string {
  return rawPath.replace(/%([^%]+)%/g, (full, varName: string) => {
    const upper = varName.toUpperCase();
    if (env) {
      for (const [k, v] of Object.entries(env)) {
        if (k.toUpperCase() === upper && v) return v;
      }
    }
    if (upper === "USERPROFILE" && homeDir) return homeDir;
    if (upper === "LOCALAPPDATA" && homeDir) return `${homeDir}\\AppData\\Local`;
    if (upper === "WINDIR" || upper === "SYSTEMROOT") return "C:\\Windows";
    return full;
  });
}

function collectRegistryFontFiles(
  fsMod: FontFsLike,
  pathMod: FontPathLike,
  env: Record<string, string | undefined> | undefined,
  homeDir: string,
  winFontsDir: string,
  localFontsDir: string,
  extra?: FontScanExtra
): string[] {
  let spawnFn = extra?.childProcessMod?.spawnSync;
  if (
    !spawnFn &&
    typeof window !== "undefined" &&
    (window as unknown as { cep?: unknown }).cep &&
    typeof require === "function"
  ) {
    try {
      spawnFn = require("child_process").spawnSync;
    } catch {
      spawnFn = undefined;
    }
  }
  if (!spawnFn) return [];

  const regKeys = [
    "HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts",
    "HKCU\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts",
  ];

  const found: string[] = [];
  for (const key of regKeys) {
    try {
      const res = spawnFn("reg", ["query", key], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 4000,
      });
      if (res.status !== 0 || !res.stdout) continue;

      for (const line of String(res.stdout).split(/\r?\n/)) {
        const m = line.match(/REG_(?:EXPAND_)?SZ\s+(.+)$/i);
        if (!m) continue;
        const rawVal = m[1].trim().replace(/^"+|"+$/g, "");
        if (!rawVal) continue;
        const expanded = expandEnvPlaceholders(rawVal, env, homeDir);
        const ext = pathMod.extname(expanded).toLowerCase();
        if (!SUPPORTED_FONT_EXTS.has(ext)) continue;

        const isRelative =
          !expanded.includes(":") &&
          !expanded.startsWith("\\") &&
          !expanded.startsWith("/");
        if (isRelative) {
          const winCand = pathMod.join(winFontsDir, expanded);
          if (fsMod.existsSync(winCand)) {
            found.push(winCand);
          } else if (localFontsDir) {
            const locCand = pathMod.join(localFontsDir, expanded);
            if (fsMod.existsSync(locCand)) found.push(locCand);
          }
        } else if (fsMod.existsSync(expanded)) {
          found.push(expanded);
        }
      }
    } catch {
      // Ignore registry access failures cleanly
    }
  }
  return found;
}

export function scanSystemFontsFromDisk(
  fsMod: FontFsLike,
  pathMod: FontPathLike,
  env?: Record<string, string | undefined>,
  forceRefresh = false,
  extra?: FontScanExtra
): ScannedFontItem[] {
  if (cachedFonts && !forceRefresh) {
    return cachedFonts;
  }

  let homeDir = env?.USERPROFILE || env?.HOME || "";
  if (!homeDir && extra?.osMod?.homedir) {
    try {
      homeDir = extra.osMod.homedir();
    } catch {
      homeDir = "";
    }
  }
  if (
    !homeDir &&
    typeof window !== "undefined" &&
    (window as unknown as { cep?: unknown }).cep &&
    typeof require === "function"
  ) {
    try {
      homeDir = require("os").homedir();
    } catch {
      homeDir = "";
    }
  }

  const winDir = env?.WINDIR || "C:\\Windows";
  const winFontsDir = pathMod.join(winDir, "Fonts");
  const localAppData =
    env?.LOCALAPPDATA ||
    (homeDir ? pathMod.join(homeDir, "AppData", "Local") : "");
  const localFontsDir = localAppData
    ? pathMod.join(localAppData, "Microsoft", "Windows", "Fonts")
    : "";

  const dirs = [winFontsDir];
  if (localFontsDir) {
    dirs.push(localFontsDir);
  }

  const candidateFiles: string[] = [];
  for (const d of dirs) {
    collectFontFilesInDir(d, fsMod, pathMod, 0, candidateFiles);
  }

  const regFiles = collectRegistryFontFiles(
    fsMod,
    pathMod,
    env,
    homeDir,
    winFontsDir,
    localFontsDir,
    extra
  );
  for (const rf of regFiles) {
    candidateFiles.push(rf);
  }

  const seenPaths = new Set<string>();
  const uniqueFiles: string[] = [];
  for (const fPath of candidateFiles) {
    const norm = fPath.toLowerCase();
    if (!seenPaths.has(norm)) {
      seenPaths.add(norm);
      uniqueFiles.push(fPath);
    }
  }

  const byPostScript = new Map<string, ScannedFontItem>();
  for (const fPath of uniqueFiles) {
    const faces = readFontsFromFile(fPath, fsMod, pathMod);
    for (const face of faces) {
      const key = face.postScriptName.toLowerCase();
      if (!byPostScript.has(key)) {
        byPostScript.set(key, face);
      }
    }
  }

  const sorted = Array.from(byPostScript.values()).sort((a, b) =>
    a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" })
  );

  cachedFonts = sorted;
  return sorted;
}
