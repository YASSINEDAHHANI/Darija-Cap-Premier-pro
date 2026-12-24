/**
 * 100% offline Moroccan Darija orthography cleanup, French/English loanword dictionary,
 * and Latin / Arabizi transliteration helpers.
 */
import fs from 'node:fs';

export const STARTER_LOANWORD_DICTIONARY = {
  // Patient / medical / French phrases
  لباسيون: 'le patient',
  لپاسيون: 'le patient',
  الباسيون: 'le patient',
  باسيون: 'patient',
  پاسيون: 'patient',
  موتيف: 'motif',
  لموتيف: 'le motif',
  الموتيف: 'le motif',
  كونسيلتاسيون: 'consultation',

  // Education
  ادوكاسيون: 'Education',
  إدوكاسيون: 'Education',
  الادوكاسيون: 'Education',
  الإدوكاسيون: 'Education',

  // Tech / creator / marketing loanwords
  بروجيكت: 'project',
  بروجي: 'projet',
  لبروجي: 'le projet',
  البروجي: 'le projet',
  فيديو: 'vidéo',
  الفيديو: 'la vidéo',
  ماركتينغ: 'marketing',
  ماركيتينغ: 'marketing',
  لماركتينغ: 'marketing',
  كليون: 'client',
  لكليون: 'le client',
  الكليون: 'le client',
  انستغرام: 'Instagram',
  إنستغرام: 'Instagram',
  انستقرام: 'Instagram',
  تيكتوك: 'TikTok',
  يوتيوب: 'YouTube',
  فيسبوك: 'Facebook',
  واتساب: 'WhatsApp',
  بلاتفورم: 'plateforme',
  بلاطفورم: 'plateforme',
  ديجيتال: 'digital',
  أونلاين: 'online',
  اونلاين: 'online',
  بيزنيس: 'business',
  كونتوني: 'contenu',
  سيت: 'site',
  ويب: 'web',
  ابليكاسيون: 'application',
  مونتاج: 'montage',
  كابشن: 'caption',
  سكريبت: 'script',
  ستوري: 'story',
  لايف: 'live',
  بارطاج: 'partage',
  كومونتير: 'commentaire',
  إيمايل: 'email',
  كاميرا: 'caméra',
};

/**
 * The Darija model already writes French in Latin letters, except now and then for these words.
 * Only words that are never written in Arabic letters by choice: "فيديو" or "طاكسي" stay as they are.
 */
export const FRENCH_IN_ARABIC_LETTERS = {
  دونك: 'donc',
  ديجا: 'déjà',
  سورتو: 'surtout',
  جوستومون: 'justement',
  نورمالمون: 'normalement',
  فريمون: 'vraiment',
  كليان: 'client',
  كليون: 'client',
  الكليان: 'le client',
  الكليون: 'le client',
  لكليان: 'le client',
  لكليون: 'le client',
  باسيون: 'patient',
  لباسيون: 'le patient',
  الباسيون: 'le patient',
  موتيف: 'motif',
  لموتيف: 'le motif',
  الموتيف: 'le motif',
  كونسيلتاسيون: 'consultation',
  لاكونسيلتاسيون: 'la consultation',
  بروفيزوار: 'provisoire',
  كونيكسيون: 'connexion',
  الكونيكسيون: 'la connexion',
  ابليكاسيون: 'application',
  لابليكاسيون: "l'application",
};

const STANDALONE_SPELLING_FIXES = new Map([
  ['علي', 'على'],
  ['حتي', 'حتى'],
  ['الي', 'إلى'],
  ['الا', 'إلا'],
  ['مجموعه', 'مجموعة'],
  ['تجربه', 'تجربة'],
  ['حاجه', 'حاجة'],
  ['جديده', 'جديدة'],
  ['المراجعه', 'المراجعة'],
  ['مراجعه', 'مراجعة'],
  ['المرجعه', 'المراجعة'],
  ['المنظومه', 'المنظومة'],
  ['منظومه', 'منظومة'],
  ['المنظمه', 'المنظومة'],
  ['المنصه', 'المنصة'],
  ['منصه', 'منصة'],
  ['الابتسامه', 'الابتسامة'],
  ['ابتسامه', 'ابتسامة'],
  ['المتوفره', 'المتوفرة'],
  ['متوفره', 'متوفرة'],
  ['اماميه', 'أمامية'],
  ['الاماميه', 'الأمامية'],
  ['اسئله', 'أسئلة'],
  ['جماليه', 'جمالية'],
  ['بسيطه', 'بسيطة'],
  ['كبيره', 'كبيرة'],
  ['صغيره', 'صغيرة'],
  ['مزيانه', 'مزيانة'],
  ['قديمه', 'قديمة'],
  ['زوينه', 'زوينة'],
  ['مهمه', 'مهمة'],
  ['خاصه', 'خاصة'],
  ['عامه', 'عامة'],
  ['طويله', 'طويلة'],
  ['قصيره', 'قصيرة'],
  ['سهله', 'سهلة'],
  ['صعيبه', 'صعيبة'],
  ['كامله', 'كاملة'],
  ['وحده', 'وحدة'],
  ['واحده', 'واحدة'],
  ['مره', 'مرة'],
  ['فكره', 'فكرة'],
  ['كلمه', 'كلمة'],
  ['جمله', 'جملة'],
  ['طريقه', 'طريقة'],
  ['صوره', 'صورة'],
  ['قضيه', 'قضية'],
  ['بدايه', 'بداية'],
  ['نهايه', 'نهاية'],
  ['مشكله', 'مشكلة'],
  ['حقيقه', 'حقيقة'],
  ['دقيقه', 'دقيقة'],
  ['ثانيه', 'ثانية'],
  ['ساعه', 'ساعة'],
  ['ليله', 'ليلة'],
  ['سنه', 'سنة'],
]);

const IYA_EXCEPTIONS = new Set([
  'عليه',
  'فيه',
  'اليه',
  'إليه',
  'لديه',
  'يديه',
  'رجليه',
  'عينيه',
  'والديه',
  'اخويه',
  'خويه',
  'بيه',
  'ليه',
  'كيه',
  'منيه',
  'بنيه',
  'وجيه',
  'فقيه',
  'نزيه',
  'شبيه',
  'نبيه',
  'سفيه',
  'توجيه',
  'ترفيه',
  'تنويه',
  'تشبيه',
  'تبيه',
  'تيه',
]);

export function splitPunctuation(rawWord) {
  const match = rawWord.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u);
  if (!match) return { prefix: '', core: rawWord, suffix: '' };
  return { prefix: match[1], core: match[2], suffix: match[3] };
}

