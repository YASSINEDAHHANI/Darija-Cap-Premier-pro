/**
 * Zero-dependency Premiere Pro Native Essential Graphics (.mogrt) builder.
 * Generates ultra-lightweight (~12KB) `authorApp: "ppro"` `.mogrt` files
 * containing `project.prgraphic` (ZERO After Effects DynamicLink), with:
 * - Native Premiere Pro South Asian & Middle Eastern shaping (`mIndic: true`, `mLigatures: true`)
 * - Exact per-clip RTL (`mRTL: true` for Arabic) vs LTR (`mRTL: false` for French/English)
 * - Exact Fill Color, Stroke, Drop Shadow / Colored Glow, Font, Size, Faux Bold/Italic
 * - Unique deterministic `capsuleID` per variant so Premiere Pro never mixes cached styles
 */

export type NativeAnimationId =
  | "bounce"
  | "pop"
  | "slide_up"
  | "fade"
  | "none";

export interface NativeStyleSpec {
  id: string;
  name: string;
  role: "base" | "hero";
  tag: string;
  previewWord: string;
  accentColor: string;
  defaultFillHex: string;
  defaultFontPostScript: string;
  /** In sequence pixels on a 1080 px wide frame. Outline and shadow are drawn for this size. */
  defaultFontSize: number;
  fauxBold: boolean;
  fauxItalic: boolean;
  strokeVisible: boolean;
  strokeHex: string;
  strokeWidth: number;
  fillOverStroke: boolean;
  shadowVisible: boolean;
  shadowHex: string;
  shadowAngle: number;
  shadowOffset: number;
  shadowSize: number;
  shadowBlur: number;
  shadowOpacity: number;
  tracking: number;
  /** CSS preview styling for live 9:16 Studio preview */
  cssGlow?: string;
  cssStroke?: string;
}

// Every caption word is its own clip: a shadow has to fade out before it reaches the next word,
// about 30 px away, or it would dim that word's letters.
export const NATIVE_BASE_STYLES: NativeStyleSpec[] = [
  {
    id: "native-clean-shadow",
    name: "Clean Shadow",
    role: "base",
    tag: "Clean",
    previewWord: "Sample",
    accentColor: "#FFFFFF",
    defaultFillHex: "#FFFFFF",
    defaultFontPostScript: "Cairo-Bold",
    defaultFontSize: 145,
    fauxBold: false,
    fauxItalic: false,
    strokeVisible: false,
    strokeHex: "#000000",
    strokeWidth: 0,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#000000",
    shadowAngle: 135,
    shadowOffset: 6,
    shadowSize: 3,
    shadowBlur: 32,
    shadowOpacity: 85,
    tracking: 0,
    cssGlow: "0 4px 16px rgba(0,0,0,0.85)",
  },
  {
    id: "native-crisp-outline",
    name: "Crisp Outline",
    role: "base",
    tag: "Outline",
    previewWord: "Sample",
    accentColor: "#E2E8F0",
    defaultFillHex: "#FFFFFF",
    defaultFontPostScript: "Cairo-Bold",
    defaultFontSize: 145,
    fauxBold: false,
    fauxItalic: false,
    strokeVisible: true,
    strokeHex: "#09090B",
    strokeWidth: 14,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#000000",
    shadowAngle: 135,
    shadowOffset: 4,
    shadowSize: 0,
    shadowBlur: 18,
    shadowOpacity: 70,
    tracking: 0,
    cssStroke: "2px #09090B",
    cssGlow: "0 3px 10px rgba(0,0,0,0.75)",
  },
  {
    id: "native-soft-halo",
    name: "Soft Glass Halo",
    role: "base",
    tag: "Halo",
    previewWord: "Sample",
    accentColor: "#94A3B8",
    defaultFillHex: "#FFFFFF",
    defaultFontPostScript: "Cairo-Bold",
    defaultFontSize: 145,
    fauxBold: false,
    fauxItalic: false,
    strokeVisible: false,
    strokeHex: "#000000",
    strokeWidth: 0,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#000000",
    shadowAngle: 135,
    shadowOffset: 0,
    shadowSize: 8,
    shadowBlur: 40,
    shadowOpacity: 90,
    tracking: 0,
    cssGlow: "0 0 22px rgba(0,0,0,0.95), 0 0 8px rgba(0,0,0,0.85)",
  },
  {
    id: "native-minimal",
    name: "Minimal Clean",
    role: "base",
    tag: "Minimal",
    previewWord: "Sample",
    accentColor: "#CBD5E1",
    defaultFillHex: "#FFFFFF",
    defaultFontPostScript: "Cairo-Bold",
    defaultFontSize: 145,
    fauxBold: false,
    fauxItalic: false,
    strokeVisible: false,
    strokeHex: "#000000",
    strokeWidth: 0,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#000000",
    shadowAngle: 135,
    shadowOffset: 3,
    shadowSize: 0,
    shadowBlur: 12,
    shadowOpacity: 45,
    tracking: 0,
    cssGlow: "0 2px 6px rgba(0,0,0,0.4)",
  },
];

