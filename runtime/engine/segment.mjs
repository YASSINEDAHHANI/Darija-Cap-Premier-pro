/**
 * Sentence / clause segmentation and caption display timing.
 *
 * Input words carry the exact spoken times from align.mjs. Those times are never edited here:
 * captions are cut at natural boundaries, and only a caption's on-screen END may be extended
 * into following silence so it stays readable.
 */

const EDGE_PUNCT = /^[^\p{L}\p{N}%€$]+|[^\p{L}\p{N}%€$']+$/gu;
const ARABIC = /[\u0621-\u064A\u0671-\u06D3]/; // letters only, not the Arabic comma or digits
const LATIN = /[A-Za-zÀ-ÖØ-öø-ÿŒœ]/;

export const PACING_PROFILES = {
  reels: { minWords: 1, idealWords: 2.5, maxWords: 3, maxChars: 22 },
  longform: { minWords: 4, idealWords: 6, maxWords: 8, maxChars: 48 },
};

export function resolvePacingProfile(pacingMode = 'reels', customMaxWords = 3) {
  if (pacingMode === 'longform') return PACING_PROFILES.longform;
  if (pacingMode === 'custom') {
    const n = Math.max(1, Math.min(10, Math.round(Number(customMaxWords) || 3)));
    return { minWords: Math.max(1, n - 1), idealWords: n, maxWords: n, maxChars: Math.max(18, n * 8) };
  }
  return PACING_PROFILES.reels;
}

export const coreOf = (text) => String(text || '').trim().replace(EDGE_PUNCT, '');

export function scriptOf(text) {
  if (ARABIC.test(text)) return 'ar';
  if (LATIN.test(text)) return 'lat';
  return 'num';
}

const set = (s) => new Set(s.trim().split(/\s+/));

// A caption must never END on one of these: they belong to what follows.
const LEADS_NEXT = set(`
  من في ف فـ على ع إلى الى ل لـ ب بـ د ديال دـ ديالت مع عند بين عن قبل بعد بلا حتى تا غير باش كي بحال
  و أو او ولا إلا الا إلى إذا اذا يلا ولكن لكن حيت لأن لان اللي لي أن ان ما هاد هادي هادو هاذ داك ديك
  كل شي واحد غادي غادية غاديين راه را كان كانت كنت يعني يا هو هي واش علاش كيفاش شحال فين شكون
  أكثر اكثر أقل اقل بأكثر باكثر بأقل باقل
  وباش وما وهاد وكل ومن وفي ومع بهاد فهاد لهاد
  le la les l' un une des de du d' au aux en à a pour par avec sans sur sous dans chez et ou mais donc que qui
  ce cet cette ces mon ma mes ton ta tes son sa ses notre votre nos vos leur leurs je tu il elle on nous vous ils
  plusieurs chaque quelques tous toutes tout toute beaucoup même some many few all each every no any
  elles ne n' se s' c'est est sont très plus moins si comme entre vers dès
  the an of to in on at for with without from and or but so if that this these those my your his her our their
  is are was were be i you he she we they it not very more as by
`);

// The strictest of them: nobody ends a phrase on these, so a pause after one is only a hesitation
// ("Le motif de ... consultation") and never a reason to cut.
const MID_PHRASE = set(`
  من في ف فـ على ع إلى الى ل لـ ب بـ د ديال دـ ديالت مع عند بين عن بلا حتى باش كي بحال و أو او إذا اذا
  ولكن لكن حيت لأن لان اللي لي أن ان ما هاد هاذ داك ديك كل غادي غادية غاديين يا
  وباش وما وهاد وكل ومن وفي ومع بهاد فهاد لهاد
  le la les l' un une des de du d' au aux en à a pour par avec sans sur sous dans chez et ou mais que qui
  ce cet cette ces mon ma mes ton ta tes son sa ses notre votre nos vos leur leurs je tu il on
  chaque quelques plusieurs ne n' se s' c'est est sont très si comme entre vers dès
  the an of to for with without from and or but if my your his our their is are was were be i we they as by
`);

// Nothing at all ends on these, whatever the punctuation says: "de..." or "et," is a hesitation.
const NEVER_LAST = set(`
  من في ف فـ على ع إلى الى ل لـ ب بـ د دـ ديال و أو او باش هاد هاذ اللي
  le la les l' de du des d' au aux à et que qu' ce cet cette ces mon ma mes votre nos vos dans chez par
  the an and my your
`);

// These belong to the word BEFORE them: "المركز ديالنا", "n'est pas".
const TRAILS_PREV = set('ديالي ديالك ديالو ديالها ديالنا ديالكم ديالهم بزاف pas');

// A new thought usually STARTS with one of these.
const CLAUSE_START = set(`
  ولكن لكن حيت لأن لان باش إلا الا إذا اذا يلا واش علاش كيفاش شنو شحال فين شكون فوقاش يعني دابا ودابا مثلا مثلاً
  أما اما وإلا والا ومن وحتى وهاد هادشي داكشي زيد وزيد أول اول ثاني تاني آخر اخر خاصك خصك تقدر تقدري يمكن
  mais donc parce car alors puis ensuite sinon quand si comme ainsi enfin bref voilà pourquoi comment combien
  but because so then when if while however and also otherwise finally why how
`);

// Conjunctions that always open a new caption, whatever the pacing.
const STRONG_CLAUSE_START = set('ولكن لكن حيت لأن لان وإلا أما mais donc parce sinon alors but because so however otherwise');

const ASKING_VERB = set(`
  تعرف تعرفي تعرفو نعرف نعرفو يعرف عرف عرفتي عارف عارفة عارفين تقول تقولي نقول نقولك قول نشوف تشوف شوف شوفي نسول تسول فهم فهمتي
  كتعرف كتعرفي كيعرف كنعرف كيبين كتبين يبين يبان كيشوف كتشوف كنشوفو سولني سوليني قولي
`);
const QUESTION_WORD = set('كيفاش علاش شكون شحال فين فوقاش شنو واش');

const UNIT = set(`
  درهم دراهم ريال دولار أورو اورو يورو مليون مليار ألف الف آلاف الاف مية ميات فالمية بالمية
  ساعة ساعات يوم أيام ايام شهر أشهر اشهر شهور عام أعوام سنة سنين مرة مرات دقيقة دقايق دقائق ثانية ثواني سيمانة سيمانات
  حصة حصص جلسة جلسات كيلو غرام متر
  dh dhs mad eur euro euros usd dollar dollars dirham dirhams € $ % k m million millions mille cent pourcent
  séance séances seance seances session sessions mois an ans année années jour jours semaine semaines heure heures h
  minute minutes min seconde secondes sec fois kg g ml cl cm mm px pack packs
  day days week weeks month months year years hour hours second seconds time times percent
`);

const NUMBER_WORD = set(`
  واحد جوج زوج تلاتة ثلاثة تلت ربعة أربعة ربع خمسة خمس ستة ست سبعة سبع تمنية ثمانية تسعود تسعة عشرة عشر عشرين
  تلاتين ربعين خمسين ستين سبعين تمانين تسعين مية ميتين تلتمية ربعمية خمسمية ستمية سبعمية تمنمية تسعمية
  وخمسمية وميتين ومية ألف الف ألفين الفين آلاف الاف مليون
  deux trois quatre cinq six sept huit neuf dix onze douze quinze vingt trente quarante cinquante soixante cent cents mille
  two three four five seven eight nine ten twenty thirty fifty hundred thousand
`);

const isNumeric = (core) => /^[\d٠-٩][\d٠-٩.,/]*[%€$]?$/.test(core);
const has = (dict, core) => dict.has(core) || dict.has(core.toLowerCase());
// "نـ confirmer", "ولـ Casablanca": the tatweel says that the word goes on.
const isPrefix = (core) => /^[\u0621-\u064A]+ـ$/.test(core);

export function isFunctionWord(text) {
  const core = coreOf(text);
  return has(LEADS_NEXT, core) || isPrefix(core);
}

/** "Le motif de... consultation" is one phrase: the dots after "de" must not cut it. */
export const dropHesitationMark = (text) =>
  has(NEVER_LAST, coreOf(text)) ? text.replace(/[.,…،؛;:]+$/u, '') : text;

const PAUSE_MS = 700; // a pause this long ends a caption
const HESITATION_MS = 2000; // ... unless the phrase is clearly unfinished
const LONE_WORD_COST = 380;

/** The word cannot end a phrase: a connector or an elided "l'", with nothing closing the clause. */
function isUnfinished(text) {
  const core = coreOf(text);
  return !endsSentence(text) && !endsClause(text) && (has(MID_PHRASE, core) || isPrefix(core) || /['’]$/.test(core));
}

const isProperNoun = (core) => /^[A-ZÀ-ÖØ-Þ][\p{L}'’-]+$/u.test(core);
const endsSentence = (text) => /[.!?؟…]["»”)]*$/.test(String(text).trim());
const endsClause = (text) => /[,،;؛:]$/.test(String(text).trim());

/** True when words[i] and words[i + 1] must stay in the same caption. */
export function isGlued(words, i, brandPhrases = []) {
  const a = words[i];
  const b = words[i + 1];
  if (!a || !b || endsSentence(a.text)) return false;
  const gap = b.startMs - a.endMs;
  if (isUnfinished(a.text)) return gap < HESITATION_MS;
  if (gap >= PAUSE_MS) return false;
  const left = coreOf(a.text);
  const right = coreOf(b.text);
  const leftIsNumber = isNumeric(left) || has(NUMBER_WORD, left);

  if (leftIsNumber && (has(UNIT, right) || has(NUMBER_WORD, right) || isNumeric(right))) return true;
  if (leftIsNumber && right === 'و') return true;
  for (const phrase of brandPhrases) {
    for (let k = 0; k < phrase.length - 1; k++) {
      if (phrase[k] !== left.toLowerCase() || phrase[k + 1] !== right.toLowerCase()) continue;
      return true;
    }
  }
  if (endsClause(a.text)) return false;
  if (isFunctionWord(a.text)) return true;
  if (isNumeric(left) && scriptOf(b.text) !== 'num' && !has(CLAUSE_START, right)) return true;
  if (isProperNoun(left) && isProperNoun(right) && gap < 250) return true;
  if (has(ASKING_VERB, left) && has(QUESTION_WORD, right)) return true;
  return false;
}

function toBrandPhrases(brandKeywords) {
  return (brandKeywords || [])
    .map((b) => String(b).toLowerCase().split(/\s+/).map(coreOf).filter(Boolean))
    .filter((p) => p.length > 1);
}

/**
 * Number of on-screen rows: pure-script runs, where digits join the word that follows (else the one
 * before) and a one-letter connector stands on the row of its French word ("و l'équipe").
 */
export function scriptRuns(words) {
  const scripts = words.map((w) => scriptOf(w.text));
  let runs = 0;
  let current = null;
  scripts.forEach((s, i) => {
    let script = s;
    if (s === 'ar' && scripts[i + 1] === 'lat' && (isPrefix(coreOf(words[i].text)) || coreOf(words[i].text).length === 1)) {
      runs++;
      current = 'lat';
      return;
    }
    if (s === 'num') script = scripts.slice(i + 1).find((x) => x !== 'num') ?? current ?? 'lat';
    if (script !== current) runs++;
    current = script;
  });
  return runs;
}

const wordWeight = (text) => (isFunctionWord(text) ? 0.5 : 1);

/**
 * Minimum-cost segmentation. Hard rules: glued pairs stay together and a caption never spans
 * a sentence end or a long pause. Everything else is a trade-off between them.
 */
export function segmentWords(words, { profile = PACING_PROFILES.reels, brandKeywords = [] } = {}) {
  const n = words.length;
  if (n === 0) return [];
  const brands = toBrandPhrases(brandKeywords);
  const glued = words.map((_, i) => i < n - 1 && isGlued(words, i, brands));
  const gapAfter = words.map((w, i) => (i < n - 1 ? words[i + 1].startMs - w.endMs : Infinity));
  // Captions never run across these.
  const wall = words.map((w, i) => endsSentence(w.text) || (gapAfter[i] >= PAUSE_MS && !glued[i]));

  // Attraction (< 0) or repulsion (> 0) of a cut right after word i.
  const cutCost = words.map((w, i) => {
    if (i === n - 1) return 0;
    const next = words[i + 1];
    let cost = 45;
    if (glued[i]) cost += isUnfinished(w.text) ? 1e5 : 1600;
    if (endsSentence(w.text)) cost -= 400;
    else if (endsClause(w.text)) cost -= 190;
    if (gapAfter[i] >= 120) cost -= Math.min(320, 60 + (gapAfter[i] - 120) * 0.65);
    if (has(STRONG_CLAUSE_START, coreOf(next.text))) cost -= 340;
    else if (has(CLAUSE_START, coreOf(next.text))) cost -= 150;
    const a = scriptOf(w.text);
    const b = scriptOf(next.text);
    if (a !== 'num' && b !== 'num' && a !== b) cost -= 35;
    // "pour le corps complet": break before a connector rather than between two content words.
    if (a === 'lat' && b === 'lat' && gapAfter[i] < 120) {
      cost += isFunctionWord(next.text) ? 40 : /^d['’]/i.test(coreOf(next.text)) ? 100 : 220;
    }
    if (!endsClause(w.text) && gapAfter[i] < 300) {
      if (has(TRAILS_PREV, coreOf(next.text))) cost += 220;
      // "مرحلة التركيب", "زرع الأسنان": a noun, then what it is about.
      if (a === 'ar' && b === 'ar' && /^ال/.test(coreOf(next.text)) && !/^ال/.test(coreOf(w.text))) cost += 80;
    }
    // "فعملية ..." (in the operation of) always announces something.
    if (/^[فبل](?!ال).{2,}ة$/.test(coreOf(w.text)) && !endsClause(w.text)) cost += 90;
    return cost;
  });

  const startsAlone = (i) => i === 0 || wall[i - 1];
  const endsAlone = (j) => j === n - 1 || wall[j];
  const best = new Float64Array(n + 1).fill(Infinity);
  const from = new Int32Array(n + 1);
  best[0] = 0;
  const hardMaxWords = profile.maxWords * 2 + 3;

  for (let j = 0; j < n; j++) {
    let chars = 0;
    let weight = 0;
    let inner = 0;
    for (let i = j; i >= 0 && j - i < hardMaxWords; i--) {
      if (i < j) {
        if (wall[i]) break;
        if (!glued[i]) {
          if (gapAfter[i] >= 200) inner += (gapAfter[i] - 200) * 0.8 + 40;
          if (endsClause(words[i].text)) inner += 110;
          if (has(STRONG_CLAUSE_START, coreOf(words[i + 1].text))) inner += 340;
          else if (has(CLAUSE_START, coreOf(words[i + 1].text))) inner += 120;
        }
      }
      chars += coreOf(words[i].text).length + (i < j ? 1 : 0);
      weight += wordWeight(words[i].text);

      const visibleEnd = gapAfter[j] < 450 ? words[Math.min(j + 1, n - 1)].startMs : words[j].endMs + 350;
      const visible = Math.max(visibleEnd, words[j].endMs) - words[i].startMs;

      let cost = inner;
      cost += (weight - profile.idealWords) ** 2 * (weight > profile.idealWords ? 26 : 16);
      if (weight > profile.maxWords) cost += (weight - profile.maxWords) * 130;
      if (weight < profile.minWords) cost += (profile.minWords - weight) * 40;
      if (visible < 750) cost += (750 - visible) * 0.55;
      if (visible > 3200) cost += (visible - 3200) * 0.12;
      if (j === i && isFunctionWord(words[i].text)) cost += 220;
      // One word alone reads as a fragment, the more so the closer it was said to its neighbours.
      if (j === i && profile.maxWords > 1 && !(startsAlone(i) && endsAlone(j))) {
        cost += Math.max(LONE_WORD_COST - Math.min(gapAfter[i - 1] ?? Infinity, gapAfter[j]) * 0.5, 140);
      }
      const runs = scriptRuns(words.slice(i, j + 1));
      if (runs > 2) cost += (runs - 2) * 240;
      // French words are long: one French phrase may take a second line, but not a third.
      const twoLines = runs === 1 && scriptOf(words[j].text) === 'lat';
      if (chars > profile.maxChars) cost += (chars - profile.maxChars) * (twoLines ? 12 : 26);
      if (chars > profile.maxChars * 1.5) cost += (chars - profile.maxChars * 1.5) * 40;

      // The tail after a script change is its own on-screen clip: "... من pack | de 6 séances"
      // would flash "pack". Push it to the next caption, which is where it belongs anyway.
      if (runs > 1 && j < n - 1 && gapAfter[j] < 450) {
        const tailScript = scriptOf(words[j].text);
        let t = j;
        while (t > i && scriptOf(words[t - 1].text) === tailScript) t--;
        if (tailScript !== 'num' && words[j + 1].startMs - words[t].startMs < 300) {
          const next = scriptOf(words[j + 1].text);
          cost += (next === tailScript || next === 'num') && !endsSentence(words[j].text) ? 1700 : 300;
        }
      }

      const total = best[i] + cost + cutCost[j];
      if (total < best[j + 1]) {
        best[j + 1] = total;
        from[j + 1] = i;
      }
    }
  }

  const cuts = [];
  for (let c = n; c > 0; c = from[c]) cuts.push([from[c], c]);
  return cuts.reverse().map(([a, b]) => words.slice(a, b));
}

export function balanceLines(words, maxLines, maxCharsPerLine) {
  const flat = words.map((w) => w.text).join(' ');
  if (maxLines !== 2 || words.length < 2 || flat.length <= maxCharsPerLine) return flat;
  let split = 1;
  let bestCost = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).map((w) => w.text).join(' ').length;
    const cost = Math.abs(a - (flat.length - a)) + (isGlued(words, i - 1) ? 40 : 0);
    if (cost < bestCost) {
      bestCost = cost;
      split = i;
    }
  }
  const join = (list) => list.map((w) => w.text).join(' ');
  return `${join(words.slice(0, split))}\n${join(words.slice(split))}`;
}

const MIN_CAPTION_MS = 300;

/** Nobody can read a caption shorter than this: give its words to the nearest neighbour. */
function joinFlashes(groups) {
  const out = groups.map((g) => [...g]);
  for (let i = 0; i < out.length; ) {
    const next = out[i + 1];
    if (!next || next[0].startMs - out[i][0].startMs >= MIN_CAPTION_MS) {
      i++;
      continue;
    }
    const gapBefore = i > 0 ? out[i][0].startMs - out[i - 1].at(-1).endMs : Infinity;
    const gapAfter = next[0].startMs - out[i].at(-1).endMs;
    if (gapBefore <= gapAfter) {
      out[i - 1].push(...out[i]);
      out.splice(i, 1);
    } else {
      out.splice(i, 2, [...out[i], ...next]);
    }
  }
  return out;
}

/**
 * Turn word groups into captions with on-screen times:
 *  - a caption appears with its first spoken word (at most `leadMs` early, never over the previous word),
 *  - it stays until the next caption when speech is continuous,
 *  - otherwise it lingers briefly into the silence, long enough to be read.
 */
export function buildCaptions(
  groups,
  { maxLines = 1, maxCharsPerLine = 22, continuous = true, bridgeMs = 450, minVisibleMs = 750, leadMs = 30, tailMs = 180, durationMs = Infinity } = {}
) {
  const caps = joinFlashes(groups).map((words) => ({
    startMs: words[0].startMs,
    endMs: words[words.length - 1].endMs,
    endsSentence: endsSentence(words[words.length - 1].text),
    words: words.map((w) => ({ ...w })),
  }));

  for (let i = 0; i < caps.length; i++) {
    const prevSpoken = i > 0 ? caps[i - 1].words.at(-1).endMs : 0;
    caps[i].startMs = Math.max(prevSpoken, caps[i].startMs - leadMs, 0);
  }
  return caps.map((cap, i) => {
    const limit = i + 1 < caps.length ? caps[i + 1].startMs : durationMs;
    const gap = limit - cap.endMs;
    let endMs = cap.endMs;
    if (continuous && i + 1 < caps.length && gap <= bridgeMs) endMs = limit;
    else endMs = Math.min(limit, Math.max(cap.endMs + tailMs, cap.startMs + minVisibleMs));
    const last = cap.words[cap.words.length - 1];
    last.text = last.text.replace(/[.,،؛;:]+$/u, '') || last.text;
    return {
      id: i + 1,
      startMs: Math.round(cap.startMs),
      endMs: Math.round(Math.max(endMs, cap.endMs)),
      text: balanceLines(cap.words, maxLines, maxCharsPerLine),
      endsSentence: cap.endsSentence,
      words: cap.words,
    };
  });
}