/**
 * Clean common Whisper Arabic/Darija orthography issues without corrupting masculine pronouns.
 */
export function fixDarijaWordSpelling(rawWord) {
  const { prefix, core, suffix } = splitPunctuation(rawWord);
  if (!core) return rawWord;

  if (STANDALONE_SPELLING_FIXES.has(core)) {
    return `${prefix}${STANDALONE_SPELLING_FIXES.get(core)}${suffix}`;
  }

  if (core.length >= 4 && core.endsWith('يه') && !IYA_EXCEPTIONS.has(core)) {
    return `${prefix}${core.slice(0, -1)}ة${suffix}`;
  }

  return rawWord;
}

/** Replace one word by several, which share its time in proportion to their length. */
function splitWord(word, texts) {
  const letters = texts.join('').length;
  const span = Math.max(texts.length * 30, word.endMs - word.startMs);
  let done = 0;
  return texts.map((text) => {
    const startMs = Math.round(word.startMs + (span * done) / letters);
    done += text.length;
    return { ...word, text, startMs, endMs: Math.round(word.startMs + (span * done) / letters) };
  });
}

/**
 * Apply a French/English loanword dictionary (Arabic spelling -> Latin spelling) to word tokens.
 * Splits multi-word dictionary replacements proportionally within the word's [startMs, endMs].
 */
export function applyLoanwordDictionary(words, dictionary = {}, brandKeywords = []) {
  const dict = new Map();
  for (const [k, v] of Object.entries(dictionary)) {
    if (k && typeof v === 'string') dict.set(k.trim(), v.trim());
  }

  const out = [];
  for (const w of words) {
    const { prefix, core, suffix } = splitPunctuation(w.text);
    const replacement = dict.get(core);
    if (!replacement) {
      out.push(w);
      continue;
    }

    const parts = replacement.split(/\s+/).filter(Boolean);
    if (parts.length <= 1) {
      out.push({ ...w, text: `${prefix}${replacement}${suffix}` });
      continue;
    }

    out.push(...splitWord(w, [`${prefix}${parts[0]}`, ...parts.slice(1, -1), `${parts.at(-1)}${suffix}`]));
  }

  return applyBrandKeywords(out, brandKeywords);
}

export function normalizePhonetic(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '')
    .replace(/tion/g, 'sion')
    .replace(/sion/g, 'sio')
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'k')
    .replace(/[ckq]/g, 'k')
    .replace(/[sz]/g, 's')
    .replace(/[td]/g, 't')
    .replace(/ou/g, 'o')
    .replace(/oo/g, 'o')
    .replace(/ee/g, 'i')
    .replace(/[aei]/g, 'a')
    .replace(/(.)\1+/g, '$1');
}

export function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

export function toLatinCandidate(tokenText) {
  const { core } = splitPunctuation(tokenText);
  if (!core) return '';
  if (!ARABIC_CHAR_REGEX.test(core)) return core.toLowerCase();
  const lex = DARIJA_LEXICON.get(core);
  if (lex) return lex[0];
  return fallbackTransliterateArabic(core, 'latin');
}

function isBrandMatch(candidateRaw, targetRaw) {
  const fold = (raw) =>
    String(raw || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[^a-z0-9]/g, '');
  const candClean = fold(candidateRaw);
  const targClean = fold(targetRaw);
  if (!candClean || !targClean || targClean.length < 3) return false;
  if (candClean === targClean) return true;

  const candPhon = normalizePhonetic(candClean);
  const targPhon = normalizePhonetic(targClean);
  if (!candPhon || !targPhon) return false;
  if (candPhon === targPhon) return true;

  // Allow small edit distance only for longer brand names
  const maxDist = targPhon.length >= 7 ? 2 : targPhon.length >= 4 ? 1 : 0;
  if (maxDist > 0 && Math.abs(candPhon.length - targPhon.length) <= maxDist) {
    return levenshtein(candPhon, targPhon) <= maxDist;
  }
  return false;
}

/**
 * Restore exact client/brand keyword spellings on single words or multi-word spans offline.
 */
export function applyBrandKeywords(words, brandKeywords = []) {
  const cleanBrands = Array.isArray(brandKeywords)
    ? brandKeywords.map((b) => String(b || '').trim()).filter((b) => b.length >= 2)
    : [];
  if (cleanBrands.length === 0 || !Array.isArray(words) || words.length === 0) {
    return words;
  }

  const parsedBrands = cleanBrands
    .map((phrase) => ({
      phrase,
      tokens: phrase.split(/\s+/).filter(Boolean),
    }))
    .sort((a, b) => b.tokens.length - a.tokens.length);

  const out = [];
  let i = 0;

  while (i < words.length) {
    let matched = false;

    for (const brand of parsedBrands) {
      const spanLen = brand.tokens.length;

      if (spanLen === 1) {
        const w = words[i];
        const { prefix, core, suffix } = splitPunctuation(w.text);
        if (!core) continue;
        const cand = toLatinCandidate(core);
        if (isBrandMatch(cand, brand.tokens[0]) || isBrandMatch(core, brand.tokens[0])) {
          out.push({ ...w, text: `${prefix}${brand.tokens[0]}${suffix}` });
          i += 1;
          matched = true;
          break;
        }
      } else {
        let allTokensMatch = i + spanLen <= words.length;
        for (let k = 0; allTokensMatch && k < spanLen; k++) {
          const cand = toLatinCandidate(words[i + k].text);
          const { core } = splitPunctuation(words[i + k].text);
          if (!isBrandMatch(cand, brand.tokens[k]) && !isBrandMatch(core, brand.tokens[k])) {
            allTokensMatch = false;
          }
        }
        if (allTokensMatch) {
          for (let k = 0; k < spanLen; k++) {
            const w = words[i + k];
            const { prefix, suffix } = splitPunctuation(w.text);
            out.push({ ...w, text: `${prefix}${brand.tokens[k]}${suffix}` });
          }
          i += spanLen;
          matched = true;
          break;
        }
        // "Flora Vallée" heard as one word: "Floravali".
        const { prefix, core, suffix } = splitPunctuation(words[i].text);
        const whole = brand.tokens.join('');
        if (isBrandMatch(core, whole) || isBrandMatch(toLatinCandidate(core), whole)) {
          const [first, ...rest] = brand.tokens;
          out.push(...splitWord(words[i], [`${prefix}${first}`, ...rest.slice(0, -1), `${rest.at(-1)}${suffix}`]));
          i += 1;
          matched = true;
          break;
        }
      }
    }

    if (!matched) {
      out.push(words[i]);
      i += 1;
    }
  }

  return out;
}

