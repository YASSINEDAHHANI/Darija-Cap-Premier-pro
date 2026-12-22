import type {
  BasePresetItem,
  BaseStyleId,
  CaptionSegment,
  HeroPresetItem,
  HeroStyleId,
  MaxLines,
  MogrtLayoutMode,
  MogrtTimelinePlan,
  PaletteSettings,
  PlannedMogrtClip,
  PresetCatalog,
} from "../types/darijacap";
import { deriveGradientPair, normalizeHex } from "./colorUtils";
import { findNativeStyle, isNativeStyleId } from "./nativeMogrtBuilder";

/**
 * Timeline planner: captions -> pure-script text clips on two tracks.
 *
 *   caption -> rows  (consecutive words sharing script AND Base/Hero style, never mixed)
 *           -> beats (1 row alone, or 2 rows stacked and held together)
 *           -> clips (one per row)
 *
 * Every row starts when its own first word is spoken. Nothing is ever pulled earlier to look
 * better; short rows are stacked with a neighbour and held instead of flashing on their own.
 */

export interface MogrtPlannerSettings {
  baseStyleId: BaseStyleId;
  palette: PaletteSettings;
  maxLines?: MaxLines;
  sequenceName?: string;
  rangeEndSec?: number;
  layoutMode?: MogrtLayoutMode;
  stackGapPercent?: number;
  scalePercent?: number;
  baseFontPostScript?: string;
  heroFontPostScript?: string;
}

type Script = "ar" | "lat";

interface Token {
  text: string;
  startMs: number;
  endMs: number;
  script: Script;
  heroId: HeroStyleId | null;
}

interface Line {
  tokens: Token[];
  startMs: number;
  endMs: number;
  endsSentence: boolean;
}

interface Row {
  tokens: Token[];
  script: Script;
  heroId: HeroStyleId | null;
}

interface Beat {
  rows: Row[];
  startMs: number;
  endMs: number;
  spokenEndMs: number;
  endsSentence: boolean;
}

const FRAME_WIDTH_PX = 1080;
const SAFE_WIDTH_RATIO = 0.9;
const DEFAULT_BASE_FONT_PX = 102;
const DEFAULT_HERO_FONT_PX = 158;
const CHAR_WIDTH_EM: Record<Script, number> = { ar: 0.47, lat: 0.58 };
const MIN_SCALE = 35;

const READABLE_MS = 620; // a row shown alone for less than this feels like a flash
const ATTACH_GAP_MS = 450;
const FLASH_MS = 300; // never show a clip for less than this

// Letters only: Arabic punctuation or digits do not make a word Arabic.
const ARABIC = /[\u0621-\u064A\u0671-\u06D3]/;
const LATIN = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]/;
const EDGE_PUNCT = /^[.,،؛:!؟?«»"'()[\]…-]+|[.,،؛:!؟?«»"()[\]…-]+$/g;

const UNIT_AFTER_NUMBER =
  /^(درهم|دراهم|ريال|دولار|أورو|اورو|يورو|مليون|مليار|ألف|الف|آلاف|مية|ساعات|ساعة|أيام|ايام|يوم|شهور|شهر|عام|سنين|سنة|مرات|مرة|حصص|حصة|جلسات|جلسة|دقائق|دقيقة|ثواني|ثانية|فالمية|dh|dhs|mad|eur|euros?|usd|dollars?|s[eé]ances?|sessions?|jours?|days?|semaines?|weeks?|mois|months?|ans?|années?|years?|heures?|hours?|minutes?|min|sec|fois|times|dirhams?|millions?|mille|%|k|m|h|kg|g|ml|cm)$/i;

// Words that must not be left hanging at the end of a line.
const LEADS_NEXT = new Set(
  (
    "من في ف فـ على إلى الى إلا الا ديال د و أو او هاد هادي هادو اللي لي باش ما حتى مع عن ب بـ ل لـ غير بين أن ان كل شي هو هي يعني غادي " +
    "le la les l' un une des de du d' au aux en pour avec sans sur dans chez et ou à par que qui ce cette ces mon ma mes votre vos plusieurs chaque " +
    "the a an of to in on at for with and or my your our"
  ).split(" ")
);