export const NATIVE_HERO_STYLES: NativeStyleSpec[] = [
  {
    id: "native-hero-gold",
    name: "Warm Gold",
    role: "hero",
    tag: "Gold",
    previewWord: "GOLD",
    accentColor: "#FBBF24",
    defaultFillHex: "#FBBF24",
    defaultFontPostScript: "Cairo-Black",
    defaultFontSize: 176,
    fauxBold: false,
    fauxItalic: false,
    strokeVisible: true,
    strokeHex: "#451A03",
    strokeWidth: 6,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#D97706",
    shadowAngle: 135,
    shadowOffset: 0,
    shadowSize: 15,
    shadowBlur: 72,
    shadowOpacity: 92,
    tracking: 0,
    cssGlow: "0 0 22px rgba(245,158,11,0.85), 0 3px 10px rgba(0,0,0,0.7)",
  },
  {
    id: "native-hero-purple",
    name: "Neon Purple",
    role: "hero",
    tag: "Neon",
    previewWord: "NEON",
    accentColor: "#C084FC",
    defaultFillHex: "#C084FC",
    defaultFontPostScript: "Cairo-Black",
    defaultFontSize: 176,
    fauxBold: false,
    fauxItalic: false,
    strokeVisible: false,
    strokeHex: "#2E1065",
    strokeWidth: 0,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#7C3AED",
    shadowAngle: 135,
    shadowOffset: 0,
    shadowSize: 20,
    shadowBlur: 84,
    shadowOpacity: 96,
    tracking: 0,
    cssGlow: "0 0 24px rgba(139,92,246,0.95), 0 0 10px rgba(192,132,252,0.8)",
  },
  {
    id: "native-hero-emerald",
    name: "Emerald Pop",
    role: "hero",
    tag: "Emerald",
    previewWord: "POP",
    accentColor: "#34D399",
    defaultFillHex: "#34D399",
    defaultFontPostScript: "Cairo-Black",
    defaultFontSize: 176,
    fauxBold: false,
    fauxItalic: false,
    strokeVisible: false,
    strokeHex: "#022C22",
    strokeWidth: 0,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#059669",
    shadowAngle: 135,
    shadowOffset: 0,
    shadowSize: 17,
    shadowBlur: 72,
    shadowOpacity: 92,
    tracking: 0,
    cssGlow: "0 0 22px rgba(16,185,129,0.9), 0 3px 10px rgba(0,0,0,0.65)",
  },
  {
    id: "native-hero-fire",
    name: "Fire Orange",
    role: "hero",
    tag: "Fire",
    previewWord: "FIRE",
    accentColor: "#FF7A1A",
    defaultFillHex: "#FF7A1A",
    defaultFontPostScript: "Cairo-Black",
    defaultFontSize: 176,
    fauxBold: false,
    fauxItalic: false,
    strokeVisible: true,
    strokeHex: "#431407",
    strokeWidth: 6,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#EA580C",
    shadowAngle: 135,
    shadowOffset: 0,
    shadowSize: 17,
    shadowBlur: 76,
    shadowOpacity: 92,
    tracking: 0,
    cssGlow: "0 0 24px rgba(249,115,22,0.9), 0 3px 10px rgba(0,0,0,0.7)",
  },
  {
    id: "native-hero-editorial",
    name: "Editorial Italic",
    role: "hero",
    tag: "Editorial",
    previewWord: "Style",
    accentColor: "#F472B6",
    defaultFillHex: "#FDF2F8",
    defaultFontPostScript: "PlayfairDisplay-BoldItalic",
    defaultFontSize: 176,
    fauxBold: false,
    fauxItalic: true,
    strokeVisible: false,
    strokeHex: "#000000",
    strokeWidth: 0,
    fillOverStroke: true,
    shadowVisible: true,
    shadowHex: "#EC4899",
    shadowAngle: 135,
    shadowOffset: 6,
    shadowSize: 11,
    shadowBlur: 62,
    shadowOpacity: 85,
    tracking: 0,
    cssGlow: "0 0 18px rgba(236,72,153,0.75), 0 3px 10px rgba(0,0,0,0.75)",
  },
];

