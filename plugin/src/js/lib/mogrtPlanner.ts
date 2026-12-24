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
import { TYPICAL_FONTS, TYPICAL_METRICS, type CaptionFonts, type Script } from "./captionFonts";
import { deriveGradientPair, normalizeHex } from "./colorUtils";
import { findNativeStyle, isNativeStyleId } from "./nativeMogrtBuilder";

/**
 * Timeline planner: captions -> pure-script text clips.
 *
 *   caption -> rows  (consecutive words sharing script AND Base/Hero style, never mixed)
 *           -> beats (1 row alone, or 2 rows stacked; everything in a beat clears together)
 *           -> clips (Base: one Premiere-native clip per word; Hero: one effect per row)
 *
 * A Base word pops in when it is spoken and stays, perfectly still, until its beat clears. Words
 * of a beat overlap in time, so each has its own track; their positions come from real font widths.
 * A Hero effect starts early by its own ramp-in time, so it is readable on the spoken word.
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
  /** Sequence frame in pixels. */
  frameWidth?: number;
  frameHeight?: number;
  fonts?: CaptionFonts;
}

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
  /** The "و" of "و l'équipe": a clip of its own, on the right of this French line. */
  lead?: Token;
  /** Rows of the same run are one phrase that was too wide for a single line. */
  run?: number;
}

interface Beat {
  rows: Row[];
  startMs: number;
  endMs: number;
  spokenEndMs: number;
  endsSentence: boolean;
}

/** Words that pop in together as one clip: normally a single word. */
interface Unit {
  tokens: Token[];
  startMs: number;
}

export const DEFAULT_STACK_GAP_PERCENT = 9;
export const DEFAULT_SCALE_PERCENT = 80;

// Height of a tall letter at 100 % scale on a 1080 px wide frame. Sizing by letter height instead
// of font size keeps captions equally big in every font. Cairo Bold: 145 px font size.
const LETTER_PX: Record<Script, number> = { ar: 104, lat: 100 };
const HERO_FONT_PX = 158;
const SAFE_WIDTH_RATIO = 0.88;
const MIN_SCALE = 35;

const READABLE_MS = 620; // a row shown alone for less than this feels like a flash
const ATTACH_GAP_MS = 450;
const FLASH_MS = 300; // never show a row for less than this

const WORD_LEAD_MS = 30; // about one frame: the pop is visible right on the word
const TOGETHER_MS = 110; // words spoken this close pop in together
const LAST_WORD_MS = 240; // the last word of a beat stays at least this long
const MAX_WORD_TRACKS = 6;

/**
 * Hero ramp-in, measured on each template's own preview video: ms until the word is readable, and
 * ms at the start during which nothing shows yet. `leadInMs` / `hiddenMs` in presets.json override.
 */
const HERO_LEAD_IN: Record<string, [readyMs: number, hiddenMs: number]> = {
  esmerald: [240, 30],
  futurist: [240, 30],
  "gold-text": [190, 30],
  "orange-text": [330, 60],
  fire: [1130, 900],
  fast: [50, 0],
  green: [50, 0],
  purple: [50, 0],
  fluorscent: [60, 0],
};
const DEFAULT_LEAD_IN: [number, number] = [180, 30];

// Letters only: Arabic punctuation or digits do not make a word Arabic.
const ARABIC = /[\u0621-\u064A\u0671-\u06D3]/;
const LATIN = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]/;
const EDGE_PUNCT = /^[.,،؛:!؟?«»"'()[\]…-]+|[.,،؛:!؟?«»"()[\]…-]+$/g;
// "و", "ف", "د"... are part of the next word when spoken.
const ARABIC_PREFIX = /^(?:[وفلبدعك]|[\u0621-\u064A]+ـ)$/;

