import type {
  CaptionSegment,
  CaptionWord,
  HeroIntensity,
  HeroStyleId,
  MaxLines,
  PacingMode,
  PacingProfile,
} from "../types/darijacap";

export const BASE_PACING_PROFILES: Record<"reels" | "longform", PacingProfile> = {
  reels: { minWords: 1, idealWords: 2, maxWords: 3, maxChars: 24 },
  longform: { minWords: 4, idealWords: 6, maxWords: 8, maxChars: 52 },
};

export function resolvePacingProfile(
  pacingMode: PacingMode = "reels",
  customMaxWords = 3
): PacingProfile {
  if (pacingMode === "longform") return BASE_PACING_PROFILES.longform;
  if (pacingMode === "custom") {
    const cw = Math.max(1, Math.min(10, Math.round(customMaxWords || 3)));
    return {
      minWords: Math.max(1, cw - 1),
      idealWords: cw,
      maxWords: cw,
      maxChars: Math.max(18, cw * 8),
    };
  }
  return BASE_PACING_PROFILES.reels;
}

const HERO_STOP_WORDS = new Set([
  "في", "من", "على", "إلى", "الى", "عن", "مع", "هاد", "هادي", "هادو", "لي", "اللي",
  "ديال", "باش", "واش", "إلا", "الا", "أو", "او", "و", "هو", "هي", "كان", "كانت",
  "ما", "لا", "شي", "كل", "غير", "حتى", "حتي", "ف", "ب", "ل", "فـ", "لـ",
  "fi", "men", "ela", "3la", "mea", "m3a", "had", "hadi", "hado", "lli", "li",
  "dyal", "bach", "wach", "ila", "aw", "howa", "hiya", "kan", "ma", "chi",
  "le", "la", "les", "de", "du", "des", "un", "une", "et", "ou", "en", "au",
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "is",
]);

const IMPACT_WORDS = new Set([
  "بزاف", "كبير", "كبيرة", "جديد", "جديدة", "مشكل", "مشكلة", "مهم", "مهمة", "أول", "أهم",
  "مزيان", "مزيانة", "زوين", "زوينة", "صعيب", "ساهل", "الحل", "الحلول", "تجربة", "نجاح",
  "فرصة", "مستقبل", "رقمية", "الابتسامة", "جمالية", "تعليمية", "المهارات", "ديجيتال",
  "bzaf", "kbir", "kbira", "jdid", "jdida", "mochkil", "mochkila", "tajriba",
  "pro", "top", "free", "vip", "new", "best", "fast", "consultation", "plateforme", "vidéo",
]);

function stripPunct(raw: string): string {
  return raw.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}

function scoreHeroWord(wordText: string, brandSet: Set<string>): number {
  const core = stripPunct(wordText);
  if (!core || core.length < 2) return 0;
  const lower = core.toLowerCase();
  if (HERO_STOP_WORDS.has(lower)) return 0;

  let score = 0;
  if (brandSet.has(lower)) score += 6;
  if (/\d/.test(core)) score += 4;
  if (IMPACT_WORDS.has(lower)) score += 4;
  if (/^[A-Z]{2,}$/.test(core)) score += 3;
  if (/^[A-Z][a-zA-Z0-9-]{2,}$/.test(core)) score += 2.5;
  if (/[!؟?]/.test(wordText)) score += 2;
  if (core.length >= 6) score += 1.5;
  else if (core.length >= 4) score += 0.8;
  return score;
}

export function formatCaptionTextLines(
  words: CaptionWord[],
  maxLines: MaxLines,
  maxCharsPerLine = 22
): string {
  const flat = words.map((w) => w.text).join(" ");
  if (maxLines !== 2 || words.length < 2) return flat;
  if (flat.length <= maxCharsPerLine && words.length <= 3) return flat;

  let bestSplit = Math.ceil(words.length / 2);
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const l1 = words.slice(0, i).map((w) => w.text).join(" ").length;
    const l2 = words.slice(i).map((w) => w.text).join(" ").length;
    const diff = Math.abs(l1 - l2);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i;
    }
  }
  const line1 = words.slice(0, bestSplit).map((w) => w.text).join(" ");
  const line2 = words.slice(bestSplit).map((w) => w.text).join(" ");
  return `${line1}\n${line2}`;
}

