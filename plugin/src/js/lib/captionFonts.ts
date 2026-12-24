import type { SystemFontItem } from "../types/darijacap";
import { findFont, resolveFont } from "./fontScanner";

/**
 * Real text measurements for the planner. Every caption word is its own Premiere clip, so the
 * planner must know how wide each word is in the chosen font to lay the words out as one line.
 */

export type Script = "ar" | "lat";

/** Everything is in em (1 = the font size). */
export interface FontMetrics {
  width: (text: string) => number;
  /** Height of a tall letter (H, ا): what the eye reads as the text's size. */
  letterHeight: number;
}

export interface CaptionFont {
  /** null = keep the font built into the template. */
  postScriptName: string | null;
  metrics: FontMetrics;
}

export interface CaptionFonts {
  base: Record<Script, CaptionFont>;
  hero: Record<Script, CaptionFont>;
}

export const FONT_AUTO = "";
export const FONT_SAME_AS_BASE = "__same__";
export const FONT_TEMPLATE = "__default__";

const typicalWidth = (perLetter: number) => (text: string) => {
  const spaces = (text.match(/\s/g) || []).length;
  const marks = (text.match(/[\u064B-\u065F\u0670\u0640]/g) || []).length;
  return (text.length - spaces - marks) * perLetter + spaces * 0.24;
};

/** Average bold caption face, used when a font cannot be measured. */
export const TYPICAL_METRICS: Record<Script, FontMetrics> = {
  ar: { width: typicalWidth(0.6), letterHeight: 0.72 },
  lat: { width: typicalWidth(0.56), letterHeight: 0.69 },
};

const typical = (script: Script, postScriptName: string | null): CaptionFont => ({
  postScriptName,
  metrics: TYPICAL_METRICS[script],
});

export const TYPICAL_FONTS: CaptionFonts = {
  base: { ar: typical("ar", null), lat: typical("lat", null) },
  hero: { ar: typical("ar", null), lat: typical("lat", null) },
};

export type ReadFontFile = (font: SystemFontItem) => Promise<ArrayBuffer>;

const faces = new Map<string, Promise<string | null>>();

/** Makes a font usable in the panel; resolves to its CSS `font` family, or null. */
export function loadFontFace(font: SystemFontItem, readFile: ReadFontFile): Promise<string | null> {
  const key = font.postScriptName;
  let pending = faces.get(key);
  if (!pending) {
    pending = (async () => {
      const family = `dc-${key.replace(/[^A-Za-z0-9-]/g, "_")}`;
      const add = async (source: string | ArrayBuffer, descriptors?: FontFaceDescriptors) => {
        const face = new FontFace(family, source, descriptors);
        await face.load();
        document.fonts.add(face);
        return family;
      };
      if (!font.variation) {
        try {
          return await add(`local("${key}")`);
        } catch {
          // Adobe Fonts are not visible to the browser engine: read the file instead.
        }
      }
      try {
        return await add(await readFile(font), font.variation ? { weight: "1 1000" } : undefined);
      } catch {
        return null;
      }
    })();
    faces.set(key, pending);
  }
  return pending;
}

export const cssWeight = (font: SystemFontItem) => (font.variation ? Math.round(font.variation.wght ?? 400) : 400);

let canvas: CanvasRenderingContext2D | null = null;

async function measureFont(font: SystemFontItem, script: Script, readFile: ReadFontFile): Promise<FontMetrics> {
  const family = await loadFontFace(font, readFile);
  canvas ??= document.createElement("canvas").getContext("2d");
  if (!family || !canvas) return TYPICAL_METRICS[script];
  const size = 200;
  const css = `${cssWeight(font)} ${size}px "${family}"`;
  const measure = (text: string) => {
    canvas!.font = css;
    return canvas!.measureText(text);
  };
  const letterHeight = measure(script === "ar" ? "ا" : "H").actualBoundingBoxAscent / size;
  if (!(letterHeight > 0.2 && letterHeight < 1.6)) return TYPICAL_METRICS[script];
  const widths = new Map<string, number>();
  return {
    letterHeight,
    width: (text) => {
      let em = widths.get(text);
      if (em === undefined) {
        em = measure(text).width / size;
        widths.set(text, em);
      }
      return em;
    },
  };
}

/**
 * Turns the two font choices into what each kind of row really uses. A font without Arabic letters
 * is replaced on Arabic rows only (Premiere would otherwise pick a thin fallback by itself).
 */
export async function prepareCaptionFonts(
  fonts: SystemFontItem[],
  choice: { base: string; hero: string },
  readFile: ReadFontFile
): Promise<CaptionFonts> {
  const real = async (requested: string | null, script: Script): Promise<CaptionFont> => {
    const font = resolveFont(fonts, requested, script);
    if (!font) return typical(script, requested || null);
    return { postScriptName: font.postScriptName, metrics: await measureFont(font, script, readFile) };
  };
  const base = { ar: await real(choice.base, "ar"), lat: await real(choice.base, "lat") };

  const heroRow = async (script: Script): Promise<CaptionFont> => {
    if (choice.hero === FONT_TEMPLATE) return typical(script, null);
    if (choice.hero !== FONT_SAME_AS_BASE) return real(choice.hero, script);
    // Automatic base font: Hero effects keep their own look, except where they cannot write Arabic.
    return choice.base === FONT_AUTO && script === "lat" ? typical(script, null) : base[script];
  };
  return { base, hero: { ar: await heroRow("ar"), lat: await heroRow("lat") } };
}

/** What the panel tells the user about the automatic / replaced fonts. */
export function describeBaseFont(fonts: SystemFontItem[], requested: string) {
  const latin = resolveFont(fonts, requested, "lat");
  const arabic = resolveFont(fonts, requested, "ar");
  return {
    latin,
    arabic,
    replacedForArabic: Boolean(requested && arabic && findFont(fonts, requested) && arabic.postScriptName !== latin?.postScriptName),
  };
}
