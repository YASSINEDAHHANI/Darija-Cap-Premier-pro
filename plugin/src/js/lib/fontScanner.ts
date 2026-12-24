import type { SystemFontItem } from "../types/darijacap";

/**
 * Finds every font Premiere Pro can use on Windows and reads its real names from the file itself.
 *
 *  - C:\Windows\Fonts and the per-user font folder
 *  - fonts registered elsewhere (HKLM / HKCU ...\CurrentVersion\Fonts), Store apps included
 *  - Adobe Fonts synced by Creative Cloud (hidden files without extension), fonts uploaded to
 *    Creative Cloud, and Adobe's shared font folder
 *
 * Handles .ttf, .otf, .ttc / .otc collections and the named styles of variable fonts.
 */

export type ScannedFontItem = SystemFontItem;

type ReadRange = (offset: number, length: number) => Uint8Array | null;
type FontSource = NonNullable<SystemFontItem["source"]>;
type Env = Record<string, string | undefined>;

export interface FontFsLike {
  existsSync: (p: string) => boolean;
  readdirSync: (p: string) => string[];
  statSync: (p: string) => { isDirectory: () => boolean };
  openSync: (p: string, flags: string) => number;
  readSync: (fd: number, buffer: Uint8Array, offset: number, length: number, position: number) => number;
  closeSync: (fd: number) => void;
}

export interface FontPathLike {
  join: (...parts: string[]) => string;
  extname: (p: string) => string;
  basename: (p: string) => string;
}

export interface FontScanDeps {
  fs: FontFsLike;
  path: FontPathLike;
  env?: Env;
  homeDir?: string;
  spawnSync?: (
    cmd: string,
    args: string[],
    opts?: Record<string, unknown>
  ) => { status?: number | null; stdout?: string | Uint8Array };
}

// --- OpenType tables -----------------------------------------------------------------------

const SFNT_VERSIONS = new Set([0x00010000, 0x4f54544f /* OTTO */, 0x74727565 /* true */]);
const COLLECTION_TAG = 0x74746366; // ttcf
const FONT_EXTENSIONS = new Set([".ttf", ".otf", ".ttc", ".otc"]);
const MAX_TABLE_BYTES = 8_000_000;
const NAME = { family: 1, style: 2, full: 4, postScript: 6, typoFamily: 16, typoStyle: 17, variationPrefix: 25 };

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const isPostScriptName = (s: string) => /^[!-~]+$/.test(s);
const asciiAlnum = (s: string) => s.replace(/[^A-Za-z0-9]/g, "");

function decodeName(bytes: Uint8Array, platformId: number): string {
  let out = "";
  if (platformId === 1) {
    for (const code of bytes) if (code >= 0x20 && code !== 0x7f) out += String.fromCharCode(code);
  } else {
    for (let i = 0; i + 1 < bytes.length; i += 2) {
      const code = (bytes[i] << 8) | bytes[i + 1];
      if (code) out += String.fromCharCode(code);
    }
  }
  return out.trim();
}

/** Best string for every name ID: Windows English first, then other Windows, Unicode, Mac. */
function readNames(table: Uint8Array): Map<number, string> {
  const v = view(table);
  const count = v.getUint16(2);
  const strings = v.getUint16(4);
  const best = new Map<number, { score: number; value: string }>();
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 12;
    if (at + 12 > table.length) break;
    const platformId = v.getUint16(at);
    const languageId = v.getUint16(at + 4);
    const nameId = v.getUint16(at + 6);
    const start = strings + v.getUint16(at + 10);
    const end = start + v.getUint16(at + 8);
    if (end > table.length || end === start) continue;
    const score =
      platformId === 3 ? (languageId === 0x0409 ? 6 : 4) : platformId === 0 ? 3 : languageId === 0 ? 2 : 1;
    if ((best.get(nameId)?.score ?? 0) >= score) continue;
    const value = decodeName(table.subarray(start, end), platformId);
    if (value) best.set(nameId, { score, value });
  }
  return new Map([...best].map(([id, b]) => [id, b.value]));
}