/**
 * Sanitize stray Arabizi digits (3, 7, 9) inside Latin words when script === 'latin'.
 * Preserves pure standalone numbers such as "2026" or "100%".
 */
export function sanitizeStrayArabiziDigits(text) {
  if (!text || typeof text !== 'string') return text;
  return text
    .split(/(\s+)/)
    .map((part) => {
      if (!part || /^\s+$/.test(part)) return part;
      // Only convert 3/7/9 if the token also contains Latin letters (e.g., 3la, wa7ed, ba9i)
      if (!/[A-Za-zÀ-ÿ]/.test(part)) return part;
      return part.replace(/3/g, 'e').replace(/7/g, 'h').replace(/9/g, 'q');
    })
    .join('');
}

const HERO_STOP_WORDS = new Set([
  'في', 'من', 'على', 'إلى', 'الى', 'عن', 'مع', 'هاد', 'هادي', 'هادو', 'لي', 'اللي',
  'ديال', 'باش', 'واش', 'إلا', 'الا', 'أو', 'او', 'و', 'هو', 'هي', 'كان', 'كانت',
  'ما', 'لا', 'شي', 'كل', 'غير', 'حتى', 'حتي', 'ف', 'ب', 'ل',
  'fi', 'men', 'ela', '3la', 'mea', 'm3a', 'had', 'hadi', 'hado', 'lli', 'li',
  'dyal', 'bach', 'wach', 'ila', 'aw', 'howa', 'hiya', 'kan', 'ma', 'chi', 'hatta', '7ta',
  'le', 'la', 'les', 'de', 'du', 'des', 'un', 'une', 'et', 'ou', 'en', 'au', 'aux', 'ce', 'cette',
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'with', 'is', 'are', 'it', 'this', 'that',
]);

const IMPACT_WORDS = new Set([
  'بزاف', 'كبير', 'كبيرة', 'جديد', 'جديدة', 'مشكل', 'مشكلة', 'مهم', 'مهمة', 'أول', 'أهم',
  'مزيان', 'مزيانة', 'زوين', 'زوينة', 'صعيب', 'صعيبة', 'ساهل', 'ساهلة', 'الحل', 'الحلول',
  'تجربة', 'نجاح', 'فرصة', 'مستقبل', 'رقمية', 'الابتسامة', 'جمالية', 'مجاناً', 'مجانا',
  'bzaf', 'kbir', 'kbira', 'jdid', 'jdida', 'mochkil', 'mochkila', 'mohem', 'mohema',
  'mzyan', 'mzyana', 'zwin', 'zwina', 'tajriba', 'pro', 'top', 'free', 'vip', 'new',
  'best', 'fast', 'important', 'secret', 'million', 'zero', 'solution', 'résultat', 'gratuit',
]);

export const DEFAULT_HERO_STYLE_IDS = [
  'impact-zoom',
  'kinetic-depth',
  'flash-slam',
  'glow-punch',
];

function scoreHeroWord(wordText, brandSet) {
  const { core } = splitPunctuation(wordText);
  if (!core || core.length < 2) return 0;
  const lower = core.toLowerCase();
  if (HERO_STOP_WORDS.has(lower)) return 0;

  let score = 0;
  if (brandSet.has(lower)) score += 6;
  if (/\d/.test(core)) score += 4; // Numbers / percentages / prices
  if (IMPACT_WORDS.has(lower)) score += 4;
  if (/^[A-Z]{2,}$/.test(core)) score += 3; // Acronyms
  if (/^[A-Z][a-zA-Z0-9-]{2,}$/.test(core)) score += 2.5; // Proper nouns / English-French terms
  if (/[!؟?]/.test(wordText)) score += 2;
  if (core.length >= 6) score += 1.5;
  else if (core.length >= 4) score += 0.8;

  return score;
}

const ATOMIC_UNITS_AFTER_NUMBER = new Set([
  'درهم', 'دراهم', 'دولار', 'أورو', 'اورو', 'مليون', 'ألف', 'الف', 'مية',
  'ساعة', 'ساعات', 'يوم', 'أيام', 'ايام', 'شهر', 'أشهر', 'اشهر', 'عام', 'سنين', 'سنة', 'مرة', 'مرات',
  'dh', 'dhs', 'mad', 'eur', 'euro', 'euros', 'usd', 'k', 'm', '%',
  'seance', 'seances', 'séance', 'séances', 'mois', 'an', 'ans', 'jour', 'jours',
  'semaine', 'semaines', 'heure', 'heures', 'minute', 'minutes', 'fois', 'min', 'sec',
]);

function normalizeHeroMatchToken(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9€$%]/g, '');
}