const clamp = (v: number, min: number, max: number) =>
  Math.max(min, Math.min(max, v));

const singleLine = (raw: string) =>
  String(raw || "").replace(/\s+/g, " ").trim();

const coreOf = (raw: string) => singleLine(raw).replace(EDGE_PUNCT, "");

const leadsNext = (raw: string) => {
  const core = coreOf(raw);
  return LEADS_NEXT.has(core) || LEADS_NEXT.has(core.toLowerCase());
};

const isNumber = (raw: string) => /^[0-9٠-٩][0-9٠-٩.,/]*[%€$]?$/.test(coreOf(raw));

const rowText = (tokens: Token[]) => tokens.map((t) => t.text).join(" ");

const visibleLength = (text: string) =>
  text.replace(/[\u064B-\u065F\u0670\u0640]/g, "").length;

/** Words of a caption, falling back to evenly spaced words for hand-made captions. */
function toTokens(cap: CaptionSegment): Token[] {
  const source =
    cap.words && cap.words.length > 0
      ? cap.words
      : singleLine(cap.text)
          .split(" ")
          .map((text, i, all) => {
            const step = (cap.endMs - cap.startMs) / all.length;
            return {
              text,
              startMs: cap.startMs + step * i,
              endMs: cap.startMs + step * (i + 1),
              heroStyleId: null,
            };
          });

  // A word edited in Studio may now hold several words, possibly in both scripts.
  const parts = source.flatMap((w) => {
    const pieces = singleLine(w.text).split(" ").filter(Boolean);
    const step = (w.endMs - w.startMs) / Math.max(1, pieces.length);
    return pieces.map((text, i) => ({
      text,
      startMs: Math.round(w.startMs + step * i),
      endMs: Math.round(w.startMs + step * (i + 1)),
      heroId: w.heroStyleId || null,
    }));
  });

  const scripts = parts.map((p) =>
    ARABIC.test(p.text) ? "ar" : LATIN.test(p.text) ? "lat" : null
  );
  const tokens = parts.map((p, i): Token => {
    const script =
      scripts[i] ??
      scripts.slice(i + 1).find(Boolean) ??
      scripts.slice(0, i).reverse().find(Boolean) ??
      "lat";
    return { ...p, script };
  });

  // "500 درهم" is one idea: if either half is a Hero, both are.
  for (let i = 0; i + 1 < tokens.length; i++) {
    const [a, b] = [tokens[i], tokens[i + 1]];
    if (isNumber(a.text) && UNIT_AFTER_NUMBER.test(coreOf(b.text))) {
      const heroId = a.heroId || b.heroId;
      a.heroId = heroId;
      b.heroId = heroId;
    }
  }
  return tokens;
}