/** True when the font's character map draws every one of these code points. */
function coversAll(cmap: Uint8Array, codePoints: number[]): boolean {
  const v = view(cmap);
  let table = -1;
  let format = 0;
  for (let i = 0; i < v.getUint16(2); i++) {
    const platformId = v.getUint16(4 + i * 8);
    const encodingId = v.getUint16(6 + i * 8);
    const at = v.getUint32(8 + i * 8);
    if (platformId !== 0 && !(platformId === 3 && (encodingId === 1 || encodingId === 10))) continue;
    const f = v.getUint16(at);
    if ((f === 4 || f === 12) && f >= format) {
      table = at;
      format = f;
    }
  }
  if (table < 0) return false;

  if (format === 12) {
    const groups = v.getUint32(table + 12);
    return codePoints.every((cp) => {
      for (let g = 0; g < groups; g++) {
        const at = table + 16 + g * 12;
        if (cp <= v.getUint32(at + 4)) return cp >= v.getUint32(at) && v.getUint32(at + 8) + cp - v.getUint32(at) > 0;
      }
      return false;
    });
  }
  const segX2 = v.getUint16(table + 6);
  return codePoints.every((cp) => {
    for (let s = 0; s < segX2; s += 2) {
      if (cp > v.getUint16(table + 14 + s)) continue;
      const start = v.getUint16(table + 16 + segX2 + s);
      if (cp < start) return false;
      const delta = v.getUint16(table + 16 + segX2 * 2 + s);
      const rangeAt = table + 16 + segX2 * 3 + s;
      const range = v.getUint16(rangeAt);
      const glyph = range === 0 ? cp : v.getUint16(rangeAt + range + (cp - start) * 2);
      return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0;
    }
    return false;
  });
}

interface NamedInstance {
  name: string;
  postScriptName: string;
  variation: Record<string, number>;
}

/** Named styles of a variable font ("Light", "Bold"...), named the way Adobe apps name them. */
function readInstances(fvar: Uint8Array, names: Map<number, string>, defaultPostScript: string): NamedInstance[] {
  const v = view(fvar);
  const axesAt = v.getUint16(4);
  const axisCount = v.getUint16(8);
  const axisSize = v.getUint16(10);
  const instanceCount = v.getUint16(12);
  const instanceSize = v.getUint16(14);
  const fixed = (at: number) => v.getInt32(at) / 65536;
  const axes = Array.from({ length: axisCount }, (_, i) => {
    const at = axesAt + i * axisSize;
    return { tag: String.fromCharCode(...fvar.subarray(at, at + 4)), default: fixed(at + 8) };
  });
  const prefix = asciiAlnum(
    names.get(NAME.variationPrefix) || names.get(NAME.typoFamily) || names.get(NAME.family) || ""
  );
  const out: NamedInstance[] = [];
  for (let i = 0; i < instanceCount; i++) {
    const at = axesAt + axisCount * axisSize + i * instanceSize;
    const name = names.get(v.getUint16(at));
    if (!name) continue;
    const variation: Record<string, number> = {};
    axes.forEach((axis, k) => (variation[axis.tag] = fixed(at + 4 + k * 4)));
    const ownNameId = instanceSize >= axisCount * 4 + 6 ? v.getUint16(at + 4 + axisCount * 4) : 0xffff;
    const isDefault = axes.every((axis) => variation[axis.tag] === axis.default);
    const postScriptName =
      (ownNameId !== 0xffff && names.get(ownNameId)) || (isDefault ? defaultPostScript : `${prefix}-${asciiAlnum(name)}`);
    if (isPostScriptName(postScriptName)) out.push({ name, postScriptName, variation });
  }
  return out;
}