function findContiguousHeroSpanIndices(capWords, heroText) {
  if (!heroText || !Array.isArray(capWords) || capWords.length === 0) return [];
  const targetTokens = String(heroText)
    .trim()
    .split(/\s+/)
    .map(normalizeHeroMatchToken)
    .filter(Boolean);
  if (targetTokens.length === 0 || targetTokens.length > capWords.length) return [];

  const capNorm = capWords.map((w) => normalizeHeroMatchToken(w.text));

  for (let start = 0; start <= capNorm.length - targetTokens.length; start++) {
    let ok = true;
    for (let k = 0; k < targetTokens.length; k++) {
      if (capNorm[start + k] !== targetTokens[k]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      return Array.from({ length: targetTokens.length }, (_, k) => start + k);
    }
  }
  return [];
}

/**
 * Automatically tag impactful words/phrases with heroStyleId, rotating cleanly through
 * activeHeroStyles without ever repeating the same style twice in a row.
 * Prefers AI-selected semantic `heroText` phrases when present (keeping numbers+units & brands atomic).
 */
export function assignHeroStyles(
  captions,
  {
    autoHeroFx = true,
    heroIntensity = 'med',
    activeHeroStyles = DEFAULT_HERO_STYLE_IDS,
    brandKeywords = [],
  } = {}
) {
  const pool = Array.isArray(activeHeroStyles) && activeHeroStyles.length > 0
    ? activeHeroStyles
    : [];

  if (!autoHeroFx || pool.length === 0 || captions.length === 0) {
    return captions.map((cap) => {
      const nextWords = (cap.words || []).map((w) => ({ ...w, heroStyleId: null }));
      return { ...cap, words: nextWords };
    });
  }

  let styleCursor = 0;
  let lastStyleUsed = null;

  const pickNextStyle = () => {
    if (pool.length === 1) {
      lastStyleUsed = pool[0];
      return pool[0];
    }
    let candidate = pool[styleCursor % pool.length];
    if (candidate === lastStyleUsed) {
      styleCursor = (styleCursor + 1) % pool.length;
      candidate = pool[styleCursor];
    }
    styleCursor = (styleCursor + 1) % pool.length;
    lastStyleUsed = candidate;
    return candidate;
  };

  // 1) Check if AI semantic heroText annotations exist
  const aiCandidates = [];
  captions.forEach((cap, capIdx) => {
    if (!cap.heroText) return;
    const spanIndices = findContiguousHeroSpanIndices(cap.words || [], cap.heroText);
    if (spanIndices.length === 0) return;
    // Expand trailing atomic unit if AI gave just a bare number (e.g. "500" before "درهم")
    const lastIdx = spanIndices[spanIndices.length - 1];
    const lastCore = splitPunctuation(cap.words[lastIdx]?.text || '').core;
    if (
      /\d/.test(lastCore) &&
      lastIdx + 1 < cap.words.length &&
      ATOMIC_UNITS_AFTER_NUMBER.has(
        splitPunctuation(cap.words[lastIdx + 1]?.text || '').core.toLowerCase()
      )
    ) {
      spanIndices.push(lastIdx + 1);
    }
    const rank =
      Number.isFinite(Number(cap.heroRank)) && Number(cap.heroRank) > 0
        ? Number(cap.heroRank)
        : 2;
    aiCandidates.push({ capIdx, rank, spanIndices });
  });

  if (aiCandidates.length > 0) {
    const aiRatio =
      heroIntensity === 'low' ? 0.25 : heroIntensity === 'high' ? 0.85 : 0.58;
    const maxRankAllowed = heroIntensity === 'low' ? 1 : heroIntensity === 'med' ? 2 : 3;
    const targetCount = Math.max(1, Math.round(captions.length * aiRatio));
    const minGap = heroIntensity === 'low' ? 1 : 0;

    const sortedAi = [...aiCandidates].sort(
      (a, b) => a.rank - b.rank || a.capIdx - b.capIdx
    );

    const chosenMap = new Map();
    for (const pass of [0, 1]) {
      for (const cand of sortedAi) {
        if (chosenMap.size >= targetCount) break;
        if (chosenMap.has(cand.capIdx)) continue;
        if (pass === 0 && cand.rank > maxRankAllowed) continue;
        if (pass === 0 && minGap > 0) {
          const tooClose = [...chosenMap.keys()].some(
            (idx) => Math.abs(idx - cand.capIdx) <= minGap
          );
          if (tooClose) continue;
        }
        chosenMap.set(cand.capIdx, new Set(cand.spanIndices));
      }
    }

    return captions.map((cap, capIdx) => {
      const capWords = cap.words || [];
      const chosenIndices = chosenMap.get(capIdx);
      if (!chosenIndices || chosenIndices.size === 0) {
        return {
          ...cap,
          words: capWords.map((w) => ({ ...w, heroStyleId: null })),
        };
      }
      const spanStyle = pickNextStyle();
      return {
        ...cap,
        words: capWords.map((w, idx) => ({
          ...w,
          heroStyleId: chosenIndices.has(idx) ? spanStyle : null,
        })),
      };
    });
  }

  // 2) Offline heuristic fallback (with atomic number+unit and brand grouping)
  const brandTokenSet = new Set();
  for (const b of brandKeywords || []) {
    for (const tok of String(b || '').split(/\s+/)) {
      const { core } = splitPunctuation(tok);
      if (core.length >= 2) brandTokenSet.add(core.toLowerCase());
    }
  }

  const targetRatio =
    heroIntensity === 'low' ? 0.14 : heroIntensity === 'high' ? 0.6 : 0.3;
  const targetCaptionCount = Math.max(1, Math.round(captions.length * targetRatio));
  const minCaptionGap = heroIntensity === 'low' ? 3 : heroIntensity === 'high' ? 0 : 1;

  const captionCandidates = captions.map((cap, capIdx) => {
    const capWords = cap.words || [];
    const scoredWords = capWords
      .map((w, idx) => {
        const base = scoreHeroWord(w.text, brandTokenSet);
        const { core } = splitPunctuation(w.text);
        const bonus = !HERO_STOP_WORDS.has(core.toLowerCase()) && core.length >= 3 ? 0.4 : 0;
        return { idx, score: base + bonus, coreLen: core.length };
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score);

    const bestScore = scoredWords.length > 0 ? scoredWords[0].score : 0;
    return { capIdx, bestScore, scoredWords };
  });

  const byScoreDesc = [...captionCandidates]
    .filter((c) => c.scoredWords.length > 0)
    .sort((a, b) => b.bestScore - a.bestScore || a.capIdx - b.capIdx);

  const selectedCaps = new Set();
  for (const cand of byScoreDesc) {
    if (selectedCaps.size >= targetCaptionCount) break;
    const tooClose = [...selectedCaps].some(
      (idx) => Math.abs(idx - cand.capIdx) <= minCaptionGap
    );
    if (tooClose) continue;
    selectedCaps.add(cand.capIdx);
  }

  if (selectedCaps.size < targetCaptionCount && heroIntensity !== 'low') {
    for (const cand of byScoreDesc) {
      if (selectedCaps.size >= targetCaptionCount) break;
      if (!selectedCaps.has(cand.capIdx)) {
        selectedCaps.add(cand.capIdx);
      }
    }
  }

  return captions.map((cap, capIdx) => {
    const capWords = cap.words || [];
    if (!selectedCaps.has(capIdx) || capWords.length === 0) {
      return {
        ...cap,
        words: capWords.map((w) => ({ ...w, heroStyleId: null })),
      };
    }

    const cand = captionCandidates[capIdx];
    const chosenIndices = new Set();

    const primary = cand.scoredWords[0];
    if (primary) {
      chosenIndices.add(primary.idx);
      const primaryCore = splitPunctuation(capWords[primary.idx].text).core;
      const primaryIsBrand = brandTokenSet.has(primaryCore.toLowerCase());
      const primaryHasDigit = /\d/.test(primaryCore);

      if (primaryHasDigit && primary.idx + 1 < capWords.length) {
        const nextCore = splitPunctuation(capWords[primary.idx + 1].text).core.toLowerCase();
        if (ATOMIC_UNITS_AFTER_NUMBER.has(nextCore)) {
          chosenIndices.add(primary.idx + 1);
        }
      } else if (primaryIsBrand && primary.idx + 1 < capWords.length) {
        if (
          brandTokenSet.has(splitPunctuation(capWords[primary.idx + 1].text).core.toLowerCase())
        ) {
          chosenIndices.add(primary.idx + 1);
        }
      }
    }

    const spanStyle = pickNextStyle();
    const nextWords = capWords.map((w, idx) => ({
      ...w,
      heroStyleId: chosenIndices.has(idx) ? spanStyle : null,
    }));

    return {
      ...cap,
      words: nextWords,
    };
  });
}

/**
 * High-frequency Moroccan Darija lexicon: [latin, arabizi].
 */
const DARIJA_LEXICON = new Map([
  // Core requested words & pronouns
  ['واش', ['wach', 'wach']],
  ['ديال', ['dyal', 'dyal']],
  ['ديالك', ['dyalk', 'dyalk']],
  ['ديالو', ['dyalo', 'dyalo']],
  ['ديالها', ['dyalha', 'dyalha']],
  ['ديالهم', ['dyalhom', 'dyalhom']],
  ['ديالنا', ['dyalna', 'dyalna']],
  ['على', ['ela', '3la']],
  ['علي', ['ela', '3la']],
  ['علاش', ['elach', '3lach']],
  ['عليه', ['elih', '3lih']],
  ['عليها', ['eliha', '3liha']],
  ['عليهم', ['elihom', '3lihom']],
  ['باش', ['bach', 'bach']],
  ['بزاف', ['bzaf', 'bzaf']],
  ['دابا', ['daba', 'daba']],
  ['مزيان', ['mzyan', 'mzyan']],
  ['مزيانة', ['mzyana', 'mzyana']],
  ['شنو', ['chno', 'chno']],
  ['كيفاش', ['kifach', 'kifach']],
  ['حاجة', ['haja', '7aja']],
  ['شي', ['chi', 'chi']],
  ['لشي', ['lchi', 'lchi']],
  ['لي', ['lli', 'lli']],
  ['اللي', ['lli', 'lli']],
  ['هاد', ['had', 'had']],
  ['وهاد', ['whad', 'whad']],
  ['هادي', ['hadi', 'hadi']],
  ['هادو', ['hado', 'hado']],
  ['تقدر', ['tqder', 't9der']],
  ['يقدر', ['yqder', 'y9der']],
  ['نقدر', ['nqder', 'n9der']],
  ['اليوم', ['lyoum', 'lyoum']],
  ['مشكل', ['mochkil', 'mochkil']],
  ['مشكلة', ['mochkila', 'mochkila']],
  ['كبير', ['kbir', 'kbir']],
  ['كبيرة', ['kbira', 'kbira']],
  ['موارد', ['mawarid', 'mawarid']],
  ['الموارد', ['lmawarid', 'lmawarid']],

  // Clip & everyday Moroccan Darija vocabulary
  ['سلام', ['salam', 'salam']],
  ['لاباس', ['labas', 'labas']],
  ['عليك', ['elik', '3lik']],
  ['كتقلبو', ['katqelbo', 'kat9elbo']],
  ['تعليمية', ['taelimiya', 'ta3limiya']],
  ['التعليمية', ['taelimiya', 'tta3limiya']],
  ['التعليمي', ['taelimi', 'tta3limi']],
  ['التعليم', ['taelim', 'tta3lim']],
  ['تالمية', ['taelimiya', 'ta3limiya']],
  ['التالمية', ['taelimiya', 'tta3limiya']],
  ['ومحتويات', ['wmohtawayat', 'wmo7tawayat']],
  ['محتويات', ['mohtawayat', 'mo7tawayat']],
  ['المحتويات', ['lmohtawayat', 'lmo7tawayat']],
  ['رقمية', ['raqmiya', 'ra9miya']],
  ['الرقمية', ['raqmiya', 'rra9miya']],
  ['تغني', ['tghni', 'tghni']],
  ['تجربة', ['tajriba', 'tajriba']],
  ['غنعرفكم', ['ghanaerrefkom', 'ghana3errefkom']],
  ['سأعرفكم', ['saoaerrefokom', 'sao3errefokom']],
  ['واحد', ['wahed', 'wa7ed']],
  ['من', ['men', 'men']],
  ['الحلول', ['lholol', 'l7olol']],
  ['كتقدم', ['katqeddem', 'kat9eddem']],
  ['كتقدمها', ['katqeddemha', 'kat9eddemha']],
  ['كنوفرو', ['kanweffro', 'kanweffro']],
  ['مجموعة', ['majmoea', 'majmo3a']],
  ['ولمحتويات', ['wlmohtawayat', 'wlmo7tawayat']],
  ['كتواكب', ['katwakeb', 'katwakeb']],
  ['حتياجات', ['htiyajat', '7tiyajat']],
  ['احتياجات', ['htiyajat', '7tiyajat']],
  ['المتعلمين', ['lmotaealimin', 'lmota3alimin']],
  ['وكتساهم', ['wkatsahem', 'wkatsahem']],
  ['في', ['fi', 'fi']],
  ['تطوير', ['tatwir', 'tatwir']],
  ['المعارف', ['lmaearif', 'lma3arif']],
  ['معارف', ['maearif', 'ma3arif']],
  ['والمهارات', ['wlmaharat', 'wlmaharat']],
  ['خلال', ['khilal', 'khilal']],
  ['موقع', ['mawqie', 'maw9i3']],
  ['مثلا', ['matalan', 'matalan']],
  ['إلا', ['ila', 'ila']],
  ['الا', ['ila', 'ila']],
  ['كنتي', ['knti', 'knti']],
  ['كتوجد', ['katwejjed', 'katwejjed']],
  ['امتحان', ['imtihan', 'imti7an']],
  ['تستافد', ['testafed', 'testafed']],
  ['المتوفرة', ['lmotawaffira', 'lmotawaffira']],
  ['تعاونك', ['taewnek', 't3awnek']],
  ['المراجعة', ['lmorajaea', 'lmoraja3a']],
  ['والا', ['wila', 'wila']],
  ['باقي', ['baqi', 'ba9i']],
  ['باغي', ['baghi', 'baghi']],
  ['تعلم', ['teallem', 't3ellem']],
  ['جديدة', ['jdida', 'jdida']],
  ['او', ['aw', 'aw']],
  ['أو', ['aw', 'aw']],
  ['توسيع', ['tawsie', 'tawsi3']],
  ['توسيح', ['tawsih', 'tawsi7']],
  ['توسع', ['twessea', 'twesse3']],
  ['تكتاشف', ['tektachef', 'tektachef']],
  ['تختار', ['tekhtar', 'tekhtar']],
  ['مناسب', ['monasib', 'monasib']],
  ['ليك', ['lik', 'lik']],
  ['حتى', ['hatta', '7ta']],
  ['هي', ['hiya', 'hiya']],
  ['هو', ['howa', 'howa']],
  ['جزء', ['joze', 'joz2']],
  ['المنظومة', ['lmandoma', 'lmandoma']],
  ['كتفتح', ['katfteh', 'katfte7']],
  ['افاق', ['afaq', 'afa9']],
  ['آفاق', ['afaq', 'afa9']],
  ['للتعلم', ['ltaeallom', 'lta3allom']],
  ['والتكوين', ['wtakwin', 'wtakwin']],
  ['وكتوفر', ['wkatweffer', 'wkatweffer']],
  ['امكانيات', ['imkaniyat', 'imkaniyat']],
  ['الامكانيات', ['limkaniyat', 'limkaniyat']],
  ['للتعاون', ['ltaeawon', 'lta3awon']],
  ['مع', ['mea', 'm3a']],
  ['مختلف', ['mokhtalif', 'mokhtalif']],
  ['الفاعلين', ['lfaeilin', 'lfa3ilin']],
  ['المجال', ['lmajal', 'lmajal']],
  ['كتاشفو', ['ktachfo', 'ktachfo']],
  ['اكتشفوا', ['ktachfo', 'ktachfo']],
  ['وتعرفو', ['wtearrfo', 'wt3errfo']],
  ['المنصة', ['lminassa', 'lminassa']],
  ['كان', ['kan', 'kan']],
  ['غياب', ['ghiyab', 'ghiyab']],
  ['أسئلة', ['asila', 'as2ila']],
  ['أمامية', ['amamiya', 'amamiya']],
  ['خلا', ['khalla', 'khalla']],
  ['عندو', ['endo', '3endo']],
  ['جمالية', ['jamaliya', 'jamaliya']],
  ['الابتسامة', ['libtisama', 'libtisama']],
  ['داك', ['dak', 'dak']],
  ['لاخا', ['lakhor', 'lakhor']],
  ['سير', ['sir', 'sir']],
  ['عاود', ['awd', '3awd']],
  ['ست', ['set', 'set']],
  ['ساعة', ['saea', 'sa3a']],
  ['واخا', ['wakha', 'wakha']],
  ['صافي', ['safi', 'safi']],
  ['انا', ['ana', 'ana']],
  ['واه', ['wah', 'wah']],
  ['شنوك', ['chnok', 'chnok']],
  ['سامر', ['samer', 'samer']],
  ['كليس', ['glis', 'glis']],
]);

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF]/;

function fallbackTransliterateArabic(core, mode) {
  const isArabizi = mode === 'arabizi';
  // Strip Arabic diacritics & tatweel
  let s = core.replace(/[\u064B-\u065F\u0670\u0640]/g, '');

  let prefixOut = '';
  if (s.startsWith('و') && s.length >= 3) {
    prefixOut = 'w';
    s = s.slice(1);
  }
  if (s.startsWith('ال') && s.length >= 4) {
    prefixOut += 'l';
    s = s.slice(2);
  }

  const charMap = {
    ا: 'a',
    أ: 'a',
    إ: 'i',
    آ: 'a',
    ى: 'a',
    ؤ: 'o',
    ئ: 'i',
    ء: isArabizi ? '2' : '',
    ب: 'b',
    پ: 'p',
    ت: 't',
    ث: 'th',
    ج: 'j',
    ح: isArabizi ? '7' : 'h',
    خ: 'kh',
    د: 'd',
    ذ: 'dh',
    ر: 'r',
    ز: 'z',
    س: 's',
    ش: 'ch',
    ص: 's',
    ض: 'd',
    ط: 't',
    ظ: 'd',
    ع: isArabizi ? '3' : 'e',
    غ: 'gh',
    ف: 'f',
    ڤ: 'v',
    ق: isArabizi ? '9' : 'q',
    ك: 'k',
    گ: 'g',
    ل: 'l',
    م: 'm',
    ن: 'n',
    ه: 'h',
    ة: 'a',
    و: 'o',
    ي: 'i',
  };

  let out = prefixOut;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === 'و') {
      out += i === 0 ? 'w' : 'o';
    } else if (ch === 'ي') {
      out += i === 0 ? 'y' : 'i';
    } else if (Object.prototype.hasOwnProperty.call(charMap, ch)) {
      out += charMap[ch];
    } else {
      out += ch;
    }
  }
  return out || core;
}