function splitTokens(tokens: Token[], fits: (t: Token[]) => boolean): Token[][] {
  if (tokens.length < 2 || fits(tokens)) return [tokens];
  let best = 1;
  let bestCost = Infinity;
  for (let i = 1; i < tokens.length; i++) {
    const a = visibleLength(rowText(tokens.slice(0, i)));
    const b = visibleLength(rowText(tokens.slice(i)));
    let cost = Math.abs(a - b);
    if (leadsNext(tokens[i - 1].text)) cost += 40;
    if (isNumber(tokens[i - 1].text)) cost += 60;
    if (/[.!?,،؛:؟]$/.test(tokens[i - 1].text)) cost -= 12;
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  return [
    ...splitTokens(tokens.slice(0, best), fits),
    ...splitTokens(tokens.slice(best), fits),
  ];
}

export function buildMogrtTimelinePlan(
  captions: CaptionSegment[],
  settings: MogrtPlannerSettings,
  presets: PresetCatalog,
  effectiveStartMs = 0
): MogrtTimelinePlan {
  const offsetMs = Math.max(0, Math.round(effectiveStartMs));
  const layoutMode: MogrtLayoutMode = settings.layoutMode || "stacked";
  const twoLines = settings.maxLines === 2;
  const stackGapPercent = clamp(settings.stackGapPercent ?? 6, 2, 18);
  const scalePercent = clamp(settings.scalePercent ?? 80, 50, 140);
  const centerY = clamp(Number(settings.palette.verticalPositionPct) || 72, 10, 90);
  const topY = clamp(centerY - stackGapPercent / 2, 10, 88);
  const bottomY = clamp(centerY + stackGapPercent / 2, 12, 92);

  const basePreset: BasePresetItem | undefined =
    presets.base.find((b) => b.id === settings.baseStyleId) || presets.base[0];
  const heroById = new Map(presets.hero.map((h) => [h.id, h]));

  const baseFont =
    settings.baseFontPostScript && settings.baseFontPostScript !== "__default__"
      ? settings.baseFontPostScript
      : null;
  const heroFont =
    !settings.heroFontPostScript || settings.heroFontPostScript === "__same__"
      ? baseFont
      : settings.heroFontPostScript === "__default__"
        ? null
        : settings.heroFontPostScript;

  const heroOf = (row: Row): HeroPresetItem | undefined =>
    row.heroId ? heroById.get(row.heroId) || presets.hero[0] : undefined;

  /** Largest scale (up to the user's setting) that keeps the text inside the 9:16 safe width. */
  const fitScale = (tokens: Token[], heroId: HeroStyleId | null): number => {
    const hero = heroId ? heroById.get(heroId) || presets.hero[0] : undefined;
    const fontPx = hero
      ? hero.fontSizePx || findNativeStyle(hero.id)?.defaultFontSize || DEFAULT_HERO_FONT_PX
      : (basePreset && findNativeStyle(basePreset.id)?.defaultFontSize) || DEFAULT_BASE_FONT_PX;
    const width =
      visibleLength(rowText(tokens)) * CHAR_WIDTH_EM[tokens[0].script] * fontPx;
    const max = ((FRAME_WIDTH_PX * SAFE_WIDTH_RATIO) / width) * 100;
    return clamp(Math.min(scalePercent, max), MIN_SCALE, 140);
  };

  // --- 1. Captions -> rows -------------------------------------------------------------
  const toRows = (cap: Line): Row[] => {
    const rows: Row[] = [];
    for (const tok of cap.tokens) {
      const last = rows[rows.length - 1];
      if (last && last.script === tok.script && last.heroId === tok.heroId) {
        last.tokens.push(tok);
      } else {
        rows.push({ tokens: [tok], script: tok.script, heroId: tok.heroId });
      }
    }
    const lonely = rows.length === 1;
    return rows.flatMap((row) => {
      // Shrink a little before breaking a phrase; only split when it would become small.
      const fits = (t: Token[]) =>
        fitScale(t, row.heroId) >= scalePercent * (row.heroId ? 0.6 : 0.85) &&
        !(twoLines && lonely && !row.heroId && t === row.tokens && t.length >= 4);
      return splitTokens(row.tokens, fits).map((tokens) => ({ ...row, tokens }));
    });
  };

  // --- 2. Rows -> beats of one or two rows ----------------------------------------------
  const toBeats = (cap: Line): Beat[] => {
    const rows = toRows(cap);
    const n = rows.length;
    if (n === 0) return [];
    const startOf = (i: number) =>
      i === 0 ? cap.startMs : i < n ? rows[i].tokens[0].startMs : cap.endMs;

    const aloneCost = (i: number) => {
      const visible = startOf(i + 1) - startOf(i);
      let cost = visible < READABLE_MS ? 1.5 + (READABLE_MS - visible) / 90 : 0;
      if (n > 1 && visible < FLASH_MS) cost += 8;
      if (rows[i].heroId && layoutMode === "stacked") cost += 5;
      if (twoLines && n > 1) cost += 2.5;
      return cost;
    };
    const pairCost = (i: number) => {
      const heroes = Number(Boolean(rows[i].heroId)) + Number(Boolean(rows[i + 1].heroId));
      const secondVisible = startOf(i + 2) - startOf(i + 1);
      const flash = secondVisible < 350 ? (350 - secondVisible) / 120 : 0;
      if (heroes === 1) return (layoutMode === "stacked" ? 0 : 3) + flash;
      return (twoLines ? 0.5 : 2.2) + flash;
    };

    const best = new Array<number>(n + 1).fill(Infinity);
    const size = new Array<number>(n + 1).fill(1);
    best[n] = 0;
    for (let i = n - 1; i >= 0; i--) {
      best[i] = aloneCost(i) + best[i + 1];
      if (i + 1 < n && pairCost(i) + best[i + 2] < best[i]) {
        best[i] = pairCost(i) + best[i + 2];
        size[i] = 2;
      }
    }

    const beats: Beat[] = [];
    for (let i = 0; i < n; i += size[i]) {
      const used = rows.slice(i, i + size[i]);
      const lastTok = used[used.length - 1].tokens.slice(-1)[0];
      const isLast = i + size[i] >= n;
      beats.push({
        rows: used,
        startMs: startOf(i),
        endMs: startOf(i + size[i]),
        spokenEndMs: lastTok.endMs,
        endsSentence: isLast
          ? cap.endsSentence || /[.!?؟…]$/.test(lastTok.text)
          : false,
      });
    }
    // A Hero effect on screen for an instant is only noise: show that word as Base text.
    const flashing = beats
      .flatMap((b) => b.rows.map((row, i) => ({ row, ms: b.endMs - (i ? row.tokens[0].startMs : b.startMs) })))
      .find(({ row, ms }) => row.heroId && ms < FLASH_MS);
    if (flashing) {
      for (const tok of flashing.row.tokens) tok.heroId = null;
      return toBeats(cap);
    }
    return beats;
  };

  const lines: Line[] = captions
    .map((cap) => ({
      tokens: toTokens(cap),
      startMs: cap.startMs,
      endMs: cap.endMs,
      endsSentence: Boolean(cap.endsSentence),
    }))
    .filter((line) => line.tokens.length > 0);

  // A script change just before the caption ends would flash its last words: they open the next one.
  for (let i = 0; i + 1 < lines.length; i++) {
    const [line, next] = [lines[i], lines[i + 1]];
    let t = line.tokens.length - 1;
    while (t > 0 && line.tokens[t - 1].script === line.tokens[t].script) t--;
    const tailStart = line.tokens[t].startMs;
    if (t === 0 || line.endMs - tailStart >= FLASH_MS || next.startMs - line.endMs > 40) continue;
    next.tokens.unshift(...line.tokens.splice(t));
    next.startMs = tailStart;
    line.endMs = tailStart;
    line.endsSentence = false;
  }

  const beats: Beat[] = [];
  for (const line of lines) beats.push(...toBeats(line));

  // --- 3. A Hero left alone joins a neighbouring Base line of the same sentence -----------
  if (layoutMode === "stacked") {
    for (let i = 0; i < beats.length; i++) {
      const beat = beats[i];
      if (beat.rows.length !== 1 || !beat.rows[0].heroId) continue;
      const prev = beats[i - 1];
      const next = beats[i + 1];
      const joins = (a: Beat | undefined, b: Beat | undefined, base?: Beat) =>
        a && b && base &&
        base.rows.length === 1 &&
        !base.rows[0].heroId &&
        !a.endsSentence &&
        b.rows[0].tokens[0].startMs - a.spokenEndMs <= ATTACH_GAP_MS;

      const left = joins(prev, beat, prev) ? prev : joins(beat, next, next) ? beat : null;
      if (!left) continue;
      const right = left === beat ? next : beat;
      const at = beats.indexOf(left);
      beats.splice(at, 2, {
        rows: [...left.rows, ...right.rows],
        startMs: left.startMs,
        endMs: Math.max(left.endMs, right.endMs),
        spokenEndMs: right.spokenEndMs,
        endsSentence: right.endsSentence,
      });
      i = at;
    }
  }

  // --- 4. Beats -> clips ------------------------------------------------------------------
  const styleFields = (row: Row) => {
    const hero = heroOf(row);
    const preset = hero || basePreset;
    if (!preset) return null;
    const isNative = preset.engine === "native" || isNativeStyleId(preset.id);
    const spec = findNativeStyle(preset.id);
    const colorPropNames = isNative ? [] : preset.colorPropNames || [];
    let colorHex1 = normalizeHex(settings.palette.textColor);
    let colorHex2: string | undefined;
    if (hero) {
      const heroHex = normalizeHex(settings.palette.heroColor);
      const mode =
        settings.palette.heroColorMode === "gradient-deep"
          ? hero.colorMode || "gradient-deep"
          : settings.palette.heroColorMode;
      const pair = deriveGradientPair(heroHex, mode);
      colorHex1 = isNative && spec ? spec.defaultFillHex : colorPropNames.length > 1 ? pair.primary : heroHex;
      if (colorPropNames.length > 1) colorHex2 = pair.secondary;
    } else if (colorPropNames.length > 1) {
      colorHex2 = normalizeHex(settings.palette.highlightColor);
    }
    return {
      mogrtPath: preset.mogrtPath || preset.file,
      isHero: Boolean(hero),
      isNative,
      styleId: preset.id,
      heroStyleId: hero ? hero.id : null,
      presetName: preset.name,
      colorHex1,
      ...(colorHex2 ? { colorHex2 } : {}),
      ...(spec?.shadowHex ? { shadowHex: spec.shadowHex } : {}),
      textPropNames: isNative ? ["TextLayer", "Source Text"] : preset.textPropNames || [],
      colorPropNames,
      animationId: isNative ? ("pop" as const) : ("none" as const),
      fontPostScriptName: hero ? heroFont : baseFont,
      fontEditEnabled: isNative || Boolean(preset.fontEditEnabled),
    };
  };

  const clips: PlannedMogrtClip[] = [];
  const trackEndMs = [0, 0];

  for (const beat of beats) {
    const pair = beat.rows.length === 2;
    beat.rows.forEach((row, i) => {
      const style = styleFields(row);
      const text = rowText(row.tokens);
      if (!style || !style.mogrtPath || !text) return;
      // Base text lives on the lower track and Hero effects above it, whatever their screen order.
      const otherIsHero = pair && Boolean(beat.rows[1 - i].heroId);
      const track = !pair ? (row.heroId ? 1 : 0) : Boolean(row.heroId) !== otherIsHero ? (row.heroId ? 1 : 0) : i;
      const startMs = Math.max(i === 0 ? beat.startMs : row.tokens[0].startMs, trackEndMs[track]);
      const endMs = beat.endMs;
      if (endMs - startMs < 40) return;
      trackEndMs[track] = endMs;
      clips.push({
        startSec: Number(((offsetMs + startMs) / 1000).toFixed(4)),
        endSec: Number(((offsetMs + endMs) / 1000).toFixed(4)),
        text,
        trackOffset: track,
        isRTL: row.script === "ar",
        xPosPercent: 50,
        yPosPercent: Number((pair ? (i === 0 ? topY : bottomY) : centerY).toFixed(2)),
        scalePercent: Number(fitScale(row.tokens, row.heroId).toFixed(1)),
        ...style,
      });
    });
  }

  clips.sort((a, b) => a.startSec - b.startSec || a.trackOffset - b.trackOffset);

  return {
    version: "4.0",
    sequenceName: settings.sequenceName || "Sequence",
    effectiveStartMs: offsetMs,
    rangeStartSec: offsetMs / 1000,
    ...(settings.rangeEndSec ? { rangeEndSec: settings.rangeEndSec } : {}),
    layoutMode,
    stackGapPercent,
    replacePrevious: true,
    baseTrackClipsCount: clips.filter((c) => !c.isHero).length,
    heroTrackClipsCount: clips.filter((c) => c.isHero).length,
    maxTrackOffset: clips.some((c) => c.trackOffset === 1) ? 1 : 0,
    clips,
  };
}