function parseFace(read: ReadRange, at: number): SystemFontItem[] {
  const header = read(at, 12);
  if (!header || header.length < 12 || !SFNT_VERSIONS.has(view(header).getUint32(0))) return [];
  const numTables = view(header).getUint16(4);
  const directory = numTables > 0 && numTables <= 256 ? read(at + 12, numTables * 16) : null;
  if (!directory || directory.length < numTables * 16) return [];

  const table = (tag: string, maxBytes = MAX_TABLE_BYTES): Uint8Array | null => {
    for (let i = 0; i < numTables; i++) {
      const rec = i * 16;
      if (String.fromCharCode(...directory.subarray(rec, rec + 4)) !== tag) continue;
      const length = view(directory).getUint32(rec + 12);
      return length > MAX_TABLE_BYTES ? null : read(view(directory).getUint32(rec + 8), Math.min(length, maxBytes));
    }
    return null;
  };
  const optional = <T>(fn: () => T, fallback: T): T => {
    try {
      return fn();
    } catch {
      return fallback; // a damaged secondary table must not hide the font
    }
  };

  const nameTable = table("name");
  if (!nameTable || nameTable.length < 6) return [];
  const names = readNames(nameTable);
  const familyName = names.get(NAME.typoFamily) || names.get(NAME.family) || "";
  const styleName = names.get(NAME.typoStyle) || names.get(NAME.style) || "";
  const isRegular = !styleName || /^regular$/i.test(styleName);
  const postScriptName =
    (names.get(NAME.postScript) || "").replace(/\s+/g, "-") ||
    asciiAlnum(familyName) + (isRegular ? "" : `-${asciiAlnum(styleName)}`);
  const displayName =
    names.get(NAME.full) || (isRegular ? familyName : `${familyName} ${styleName}`) || postScriptName;
  if (!isPostScriptName(postScriptName) || displayName.startsWith(".") || postScriptName.startsWith(".")) return [];

  const cmap = table("cmap");
  const os2 = table("OS/2", 8);
  const item: SystemFontItem = {
    postScriptName,
    displayName,
    familyName: familyName || displayName,
    styleName: styleName || "Regular",
    weight: os2 && os2.length >= 6 ? view(os2).getUint16(4) : 400,
    arabic: optional(() => Boolean(cmap && coversAll(cmap, [0x0627, 0x0628, 0x062d, 0x0645])), false),
    latin: optional(() => Boolean(cmap && coversAll(cmap, [0x41, 0x61, 0xe9])), false),
  };

  const fvar = table("fvar");
  const instances = fvar ? optional(() => readInstances(fvar, names, postScriptName), []) : [];
  if (instances.length === 0) return [item];
  return instances.map((inst) => ({
    ...item,
    postScriptName: inst.postScriptName,
    displayName: `${item.familyName} ${inst.name}`,
    styleName: inst.name,
    weight: Math.round(inst.variation.wght ?? item.weight ?? 400),
    variation: inst.variation,
  }));
}

/** Every face of a font file. Reads only the tables it needs, never the whole file. */
export function parseFontFaces(read: ReadRange): SystemFontItem[] {
  try {
    const header = read(0, 12);
    if (!header || header.length < 12) return [];
    if (view(header).getUint32(0) !== COLLECTION_TAG) return parseFace(read, 0);
    const count = Math.min(64, view(header).getUint32(8));
    const offsets = read(12, count * 4);
    if (!offsets) return [];
    const faces: SystemFontItem[] = [];
    for (let i = 0; i < count; i++) {
      for (const face of parseFace(read, view(offsets).getUint32(i * 4))) faces.push({ ...face, collection: true });
    }
    return faces;
  } catch {
    return [];
  }
}

// --- Where fonts live -----------------------------------------------------------------------

function envLookup(env: Env | undefined, name: string): string {
  const upper = name.toUpperCase();
  for (const [key, value] of Object.entries(env || {})) if (key.toUpperCase() === upper && value) return value;
  return "";
}

/** `bySignature`: Adobe's synced fonts have no extension, so any file is a candidate there. */
function listFontFiles(deps: FontScanDeps, dir: string, bySignature: boolean, depth = 0): string[] {
  const { fs, path } = deps;
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const files: string[] = [];
  for (const name of entries) {
    const full = path.join(dir, name);
    const ext = path.extname(name).toLowerCase();
    if (FONT_EXTENSIONS.has(ext)) {
      files.push(full);
      continue;
    }
    let isDirectory = false;
    try {
      isDirectory = fs.statSync(full).isDirectory();
    } catch {
      continue;
    }
    if (isDirectory) {
      if (depth < 4) files.push(...listFontFiles(deps, full, bySignature, depth + 1));
    } else if (bySignature && !/^\.(xml|json|log|db|lst|txt|ini|dat)$/.test(ext)) {
      files.push(full);
    }
  }
  return files;
}