/**
 * Transliterate a single Darija word into 'latin' (no numbers) or 'arabizi' (3/7/9/kh).
 * Leaves words already in Latin script untouched and guarantees 1 input word -> 1 output word.
 */
export function transliterateDarijaWord(word, mode = 'latin') {
  if (!word || mode === 'arabic') return word;
  // Leave Latin-only / non-Arabic words untouched
  if (!ARABIC_CHAR_REGEX.test(word)) return word;

  const { prefix, core, suffix } = splitPunctuation(word);
  // Normalize Arabic question mark/comma to Latin punctuation when converting script
  const cleanSuffix = suffix.replace(/؟/g, '?').replace(/،/g, ',');
  const cleanPrefix = prefix.replace(/؟/g, '?').replace(/،/g, ',');

  if (!core) return `${cleanPrefix}${cleanSuffix}`;

  const lexEntry = DARIJA_LEXICON.get(core);
  if (lexEntry) {
    const val = mode === 'arabizi' ? lexEntry[1] : lexEntry[0];
    return `${cleanPrefix}${val}${cleanSuffix}`;
  }

  // Handle mixed Arabic+Latin tokens (e.g. "thrilledمية" -> preserve Latin prefix, transliterate Arabic tail)
  if (/[A-Za-zÀ-ÿ]/.test(core)) {
    const converted = core.replace(/[\u0600-\u06FF]+/g, (seg) => fallbackTransliterateArabic(seg, mode));
    return `${cleanPrefix}${converted}${cleanSuffix}`;
  }

  const transliterated = fallbackTransliterateArabic(core, mode);
  return `${cleanPrefix}${transliterated}${cleanSuffix}`;
}