const UNIT_AFTER_NUMBER =
  /^(درهم|دراهم|ريال|دولار|أورو|اورو|يورو|مليون|مليار|ألف|الف|آلاف|مية|ساعات|ساعة|أيام|ايام|يوم|شهور|شهر|عام|سنين|سنة|مرات|مرة|حصص|حصة|جلسات|جلسة|دقائق|دقيقة|ثواني|ثانية|فالمية|dh|dhs|mad|eur|euros?|usd|dollars?|s[eé]ances?|sessions?|jours?|days?|semaines?|weeks?|mois|months?|ans?|années?|years?|heures?|hours?|minutes?|min|sec|fois|times|dirhams?|millions?|mille|%|k|m|h|kg|g|ml|cm)$/i;

// Words that must not be left hanging at the end of a line.
const LEADS_NEXT = new Set(
  (
    "من في ف فـ على إلى الى إلا الا ديال د و أو او هاد هادي هادو اللي لي باش ما حتى مع عن ب بـ ل لـ غير بين أن ان كل شي هو هي يعني غادي عند بلا قبل بعد بحال ولا " +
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
  return ARABIC_PREFIX.test(core) || LEADS_NEXT.has(core) || LEADS_NEXT.has(core.toLowerCase());
};

const isNumber = (raw: string) => /^[0-9٠-٩][0-9٠-٩.,/]*[%€$]?$/.test(coreOf(raw));

const isNumberWithUnit = (a: Token, b: Token) => isNumber(a.text) && UNIT_AFTER_NUMBER.test(coreOf(b.text));

const textOf = (tokens: Token[]) => tokens.map((t) => t.text).join(" ");

const last = <T>(list: T[]): T => list[list.length - 1];

const firstOf = (row: Row): Token => row.lead ?? row.tokens[0];

/** A one-letter connector alone on a line means nothing: it goes beside its French word. */
const leadsFrench = (tok: Token, next: Token | undefined) =>
  Boolean(next) && tok.script === "ar" && next!.script === "lat" && !tok.heroId && !next!.heroId && ARABIC_PREFIX.test(coreOf(tok.text));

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
    if (isNumberWithUnit(a, b)) {
      const heroId = a.heroId || b.heroId;
      a.heroId = heroId;
      b.heroId = heroId;
    }
  }
  return tokens;
}