/** Font files registered in Windows, wherever they are stored. */
function listRegisteredFonts(deps: FontScanDeps, folders: { windows: string; user: string }): string[] {
  const { fs, path, env, spawnSync } = deps;
  if (!spawnSync) return [];
  const files: string[] = [];
  for (const hive of ["HKLM", "HKCU"]) {
    let output = "";
    try {
      // Code page 65001: without it, paths with accents ("C:\Users\Zoé\...") come back garbled.
      // "/s": fonts from Microsoft Store apps sit in subkeys.
      const res = spawnSync(
        "cmd.exe",
        ["/d", "/s", "/c", `chcp 65001>nul & reg query "${hive}\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts" /s`],
        { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true, timeout: 5000 }
      );
      output = String(res.stdout || "");
    } catch {
      continue;
    }
    for (const line of output.split(/\r?\n/)) {
      const raw = line.match(/\sREG_(?:EXPAND_)?SZ\s+(.+?)\s*$/)?.[1]?.replace(/^"|"$/g, "");
      if (!raw) continue;
      const file = raw.replace(/%([^%]+)%/g, (all, name: string) => envLookup(env, name) || all);
      if (!FONT_EXTENSIONS.has(path.extname(file).toLowerCase())) continue;
      const isAbsolute = /^([A-Za-z]:|\\\\)/.test(file);
      const candidates = isAbsolute ? [file] : [path.join(folders.windows, file), path.join(folders.user, file)];
      const found = candidates.find((c) => fs.existsSync(c));
      if (found) files.push(found);
    }
  }
  return files;
}

/** Candidate font files, each once, in the order Premiere would prefer them. */
export function findFontFiles(deps: FontScanDeps): Array<{ file: string; source: FontSource }> {
  const { fs, path, env } = deps;
  const home = deps.homeDir || envLookup(env, "USERPROFILE");
  const local = envLookup(env, "LOCALAPPDATA") || (home && path.join(home, "AppData", "Local"));
  const roaming = envLookup(env, "APPDATA") || (home && path.join(home, "AppData", "Roaming"));
  const windows = path.join(envLookup(env, "WINDIR") || "C:\\Windows", "Fonts");
  const user = local ? path.join(local, "Microsoft", "Windows", "Fonts") : "";

  const seen = new Set<string>();
  const out: Array<{ file: string; source: FontSource }> = [];
  const add = (files: string[], source: FontSource) => {
    for (const file of files) {
      const key = file.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ file, source });
    }
  };

  add(listFontFiles(deps, windows, false), "windows");
  if (user) add(listFontFiles(deps, user, false), "user");
  add(listRegisteredFonts(deps, { windows, user }), "user");

  for (const base of [roaming, local].filter(Boolean)) {
    const livetype = path.join(base, "Adobe", "CoreSync", "plugins", "livetype");
    // "r" holds the fonts that are active right now; other layouts are searched only without it.
    const active = [path.join(livetype, "r"), path.join(livetype, ".r")].filter((d) => fs.existsSync(d));
    const files = active.flatMap((d) => listFontFiles(deps, d, true));
    add(files.length > 0 ? files : listFontFiles(deps, livetype, true), "adobe");
    for (const name of ["User Owned Fonts", ".User Owned Fonts"]) {
      add(listFontFiles(deps, path.join(base, "Adobe", name), true), "adobe");
    }
  }
  for (const name of ["COMMONPROGRAMFILES", "COMMONPROGRAMFILES(X86)", "COMMONPROGRAMW6432"]) {
    const common = envLookup(env, name);
    if (common) add(listFontFiles(deps, path.join(common, "Adobe", "Fonts"), true), "adobe");
  }
  return out;
}

function readFontFile(deps: FontScanDeps, file: string): SystemFontItem[] {
  const { fs } = deps;
  let fd = -1;
  try {
    fd = fs.openSync(file, "r");
    return parseFontFaces((offset, length) => {
      const buf = new Uint8Array(length);
      const got = fs.readSync(fd, buf, 0, length, offset);
      return got > 0 ? buf.subarray(0, got) : null;
    });
  } catch {
    return [];
  } finally {
    if (fd !== -1) {
      try {
        fs.closeSync(fd);
      } catch {
        // already closed
      }
    }
  }
}

class FontCollection {
  private byName = new Map<string, SystemFontItem>();