export function formatCaptionLines(words, maxLines = 1, maxCharsPerLine = 22) {
  const flat = words.map((w) => w.text).join(' ');
  if (maxLines !== 2 || words.length < 2) return flat;
  if (flat.length <= maxCharsPerLine && words.length <= 3) return flat;

  let bestSplit = Math.ceil(words.length / 2);
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const l1 = words.slice(0, i).map((w) => w.text).join(' ').length;
    const l2 = words.slice(i).map((w) => w.text).join(' ').length;
    const diff = Math.abs(l1 - l2);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i;
    }
  }
  const line1 = words.slice(0, bestSplit).map((w) => w.text).join(' ');
  const line2 = words.slice(bestSplit).map((w) => w.text).join(' ');
  return `${line1}\n${line2}`;
}

const NO_BREAK_AFTER_FR = new Set([
  'le', 'la', 'les', "l'", 'un', 'une', 'des', 'de', 'du', "d'",
  'au', 'aux', 'en', 'pour', 'avec', 'sur', 'dans', 'et', 'ou',
]);

const NO_BREAK_AFTER_AR = new Set([
  'من', 'في', 'ف', 'فـ', 'على', 'علي', 'إلى', 'الى', 'إلا', 'الا',
  'باش', 'قبل', 'ما', 'حتى', 'حتي', 'هاد', 'هادي', 'هادو',
  'اللي', 'لي', 'أن', 'ان', 'ديال', 'و', 'أو', 'او', 'غير', 'بين',
  'men', 'fi', 'f', 'ela', '3la', 'ila', 'bach', 'qbel', '9bel',
  'ma', 'hatta', '7ta', 'had', 'hadi', 'hado', 'lli', 'li',
  'dyal', 'dial', 'w', 'aw', 'ghir', 'bin',
]);