/** Breaks a row that is too wide. Never right after "de", "ديال", a number...: shrink instead. */
function splitTokens(tokens: Token[], fits: (t: Token[]) => boolean): Token[][] {
  if (tokens.length < 2 || fits(tokens)) return [tokens];
  let best = 0;
  let bestCost = Infinity;
  for (let i = 1; i < tokens.length; i++) {
    const before = tokens[i - 1];
    if (leadsNext(before.text) || isNumberWithUnit(before, tokens[i])) continue;
    let cost = Math.abs(textOf(tokens.slice(0, i)).length - textOf(tokens.slice(i)).length);
    if (/[.!?,،؛:؟]$/.test(before.text)) cost -= 12;
    if (cost < bestCost) {
      bestCost = cost;
      best = i;
    }
  }
  if (!best) return [tokens];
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
  const stackGapPercent = clamp(settings.stackGapPercent ?? DEFAULT_STACK_GAP_PERCENT, 2, 18);
  const scalePercent = clamp(settings.scalePercent ?? DEFAULT_SCALE_PERCENT, 50, 140);
  const centerY = clamp(Number(settings.palette.verticalPositionPct) || 72, 10, 90);
  const topY = clamp(centerY - stackGapPercent / 2, 8, 90);
  const bottomY = clamp(centerY + stackGapPercent / 2, 10, 92);

  const frameWidth = settings.frameWidth || 1080;
  const frameHeight = settings.frameHeight || 1920;
  // 16:9 captions are read on a bigger picture: they stay smaller than on a Reel.
  const frameUnit = (Math.min(frameWidth, frameHeight) / 1080) * (frameWidth > frameHeight ? 0.72 : 1);
  const safeWidth = frameWidth * SAFE_WIDTH_RATIO;
  const fonts = settings.fonts || TYPICAL_FONTS;

  const basePreset: BasePresetItem | undefined =
    presets.base.find((b) => b.id === settings.baseStyleId) || presets.base[0];
  const baseStyle = basePreset && findNativeStyle(basePreset.id);
  const heroById = new Map(presets.hero.map((h) => [h.id, h]));
  const heroOf = (heroId: HeroStyleId | null): HeroPresetItem | undefined =>
    heroId ? heroById.get(heroId) || presets.hero[0] : undefined;
  const isNative = (preset: BasePresetItem | HeroPresetItem) =>
    preset.engine === "native" || isNativeStyleId(preset.id);

  // --- Text geometry, in sequence pixels at 100 % scale -----------------------------------
  const baseFontPx = (script: Script) =>
    Math.round(clamp(LETTER_PX[script] / fonts.base[script].metrics.letterHeight, 100, 210) * frameUnit);
  const fontPxOf = (script: Script, heroId: HeroStyleId | null) => {
    const hero = heroOf(heroId);
    return hero
      ? hero.fontSizePx || findNativeStyle(hero.id)?.defaultFontSize || HERO_FONT_PX
      : baseFontPx(script);
  };
  const widthPx = (text: string, script: Script, heroId: HeroStyleId | null) => {
    const hero = heroOf(heroId);
    const metrics = !hero
      ? fonts.base[script].metrics
      : isNative(hero) || hero.fontEditEnabled
        ? fonts.hero[script].metrics
        : TYPICAL_METRICS[script]; // the template keeps its own font
    return metrics.width(text) * fontPxOf(script, heroId);
  };
  // An outline eats into the space between two word clips.
  const wordGapPx = (script: Script) =>
    fonts.base[script].metrics.width(" ") * baseFontPx(script) +
    (baseStyle?.strokeVisible ? baseStyle.strokeWidth * 0.7 * frameUnit : 0);

  /** Largest scale (up to the user's setting) that keeps the text inside the safe width. */
  const fitScale = ({ tokens, heroId, lead }: Pick<Row, "tokens" | "heroId" | "lead">): number => {
    const { script } = tokens[0];
    const words = lead ? [lead, ...tokens] : tokens;
    const width = heroId
      ? widthPx(textOf(tokens), script, heroId)
      : words.reduce((sum, t) => sum + widthPx(t.text, t.script, null), 0) + wordGapPx(script) * (words.length - 1);
    return clamp(Math.min(scalePercent, (safeWidth / width) * 100), MIN_SCALE, 140);
  };

  // --- 1. Captions -> rows -------------------------------------------------------------
  const toRows = (cap: Line): Row[] => {
    const rows: Row[] = [];
    cap.tokens.forEach((tok, i) => {
      const row = last(rows);
      if (leadsFrench(tok, cap.tokens[i + 1])) {
        rows.push({ tokens: [], script: "lat", heroId: null, lead: tok });
      } else if (row && row.script === tok.script && row.heroId === tok.heroId) {
        row.tokens.push(tok);
      } else {
        rows.push({ tokens: [tok], script: tok.script, heroId: tok.heroId });
      }
    });
    const lonely = rows.length === 1;
    return rows.flatMap((row, run) => {
      const leadOf = (t: Token[]) => (t[0] === row.tokens[0] ? row.lead : undefined);
      const fits = (t: Token[]) => {
        // Two full-size lines are punchier than one small line. But a screen holds only two, so a
        // caption that already has them shrinks further before a part of it goes to another screen.
        const mayAddLine = lonely && !row.heroId && t === row.tokens;
        const smallest = row.heroId ? 0.6 : mayAddLine ? 0.88 : 0.75;
        return (
          fitScale({ ...row, tokens: t, lead: leadOf(t) }) >= scalePercent * smallest &&
          !(twoLines && mayAddLine && t.length >= 4)
        );
      };
      return splitTokens(row.tokens, fits).map((tokens) => ({ ...row, run, tokens, lead: leadOf(tokens) }));
    });
  };

  // --- 2. Rows -> beats of one or two rows ----------------------------------------------
  const toBeats = (cap: Line): Beat[] => {
    const rows = toRows(cap);
    const n = rows.length;
    if (n === 0) return [];
    const startOf = (i: number) =>
      i === 0
        ? cap.startMs
        : i < n
          ? Math.max(last(rows[i - 1].tokens).startMs, firstOf(rows[i]).startMs - WORD_LEAD_MS)
          : cap.endMs;
    // Clearing the screen right after "Le motif de" cuts the phrase in half.
    const danglingCost = (i: number) => {
      if (i + 1 >= n) return 0;
      return leadsNext(last(rows[i].tokens).text) ? 6 : rows[i].run === rows[i + 1].run ? 3 : 0;
    };

    const aloneCost = (i: number) => {
      const visible = startOf(i + 1) - startOf(i);
      let cost = visible < READABLE_MS ? 1.5 + (READABLE_MS - visible) / 90 : 0;
      if (n > 1 && visible < FLASH_MS) cost += 8;
      if (rows[i].heroId && layoutMode === "stacked") cost += 5;
      // "جميع | les détails": one word of a caption says little without the rest.
      if (n > 1 && (twoLines || (!rows[i].heroId && rows[i].tokens.length === 1))) cost += 2.5;
      return cost + danglingCost(i);
    };
    const pairCost = (i: number) => {
      const heroes = Number(Boolean(rows[i].heroId)) + Number(Boolean(rows[i + 1].heroId));
      const secondVisible = startOf(i + 2) - startOf(i + 1);
      const flash = secondVisible < 350 ? (350 - secondVisible) / 120 : 0;
      const cost = heroes === 1 ? (layoutMode === "stacked" ? 0 : 3) : twoLines ? 0.5 : 2.2;
      return cost + flash + danglingCost(i + 1);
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
      const lastTok = last(last(used).tokens);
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
      .flatMap((b) => b.rows.map((row, i) => ({ row, ms: b.endMs - (i ? firstOf(row).startMs : b.startMs) })))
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
    if (t > 0 && leadsFrench(line.tokens[t - 1], line.tokens[t])) t--;
    const tailStart = line.tokens[t].startMs;
    if (t === 0 || line.endMs - tailStart >= FLASH_MS || next.startMs - line.endMs > 40) continue;
    next.tokens.unshift(...line.tokens.splice(t));
    next.startMs = tailStart;
    line.endMs = tailStart;
    line.endsSentence = false;
  }

  const beats: Beat[] = lines.flatMap(toBeats);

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
        firstOf(b.rows[0]).startMs - a.spokenEndMs <= ATTACH_GAP_MS;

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

  // --- 4. Hero pre-roll ---------------------------------------------------------------------
  const leadInOf = (hero: HeroPresetItem): [number, number] => {
    if (isNative(hero)) return [WORD_LEAD_MS, 0];
    const [ready, hidden] = HERO_LEAD_IN[hero.id] || DEFAULT_LEAD_IN;
    const lead = clamp(hero.leadInMs ?? ready, 0, 3000);
    return [lead, clamp(hero.hiddenMs ?? Math.min(hidden, lead), 0, lead)];
  };
  const heroStartMs = (row: Row) => row.tokens[0].startMs - leadInOf(heroOf(row.heroId)!)[0];

  // When a Hero ramps in over the previous beat, that beat makes room for it, but never so early
  // that its own last word could not be read.
  beats.forEach((beat, i) => {
    const prev = beats[i - 1];
    if (!prev) return;
    for (const row of beat.rows) {
      const hero = heroOf(row.heroId);
      if (!hero) continue;
      const appearsMs = heroStartMs(row) + leadInOf(hero)[1];
      const lastWordMs = last(last(prev.rows).tokens).startMs;
      prev.endMs = Math.min(prev.endMs, Math.max(appearsMs, lastWordMs + LAST_WORD_MS));
    }
  });

  // --- 5. Words that pop in together ------------------------------------------------------
  const tracksOf = (byRow: Map<Row, Unit[]>) =>
    [...byRow].reduce((sum, [row, units]) => sum + units.length + (row.lead ? 1 : 0), 0);

  const toUnits = (beat: Beat): Map<Row, Unit[]> => {
    const byRow = new Map<Row, Unit[]>();
    const join = (units: Unit[], i: number) => {
      units[i].tokens.push(...units[i + 1].tokens);
      units.splice(i + 1, 1);
    };
    const gapAfter = (units: Unit[], i: number) => last(units[i + 1].tokens).startMs - units[i].startMs;

    beat.rows.forEach((row, r) => {
      if (row.heroId) return;
      const units: Unit[] = row.tokens.map((t) => ({ tokens: [t], startMs: t.startMs }));
      for (let i = 0; i + 1 < units.length; ) {
        const isPrefix = ARABIC_PREFIX.test(last(units[i].tokens).text) && gapAfter(units, i) < 400;
        if (isPrefix || gapAfter(units, i) < TOGETHER_MS) join(units, i);
        else i++;
      }
      const n = units.length;
      if (r === beat.rows.length - 1 && n > 1 && beat.endMs - units[n - 1].startMs < LAST_WORD_MS && gapAfter(units, n - 2) < 300) {
        join(units, n - 2);
      }
      byRow.set(row, units);
    });

    // Every unit needs a track: join the words spoken closest together until they fit.
    for (;;) {
      const all = [...byRow.values()];
      if (tracksOf(byRow) <= MAX_WORD_TRACKS) return byRow;
      const pairs = all.flatMap((units) => units.slice(1).map((_, i) => ({ units, i, gap: gapAfter(units, i) })));
      if (pairs.length === 0) return byRow;
      const closest = pairs.reduce((a, b) => (b.gap < a.gap ? b : a));
      join(closest.units, closest.i);
    }
  };

  // --- 6. Beats -> clips ------------------------------------------------------------------
  const styleFields = (row: Row) => {
    const hero = heroOf(row.heroId);
    const preset = hero || basePreset;
    if (!preset) return null;
    const native = isNative(preset);
    const spec = findNativeStyle(preset.id);
    const colorPropNames = native ? [] : preset.colorPropNames || [];
    let colorHex1 = normalizeHex(settings.palette.textColor);
    let colorHex2: string | undefined;
    if (hero) {
      const heroHex = normalizeHex(settings.palette.heroColor);
      const mode =
        settings.palette.heroColorMode === "gradient-deep"
          ? hero.colorMode || "gradient-deep"
          : settings.palette.heroColorMode;
      const pair = deriveGradientPair(heroHex, mode);
      colorHex1 = native && spec ? spec.defaultFillHex : colorPropNames.length > 1 ? pair.primary : heroHex;
      if (colorPropNames.length > 1) colorHex2 = pair.secondary;
    } else if (colorPropNames.length > 1) {
      colorHex2 = normalizeHex(settings.palette.highlightColor);
    }
    const font = (hero ? fonts.hero : fonts.base)[row.script];
    const fontSizePx = Math.round(fontPxOf(row.script, row.heroId));
    return {
      mogrtPath: preset.mogrtPath || preset.file,
      isHero: Boolean(hero),
      isNative: native,
      isRTL: row.script === "ar",
      styleId: preset.id,
      heroStyleId: hero ? hero.id : null,
      presetName: preset.name,
      colorHex1,
      ...(colorHex2 ? { colorHex2 } : {}),
      ...(spec?.shadowHex ? { shadowHex: spec.shadowHex } : {}),
      textPropNames: native ? ["TextLayer", "Source Text"] : preset.textPropNames || [],
      colorPropNames,
      animationId: native ? ("bounce" as const) : ("none" as const),
      fontPostScriptName: font.postScriptName,
      fontEditEnabled: native || Boolean(preset.fontEditEnabled),
      ...(native ? { fontSizePx, letterHeightPx: Math.round(fontSizePx * font.metrics.letterHeight) } : {}),
    };
  };

  const toSec = (ms: number) => Number((Math.max(0, offsetMs + ms) / 1000).toFixed(4));
  const pct = (v: number) => Number(v.toFixed(3));

  const planned = beats.map((beat) => ({ beat, unitsByRow: toUnits(beat) }));
  const wordTracks = Math.max(1, ...planned.map(({ unitsByRow }) => tracksOf(unitsByRow)));
  const heroTrackEndMs = [-Infinity, -Infinity];

  const clips: PlannedMogrtClip[] = [];
  for (const { beat, unitsByRow } of planned) {
    const pair = beat.rows.length === 2;
    // Lines shown together have the same size, unless one of them is a Hero.
    const baseScale = Math.min(...beat.rows.filter((r) => !r.heroId).map(fitScale));
    let track = 0;

    beat.rows.forEach((row, i) => {
      const style = styleFields(row);
      if (!style || !style.mogrtPath) return;
      const yPosPercent = pct(pair ? (i === 0 ? topY : bottomY) : centerY);

      if (row.heroId) {
        const wanted = heroStartMs(row);
        // The second Hero track is only for an effect whose ramp-in reaches into the previous one.
        const free = heroTrackEndMs[0] <= wanted || heroTrackEndMs[0] <= heroTrackEndMs[1] ? 0 : 1;
        const startMs = Math.max(wanted, heroTrackEndMs[free], -offsetMs);
        const endMs = Math.max(beat.endMs, startMs + 80);
        heroTrackEndMs[free] = endMs;
        clips.push({
          ...style,
          startSec: toSec(startMs),
          endSec: toSec(endMs),
          text: textOf(row.tokens),
          trackOffset: wordTracks + free,
          xPosPercent: 50,
          yPosPercent,
          scalePercent: pct(fitScale(row)),
        });
        return;
      }

      const units = unitsByRow.get(row) || [];
      const words = units.map((unit) => ({ ...unit, script: row.script, style }));
      if (row.lead) {
        // Arabic reads from the right, so the connector ends the line on that side.
        const leadStyle = styleFields({ tokens: [row.lead], script: "ar", heroId: null });
        if (leadStyle) words.push({ tokens: [row.lead], startMs: row.lead.startMs, script: "ar", style: leadStyle });
      }
      const scale = baseScale / 100;
      const gap = wordGapPx(row.script) * scale;
      const widths = words.map((w) => widthPx(textOf(w.tokens), w.script, null) * scale);
      const rowWidth = widths.reduce((sum, w) => sum + w, 0) + gap * (words.length - 1);
      const opensBeat = i === 0 ? firstOf(row).startMs : -Infinity;
      let edge = (frameWidth - rowWidth) / 2; // reading edge: left for Latin, right for Arabic
      words.forEach((unit, u) => {
        const center = edge + widths[u] / 2;
        edge += widths[u] + gap;
        const startMs = unit.startMs === opensBeat ? beat.startMs : Math.max(beat.startMs, unit.startMs - WORD_LEAD_MS);
        clips.push({
          ...unit.style,
          startSec: toSec(startMs),
          endSec: toSec(Math.max(beat.endMs, startMs + 80)),
          text: textOf(unit.tokens),
          trackOffset: track++,
          xPosPercent: pct(((row.script === "ar" ? frameWidth - center : center) / frameWidth) * 100),
          yPosPercent,
          scalePercent: pct(baseScale),
        });
      });
    });
  }

  clips.sort((a, b) => a.startSec - b.startSec || a.trackOffset - b.trackOffset);

  // One clip at a time per track: placing a clip overwrites whatever is under it.
  const onTrack = new Map<number, PlannedMogrtClip>();
  for (const clip of clips) {
    const before = onTrack.get(clip.trackOffset);
    if (before && before.endSec > clip.startSec) before.endSec = clip.startSec;
    onTrack.set(clip.trackOffset, clip);
  }

  return {
    version: "5.0",
    sequenceName: settings.sequenceName || "Sequence",
    effectiveStartMs: offsetMs,
    rangeStartSec: offsetMs / 1000,
    ...(settings.rangeEndSec ? { rangeEndSec: settings.rangeEndSec } : {}),
    layoutMode,
    stackGapPercent,
    frameWidth,
    frameHeight,
    replacePrevious: true,
    baseTrackClipsCount: clips.filter((c) => !c.isHero).length,
    heroTrackClipsCount: clips.filter((c) => c.isHero).length,
    maxTrackOffset: Math.max(0, ...clips.map((c) => c.trackOffset)),
    clips,
  };
}
