import type {
  BasePresetItem,
  ColorMode,
  HeroPresetItem,
  PresetCatalog,
} from "../types/darijacap";
import {
  NATIVE_BASE_STYLES,
  NATIVE_HERO_STYLES,
} from "./nativeMogrtBuilder";

const PREVIEW_EXTS = ["mp4", "webm", "webp", "gif"] as const;

const FALLBACK_HERO_PALETTE = [
  "#10B981", // emerald
  "#38BDF8", // sky
  "#EF4444", // coral-red
  "#06B6D4", // cyan
  "#818CF8", // indigo
  "#F59E0B", // gold
  "#22C55E", // green
  "#FF7A1A", // orange
  "#A855F7", // purple
  "#EC4899", // pink
  "#EAB308", // yellow
  "#14B8A6", // teal
];

const SEMANTIC_COLORS: Array<[RegExp, string]> = [
  [/esmerald|emerald/i, "#10B981"],
  [/gold/i, "#F59E0B"],
  [/fire|flame|red/i, "#EF4444"],
  [/orange/i, "#FF7A1A"],
  [/green/i, "#22C55E"],
  [/purple|violet/i, "#A855F7"],
  [/fluor|neon|cyan/i, "#22D3EE"],
  [/futurist|cyber|tech/i, "#818CF8"],
  [/fast|speed|blue/i, "#38BDF8"],
  [/pink|rose/i, "#EC4899"],
];

export function buildNativeBasePresets(presetsRoot?: string, pathMod?: PathLike): BasePresetItem[] {
  return NATIVE_BASE_STYLES.map((s) => ({
    id: s.id,
    name: s.name,
    file: `native/base/${s.id}.mogrt`,
    mogrtPath:
      presetsRoot && pathMod
        ? pathMod.join(presetsRoot, "native", "base", `${s.id}.mogrt`)
        : undefined,
    preview: "",
    engine: "native" as const,
    colorMode: "single" as const,
    textPropNames: ["TextLayer", "Source Text"],
    colorPropNames: [],
    fontEditEnabled: true,
    previewUrl: null,
    isPlaceholder: false,
    accentColor: s.accentColor,
    defaultFillHex: s.defaultFillHex,
    cssGlow: s.cssGlow,
    cssStroke: s.cssStroke,
  }));
}

export function buildNativeHeroPresets(presetsRoot?: string, pathMod?: PathLike): HeroPresetItem[] {
  return NATIVE_HERO_STYLES.map((s) => ({
    id: s.id,
    name: s.name,
    file: `native/hero/${s.id}.mogrt`,
    mogrtPath:
      presetsRoot && pathMod
        ? pathMod.join(presetsRoot, "native", "hero", `${s.id}.mogrt`)
        : undefined,
    preview: "",
    engine: "native" as const,
    colorMode: "single" as const,
    textPropNames: ["TextLayer", "Source Text"],
    colorPropNames: [],
    fontEditEnabled: true,
    tag: s.tag,
    previewWord: s.previewWord,
    accentColor: s.accentColor,
    defaultFillHex: s.defaultFillHex,
    fauxItalic: s.fauxItalic,
    cssGlow: s.cssGlow,
    cssStroke: s.cssStroke,
    previewUrl: null,
    isPlaceholder: false,
  }));
}

export const PLACEHOLDER_PRESET_CATALOG: PresetCatalog = {
  hasRealBase: true,
  hasRealHero: true,
  base: buildNativeBasePresets(),
  hero: buildNativeHeroPresets(),
};