function getTokenScript(text) {
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[A-Za-zÀ-ÿ]/.test(text)) return 'lat';
  return 'other';
}

function isConnectorToken(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return false;
  if (/[.!?;,،؟]$/.test(trimmed)) return false;
  const { core, suffix } = splitPunctuation(trimmed);
  const lower = (core + (suffix === "'" ? "'" : '')).toLowerCase();
  if (NO_BREAK_AFTER_FR.has(lower) || NO_BREAK_AFTER_AR.has(lower)) return true;
  if (NO_BREAK_AFTER_FR.has(core.toLowerCase()) || NO_BREAK_AFTER_AR.has(core.toLowerCase())) {
    return true;
  }
  return false;
}

function endsWithStrongPunct(text) {
  return /[.!?؟]$/.test(String(text || '').trim());
}

function endsWithSoftPunct(text) {
  return /[,،;:]$/.test(String(text || '').trim());
}

/**
 * Grammar-, pause-, and script-transition-aware caption grouper.
 * Uses 1D DP to avoid dangling French/Darija connectors, keep contiguous
 * French/English phrases intact (<=5 words), and prefer breaking on pauses and script switches.
 */
export function groupWordsIntoCaptions(
  words,
  { maxWordsPerCaption = 3, maxCharsPerLine = 22, maxLines = 1, pauseSplitMs = 220 } = {}
) {
  if (!Array.isArray(words) || words.length === 0) return [];

  const n = words.length;
  const targetWords = Math.max(1, Math.min(8, maxWordsPerCaption));
  const hardMaxWords = Math.max(targetWords + 2, maxLines === 2 ? 7 : 5);
  const hardMaxChars =
    maxLines === 2
      ? Math.max(maxCharsPerLine * 2 + 12, 52)
      : Math.max(maxCharsPerLine + 16, 40);

  const scripts = words.map((w) => getTokenScript(w.text));
  const connectors = words.map((w) => isConnectorToken(w.text));
  const strongPunct = words.map((w) => endsWithStrongPunct(w.text));
  const softPunct = words.map((w) => endsWithSoftPunct(w.text));

  // Precompute contiguous unbroken Latin run lengths
  const latinSpanId = new Array(n).fill(-1);
  const latinSpanLen = new Map();
  let curSpanId = 0;
  for (let i = 0; i < n; i++) {
    if (scripts[i] !== 'lat') continue;
    const prevIsLat =
      i > 0 &&
      scripts[i - 1] === 'lat' &&
      !strongPunct[i - 1] &&
      !softPunct[i - 1] &&
      words[i].startMs - words[i - 1].endMs < pauseSplitMs;
    if (!prevIsLat) curSpanId++;
    latinSpanId[i] = curSpanId;
    latinSpanLen.set(curSpanId, (latinSpanLen.get(curSpanId) || 0) + 1);
  }

  // Score splitting boundary right AFTER word idx (between words[idx] and words[idx+1])
  const boundaryBonus = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) {
    let b = 0;
    const gap = words[i + 1].startMs - words[i].endMs;

    if (connectors[i]) {
      b -= 1200; // Strictly avoid ending a caption on a dangling article/connector
    }
    if (strongPunct[i]) {
      b += 140;
    } else if (softPunct[i]) {
      b += 85;
    }
    if (gap >= pauseSplitMs) {
      b += 95 + Math.min(70, Math.round(gap / 12));
    }

    const sCurr = scripts[i];
    const sNext = scripts[i + 1];
    if (sCurr !== 'other' && sNext !== 'other' && sCurr !== sNext) {
      // Natural Arabic <-> French switch
      b += 85;
    } else if (
      sCurr === 'lat' &&
      sNext === 'lat' &&
      latinSpanId[i] === latinSpanId[i + 1] &&
      (latinSpanLen.get(latinSpanId[i]) || 0) <= 5
    ) {
      // Keep <=5 word contiguous French/English phrases intact on one caption
      b -= 130;
    }

    boundaryBonus[i] = b;
  }

  // DP: dp[j] = best score to partition words[0..j-1]
  const dp = new Array(n + 1).fill(-Infinity);
  const prevCut = new Array(n + 1).fill(0);
  dp[0] = 0;

  for (let j = 1; j <= n; j++) {
    let charCount = 0;
    for (let i = j - 1; i >= Math.max(0, j - hardMaxWords); i--) {
      const lenWords = j - i;
      charCount += (i < j - 1 ? 1 : 0) + words[i].text.length;

      if (lenWords > 1 && charCount > hardMaxChars) break;

      // Disallow hard pause breaks (> 550ms) inside a single caption
      let hasHugeInternalPause = false;
      for (let k = i; k < j - 1; k++) {
        if (words[k + 1].startMs - words[k].endMs > 550) {
          hasHugeInternalPause = true;
          break;
        }
      }
      if (hasHugeInternalPause && lenWords > 1) break;

      // Span desirability around soft targetWords
      let spanScore = 0;
      const diff = Math.abs(lenWords - targetWords);
      spanScore -= diff * 18;
      if (lenWords === 1 && targetWords >= 2 && !strongPunct[i]) {
        spanScore -= 35; // Prefer 2+ word phrases unless single punch/sentence
      }

      // Bonus if this caption IS an exact complete <=5-word Latin phrase
      if (
        scripts[i] === 'lat' &&
        latinSpanId[i] !== -1 &&
        latinSpanId[i] === latinSpanId[j - 1] &&
        lenWords === (latinSpanLen.get(latinSpanId[i]) || 0) &&
        lenWords <= 5
      ) {
        spanScore += 95;
      }

      // Add boundary bonus at j-1 (except at the very end of the transcript)
      const endBonus = j < n ? boundaryBonus[j - 1] : 0;
      const total = dp[i] + spanScore + endBonus;
      if (total > dp[j]) {
        dp[j] = total;
        prevCut[j] = i;
      }
    }
  }

  // Reconstruct segments
  const cuts = [];
  let cursor = n;
  while (cursor > 0) {
    const start = prevCut[cursor];
    cuts.push([start, cursor]);
    cursor = start;
  }
  cuts.reverse();

  return cuts.map(([startIdx, endIdx], idx) => {
    const cleanWords = words
      .slice(startIdx, endIdx)
      .map(({ text, startMs, endMs }) => ({ text, startMs, endMs }));
    return {
      id: idx + 1,
      startMs: cleanWords[0].startMs,
      endMs: cleanWords[cleanWords.length - 1].endMs,
      text: formatCaptionLines(cleanWords, maxLines, maxCharsPerLine),
      words: cleanWords,
    };
  });
}

