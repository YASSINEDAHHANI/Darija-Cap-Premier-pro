import type { ColorMode, HeroPresetItem, HeroStyleId } from "../types/darijacap";

export interface GradientPair {
  mode: ColorMode;
  primary: string;
  secondary: string;
  cssGradient: string;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function normalizeHex(hex: string): string {
  let clean = (hex || "#FF7A1A").trim().replace(/^#/, "");
  if (clean.length === 3) {
    clean = clean
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return "#FF7A1A";
  }
  return `#${clean.toUpperCase()}`;
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const norm = normalizeHex(hex).slice(1);
  return {
    r: parseInt(norm.slice(0, 2), 16),
    g: parseInt(norm.slice(2, 4), 16),
    b: parseInt(norm.slice(4, 6), 16),
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function rgbToHsl(
  r: number,
  g: number,
  b: number
): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return { h: h * 360, s: s * 100, l: l * 100 };
}

function hslToRgb(
  h: number,
  s: number,
  l: number
): { r: number; g: number; b: number } {
  const hn = (((h % 360) + 360) % 360) / 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;

  if (sn === 0) {
    const v = Math.round(ln * 255);
    return { r: v, g: v, b: v };
  }

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  const q = ln < 0.5 ? ln * (1 + sn) : ln + sn - ln * sn;
  const p = 2 * ln - q;
  return {
    r: Math.round(hue2rgb(p, q, hn + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, hn) * 255),
    b: Math.round(hue2rgb(p, q, hn - 1 / 3) * 255),
  };
}

/**
 * Derives a harmonious deeper or lighter stop from a single chosen hex color
 * and returns both stops plus a CSS gradient preview string.
 */
export function deriveGradientPair(
  hex: string,
  mode: ColorMode
): GradientPair {
  const primary = normalizeHex(hex);
  if (mode === "single") {
    return {
      mode,
      primary,
      secondary: primary,
      cssGradient: primary,
    };
  }

  const { r, g, b } = hexToRgb(primary);
  const hsl = rgbToHsl(r, g, b);

  if (mode === "gradient-deep") {
    const nextH = (hsl.h - 10 + 360) % 360;
    const nextS = hsl.s < 8 ? hsl.s : clamp(hsl.s + 8, 12, 98);
    const nextL = clamp(hsl.l - (hsl.l > 85 ? 24 : 18), 14, 82);
    const rgb2 = hslToRgb(nextH, nextS, nextL);
    const secondary = rgbToHex(rgb2.r, rgb2.g, rgb2.b);
    return {
      mode,
      primary,
      secondary,
      cssGradient: `linear-gradient(135deg, ${primary} 0%, ${secondary} 100%)`,
    };
  }

  const nextH = (hsl.h + 12) % 360;
  const nextS = hsl.s < 8 ? hsl.s : clamp(hsl.s - 4, 15, 100);
  const nextL = clamp(hsl.l + (hsl.l < 25 ? 26 : 18), 28, 94);
  const rgb2 = hslToRgb(nextH, nextS, nextL);
  const secondary = rgbToHex(rgb2.r, rgb2.g, rgb2.b);
  return {
    mode,
    primary,
    secondary,
    cssGradient: `linear-gradient(135deg, ${secondary} 0%, ${primary} 100%)`,
  };
}

/**
 * Maps each discovered Hero preset ID to its distinct accent color.
 * Preserves each preset's distinct color so every Hero word in Captions is clearly distinguishable.
 */
export function buildHeroShadeMap(
  heroPresets: HeroPresetItem[]
): Record<HeroStyleId, string> {
  const map: Record<string, string> = {};
  heroPresets.forEach((preset) => {
    map[preset.id] = normalizeHex(preset.accentColor);
  });
  return map;
}