export const ALL_NATIVE_STYLES: NativeStyleSpec[] = [
  ...NATIVE_BASE_STYLES,
  ...NATIVE_HERO_STYLES,
];

export function findNativeStyle(id: string): NativeStyleSpec | undefined {
  return ALL_NATIVE_STYLES.find((s) => s.id === id);
}

export function isNativeStyleId(id: string): boolean {
  return Boolean(id && id.startsWith("native-"));
}

export interface NativeMogrtMaterializeOptions {
  style: NativeStyleSpec;
  fillHex?: string;
  shadowHex?: string;
  fontPostScript?: string;
  /** Sequence pixels. */
  fontSize?: number;
  /** Height of a tall letter in sequence pixels: centres the text on the clip's position. */
  letterHeight?: number;
  /** Frame of the sequence the graphic is made for. */
  frameWidth?: number;
  frameHeight?: number;
  isRTL: boolean;
  defaultText?: string;
}

interface FsLike {
  existsSync: (p: string) => boolean;
  mkdirSync: (p: string, opts?: { recursive?: boolean }) => void;
  readFileSync: (p: string) => Buffer | Uint8Array;
  writeFileSync: (p: string, data: Uint8Array) => void;
}

interface PathLike {
  join: (...parts: string[]) => string;
}

interface ZlibLike {
  inflateRawSync: (data: Uint8Array) => Uint8Array;
  deflateRawSync: (data: Uint8Array) => Uint8Array;
  gunzipSync: (data: Uint8Array) => Uint8Array;
  gzipSync: (data: Uint8Array) => Uint8Array;
}

// --- Minimal standards-compliant CRC32 + ZIP reader/writer ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function readZipEntries(
  buf: Uint8Array,
  zlibMod: ZlibLike
): Array<{ name: string; data: Uint8Array }> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new Error("Invalid ZIP archive (missing EOCD).");
  }
  const total = view.getUint16(eocd + 10, true);
  let cur = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder("utf-8");
  const out: Array<{ name: string; data: Uint8Array }> = [];

  for (let idx = 0; idx < total && cur + 46 <= buf.length; idx++) {
    if (view.getUint32(cur, true) !== 0x02014b50) break;
    const method = view.getUint16(cur + 10, true);
    const cSize = view.getUint32(cur + 20, true);
    const nLen = view.getUint16(cur + 28, true);
    const eLen = view.getUint16(cur + 30, true);
    const cmLen = view.getUint16(cur + 32, true);
    const lho = view.getUint32(cur + 42, true);
    const name = dec.decode(buf.subarray(cur + 46, cur + 46 + nLen));
    cur += 46 + nLen + eLen + cmLen;

    const ln = view.getUint16(lho + 26, true);
    const le = view.getUint16(lho + 28, true);
    const slice = buf.subarray(lho + 30 + ln + le, lho + 30 + ln + le + cSize);
    const data =
      method === 0 ? new Uint8Array(slice) : new Uint8Array(zlibMod.inflateRawSync(slice));
    out.push({ name, data });
  }
  return out;
}