  add(face: SystemFontItem) {
    const key = face.postScriptName.toLowerCase();
    const known = this.byName.get(key);
    // A static file beats the same style inside a variable font: every Adobe version can use it.
    if (!known || (known.variation && !face.variation)) this.byName.set(key, face);
  }

  sorted(): SystemFontItem[] {
    const { compare } = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
    return [...this.byName.values()].sort(
      (a, b) => compare(a.familyName, b.familyName) || (a.weight ?? 400) - (b.weight ?? 400) || compare(a.displayName, b.displayName)
    );
  }
}

/** Blocking scan, for the dev server and tests. */
export function scanSystemFontsSync(deps: FontScanDeps): SystemFontItem[] {
  const fonts = new FontCollection();
  for (const { file, source } of findFontFiles(deps)) {
    for (const face of readFontFile(deps, file)) {
      fonts.add({ ...face, source, filePath: file, fileName: deps.path.basename(file) });
    }
  }
  return fonts.sorted();
}

/** Same scan in short slices, so the panel stays responsive with thousands of fonts. */
export async function scanSystemFonts(deps: FontScanDeps): Promise<SystemFontItem[]> {
  const fonts = new FontCollection();
  let sliceEnd = Date.now() + 12;
  for (const { file, source } of findFontFiles(deps)) {
    for (const face of readFontFile(deps, file)) {
      fonts.add({ ...face, source, filePath: file, fileName: deps.path.basename(file) });
    }
    if (Date.now() > sliceEnd) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      sliceEnd = Date.now() + 12;
    }
  }
  return fonts.sorted();
}

// --- Search and defaults --------------------------------------------------------------------

const fold = (s: string) =>
  s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s_-]+/g, " ").trim();

const searchKeys = new WeakMap<SystemFontItem, string>();
function searchKey(font: SystemFontItem): string {
  let key = searchKeys.get(font);
  if (key === undefined) {
    key = ` ${fold(`${font.displayName} ${font.familyName} ${font.styleName ?? ""} ${font.postScriptName}`)}`;
    searchKeys.set(font, key);
  }
  return key;
}

/** Case- and accent-insensitive; words in any order ("bold cairo"). Best matches first. */
export function searchFonts(fonts: SystemFontItem[], query: string): SystemFontItem[] {
  const wanted = fold(query);
  if (!wanted) return fonts;
  const terms = wanted.split(" ");
  const ranked: SystemFontItem[][] = [[], [], []];
  for (const font of fonts) {
    const key = searchKey(font);
    if (!terms.every((term) => key.includes(term))) continue;
    ranked[key.startsWith(` ${wanted}`) ? 0 : terms.every((term) => key.includes(` ${term}`)) ? 1 : 2].push(font);
  }
  return ranked.flat();
}

export const findFont = (fonts: SystemFontItem[], postScriptName: string | null | undefined) =>
  postScriptName ? fonts.find((f) => f.postScriptName.toLowerCase() === postScriptName.toLowerCase()) : undefined;

// Bold, highly readable faces that draw both Arabic and Latin, best first.
const PREFERRED = [
  "Cairo-Bold", "Cairo-ExtraBold", "Tajawal-Bold", "Tajawal-ExtraBold", "Almarai-Bold", "Almarai-ExtraBold",
  "IBMPlexSansArabic-Bold", "NotoSansArabic-Bold", "NotoKufiArabic-Bold", "ReadexPro-Bold", "Changa-Bold",
  "Dubai-Bold", "SegoeUI-Bold", "Tahoma-Bold", "Arial-BoldMT",
];

/**
 * The font a caption row will really use. Premiere silently swaps a missing font, or one without
 * Arabic letters, for a thin fallback; picking the replacement here keeps size and spacing right.
 */
export function resolveFont(
  fonts: SystemFontItem[],
  requested: string | null | undefined,
  script: "ar" | "lat"
): SystemFontItem | undefined {
  const draws = (f: SystemFontItem | undefined) => f && (script === "ar" ? f.arabic : f.latin);
  const wanted = findFont(fonts, requested);
  if (draws(wanted)) return wanted;
  for (const name of PREFERRED) {
    const font = findFont(fonts, name);
    if (draws(font)) return font;
  }
  return fonts.find((f) => draws(f) && (f.weight ?? 400) >= 600) || fonts.find(draws);
}