export function groupWordsForPreview(
  words: CaptionWord[],
  pacingModeOrMaxWords: PacingMode | number,
  maxLines: MaxLines,
  customMaxWords = 3
): CaptionSegment[] {
  if (words.length === 0) return [];
  const profile: PacingProfile =
    typeof pacingModeOrMaxWords === "string"
      ? resolvePacingProfile(pacingModeOrMaxWords, customMaxWords)
      : resolvePacingProfile("custom", pacingModeOrMaxWords);
  const baseChars =
    maxLines === 2
      ? Math.max(18, Math.ceil(profile.maxChars * 0.6))
      : profile.maxChars;
  const effectiveMaxChars = profile.maxChars;
  const captions: CaptionSegment[] = [];
  let cur: CaptionWord[] = [];
  let curLen = 0;

  const flush = () => {
    if (cur.length === 0) return;
    captions.push({
      id: captions.length + 1,
      startMs: cur[0].startMs,
      endMs: cur[cur.length - 1].endMs,
      text: formatCaptionTextLines(cur, maxLines, baseChars),
      words: cur.map((w) => ({ ...w })),
    });
    cur = [];
    curLen = 0;
  };

  for (const w of words) {
    if (cur.length > 0) {
      const prev = cur[cur.length - 1];
      const gap = w.startMs - prev.endMs;
      const nextLen = curLen + 1 + w.text.length;
      if (
        cur.length >= profile.maxWords ||
        (cur.length >= profile.minWords && gap >= 140) ||
        gap >= 450 ||
        nextLen > effectiveMaxChars
      ) {
        flush();
      }
    }
    curLen = cur.length === 0 ? w.text.length : curLen + 1 + w.text.length;
    cur.push(w);
  }
  flush();

  return captions;
}

export function splitCaptionAtWord(
  captions: CaptionSegment[],
  captionId: number,
  wordIdx: number,
  maxLines: MaxLines
): CaptionSegment[] {
  const targetIdx = captions.findIndex((c) => c.id === captionId);
  if (targetIdx === -1) return captions;
  const cap = captions[targetIdx];
  if (!cap.words || wordIdx <= 0 || wordIdx >= cap.words.length) {
    return captions;
  }

  const leftWords = cap.words.slice(0, wordIdx).map((w) => ({ ...w }));
  const rightWords = cap.words.slice(wordIdx).map((w) => ({ ...w }));
  const leftStart = Math.min(cap.startMs, leftWords[0].startMs);
  const rightStart = Math.max(leftStart + 40, rightWords[0].startMs);
  const leftEnd = Math.max(
    leftStart + 40,
    Math.min(rightStart, leftWords[leftWords.length - 1].endMs)
  );
  const rightEnd = Math.max(
    rightStart + 40,
    Math.max(cap.endMs, rightWords[rightWords.length - 1].endMs)
  );

  const leftCap: CaptionSegment = {
    id: 0,
    startMs: leftStart,
    endMs: leftEnd,
    text: formatCaptionTextLines(leftWords, maxLines, 22),
    words: leftWords,
  };
  const rightCap: CaptionSegment = {
    id: 0,
    startMs: rightStart,
    endMs: rightEnd,
    text: formatCaptionTextLines(rightWords, maxLines, 22),
    words: rightWords,
    endsSentence: cap.endsSentence,
  };

  const next = [...captions];
  next.splice(targetIdx, 1, leftCap, rightCap);
  return next.map((c, idx) => ({ ...c, id: idx + 1 }));
}

export function mergeCaptionWithPrevious(
  captions: CaptionSegment[],
  captionId: number,
  maxLines: MaxLines
): CaptionSegment[] {
  const targetIdx = captions.findIndex((c) => c.id === captionId);
  if (targetIdx <= 0) return captions;

  const prev = captions[targetIdx - 1];
  const curr = captions[targetIdx];
  const mergedWords = [
    ...prev.words.map((w) => ({ ...w })),
    ...curr.words.map((w) => ({ ...w })),
  ];
  const merged: CaptionSegment = {
    id: 0,
    startMs: prev.startMs,
    endMs: Math.max(prev.endMs, curr.endMs),
    text: formatCaptionTextLines(mergedWords, maxLines, 22),
    words: mergedWords,
    endsSentence: curr.endsSentence,
  };

  const next = [...captions];
  next.splice(targetIdx - 1, 2, merged);
  return next.map((c, idx) => ({ ...c, id: idx + 1 }));
}