function buildZip(
  entries: Array<{ name: string; data: Uint8Array; compress?: boolean }>,
  zlibMod: ZlibLike
): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const ent of entries) {
    const nameBytes = enc.encode(ent.name);
    const rawData = ent.data;
    const checksum = crc32(rawData);
    const useDeflate = ent.compress !== false && rawData.length > 64;
    const compData = useDeflate ? new Uint8Array(zlibMod.deflateRawSync(rawData)) : rawData;
    const method = useDeflate ? 8 : 0;

    // Local file header (30 bytes + name)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, compData.length, true);
    lv.setUint32(22, rawData.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localParts.push(lh, compData);

    // Central directory header (46 bytes + name)
    const ch = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(ch.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, compData.length, true);
    cv.setUint32(24, rawData.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    ch.set(nameBytes, 46);
    centralParts.push(ch);

    offset += lh.length + compData.length;
  }

  const cdStart = offset;
  let cdSize = 0;
  for (const cp of centralParts) cdSize += cp.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdStart, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + cdSize + 22;
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    result.set(part, pos);
    pos += part.length;
  }
  for (const cp of centralParts) {
    result.set(cp, pos);
    pos += cp.length;
  }
  result.set(eocd, pos);
  return result;
}

function hexToRgbInt(hex: string | undefined, fallback = 0xffffff): number {
  const clean = String(hex || "").trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return parseInt(clean, 16) >>> 0;
}

function deterministicHashHex(input: string): string {
  // Two FNV-1a 64-bit-ish hashes combined -> 32 hex chars for deterministic UUID
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  let h3 = 0x9e3779b9;
  let h4 = 0x85ebca6b;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (c * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ ((c << 3) ^ i), 0x27d4eb2f) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, "0") +
    h2.toString(16).padStart(8, "0") +
    h3.toString(16).padStart(8, "0") +
    h4.toString(16).padStart(8, "0")
  );
}

function toUuid(hex32: string, last8Override?: string): string {
  const tail = last8Override || hex32.slice(20, 32);
  const full = (hex32.slice(0, 20) + tail.padStart(12, "0")).slice(0, 32);
  return `${full.slice(0, 8)}-${full.slice(8, 12)}-${full.slice(12, 16)}-${full.slice(16, 20)}-${full.slice(20, 32)}`;
}

function encodeUtf16LeNullTerminated(str: string): Uint8Array {
  const out = new Uint8Array((str.length + 1) * 2);
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out[i * 2] = code & 0xff;
    out[i * 2 + 1] = (code >>> 8) & 0xff;
  }
  // Trailing 0x00 0x00 already zeroed
  return out;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let bin = "";
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

interface ParsedBaseTemplate {
  definitionTemplate: any;
  prprojName: string;
  prprojXmlTemplate: string;
  thumbPng: Uint8Array | null;
}

let CACHED_TEMPLATE: { path: string; parsed: ParsedBaseTemplate } | null = null;