export function slugifyPresetId(stem: string): string {
  return stem
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function formatDisplayName(stem: string): string {
  return stem
    .trim()
    .replace(/[_-]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export function generateShortTag(displayName: string): string {
  const words = displayName
    .split(/\s+/)
    .filter(
      (w) =>
        w &&
        !/^(text|fx|style|animation|preset|effect)$/i.test(w)
    );
  const candidate = words[0] || displayName.split(/\s+/)[0] || displayName;
  if (candidate.length <= 10) return candidate;
  return candidate.slice(0, 9);
}

export function pickHeroAccentColor(stem: string, index: number): string {
  for (const [pattern, hex] of SEMANTIC_COLORS) {
    if (pattern.test(stem)) return hex;
  }
  return FALLBACK_HERO_PALETTE[index % FALLBACK_HERO_PALETTE.length];
}

interface FsLike {
  existsSync: (p: string) => boolean;
  readdirSync: (p: string) => string[];
  readFileSync: {
    (p: string, enc: BufferEncoding): string;
    (p: string): Uint8Array;
  };
  statSync?: (p: string) => { size: number; mtimeMs: number };
}

interface ZlibLike {
  inflateRawSync: (data: Uint8Array) => Uint8Array;
}

interface PathLike {
  join: (...parts: string[]) => string;
  extname: (p: string) => string;
  basename: (p: string, ext?: string) => string;
}

interface RawOverrides {
  base?: Array<Partial<BasePresetItem> & { id?: string; file?: string }>;
  hero?: Array<Partial<HeroPresetItem> & { id?: string; file?: string }>;
}

interface MogrtControlMap {
  textPropNames: string[];
  colorPropNames: string[];
  fontEditEnabled: boolean;
  fontSizePx?: number;
}

const MOGRT_CONTROL_CACHE = new Map<
  string,
  MogrtControlMap & { size: number; mtimeMs: number }
>();

function pickLocalizedStr(uiNameObj: any): string {
  const db = uiNameObj?.strDB;
  if (!Array.isArray(db) || db.length === 0) return "";
  const enUs = db.find(
    (entry: any) =>
      entry &&
      typeof entry.str === "string" &&
      entry.str.length > 0 &&
      String(entry.localeString || "").toLowerCase() === "en_us"
  );
  if (enUs) return enUs.str;
  const firstNonEmpty = db.find(
    (entry: any) => entry && typeof entry.str === "string" && entry.str.length > 0
  );
  return firstNonEmpty ? firstNonEmpty.str : "";
}

/**
 * Extracts `textPropNames` and `colorPropNames` directly from a `.mogrt` ZIP archive's
 * `definition.json` without external dependencies.
 */
export function inspectMogrtControlsFromBytes(
  fileBytes: Uint8Array,
  zlibMod?: ZlibLike
): MogrtControlMap {
  const view = new DataView(
    fileBytes.buffer,
    fileBytes.byteOffset,
    fileBytes.byteLength
  );
  const minOffset = Math.max(0, fileBytes.length - 65557);
  let eocdOffset = -1;
  for (let i = fileBytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    return { textPropNames: [], colorPropNames: [], fontEditEnabled: false };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder("utf-8");

  let cursor = cdOffset;
  let defJson: any = null;

  for (let idx = 0; idx < totalEntries && cursor + 46 <= fileBytes.length; idx++) {
    if (view.getUint32(cursor, true) !== 0x02014b50) break;

    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    const entryName = decoder.decode(
      fileBytes.subarray(cursor + 46, cursor + 46 + nameLen)
    );
    cursor += 46 + nameLen + extraLen + commentLen;

    const cleanName = entryName.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    if (cleanName !== "definition.json" && !cleanName.endsWith("/definition.json")) {
      continue;
    }

    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      break;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = fileBytes.subarray(dataStart, dataStart + compressedSize);

    let jsonBytes: Uint8Array;
    if (method === 0) {
      jsonBytes = rawSlice;
    } else if (method === 8 && zlibMod?.inflateRawSync) {
      jsonBytes = zlibMod.inflateRawSync(rawSlice);
    } else {
      break;
    }

    let text = decoder.decode(jsonBytes);
    if (text.charCodeAt(0) === 0xfeff) {
      text = text.slice(1);
    }
    defJson = JSON.parse(text);
    break;
  }

  if (!defJson) {
    return { textPropNames: [], colorPropNames: [], fontEditEnabled: false };
  }

  const textPropNames: string[] = [];
  const colorPropNames: string[] = [];
  let fontEditEnabled = false;
  let fontSizePx: number | undefined;
  const pushUnique = (arr: string[], val: string) => {
    if (val && !arr.includes(val)) arr.push(val);
  };

  const capParamById = new Map<string, any>();
  const capParamsList: any[] = [];
  const sil = defJson.sourceInfoLocalized;
  if (sil && typeof sil === "object") {
    for (const locKey of Object.keys(sil)) {
      const params = sil[locKey]?.capsuleparams?.capParams;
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

  const visitControl = (ctrl: any) => {
    if (!ctrl || typeof ctrl !== "object") return;
    const capMeta = ctrl?.id ? capParamById.get(ctrl.id) : undefined;
    const name = pickLocalizedStr(ctrl?.uiName) || capMeta?.capPropUIName || "";

    if (name) {
      const isText =
        ctrl?.type === 6 ||
        capMeta?.capPropType === 0 ||
        Boolean(ctrl?.fonteditinfo) ||
        Boolean(
          ctrl?.value &&
            typeof ctrl.value === "object" &&
            Array.isArray(ctrl.value.strDB)
        );

      const isColor =
        ctrl?.type === 4 ||
        capMeta?.capPropType === 3 ||
        (Array.isArray(ctrl?.value) && ctrl.value.length === 4);

      if (isText) {
        if (ctrl?.fonteditinfo?.capPropFontEdit || capMeta?.capPropFontEdit) {
          fontEditEnabled = true;
        }
        fontSizePx ??= Number(ctrl?.fonteditinfo?.fontSizeEditValue) || undefined;
        pushUnique(textPropNames, name);
      } else if (isColor) {
        pushUnique(colorPropNames, name);
      }
    }

    const nested = ctrl?.children || ctrl?.clientControls || ctrl?.groupItems;
    if (Array.isArray(nested)) {
      for (const child of nested) visitControl(child);
    }
  };

  const controls = Array.isArray(defJson.clientControls)
    ? defJson.clientControls
    : [];
  if (controls.length > 0) {
    for (const ctrl of controls) {
      visitControl(ctrl);
    }
  } else if (capParamsList.length > 0) {
    for (const cp of capParamsList) {
      const name = cp?.capPropUIName || "";
      if (!name) continue;
      if (cp?.capPropType === 0 || typeof cp?.textEditValue === "string") {
        if (cp?.capPropFontEdit) fontEditEnabled = true;
        pushUnique(textPropNames, name);
      } else if (
        cp?.capPropType === 3 ||
        (Array.isArray(cp?.capPropDefault) && cp.capPropDefault.length === 4)
      ) {
        pushUnique(colorPropNames, name);
      }
    }
  }

  return { textPropNames, colorPropNames, fontEditEnabled, fontSizePx };
}

function readCachedMogrtControls(
  absPath: string,
  fsMod: FsLike,
  zlibMod?: ZlibLike
): MogrtControlMap {
  if (!zlibMod) {
    return { textPropNames: [], colorPropNames: [], fontEditEnabled: false };
  }
  let size = -1;
  let mtimeMs = -1;
  try {
    const st = fsMod.statSync?.(absPath);
    if (st) {
      size = st.size;
      mtimeMs = st.mtimeMs;
    }
  } catch {
    // ignore stat errors
  }

  const cached = MOGRT_CONTROL_CACHE.get(absPath);
  if (
    cached &&
    (size < 0 || (cached.size === size && cached.mtimeMs === mtimeMs))
  ) {
    return {
      textPropNames: cached.textPropNames,
      colorPropNames: cached.colorPropNames,
      fontEditEnabled: cached.fontEditEnabled,
      fontSizePx: cached.fontSizePx,
    };
  }

  try {
    const bytes = fsMod.readFileSync(absPath);
    const result = inspectMogrtControlsFromBytes(bytes, zlibMod);
    MOGRT_CONTROL_CACHE.set(absPath, {
      ...result,
      size,
      mtimeMs,
    });
    return result;
  } catch {
    return { textPropNames: [], colorPropNames: [], fontEditEnabled: false };
  }
}

/**
 * Dynamically scans `<presetsRoot>/base` and `<presetsRoot>/hero` for `.mogrt` files,
 * matches `<basename>_preview.(mp4|webm|webp|gif)` or `<basename>.(mp4|webm|webp|gif)`
 * case-insensitively, inspects Essential Graphics property names inside each `.mogrt`,
 * merges optional overrides from `presets.json`, and falls back to placeholder presets
 * only when a folder contains zero `.mogrt` files.
 */
export function scanPresetsFromDisk(
  presetsRoot: string,
  fsMod: FsLike,
  pathMod: PathLike,
  buildPreviewUrl: (group: "base" | "hero", filename: string) => string,
  zlibMod?: ZlibLike
): PresetCatalog {
  let overrides: RawOverrides = {};
  const jsonPath = pathMod.join(presetsRoot, "presets.json");
  if (fsMod.existsSync(jsonPath)) {
    try {
      overrides = JSON.parse(fsMod.readFileSync(jsonPath, "utf8")) as RawOverrides;
    } catch {
      overrides = {};
    }
  }

  const scanGroup = (group: "base" | "hero") => {
    const dirPath = pathMod.join(presetsRoot, group);
    if (!fsMod.existsSync(dirPath)) return [];

    const allFiles = fsMod
      .readdirSync(dirPath)
      .filter((name) => name && !name.startsWith("."));

    const lowerMap = new Map<string, string>();
    for (const f of allFiles) {
      lowerMap.set(f.toLowerCase(), f);
    }

    const mogrtFiles = allFiles
      .filter((f) => pathMod.extname(f).toLowerCase() === ".mogrt")
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

    return mogrtFiles.map((mogrtFile) => {
      const stem = pathMod.basename(mogrtFile, pathMod.extname(mogrtFile));
      const stemLower = stem.toLowerCase();
      const absMogrtPath = pathMod.join(dirPath, mogrtFile);
      const controls = readCachedMogrtControls(absMogrtPath, fsMod, zlibMod);

      let matchedPreview: string | null = null;
      for (const ext of PREVIEW_EXTS) {
        const withSuffix = lowerMap.get(`${stemLower}_preview.${ext}`);
        if (withSuffix) {
          matchedPreview = withSuffix;
          break;
        }
      }
      if (!matchedPreview) {
        for (const ext of PREVIEW_EXTS) {
          const direct = lowerMap.get(`${stemLower}.${ext}`);
          if (direct) {
            matchedPreview = direct;
            break;
          }
        }
      }

      return {
        stem,
        id: slugifyPresetId(stem),
        name: formatDisplayName(stem),
        file: `${group}/${mogrtFile}`,
        mogrtPath: absMogrtPath,
        textPropNames: controls.textPropNames,
        colorPropNames: controls.colorPropNames,
        fontEditEnabled: controls.fontEditEnabled,
        fontSizePx: controls.fontSizePx,
        previewFile: matchedPreview,
        preview: matchedPreview ? `${group}/${matchedPreview}` : "",
        previewUrl: matchedPreview
          ? buildPreviewUrl(group, matchedPreview)
          : null,
      };
    });
  };

  const realBase = scanGroup("base");
  const realHero = scanGroup("hero");

  const baseOverrides = new Map<string, Partial<BasePresetItem>>();
  for (const item of overrides.base || []) {
    if (item.id) baseOverrides.set(item.id.toLowerCase(), item);
    if (item.file) baseOverrides.set(item.file.toLowerCase(), item);
  }

  const heroOverrides = new Map<string, Partial<HeroPresetItem>>();
  for (const item of overrides.hero || []) {
    if (item.id) heroOverrides.set(item.id.toLowerCase(), item);
    if (item.file) heroOverrides.set(item.file.toLowerCase(), item);
  }

  const nativeBase = buildNativeBasePresets(presetsRoot, pathMod);
  const nativeHero = buildNativeHeroPresets(presetsRoot, pathMod);

  const aeBase: BasePresetItem[] = realBase.map((entry) => {
    const ov =
      baseOverrides.get(entry.id) ||
      baseOverrides.get(entry.file.toLowerCase());
    const colorPropNames = ov?.colorPropNames || entry.colorPropNames;
    const textPropNames = ov?.textPropNames || entry.textPropNames;
    const inferredColorMode: ColorMode =
      colorPropNames.length >= 2 ? "gradient-deep" : "single";
    return {
      id: entry.id,
      name: ov?.name || entry.name,
      file: entry.file,
      mogrtPath: entry.mogrtPath,
      preview: entry.preview,
      engine: "ae" as const,
      colorMode: (ov?.colorMode as ColorMode) || inferredColorMode,
      textPropNames,
      colorPropNames,
      fontEditEnabled: ov?.fontEditEnabled ?? entry.fontEditEnabled,
      previewUrl: entry.previewUrl,
      isPlaceholder: false,
    };
  });

  const aeHero: HeroPresetItem[] = realHero.map((entry, idx) => {
    const ov =
      heroOverrides.get(entry.id) ||
      heroOverrides.get(entry.file.toLowerCase());
    const displayName = ov?.name || entry.name;
    const shortTag = ov?.tag || generateShortTag(displayName);
    const colorPropNames = ov?.colorPropNames || entry.colorPropNames;
    const textPropNames = ov?.textPropNames || entry.textPropNames;
    const inferredColorMode: ColorMode =
      colorPropNames.length >= 2 ? "gradient-deep" : "single";
    return {
      id: entry.id,
      name: displayName,
      file: entry.file,
      mogrtPath: entry.mogrtPath,
      preview: entry.preview,
      engine: "ae" as const,
      colorMode: (ov?.colorMode as ColorMode) || inferredColorMode,
      textPropNames,
      colorPropNames,
      fontEditEnabled: ov?.fontEditEnabled ?? entry.fontEditEnabled,
      fontSizePx: entry.fontSizePx,
      leadInMs: ov?.leadInMs,
      hiddenMs: ov?.hiddenMs,
      tag: shortTag,
      previewWord: ov?.previewWord || shortTag.toUpperCase(),
      accentColor: ov?.accentColor || pickHeroAccentColor(entry.stem, idx),
      previewUrl: entry.previewUrl,
      isPlaceholder: false,
    };
  });

  // Base captions: Premiere-native GPU styles only (zero AE lag, native Arabic RTL/LTR, editable in Program Monitor)
  // Hero captions: AE Hero .mogrt templates only (the user's real .mogrt VFX files in runtime/presets/hero/)
  const base: BasePresetItem[] = nativeBase;
  const hero: HeroPresetItem[] =
    aeHero.length > 0 ? aeHero : nativeHero;

  return {
    base,
    hero,
    hasRealBase: true,
    hasRealHero: aeHero.length > 0,
  };
}