/**
 * Read 16-bit signed PCM samples from a 16 kHz mono WAV file.
 */
export function readWavInt16Samples(wavPath) {
  const buf = fs.readFileSync(wavPath);
  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkId = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'data') {
      const byteLen = Math.min(chunkSize, buf.length - (offset + 8));
      return new Int16Array(buf.buffer, buf.byteOffset + offset + 8, Math.floor(byteLen / 2));
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }
  throw new Error(`Could not locate PCM data chunk in WAV: ${wavPath}`);
}

/**
 * Compute 50ms RMS dBFS frames from 16kHz Int16 PCM samples.
 */
export function computeRmsFrames50ms(samples, sampleRate = 16000) {
  if (!samples || samples.length === 0) return [];
  const winSamples = Math.max(1, Math.floor(0.05 * sampleRate)); // 50ms = 800 samples
  const frames = [];
  for (let i = 0; i < samples.length; i += winSamples) {
    const end = Math.min(samples.length, i + winSamples);
    const count = end - i;
    let sumSq = 0;
    for (let j = i; j < end; j++) {
      const v = samples[j];
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / count);
    const db = rms > 0 ? 20 * Math.log10(rms / 32768) : -100;
    frames.push({
      startMs: Math.round((i / sampleRate) * 1000),
      endMs: Math.round((end / sampleRate) * 1000),
      db,
    });
  }
  return frames;
}

/**
 * Compute max RMS dBFS inside a time window [startMs, endMs] from 50ms frames.
 */
export function maxDbInRange(rmsFrames, startMs, endMs) {
  if (!Array.isArray(rmsFrames) || rmsFrames.length === 0) return -100;
  let maxDb = -100;
  for (const f of rmsFrames) {
    if (f.endMs <= startMs) continue;
    if (f.startMs >= endMs) break;
    if (f.db > maxDb) maxDb = f.db;
  }
  return maxDb;
}

/**
 * Merge Silero VAD segments with 50ms RMS active speech intervals (> -34 dB),
 * returning sorted non-overlapping speech intervals across the timeline.
 */
export function computeActiveSpeechIntervals({
  rmsFrames = [],
  vadSegments = [],
  thresholdDb = -34,
  mergeGapMs = 180,
} = {}) {
  const raw = [];
  for (const v of vadSegments || []) {
    if (v.endMs > v.startMs) raw.push({ startMs: v.startMs, endMs: v.endMs });
  }

  // Group active RMS frames (> thresholdDb) with 50ms edge padding
  let runStart = null;
  let runEnd = null;
  for (const f of rmsFrames || []) {
    if (f.db > thresholdDb) {
      if (runStart === null) runStart = f.startMs;
      runEnd = f.endMs;
    } else if (runStart !== null) {
      raw.push({ startMs: Math.max(0, runStart - 50), endMs: runEnd + 50 });
      runStart = null;
      runEnd = null;
    }
  }
  if (runStart !== null) {
    raw.push({ startMs: Math.max(0, runStart - 50), endMs: runEnd + 50 });
  }

  if (raw.length === 0) return [];
  raw.sort((a, b) => a.startMs - b.startMs);

  const merged = [{ ...raw[0] }];
  for (let i = 1; i < raw.length; i++) {
    const prev = merged[merged.length - 1];
    const curr = raw[i];
    if (curr.startMs <= prev.endMs + mergeGapMs) {
      prev.endMs = Math.max(prev.endMs, curr.endMs);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
}

/**
 * Find the actual active speech window [activeStart, activeEnd] inside [spanStartMs, spanEndMs].
 */
export function findActiveBoundsInSpan(
  spanStartMs,
  spanEndMs,
  activeIntervals = [],
  rmsFrames = [],
  thresholdDb = -34
) {
  const safeStart = Math.max(0, spanStartMs);
  const safeEnd = Math.max(safeStart + 40, spanEndMs);

  const overlapping = [];
  for (const iv of activeIntervals) {
    const s = Math.max(safeStart, iv.startMs);
    const e = Math.min(safeEnd, iv.endMs);
    if (e > s + 40) overlapping.push({ startMs: s, endMs: e });
  }

  // Refine using 50ms RMS frames if available
  if (rmsFrames && rmsFrames.length > 0) {
    let firstActive = null;
    let lastActive = null;
    for (const f of rmsFrames) {
      if (f.endMs <= safeStart) continue;
      if (f.startMs >= safeEnd) break;
      if (f.db > thresholdDb) {
        if (firstActive === null) firstActive = Math.max(safeStart, f.startMs);
        lastActive = Math.min(safeEnd, f.endMs);
      }
    }
    if (firstActive !== null && lastActive !== null && lastActive > firstActive + 80) {
      if (overlapping.length === 0) {
        return {
          activeStart: Math.max(safeStart, firstActive - 40),
          activeEnd: Math.min(safeEnd, lastActive + 40),
          overlapping: [{ startMs: firstActive, endMs: lastActive }],
        };
      }
      return {
        activeStart: Math.min(overlapping[0].startMs, Math.max(safeStart, firstActive - 40)),
        activeEnd: Math.max(
          overlapping[overlapping.length - 1].endMs,
          Math.min(safeEnd, lastActive + 40)
        ),
        overlapping,
      };
    }
  }

  if (overlapping.length > 0) {
    return {
      activeStart: overlapping[0].startMs,
      activeEnd: overlapping[overlapping.length - 1].endMs,
      overlapping,
    };
  }

  return {
    activeStart: safeStart,
    activeEnd: safeEnd,
    overlapping: [{ startMs: safeStart, endMs: safeEnd }],
  };
}