function loadBaseTemplate(
  templateMogrtPath: string,
  fsMod: FsLike,
  zlibMod: ZlibLike
): ParsedBaseTemplate {
  if (CACHED_TEMPLATE && CACHED_TEMPLATE.path === templateMogrtPath) {
    return CACHED_TEMPLATE.parsed;
  }
  const rawBytes = new Uint8Array(fsMod.readFileSync(templateMogrtPath));
  const outerEntries = readZipEntries(rawBytes, zlibMod);
  const defEnt = outerEntries.find((e) => e.name.toLowerCase() === "definition.json");
  const prgEnt = outerEntries.find((e) => e.name.toLowerCase() === "project.prgraphic");
  const thumbEnt = outerEntries.find((e) => e.name.toLowerCase() === "thumb.png");

  if (!defEnt || !prgEnt) {
    throw new Error("Base native template .mogrt is missing definition.json or project.prgraphic.");
  }

  const dec = new TextDecoder("utf-8");
  const definitionTemplate = JSON.parse(dec.decode(defEnt.data).replace(/^\uFEFF/, ""));
  const innerEntries = readZipEntries(prgEnt.data, zlibMod);
  const prprojEnt = innerEntries.find((e) => e.name.toLowerCase().endsWith(".prproj"));
  if (!prprojEnt) {
    throw new Error("Base native template project.prgraphic is missing .prproj XML.");
  }

  const isGzip = prprojEnt.data[0] === 0x1f && prprojEnt.data[1] === 0x8b;
  const xmlBytes = isGzip ? zlibMod.gunzipSync(prprojEnt.data) : prprojEnt.data;
  const prprojXmlTemplate = dec.decode(xmlBytes);

  const parsed: ParsedBaseTemplate = {
    definitionTemplate,
    prprojName: prprojEnt.name,
    prprojXmlTemplate,
    thumbPng: thumbEnt ? thumbEnt.data : null,
  };
  CACHED_TEMPLATE = { path: templateMogrtPath, parsed };
  return parsed;
}