const ATOMIC_UNITS_AFTER_NUMBER = new Set([
  "درهم", "دراهم", "دولار", "أورو", "اورو", "مليون", "ألف", "الف", "مية",
  "ساعة", "ساعات", "يوم", "أيام", "ايام", "شهر", "أشهر", "اشهر", "عام", "سنين", "سنة", "مرة", "مرات",
  "dh", "dhs", "mad", "eur", "euro", "euros", "usd", "k", "m", "%",
  "seance", "seances", "séance", "séances", "mois", "an", "ans", "jour", "jours",
  "semaine", "semaines", "heure", "heures", "minute", "minutes", "fois", "min", "sec",
]);

function normalizeHeroToken(raw: string): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9€$%]/g, "");
}

function findAiHeroSpanIndices(
  capWords: CaptionWord[],
  heroText: string | null | undefined
): number[] {
  if (!heroText || capWords.length === 0) return [];
  const target = heroText
    .trim()
    .split(/\s+/)
    .map(normalizeHeroToken)
    .filter(Boolean);
  if (target.length === 0 || target.length > capWords.length) return [];
  const normWords = capWords.map((w) => normalizeHeroToken(w.text));

  for (let start = 0; start <= normWords.length - target.length; start++) {
    let ok = true;
    for (let k = 0; k < target.length; k++) {
      if (normWords[start + k] !== target[k]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      const span = Array.from({ length: target.length }, (_, k) => start + k);
      const lastIdx = span[span.length - 1];
      const lastCore = stripPunct(capWords[lastIdx]?.text || "");
      if (
        /\d/.test(lastCore) &&
        lastIdx + 1 < capWords.length &&
        ATOMIC_UNITS_AFTER_NUMBER.has(
          stripPunct(capWords[lastIdx + 1]?.text || "").toLowerCase()
        )
      ) {
        span.push(lastIdx + 1);
      }
      return span;
    }
  }
  return [];
}

/**
 * Applies Hero Density across captions, preferring AI semantic `heroText` phrases when present
 * and keeping atomic number+unit / brand pairs unified under one Hero style.
 */
export function applyClientHeroDensity(
  captions: CaptionSegment[],
  {
    autoHeroFx,
    heroIntensity,
    activeHeroStyles,
    brandKeywords = [],
  }: {
    autoHeroFx: boolean;
    heroIntensity: HeroIntensity;
    activeHeroStyles: HeroStyleId[];
    brandKeywords?: string[];
  }
): CaptionSegment[] {
  if (!autoHeroFx || activeHeroStyles.length === 0 || captions.length === 0) {
    return captions.map((cap) => ({
      ...cap,
      words: cap.words.map((w) => ({ ...w, heroStyleId: null })),
    }));
  }

  let cursor = 0;
  let lastStyle: HeroStyleId | null = null;
  const pickNext = (): HeroStyleId => {
    if (activeHeroStyles.length === 1) {
      lastStyle = activeHeroStyles[0];
      return activeHeroStyles[0];
    }
    let candidate = activeHeroStyles[cursor % activeHeroStyles.length];
    if (candidate === lastStyle) {
      cursor = (cursor + 1) % activeHeroStyles.length;
      candidate = activeHeroStyles[cursor];
    }
    cursor = (cursor + 1) % activeHeroStyles.length;
    lastStyle = candidate;
    return candidate;
  };

  // 1) Prefer AI-supplied semantic heroText annotations when present
  const aiCands: Array<{ capIdx: number; rank: number; span: number[] }> = [];
  captions.forEach((cap, capIdx) => {
    const span = findAiHeroSpanIndices(cap.words, cap.heroText);
    if (span.length > 0) {
      const rank =
        typeof cap.heroRank === "number" && cap.heroRank > 0 ? cap.heroRank : 2;
      aiCands.push({ capIdx, rank, span });
    }
  });

  if (aiCands.length > 0) {
    const aiRatio =
      heroIntensity === "low" ? 0.25 : heroIntensity === "high" ? 0.85 : 0.58;
    const maxRank =
      heroIntensity === "low" ? 1 : heroIntensity === "med" ? 2 : 3;
    const targetCount = Math.max(1, Math.round(captions.length * aiRatio));
    const minGap = heroIntensity === "low" ? 1 : 0;

    const sortedAi = [...aiCands].sort(
      (a, b) => a.rank - b.rank || a.capIdx - b.capIdx
    );
    const chosenMap = new Map<number, Set<number>>();
    for (const pass of [0, 1]) {
      for (const c of sortedAi) {
        if (chosenMap.size >= targetCount) break;
        if (chosenMap.has(c.capIdx)) continue;
        if (pass === 0 && c.rank > maxRank) continue;
        if (pass === 0 && minGap > 0) {
          const tooClose = [...chosenMap.keys()].some(
            (idx) => Math.abs(idx - c.capIdx) <= minGap
          );
          if (tooClose) continue;
        }
        chosenMap.set(c.capIdx, new Set(c.span));
      }
    }

    return captions.map((cap, capIdx) => {
      const chosen = chosenMap.get(capIdx);
      if (!chosen || chosen.size === 0) {
        return {
          ...cap,
          words: cap.words.map((w) => ({ ...w, heroStyleId: null })),
        };
      }
      const style = pickNext();
      return {
        ...cap,
        words: cap.words.map((w, idx) => ({
          ...w,
          heroStyleId: chosen.has(idx) ? style : null,
        })),
      };
    });
  }

  // 2) Heuristic fallback (preserving atomic number + unit & multi-word brands)
  const brandTokenSet = new Set<string>();
  for (const b of brandKeywords) {
    for (const tok of b.split(/\s+/)) {
      const core = stripPunct(tok);
      if (core.length >= 2) brandTokenSet.add(core.toLowerCase());
    }
  }

  const targetRatio =
    heroIntensity === "low" ? 0.14 : heroIntensity === "high" ? 0.6 : 0.3;
  const targetCaptionCount = Math.max(
    1,
    Math.round(captions.length * targetRatio)
  );
  const minCaptionGap =
    heroIntensity === "low" ? 3 : heroIntensity === "high" ? 0 : 1;

  const candidates = captions.map((cap, capIdx) => {
    const scoredWords = cap.words
      .map((w, idx) => {
        const base = scoreHeroWord(w.text, brandTokenSet);
        const core = stripPunct(w.text);
        const bonus =
          !HERO_STOP_WORDS.has(core.toLowerCase()) && core.length >= 3
            ? 0.4
            : 0;
        return { idx, score: base + bonus };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    return {
      capIdx,
      bestScore: scoredWords.length > 0 ? scoredWords[0].score : 0,
      scoredWords,
    };
  });

  const byScoreDesc = [...candidates]
    .filter((c) => c.scoredWords.length > 0)
    .sort((a, b) => b.bestScore - a.bestScore || a.capIdx - b.capIdx);

  const selectedCaps = new Set<number>();
  for (const cand of byScoreDesc) {
    if (selectedCaps.size >= targetCaptionCount) break;
    const tooClose = [...selectedCaps].some(
      (idx) => Math.abs(idx - cand.capIdx) <= minCaptionGap
    );
    if (!tooClose) selectedCaps.add(cand.capIdx);
  }

  if (selectedCaps.size < targetCaptionCount && heroIntensity !== "low") {
    for (const cand of byScoreDesc) {
      if (selectedCaps.size >= targetCaptionCount) break;
      selectedCaps.add(cand.capIdx);
    }
  }

  return captions.map((cap, capIdx) => {
    if (!selectedCaps.has(capIdx) || cap.words.length === 0) {
      return {
        ...cap,
        words: cap.words.map((w) => ({ ...w, heroStyleId: null })),
      };
    }

    const cand = candidates[capIdx];
    const chosen = new Set<number>();
    const primary = cand.scoredWords[0];
    if (primary) {
      chosen.add(primary.idx);
      const primaryCore = stripPunct(cap.words[primary.idx].text);
      const primaryHasDigit = /\d/.test(primaryCore);
      const primaryIsBrand = brandTokenSet.has(primaryCore.toLowerCase());

      if (primaryHasDigit && primary.idx + 1 < cap.words.length) {
        const nextCore = stripPunct(cap.words[primary.idx + 1].text).toLowerCase();
        if (ATOMIC_UNITS_AFTER_NUMBER.has(nextCore)) {
          chosen.add(primary.idx + 1);
        }
      } else if (
        primaryIsBrand &&
        primary.idx + 1 < cap.words.length &&
        brandTokenSet.has(
          stripPunct(cap.words[primary.idx + 1].text).toLowerCase()
        )
      ) {
        chosen.add(primary.idx + 1);
      }
    }

    const spanStyle = pickNext();
    const nextWords = cap.words.map((w, idx) => ({
      ...w,
      heroStyleId: chosen.has(idx) ? spanStyle : null,
    }));

    return {
      ...cap,
      words: nextWords,
    };
  });
}