export function buildNativeMogrtBytes(
  templateMogrtPath: string,
  opts: NativeMogrtMaterializeOptions,
  fsMod: FsLike,
  zlibMod: ZlibLike
): { bytes: Uint8Array; cacheKey: string } {
  const tpl = loadBaseTemplate(templateMogrtPath, fsMod, zlibMod);
  const style = opts.style;

  const fillHex = opts.fillHex || style.defaultFillHex;
  const shadowHex = opts.shadowHex || style.shadowHex;
  const fontPs =
    opts.fontPostScript && /^[!-~]+$/.test(opts.fontPostScript)
      ? opts.fontPostScript
      : style.defaultFontPostScript;
  const fontSize = Math.max(
    40,
    Math.min(600, Math.round(opts.fontSize ?? style.defaultFontSize))
  );
  // Premiere shrinks a graphic whose frame is wider than the sequence's: the stock 1920 px frame
  // turned every caption into 56 % of its size on a 1080 px Reel. So use the sequence's own frame.
  const frameWidth = Math.round(opts.frameWidth || 1080);
  const frameHeight = Math.round(opts.frameHeight || 1920);
  // Position is the text's baseline; lower it by half a letter so the clip scales about its middle.
  const letterHeight = opts.letterHeight || fontSize * 0.7;
  const baselineY = Number((0.5 + letterHeight / 2 / frameHeight).toFixed(5));
  const k = fontSize / style.defaultFontSize;
  const scaled = (px: number) => Math.round(px * k);
  const strokeWidth = scaled(style.strokeWidth);
  const shadowBlur = scaled(style.shadowBlur);
  const shadowSize = scaled(style.shadowSize);
  const shadowOffset = scaled(style.shadowOffset);
  const defaultText = opts.defaultText || style.previewWord || "Caption";

  const cacheSignature = JSON.stringify({
    v: 4,
    frame: [frameWidth, frameHeight],
    baselineY,
    id: style.id,
    text: defaultText,
    fillHex: fillHex.toUpperCase(),
    shadowHex: shadowHex.toUpperCase(),
    strokeVisible: style.strokeVisible,
    strokeHex: style.strokeHex.toUpperCase(),
    strokeWidth,
    shadowVisible: style.shadowVisible,
    shadowBlur,
    shadowSize,
    shadowOffset,
    shadowOpacity: style.shadowOpacity,
    fauxBold: style.fauxBold,
    fauxItalic: style.fauxItalic,
    fontPs,
    fontSize,
    isRTL: opts.isRTL,
  });

  const hashHex = deterministicHashHex(cacheSignature);
  const cacheKey = `${style.id}_${opts.isRTL ? "rtl" : "ltr"}_${hashHex.slice(0, 12)}`;

  // 1) Build Adobe Premiere Pro native mTextParam JSON
  const mTextParam = {
    mAlignment: 2, // Center
    mDefaultRun: [],
    mHeight: 0, // Point text (auto-width, never clips)
    mHindiDigits: false,
    mIndic: true, // South Asian & Middle Eastern shaping engine
    mIsVerticalText: false,
    mLeading: 0,
    mLigatures: true, // Keep Arabic cursive ligatures connected
    mRTL: Boolean(opts.isRTL),
    mShadowAngle: style.shadowAngle,
    mShadowBlur: shadowBlur,
    mShadowColor: hexToRgbInt(shadowHex, 0x000000),
    mShadowOffset: shadowOffset,
    mShadowOpacity: style.shadowOpacity,
    mShadowSize: shadowSize,
    mShadowVisible: style.shadowVisible,
    mStyleSheet: {
      mBaselineOption: { mParamValues: [[0, 0]] },
      mBaselineShift: { mParamValues: [[0, 0]] },
      mCapsOption: { mParamValues: [[0, 0]] },
      mFauxBold: { mParamValues: [[0, style.fauxBold]] },
      mFauxItalic: { mParamValues: [[0, style.fauxItalic]] },
      mFillColor: { mParamValues: [[0, hexToRgbInt(fillHex, 0xffffff)]] },
      mFillOverStroke: { mParamValues: [[0, style.fillOverStroke]] },
      mFillVisible: { mParamValues: [[0, true]] },
      mFontName: { mParamValues: [[0, fontPs]] },
      mFontSize: { mParamValues: [[0, fontSize]] },
      mKerning: { mParamValues: [[0, 0]] },
      mStrokeColor: { mParamValues: [[0, hexToRgbInt(style.strokeHex, 0x000000)]] },
      mStrokeVisible: { mParamValues: [[0, style.strokeVisible]] },
      mStrokeWidth: { mParamValues: [[0, strokeWidth]] },
      mText: defaultText,
      mTracking: { mParamValues: [[0, style.tracking]] },
      mTsumi: { mParamValues: [[0, 0]] },
    },
    mTabWidth: 400,
    mWidth: 0,
  };

  const jsonPayload = JSON.stringify({ mTextParam, mVersion: 1 });
  const utf16Bytes = encodeUtf16LeNullTerminated(jsonPayload);
  const framedBuf = new Uint8Array(8 + utf16Bytes.length);
  const fv = new DataView(framedBuf.buffer);
  fv.setUint32(0, utf16Bytes.length, true);
  fv.setUint32(4, 0, true);
  framedBuf.set(utf16Bytes, 8);

  const b64Value = uint8ToBase64(framedBuf);
  const binaryHash = toUuid(
    hashHex,
    "d62c" + framedBuf.length.toString(16).padStart(8, "0")
  );

  // 2) Patch Source Text ArbVideoComponentParam inside .prproj XML
  let xml = tpl.prprojXmlTemplate;
  xml = xml.replace(
    /(<ArbVideoComponentParam[\s\S]*?<Name>Source Text<\/Name>[\s\S]*?<StartKeyframeValue\s+Encoding="base64"\s+BinaryHash=")[^"]*(">)[\s\S]*?(<\/StartKeyframeValue>)/,
    `$1${binaryHash}$2${b64Value}$3`
  );
  // Centre the text in its frame so Motion > Position is exactly where it shows on screen
  xml = xml.replace(
    /(<PointComponentParam[\s\S]*?<Name>Position<\/Name>[\s\S]*?<StartKeyframe>)-91445760000000000,[^<]+(<\/StartKeyframe>)/,
    `$1-91445760000000000,0.5,${baselineY},0,0,0,0,0,0,5,4,0,0,0,0$2`
  );
  xml = xml.replace(/<FrameRect>[^<]*<\/FrameRect>/g, `<FrameRect>0,0,${frameWidth},${frameHeight}</FrameRect>`);

  const enc = new TextEncoder();
  const gzippedPrproj = new Uint8Array(zlibMod.gzipSync(enc.encode(xml)));

  // 3) Pack project.prgraphic (ZIP containing gzipped .prproj)
  const prgraphicBytes = buildZip(
    [{ name: tpl.prprojName, data: gzippedPrproj, compress: false }],
    zlibMod
  );

  // 4) Patch definition.json with unique capsuleID + enabled font/size editing
  const def = JSON.parse(JSON.stringify(tpl.definitionTemplate));
  const displayName = `DarijaCap ${style.name}${opts.isRTL ? " RTL" : ""}`;
  def.capsuleName = displayName;
  def.capsuleID = toUuid(hashHex);
  if (def.capsuleNameLocalized?.strDB) {
    def.capsuleNameLocalized.strDB = [{ localeString: "en_US", str: displayName }];
  }
  if (Array.isArray(def.clientControls) && def.clientControls[0]) {
    def.clientControls[0].uiName = {
      strDB: [{ localeString: "en_US", str: "TextLayer" }],
    };
    def.clientControls[0].value = {
      strDB: [{ localeString: "en_US", str: defaultText }],
    };
    def.clientControls[0].fonteditinfo = {
      capPropFontEdit: true,
      capPropFontFauxStyleEdit: true,
      capPropFontSizeEdit: true,
      fontEditValue: fontPs,
      fontFSAllCapsValue: false,
      fontFSBoldValue: style.fauxBold,
      fontFSItalicValue: style.fauxItalic,
      fontFSSmallCapsValue: false,
      fontSizeEditValue: fontSize,
    };
  }
  def.usedFontsLocalized = {
    en_US: [fontPs],
  };
  for (const info of Object.values<any>(def.sourceInfoLocalized || {})) {
    if (info?.framesize?.size) info.framesize.size = { x: frameWidth, y: frameHeight };
  }

  const defBytes = enc.encode(JSON.stringify(def, null, 2));

  // 5) Pack final .mogrt ZIP
  const outerEntries: Array<{ name: string; data: Uint8Array; compress?: boolean }> = [
    { name: "definition.json", data: defBytes, compress: true },
    { name: "project.prgraphic", data: prgraphicBytes, compress: true },
  ];
  if (tpl.thumbPng) {
    outerEntries.push({ name: "thumb.png", data: tpl.thumbPng, compress: false });
  }

  return {
    bytes: buildZip(outerEntries, zlibMod),
    cacheKey,
  };
}

/**
 * Writes (or returns cached) Premiere-native `.mogrt` file on disk for the requested
 * style + color + font + RTL/LTR direction.
 */
export function ensureMaterializedNativeMogrt(
  runtimeRoot: string,
  opts: NativeMogrtMaterializeOptions,
  fsMod: FsLike,
  pathMod: PathLike,
  zlibMod: ZlibLike
): string {
  const templatePath = pathMod.join(
    runtimeRoot,
    "presets",
    "native",
    "_template.mogrt"
  );
  if (!fsMod.existsSync(templatePath)) {
    throw new Error(`Missing native Premiere template at ${templatePath}`);
  }
  const cacheDir = pathMod.join(runtimeRoot, "tmp", "native_mogrts");
  if (!fsMod.existsSync(cacheDir)) {
    fsMod.mkdirSync(cacheDir, { recursive: true });
  }
  const { bytes, cacheKey } = buildNativeMogrtBytes(
    templatePath,
    opts,
    fsMod,
    zlibMod
  );
  const outPath = pathMod.join(cacheDir, `${cacheKey}.mogrt`);
  if (!fsMod.existsSync(outPath)) {
    fsMod.writeFileSync(outPath, bytes);
  }
  return outPath;
}
