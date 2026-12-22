import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import {
  computeActiveSpeechIntervals,
  computeRmsFrames50ms,
  findActiveBoundsInSpan,
  formatCaptionLines,
  groupWordsIntoCaptions,
  levenshtein,
  maxDbInRange,
  normalizePhonetic,
  readWavInt16Samples,
  sanitizeStrayArabiziDigits,
  splitPunctuation,
  toLatinCandidate,
} from './darija-utils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname, '..');

const FAST_MODEL = 'gemini-3.6-flash';
const ACCURATE_MODEL = 'gemini-3.6-flash';
const FALLBACK_MODEL = 'gemini-3.5-flash';
const PRIMARY_TIMEOUT_MS = 30000;
const FALLBACK_TIMEOUT_MS = 45000;

export const PACING_PROFILES = {
  reels: { minWords: 1, idealWords: 2, maxWords: 3, maxChars: 24 },
  longform: { minWords: 4, idealWords: 6, maxWords: 8, maxChars: 52 },
};

export function resolvePacingProfile(
  pacingMode = 'reels',
  customMaxWords = 3,
  fallbackMaxWords = null
) {
  if (pacingMode === 'reels' || pacingMode === 'fast') {
    return PACING_PROFILES.reels;
  }
  if (pacingMode === 'longform' || pacingMode === 'long') {
    return PACING_PROFILES.longform;
  }
  if (pacingMode === 'custom') {
    const cw = Math.max(1, Math.min(10, Math.round(Number(customMaxWords) || 3)));
    return {
      minWords: Math.max(1, cw - 1),
      idealWords: cw,
      maxWords: cw,
      maxChars: Math.max(18, cw * 8),
    };
  }
  if (typeof fallbackMaxWords === 'number' && Number.isFinite(fallbackMaxWords)) {
    if (fallbackMaxWords <= 3) return PACING_PROFILES.reels;
    if (fallbackMaxWords >= 6) return PACING_PROFILES.longform;
    const cw = Math.max(1, Math.min(10, Math.round(fallbackMaxWords)));
    return {
      minWords: Math.max(1, cw - 1),
      idealWords: cw,
      maxWords: cw,
      maxChars: Math.max(18, cw * 8),
    };
  }
  return PACING_PROFILES.reels;
}

function resolveFfmpegBin() {
  const local = path.join(WORKSPACE_ROOT, 'bin', 'ffmpeg.exe');
  if (fs.existsSync(local)) return local;
  const check = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' });
  if (check.status === 0) return 'ffmpeg';
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const wingetBase = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetBase)) {
      const dirs = fs.readdirSync(wingetBase).filter((d) => d.toLowerCase().includes('ffmpeg'));
      for (const d of dirs) {
        const sub = path.join(wingetBase, d);
        for (const sd of fs.readdirSync(sub)) {
          const candidate = path.join(sub, sd, 'bin', 'ffmpeg.exe');
          if (fs.existsSync(candidate)) return candidate;
        }
      }
    }
  }
  return 'ffmpeg';
}

/**
 * Parse .env file directly without external packages and resolve GEMINI_API_KEY.
 */
export function resolveGeminiApiKey(explicitKey) {
  if (explicitKey && typeof explicitKey === 'string' && explicitKey.trim()) {
    return explicitKey.trim();
  }
  if (process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim()) {
    return process.env.GEMINI_API_KEY.trim();
  }

  const candidatePaths = [path.join(process.cwd(), '.env'), path.join(WORKSPACE_ROOT, '.env')];
  for (const envPath of candidatePaths) {
    if (!fs.existsSync(envPath)) continue;
    const raw = fs.readFileSync(envPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const k = trimmed.slice(0, eq).trim();
      let v = trimmed.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (k === 'GEMINI_API_KEY' && v) {
        return v;
      }
    }
  }
  return null;
}

function getScriptInstruction(language = 'darija') {
  if (language === 'darija') {
    return [
      'STRICT BILINGUAL MOROCCAN DARIJA + FRENCH/ENGLISH RULE:',
      "- Write ALL Moroccan Darija and Arabic words in natural Arabic script (e.g. '500 درهم', 'واش سمعتي مزيان؟', 'اللي كايكلفو', 'دابا', 'إلا بغيتي تعرف', 'غياب الأسنان الأمامية', 'ومن بعد دزنا لمرحلة التركيب').",
      "- Write ALL French words, English words, technical/medical terms, and Latin brand names in accurate Latin script with proper French accents (e.g. \"d'économie\", 'sur ta cure', 'de soin anti-âge', 'Chez Néo Aura Casablanca', '4 séances', 'normalement', 'Le motif de consultation', 'le patient', 'un bridge provisoire').",
      '- NEVER transliterate French/English words into Arabic letters (NEVER write نورمالمون, ديكونومي, أنتي-آج, سوان, سيونس).',
      '- NEVER romanize Moroccan Darija into Latin letters, NEVER use academic macrons (ā, ī, ū, ḍ, ṭ, ṣ, ḥ, ẓ), and NEVER glue Arabic and Latin letters inside the same token.',
      '- Keep numbers + units together cleanly (e.g. "500 درهم", "4 séances", "2400 درهم").',
      '- Do NOT put trailing periods or commas at the end of short caption lines (keep ? / ؟ only for questions).',
    ].join('\n');
  }
  return `Write accurate spelling in the target language (${language}) without trailing periods or commas on short caption lines.`;
}

function buildAudioFirstPrompt({
  captions = [],
  whisperWords = [],
  vadSegments = [],
  durationMs = 0,
  language,
  mode,
  brandKeywords = [],
  pacingMode = 'reels',
  customMaxWords = 3,
  maxWordsPerCaption = null,
  maxLines = 1,
}) {
  const totalSec = (durationMs / 1000).toFixed(2);
  const scriptRule = getScriptInstruction(language);
  const profile = resolvePacingProfile(pacingMode, customMaxWords, maxWordsPerCaption);

  const audioNote =
    mode === 'audio'
      ? `The attached audio from 0.0s to ${totalSec}s (${Math.round(durationMs)}ms) is the SOLE SOURCE OF TRUTH. Listen carefully with your own ears and transcribe EVERY spoken word from start to finish.`
      : 'Use surrounding context to repair speech-to-text typos and garbled loanwords.';

  const cleanBrands = Array.isArray(brandKeywords)
    ? brandKeywords.map((b) => String(b || '').trim()).filter(Boolean)
    : [];
  const brandRule =
    cleanBrands.length > 0
      ? `7. CRITICAL Brand/Client Keywords — preserve these exact spellings whenever spoken: ${cleanBrands.map((b) => `"${b}"`).join(', ')}.`
      : null;

  // In audio mode, DO NOT feed Whisper's garbled phonetic Arabic draft (it poisons French spelling!).
  const continuousDraft =
    mode === 'audio'
      ? ''
      : (Array.isArray(whisperWords) && whisperWords.length > 0
          ? whisperWords.map((w) => String(w.text || '').trim())
          : captions.map((c) => String(c.text || '').replace(/\n/g, ' ').trim())
        )
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

  const speechWindows =
    Array.isArray(vadSegments) && vadSegments.length > 0
      ? vadSegments.map((s) => ({ startMs: s.startMs, endMs: s.endMs }))
      : [];

  const pacingGuidance =
    pacingMode === 'reels'
      ? maxLines === 1
        ? 'Reels 1-Line pacing: group into natural, self-contained 1-line phrases (2–4 words, max ~22 chars per phrase, ~1.0s–2.0s each). Keep short atomic phrases intact ("واش سمعتي مزيان؟", "4 séances", "de soin anti-âge", "500 درهم", "2400 درهم"). NEVER merge two separate thoughts or pull a Darija question/clause starter (واش, باغي, بغيتي, دابا, ولكن, حيت) onto a French phrase!'
        : 'Reels pacing: group into natural, readable 1.0s–2.2s beats (2–5 words per beat; short French articles/prepositions like "de", "sur", "ta" stay attached to their phrase — NEVER emit 0.3s–0.6s 1-word fragments).'
      : pacingMode === 'longform'
        ? `Long-Form pacing: ${profile.minWords}–${profile.maxWords} words per caption (max ${profile.maxChars} chars, max ${maxLines} line(s)).`
        : `Custom pacing: target up to ${profile.maxWords} words per caption (max ${profile.maxChars} chars, max ${maxLines} line(s)).`;

  return [
    `You are an elite Moroccan Darija, French, and English Reels subtitle transcriber and senior motion editor (language hint: ${language}).`,
    audioNote,
    'Rules:',
    `1. Transcribe the ENTIRE audio from 0.0s to ${totalSec}s (${Math.round(durationMs)}ms) with ZERO dropped sentences, ZERO skipped hooks/questions, and ZERO hallucinated words that were not spoken.`,
    '2. Keep authentic Moroccan Darija vocabulary and grammar. Do NOT rewrite Darija into formal Modern Standard Arabic.',
    `3. ${scriptRule}`,
    `4. Return strictly valid JSON object: { "captions": [ { "startMs": number, "endMs": number, "text": string, "heroText": string | null, "heroRank": 0 | 1 | 2 | 3 } ] }. ${pacingGuidance}`,
    '5. STRICT EDITORIAL PHRASE, SCRIPT-PURITY & READABILITY RULES:',
    '   a) Cut captions strictly at natural speech pauses, sentence endings, and complete logical thoughts. NEVER put two separate sentences across a pause inside the same caption (e.g. "2400 درهم" and "دابا" MUST be separate captions).',
    '   b) CRITICAL SCRIPT PURITY FOR PREMIERE MOGRTs: NEVER mix Arabic words and French/English words inside the same non-Hero phrase! Keep each phrase pure Arabic OR pure French/English (the ONLY time a caption may contain both scripts is when one script is the exact "heroText" and the other script is the Base text — e.g. text: "500 درهم d\'économie" with heroText: "500 درهم", or text: "normalement 2400 درهم" with heroText: "2400 درهم" — so they render on two separate MOGRT layers!).',
    '   c) Keep French/English phrases intact ("d\'économie", "sur ta cure", "de soin anti-âge", "Chez Néo Aura", "Casablanca", "4 séances", "Le motif de consultation") AND keep complete Darija questions/hooks intact ("واش سمعتي مزيان؟" stays together — NEVER pull "واش" onto the previous French caption!).',
    '   d) NEVER end a caption with a dangling French article/preposition (le, la, les, l\', un, une, des, de, du, d\', au, aux, en, pour, avec, sur, dans, et, chez) OR a dangling Arabic/Darija connector (من, في, ف, على, إلى, إلا, باش, قبل, ما, حتى, هاد, هادي, اللي, لي, أن, ديال, و, أو) or next-clause starter (باغي, بغيتي, واش, ولكن, حيت, دابا).',
    '   e) Keep atomic units together ("500 درهم", "4 séances", "2400 درهم", "Néo Aura").',
    '6. SMART HERO HIGHLIGHT SELECTION ("heroText" & "heroRank"):',
    '   - Act like a viral Reels editor: for impactful captions, set "heroText" to the exact contiguous 1–2 word punch phrase inside "text" that deserves Hero FX emphasis (prices + currency like "500 درهم" or "2400 درهم", counts + units like "4 séances", brand/place names like "Néo Aura", or key benefits/hooks like "anti-âge" or "سمعتي مزيان").',
    '   - Prefer placing "heroText" cleanly at the START or END of the caption text (not buried in the middle with 1 tiny orphan word on both sides).',
    '   - NEVER split a number from its currency/unit ("500 درهم" and "4 séances" MUST stay together in "heroText").',
    '   - Set "heroRank": 1 for peak punches (prices, offers, main brand/hook), 2 for strong secondary emphasis, 3 for subtle emphasis, or 0 with heroText: null for plain transition lines.',
    ...(brandRule ? [brandRule] : []),
    '',
    ...(speechWindows.length > 0
      ? ['Detected acoustic speech windows (ms) for timing reference:', JSON.stringify(speechWindows), '']
      : []),
    ...(continuousDraft
      ? ['Rough text draft (repair errors using context):', continuousDraft]
      : []),
  ].join('\n');
}

const PHONETIC_FRENCH_IN_ARABIC_RE =
  /(?:نورمالمون|ديكونومي|ديكورومي|سورطاكير|تاكيور|أنتي-?آج|اونتي-?آج|أونتي-?آج|سيونس|كونسيلتاسيون)/;

const ROMANIZED_DARIJA_WORD_RE =
  /\b(?:wach|dyal|bghiti|mzyan|daba|kaykelfo|kaykelfou|sme3ti|sm3ti|3la|7ta|9bel|khalik|bzzaf|bzaf)\b/i;

function validateDarijaArabicOutput(rawCaptions, localWhisperWords = []) {
  const macronRe = /[āīūēōḍṭṣḥẓ‘]/i;
  const mixedWordRe = /[\u0600-\u06FF][A-Za-z]|[A-Za-z][\u0600-\u06FF]/;
  let hasAnyArabic = false;
  let romanizedDarijaHits = 0;

  for (const cap of rawCaptions) {
    const text = String(cap?.text || '').trim();
    if (!text) continue;
    if (macronRe.test(text)) {
      return 'Contains academic transliteration macrons/diacritics';
    }
    if (PHONETIC_FRENCH_IN_ARABIC_RE.test(text)) {
      return `Transliterated French term into Arabic script (${text.match(PHONETIC_FRENCH_IN_ARABIC_RE)?.[0]})`;
    }
    if (/[\u0600-\u06FF]/.test(text)) {
      hasAnyArabic = true;
    }
    if (ROMANIZED_DARIJA_WORD_RE.test(text)) {
      romanizedDarijaHits++;
    }
    const tokens = text.split(/\s+/).filter(Boolean);
    for (const tok of tokens) {
      if (mixedWordRe.test(tok)) {
        return `Contains mixed Arabic+Latin word (${tok})`;
      }
    }
  }

  if (!hasAnyArabic && romanizedDarijaHits > 0) {
    return 'Romanized Moroccan Darija into Latin instead of Arabic script';
  }
  return null;
}

const ALIGN_STOPWORDS = new Set([
  // French stopwords
  'le', 'la', 'les', 'de', 'du', 'des', 'a', 'au', 'aux', 'et', 'en',
  'un', 'une', 'pour', 'sur', 'ce', 'se', 'te', 'je', 'il', 'on',
  'l', 'd', 'c', 'j', 'n', 's', 'm', 't', 'qu', 'ou',
  // Arabic / Darija stopwords (normalized forms + common spellings)
  'و', 'في', 'من', 'على', 'علي', 'ديال', 'غير', 'باش', 'ف', 'ب', 'ل', 'لي', 'الي', 'ما', 'هاد',
]);

const FR_NUMBER_VALUES = new Map([
  ['zero', 0], ['un', 1], ['une', 1], ['premier', 1], ['premiere', 1],
  ['deux', 2], ['deuxieme', 2], ['trois', 3], ['troisieme', 3],
  ['quatre', 4], ['quatrieme', 4], ['cinq', 5], ['cinquieme', 5],
  ['six', 6], ['sixieme', 6], ['sept', 7], ['septieme', 7],
  ['huit', 8], ['huitieme', 8], ['neuf', 9], ['neuvieme', 9],
  ['dix', 10], ['dixieme', 10], ['onze', 11], ['onzieme', 11],
  ['douze', 12], ['douzieme', 12], ['treize', 13], ['treizieme', 13],
  ['quatorze', 14], ['quatorzieme', 14], ['quinze', 15], ['quinzieme', 15],
  ['seize', 16], ['seizieme', 16], ['vingt', 20], ['vingtieme', 20],
  ['trente', 30], ['trentieme', 30], ['quarante', 40], ['quarantieme', 40],
  ['cinquante', 50], ['cinquantieme', 50], ['soixante', 60], ['soixantieme', 60],
  ['cent', 100], ['cents', 100], ['centieme', 100],
  ['mille', 1000], ['milles', 1000], ['millieme', 1000],
]);

const AR_NUMBER_VALUES = new Map([
  ['صفر', 0],
  ['واحد', 1], ['وحد', 1], ['وحده', 1], ['واحده', 1], ['اول', 1], ['الاول', 1], ['لول', 1],
  ['جوج', 2], ['زوج', 2], ['اثنين', 2], ['تنين', 2], ['تاني', 2], ['ثاني', 2],
  ['تلاته', 3], ['تلات', 3], ['ثلاثه', 3], ['ثلاث', 3], ['ثلاثة', 3], ['تالت', 3],
  ['ربعه', 4], ['اربعه', 4], ['اربع', 4], ['رابع', 4],
  ['خمسه', 5], ['خمس', 5], ['خامس', 5],
  ['سته', 6], ['ست', 6], ['سادس', 6],
  ['سبعه', 7], ['سبع', 7], ['سابع', 7],
  ['تمنيه', 8], ['ثمانيه', 8], ['تمن', 8], ['ثامن', 8],
  ['تسعود', 9], ['تسعه', 9], ['تسع', 9], ['تاسع', 9],
  ['عشره', 10], ['عشر', 10], ['عاشر', 10],
  ['حداش', 11], ['احداش', 11],
  ['طناش', 12], ['اتناش', 12],
  ['تلطاش', 13], ['تلتاش', 13],
  ['ربعطاش', 14], ['اربعتاش', 14],
  ['خمسطاش', 15], ['خمستاش', 15],
  ['سطاش', 16], ['ستاش', 16],
  ['سبعطاش', 17], ['سبعتاش', 17],
  ['تمنطاش', 18], ['تمنتاش', 18],
  ['تسعطاش', 19], ['تسعتاش', 19],
  ['عشرين', 20], ['تلاتين', 30], ['ثلاثين', 30],
  ['ربعين', 40], ['اربعين', 40], ['خمسين', 50],
  ['ستين', 60], ['سبعين', 70], ['تمانين', 80], ['ثمانين', 80], ['تسعين', 90],
  ['ميه', 100], ['مائه', 100], ['مئه', 100], ['ميتين', 200], ['تلاتميه', 300],
  ['الف', 1000],
]);

function normalizeArabicStem(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[€$£¥]/g, '')
    .toLowerCase()
    .replace(/[^\u0600-\u06FFa-z0-9]/g, '');
}

function isStopwordToken(raw) {
  const norm = normalizeArabicStem(raw);
  if (!norm) return false;
  return ALIGN_STOPWORDS.has(norm);
}

function parseSingleNumberValue(raw) {
  const cleaned = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[€$£¥%.,،؛:!؟?«»"'()[\]{}]/g, '')
    .trim()
    .toLowerCase();
  if (!cleaned) return null;

  const digitMatch = cleaned.match(/^(\d+)(?:e|eme|ieme|er|ere|th|st|nd|rd)?$/);
  if (digitMatch) {
    return parseInt(digitMatch[1], 10);
  }

  const parts = cleaned.split(/[-\s]+/).filter(Boolean);
  if (parts.length > 1) {
    return parseNumberPhraseValue(parts);
  }

  const arNorm = normalizeArabicStem(cleaned);
  if (FR_NUMBER_VALUES.has(arNorm)) return FR_NUMBER_VALUES.get(arNorm);
  if (AR_NUMBER_VALUES.has(arNorm)) return AR_NUMBER_VALUES.get(arNorm);
  return null;
}

/**
 * Parse 1..4 consecutive spoken number tokens (French or Arabic/Darija) into an integer.
 * Handles forms like "trois cent trente" -> 330, "trois cent soixante" -> 360, "treizieme" -> 13.
 */
function parseNumberPhraseValue(rawTokens) {
  if (!Array.isArray(rawTokens) || rawTokens.length === 0) return null;

  const flatParts = [];
  for (const t of rawTokens) {
    const cleaned = String(t || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[€$£¥%.,،؛:!؟?«»"'()[\]{}]/g, '')
      .trim()
      .toLowerCase();
    if (!cleaned) return null;
    const digitMatch = cleaned.match(/^(\d+)(?:e|eme|ieme|er|ere|th|st|nd|rd)?$/);
    if (digitMatch) {
      if (rawTokens.length === 1) return parseInt(digitMatch[1], 10);
      return null;
    }
    for (const p of cleaned.split(/[-]+/).filter(Boolean)) {
      flatParts.push(p);
    }
  }

  if (flatParts.length === 0) return null;
  if (flatParts.length === 1) {
    const k = normalizeArabicStem(flatParts[0]);
    if (FR_NUMBER_VALUES.has(k)) return FR_NUMBER_VALUES.get(k);
    if (AR_NUMBER_VALUES.has(k)) return AR_NUMBER_VALUES.get(k);
    return null;
  }

  // Try French / Arabic additive + multiplicative evaluation
  let total = 0;
  let current = 0;
  let recognized = 0;

  for (let idx = 0; idx < flatParts.length; idx++) {
    const p = normalizeArabicStem(flatParts[idx]);
    if (p === 'et' || p === 'و') continue;
    let val = FR_NUMBER_VALUES.has(p)
      ? FR_NUMBER_VALUES.get(p)
      : AR_NUMBER_VALUES.has(p)
        ? AR_NUMBER_VALUES.get(p)
        : null;
    if (val === null) return null;
    recognized++;

    if (val === 1000) {
      current = (current === 0 ? 1 : current) * 1000;
      total += current;
      current = 0;
    } else if (val === 100) {
      current = (current === 0 ? 1 : current) * 100;
    } else if (current === 80 && val < 20) {
      current += val;
    } else if (current === 60 && val >= 10 && val < 20) {
      current += val;
    } else if (current >= 10 && val < 10 && current % 10 === 0) {
      current += val;
    } else if (val === 20 && current === 4) {
      // quatre-vingt
      current = 80;
    } else {
      current += val;
    }
  }

  return recognized >= 2 ? total + current : null;
}

function tokenMatchScore(cleanedText, whisperText) {
  const { core: cCore } = splitPunctuation(cleanedText);
  const { core: wCore } = splitPunctuation(whisperText);
  if (!cCore && !wCore) return 0;

  const cNum = parseSingleNumberValue(cleanedText);
  const wNum = parseSingleNumberValue(whisperText);
  if (cNum !== null && wNum !== null && cNum === wNum) {
    return 10;
  }

  const cNorm = normalizeArabicStem(cCore || cleanedText);
  const wNorm = normalizeArabicStem(wCore || whisperText);
  if (!cNorm || !wNorm) return 0;

  if (cNorm === wNorm) return 10;

  const cStem = cNorm.replace(/^و/, '').replace(/^ال/, '');
  const wStem = wNorm.replace(/^و/, '').replace(/^ال/, '');
  if (cStem.length >= 2 && cStem === wStem) return 8;

  const cPhon = normalizePhonetic(toLatinCandidate(cCore || cleanedText));
  const wPhon = normalizePhonetic(toLatinCandidate(wCore || whisperText));
  if (cPhon.length >= 3 && wPhon.length >= 3) {
    if (cPhon === wPhon) return 8;
    const maxDist = Math.max(cPhon.length, wPhon.length) >= 6 ? 2 : 1;
    if (Math.abs(cPhon.length - wPhon.length) <= maxDist && levenshtein(cPhon, wPhon) <= maxDist) {
      return 6;
    }
  }

  if (cStem.length >= 4 && wStem.length >= 4 && Math.abs(cStem.length - wStem.length) <= 1) {
    if (levenshtein(cStem, wStem) <= 1) return 5;
  }

  return 0;
}

export function spokenWordWeight(text) {
  const raw = String(text || '').trim();
  const { core } = splitPunctuation(raw);
  const cleanCore = (core || raw).replace(/[€$£¥]/g, '');
  const digitsOnly = cleanCore.replace(/\D/g, '');
  const isArabic = /[\u0600-\u06FF]/.test(cleanCore);
  let base;
  if (digitsOnly.length >= 2 && digitsOnly.length === cleanCore.length) {
    // Multi-digit numbers take longer to pronounce (e.g. "330" -> "trois cent trente")
    base = Math.max(5, Math.round(digitsOnly.length * 3.5));
  } else if (isArabic) {
    base = Math.max(2, cleanCore.length);
  } else {
    const latin = cleanCore.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const vowelGroups = (latin.match(/[aeiouy]+/g) || []).length;
    base = Math.max(2, Math.round(latin.length * 0.75 + vowelGroups * 0.9));
  }
  const hasPunct = /[.!?;,،؟]$/.test(raw);
  return base + (hasPunct ? 1.5 : 0);
}

function distributeSpanByWeight(wordItems, spanStartMs, spanEndMs) {
  if (wordItems.length === 0) return [];
  const safeStart = Math.max(0, Math.round(spanStartMs));
  const safeEnd = Math.max(safeStart + wordItems.length * 40, Math.round(spanEndMs));
  const totalSpan = safeEnd - safeStart;
  const weights = wordItems.map((w) => spokenWordWeight(w.text));
  const totalWeight = weights.reduce((s, v) => s + v, 0) || wordItems.length;

  let cursor = safeStart;
  return wordItems.map((item, idx) => {
    const isLast = idx === wordItems.length - 1;
    const share = isLast
      ? safeEnd - cursor
      : Math.max(35, Math.round((totalSpan * weights[idx]) / totalWeight));
    const end = isLast
      ? safeEnd
      : Math.min(safeEnd - (wordItems.length - idx - 1) * 35, cursor + share);
    const out = {
      ...item,
      startMs: cursor,
      endMs: Math.max(cursor + 35, end),
    };
    cursor = out.endMs;
    return out;
  });
}

function findNearestVadStart(targetMs, vadSegments, maxDistMs = 350) {
  let best = null;
  let bestDist = maxDistMs + 1;
  for (const v of vadSegments) {
    const d = Math.abs(v.startMs - targetMs);
    if (d < bestDist) {
      bestDist = d;
      best = v;
    }
  }
  return best;
}

/**
 * Map weighted words onto piecewise active speech bursts inside [spanStart, spanEnd],
 * skipping genuine silent gaps so words align squarely onto real speech without cramming.
 */
function distributeWordsAcrossActiveBursts(spanWords, bursts) {
  if (spanWords.length === 0 || bursts.length === 0) return;

  const totalBurstMs = bursts.reduce((acc, b) => acc + Math.max(40, b.endMs - b.startMs), 0);
  if (totalBurstMs < spanWords.length * 40) {
    const dist = distributeSpanByWeight(
      spanWords,
      bursts[0].startMs,
      Math.max(bursts[0].startMs + spanWords.length * 40, bursts[bursts.length - 1].endMs)
    );
    dist.forEach((d, idx) => {
      spanWords[idx].startMs = d.startMs;
      spanWords[idx].endMs = d.endMs;
    });
    return;
  }

  const weights = spanWords.map((w) => spokenWordWeight(w.text));
  const totalWeight = weights.reduce((a, b) => a + b, 0) || spanWords.length;

  const mapActiveOffsetToTimeline = (offsetMs) => {
    let rem = Math.max(0, Math.min(totalBurstMs, offsetMs));
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i];
      const len = Math.max(40, b.endMs - b.startMs);
      if (rem <= len || i === bursts.length - 1) {
        return Math.round(b.startMs + Math.min(len, rem));
      }
      rem -= len;
    }
    return bursts[bursts.length - 1].endMs;
  };

  let accWeight = 0;
  let prevEnd = bursts[0].startMs;
  for (let i = 0; i < spanWords.length; i++) {
    const startOffset = (totalBurstMs * accWeight) / totalWeight;
    accWeight += weights[i];
    const endOffset = i === spanWords.length - 1 ? totalBurstMs : (totalBurstMs * accWeight) / totalWeight;

    const rawStart = i === 0 ? bursts[0].startMs : Math.max(prevEnd, mapActiveOffsetToTimeline(startOffset));
    const rawEnd =
      i === spanWords.length - 1
        ? Math.max(rawStart + 40, bursts[bursts.length - 1].endMs)
        : Math.max(rawStart + 40, mapActiveOffsetToTimeline(endOffset));

    spanWords[i].startMs = rawStart;
    spanWords[i].endMs = rawEnd;
    prevEnd = rawEnd;
  }
}

/**
 * Distributes an unmatched word run [spanWords] across the true active speech window(s)
 * inside [spanStart, spanEnd] (NEVER right-packing into tiny late slivers).
 */
function placeUnmatchedRunAcrossActiveSpeech(
  spanWords,
  spanStart,
  spanEnd,
  activeIntervals,
  rmsFrames
) {
  if (spanWords.length === 0) return;

  const { activeStart, activeEnd, overlapping } = findActiveBoundsInSpan(
    spanStart,
    spanEnd,
    activeIntervals,
    rmsFrames,
    -34
  );

  // Merge active intervals separated by < 280ms inside this span into speech bursts
  const bursts = [];
  for (const iv of overlapping) {
    if (bursts.length === 0) {
      bursts.push({ startMs: iv.startMs, endMs: iv.endMs });
    } else {
      const prev = bursts[bursts.length - 1];
      if (iv.startMs - prev.endMs < 280) {
        prev.endMs = Math.max(prev.endMs, iv.endMs);
      } else {
        bursts.push({ startMs: iv.startMs, endMs: iv.endMs });
      }
    }
  }

  const distinctCaps = Array.from(new Set(spanWords.map((w) => w.capIdx)));
  if (distinctCaps.length > 1 && bursts.length === distinctCaps.length) {
    distinctCaps.forEach((cIdx, bIdx) => {
      const capSlice = spanWords.filter((w) => w.capIdx === cIdx);
      const burst = bursts[bIdx];
      const dist = distributeSpanByWeight(capSlice, burst.startMs, burst.endMs);
      dist.forEach((d, idx) => {
        capSlice[idx].startMs = d.startMs;
        capSlice[idx].endMs = d.endMs;
      });
    });
    return;
  }

  const totalBurstDur = bursts.reduce((s, b) => s + (b.endMs - b.startMs), 0);
  if (bursts.length >= 1 && totalBurstDur >= Math.min(spanEnd - spanStart, spanWords.length * 140)) {
    distributeWordsAcrossActiveBursts(spanWords, bursts);
    return;
  }

  const useActive = activeEnd - activeStart >= Math.min(spanEnd - spanStart, spanWords.length * 140);
  const useStart = useActive ? activeStart : spanStart;
  const useEnd = Math.max(useStart + spanWords.length * 40, useActive ? activeEnd : spanEnd);
  const dist = distributeSpanByWeight(spanWords, useStart, useEnd);
  dist.forEach((d, idx) => {
    spanWords[idx].startMs = d.startMs;
    spanWords[idx].endMs = d.endMs;
  });
}

/**
 * Global Needleman-Wunsch monotonic aligner with number/diacritic/Arabic normalization,
 * multi-token French/Arabic number folding, Stopword Anchor Guard, Silero VAD anti-cramming
 * interpolation, and >1.2s Whisper timestamp drift re-anchoring.
 */
export function alignCleanedCaptionsToLocalWords(
  cleanedCaptions,
  localWhisperWords = [],
  vadSegments = [],
  totalDurationMs = 0,
  {
    script = 'arabic',
    pacingMode = 'reels',
    customMaxWords = 3,
    maxWordsPerCaption = null,
    maxLines = 1,
    maxCharsPerLine = 24,
    rmsFrames = [],
    activeIntervals = null,
    groupWordsFn = null,
    dualWhisper = false,
  } = {}
) {
  // Pre-split any caption that accidentally combined two separate sentences across internal `.` / `?` / `!` / `؟`
  const expandedInput = [];
  for (const cap of cleanedCaptions) {
    let text = String(cap.text ?? '').trim();
    if (script === 'latin') {
      text = sanitizeStrayArabiziDigits(text);
    }
    if (!text) continue;
    const s = Math.max(0, Number(cap.startMs) || 0);
    const e = Math.max(s + 200, Number(cap.endMs) || s + 800);
    const rawHero =
      typeof cap.heroText === 'string' && cap.heroText.trim() ? cap.heroText.trim() : null;
    const rawRank = Number.isFinite(Number(cap.heroRank)) ? Number(cap.heroRank) : rawHero ? 2 : 0;

    // Split on sentence-ending punctuation followed by whitespace + another word (avoid decimal numbers like 2.5)
    const sentences = text
      .split(/(?<=[.!?؟])\s+(?=\S)/)
      .map((part) => part.trim())
      .filter(Boolean);

    if (sentences.length <= 1) {
      expandedInput.push({ startMs: s, endMs: e, text, heroText: rawHero, heroRank: rawRank });
    } else {
      const weights = sentences.map((st) => Math.max(2, st.length));
      const wSum = weights.reduce((a, b) => a + b, 0) || 1;
      let cursor = s;
      sentences.forEach((st, sIdx) => {
        const isLast = sIdx === sentences.length - 1;
        const nextEnd = isLast
          ? e
          : Math.max(cursor + 200, cursor + Math.round(((e - s) * weights[sIdx]) / wSum));
        const hasHero =
          rawHero && st.toLowerCase().includes(rawHero.replace(/[.,،!?؟]+$/g, '').toLowerCase());
        expandedInput.push({
          startMs: cursor,
          endMs: nextEnd,
          text: st,
          heroText: hasHero ? rawHero : null,
          heroRank: hasHero ? rawRank : 0,
        });
        cursor = nextEnd;
      });
    }
  }

  const sanitizedCaps = expandedInput
    .map((cap, capIdx) => {
      const tokens = cap.text.split(/\s+/).filter(Boolean);
      const s = Math.max(0, Number(cap.startMs) || 0);
      const e = Math.max(s + tokens.length * 40, Number(cap.endMs) || s + tokens.length * 160);
      return {
        capIdx,
        startMs: totalDurationMs > 0 ? Math.min(totalDurationMs - 60, s) : s,
        endMs: totalDurationMs > 0 ? Math.min(totalDurationMs, e) : e,
        tokens,
        heroText: cap.heroText || null,
        heroRank: cap.heroRank || 0,
      };
    })
    .filter((c) => c.tokens.length > 0);

  if (sanitizedCaps.length === 0) return [];

  const resolvedActive =
    Array.isArray(activeIntervals)
      ? activeIntervals
      : computeActiveSpeechIntervals({ rmsFrames, vadSegments, thresholdDb: -34 });

  // 1) Flatten cleaned words with rough character-weighted estimates for drift scoring
  const flatWords = [];
  sanitizedCaps.forEach((cap, cIdx) => {
    const estWords = distributeSpanByWeight(
      cap.tokens.map((t) => ({ text: t })),
      cap.startMs,
      cap.endMs
    );
    estWords.forEach((ew, wIdxInCap) => {
      flatWords.push({
        text: ew.text,
        capIdx: cIdx,
        wordIdxInCap: wIdxInCap,
        estStartMs: ew.startMs,
        estEndMs: ew.endMs,
        isStopword: isStopwordToken(ew.text),
        numVal: parseSingleNumberValue(ew.text),
        anchorWhisperIdx: -1,
        anchorWhisperEndIdx: -1,
        startMs: ew.startMs,
        endMs: ew.endMs,
      });
    });
  });

  // 2) Global Needleman-Wunsch monotonic aligner (with gap penalties & 1..4 token number folding)
  const fn = flatWords.length;
  const wn = localWhisperWords.length;
  const timelineSpanMs =
    totalDurationMs > 0
      ? totalDurationMs
      : wn > 0
        ? localWhisperWords[wn - 1].endMs
        : sanitizedCaps[sanitizedCaps.length - 1].endMs;
  const maxDriftWindowMs = Math.max(7000, Math.round(timelineSpanMs * 0.35));

  const candidateMatches = []; // { fwIdx, wStartIdx, wEndIdx, isStopword, isContent, score }

  if (wn > 0 && fn > 0) {
    const GAP_F = -0.35;
    const GAP_W = dualWhisper ? -0.06 : -0.2;
    const dp = Array.from({ length: fn + 1 }, () => new Float64Array(wn + 1));
    // choice codes: 1=skipF, 2=skipW, 3=match1:1, 4=1F:kW (span in spanK), 5=kF:1W (span in spanK)
    const choice = Array.from({ length: fn + 1 }, () => new Uint8Array(wn + 1));
    const spanK = Array.from({ length: fn + 1 }, () => new Uint8Array(wn + 1));

    for (let i = 1; i <= fn; i++) {
      dp[i][0] = i * GAP_F;
      choice[i][0] = 1;
    }
    for (let j = 1; j <= wn; j++) {
      dp[0][j] = j * GAP_W;
      choice[0][j] = 2;
    }

    const wwStop = localWhisperWords.map((w) => isStopwordToken(w.text));
    const wwNum = localWhisperWords.map((w) => parseSingleNumberValue(w.text));

    for (let i = 1; i <= fn; i++) {
      const fw = flatWords[i - 1];
      for (let j = 1; j <= wn; j++) {
        let best = dp[i - 1][j] + GAP_F;
        let dir = 1;
        let bestK = 1;

        const skipW = dp[i][j - 1] + GAP_W;
        if (skipW > best) {
          best = skipW;
          dir = 2;
        }

        const ww = localWhisperWords[j - 1];
        const driftMs = Math.abs(ww.startMs - fw.estStartMs);

        if (driftMs <= maxDriftWindowMs) {
          let mScore = tokenMatchScore(fw.text, ww.text);
          if (mScore > 0) {
            const bothStop = fw.isStopword || wwStop[j - 1];
            if (bothStop) {
              mScore = Math.min(2.2, mScore * 0.25);
            }
            const proxBonus = Math.max(0, 1.6 - driftMs / 1500);
            const driftPenalty = bothStop
              ? Math.min(3.5, driftMs / 1100)
              : Math.min(2.4, driftMs / 3200);
            const diag = dp[i - 1][j - 1] + mScore + proxBonus - driftPenalty;
            if (diag > best) {
              best = diag;
              dir = 3;
              bestK = 1;
            }
          }
        }

        // 1 numeric cleaned token vs k=2..4 contiguous Whisper number words ("330€" <-> "trois cent trente")
        if (fw.numVal !== null && j >= 2) {
          const maxK = Math.min(4, j);
          for (let k = 2; k <= maxK; k++) {
            const wFirst = localWhisperWords[j - k];
            const phraseDrift = Math.abs(wFirst.startMs - fw.estStartMs);
            if (phraseDrift > maxDriftWindowMs) break;
            const phraseVal = parseNumberPhraseValue(
              localWhisperWords.slice(j - k, j).map((x) => x.text)
            );
            if (phraseVal !== null && phraseVal === fw.numVal) {
              const proxBonus = Math.max(0, 1.6 - phraseDrift / 1500);
              const driftPenalty = Math.min(2.4, phraseDrift / 3200);
              const score = dp[i - 1][j - k] + 10.5 + proxBonus - driftPenalty;
              if (score > best) {
                best = score;
                dir = 4;
                bestK = k;
              }
            }
          }
        }

        // k=2..4 contiguous cleaned number words vs 1 Whisper digit token ("trois cent trente" <-> "330")
        if (wwNum[j - 1] !== null && i >= 2) {
          const maxK = Math.min(4, i);
          for (let k = 2; k <= maxK; k++) {
            const fFirst = flatWords[i - k];
            const phraseDrift = Math.abs(ww.startMs - fFirst.estStartMs);
            if (phraseDrift > maxDriftWindowMs) break;
            const phraseVal = parseNumberPhraseValue(
              flatWords.slice(i - k, i).map((x) => x.text)
            );
            if (phraseVal !== null && phraseVal === wwNum[j - 1]) {
              const proxBonus = Math.max(0, 1.6 - phraseDrift / 1500);
              const driftPenalty = Math.min(2.4, phraseDrift / 3200);
              const score = dp[i - k][j - 1] + 10.5 + proxBonus - driftPenalty;
              if (score > best) {
                best = score;
                dir = 5;
                bestK = k;
              }
            }
          }
        }

        dp[i][j] = best;
        choice[i][j] = dir;
        spanK[i][j] = bestK;
      }
    }

    let i = fn;
    let j = wn;
    while (i > 0 && j > 0) {
      const ch = choice[i][j];
      const k = spanK[i][j] || 1;
      if (ch === 3) {
        const fw = flatWords[i - 1];
        const ww = localWhisperWords[j - 1];
        candidateMatches.push({
          fwStartIdx: i - 1,
          fwEndIdx: i - 1,
          wStartIdx: j - 1,
          wEndIdx: j - 1,
          startMs: ww.startMs,
          endMs: Math.max(ww.startMs + 40, ww.endMs),
          isStopword: fw.isStopword || wwStop[j - 1],
          kept: true,
        });
        i--;
        j--;
      } else if (ch === 4) {
        const w0 = localWhisperWords[j - k];
        const w1 = localWhisperWords[j - 1];
        candidateMatches.push({
          fwStartIdx: i - 1,
          fwEndIdx: i - 1,
          wStartIdx: j - k,
          wEndIdx: j - 1,
          startMs: w0.startMs,
          endMs: Math.max(w0.startMs + 80, w1.endMs),
          isStopword: false,
          kept: true,
        });
        i--;
        j -= k;
      } else if (ch === 5) {
        const ww = localWhisperWords[j - 1];
        const dist = distributeSpanByWeight(
          flatWords.slice(i - k, i).map((x) => ({ text: x.text })),
          ww.startMs,
          Math.max(ww.startMs + k * 40, ww.endMs)
        );
        for (let m = 0; m < k; m++) {
          candidateMatches.push({
            fwStartIdx: i - k + m,
            fwEndIdx: i - k + m,
            wStartIdx: j - 1,
            wEndIdx: j - 1,
            startMs: dist[m].startMs,
            endMs: dist[m].endMs,
            isStopword: false,
            kept: true,
          });
        }
        i -= k;
        j--;
      } else if (ch === 1) {
        i--;
      } else {
        j--;
      }
    }

    candidateMatches.reverse();
  }

  // 2b) Stopword Anchor Guard: drop standalone stopwords unless adjacent neighbor matched OR delta <= +-1.8s of interpolated content anchor position
  if (candidateMatches.length > 0) {
    const contentAnchors = candidateMatches.filter((m) => !m.isStopword);

    const interpolateTimelineAtFw = (fwIdx) => {
      if (contentAnchors.length === 0) {
        return flatWords[fwIdx]?.estStartMs ?? 0;
      }
      let left = null;
      let right = null;
      for (const ca of contentAnchors) {
        if (ca.fwEndIdx <= fwIdx) left = ca;
        if (ca.fwStartIdx >= fwIdx && !right) {
          right = ca;
          break;
        }
      }
      if (left && right) {
        if (left === right) return left.startMs;
        const t = (fwIdx - left.fwEndIdx) / Math.max(1, right.fwStartIdx - left.fwEndIdx);
        return Math.round(left.endMs + t * Math.max(0, right.startMs - left.endMs));
      }
      if (left) {
        const fwTail = Math.max(1, fn - 1 - left.fwEndIdx);
        const estOffset =
          (flatWords[fwIdx]?.estStartMs ?? left.endMs) -
          (flatWords[left.fwEndIdx]?.estEndMs ?? left.endMs);
        if (Math.abs(estOffset) <= 4500) {
          return Math.max(left.endMs, left.endMs + estOffset);
        }
        const remDur = Math.max(0, timelineSpanMs - left.endMs);
        return Math.round(left.endMs + ((fwIdx - left.fwEndIdx) / fwTail) * remDur);
      }
      // Only right content anchor exists
      const rightStart = right.startMs;
      const ratio = fwIdx / Math.max(1, right.fwStartIdx);
      return Math.round(ratio * rightStart);
    };

    for (let idx = 0; idx < candidateMatches.length; idx++) {
      const m = candidateMatches[idx];
      if (!m.isStopword) continue;

      const prevM = idx > 0 ? candidateMatches[idx - 1] : null;
      const nextM = idx + 1 < candidateMatches.length ? candidateMatches[idx + 1] : null;
      const hasLeftNeighbor =
        prevM &&
        prevM.fwEndIdx === m.fwStartIdx - 1 &&
        prevM.wEndIdx >= m.wStartIdx - 2 &&
        prevM.wEndIdx <= m.wStartIdx - 1;
      const hasRightNeighbor =
        nextM &&
        nextM.fwStartIdx === m.fwEndIdx + 1 &&
        nextM.wStartIdx >= m.wEndIdx + 1 &&
        nextM.wStartIdx <= m.wEndIdx + 2;

      if (hasLeftNeighbor || hasRightNeighbor) continue;

      const interpMs = interpolateTimelineAtFw(m.fwStartIdx);
      if (Math.abs(m.startMs - interpMs) > 1800) {
        m.kept = false;
      }
    }
  }

  // 3) Assign verified anchor word timings and expand unmatched runs across REAL Silero VAD active speech windows
  const anchorIndices = [];
  for (const m of candidateMatches) {
    if (!m.kept) continue;
    for (let fi = m.fwStartIdx; fi <= m.fwEndIdx; fi++) {
      flatWords[fi].anchorWhisperIdx = m.wStartIdx;
      flatWords[fi].anchorWhisperEndIdx = m.wEndIdx;
      flatWords[fi].startMs = m.startMs;
      flatWords[fi].endMs = m.endMs;
      anchorIndices.push(fi);
    }
  }

  if (anchorIndices.length === 0) {
    const inferredEnd =
      totalDurationMs > 0
        ? totalDurationMs
        : sanitizedCaps[sanitizedCaps.length - 1].endMs;
    placeUnmatchedRunAcrossActiveSpeech(
      flatWords,
      0,
      inferredEnd,
      resolvedActive,
      rmsFrames
    );
  } else {
    const firstAnc = anchorIndices[0];
    if (firstAnc > 0) {
      placeUnmatchedRunAcrossActiveSpeech(
        flatWords.slice(0, firstAnc),
        0,
        flatWords[firstAnc].startMs,
        resolvedActive,
        rmsFrames
      );
    }

    for (let a = 0; a < anchorIndices.length - 1; a++) {
      const i0 = anchorIndices[a];
      const i1 = anchorIndices[a + 1];
      if (i1 - i0 <= 1) continue;
      placeUnmatchedRunAcrossActiveSpeech(
        flatWords.slice(i0 + 1, i1),
        flatWords[i0].endMs,
        flatWords[i1].startMs,
        resolvedActive,
        rmsFrames
      );
    }

    const lastAnc = anchorIndices[anchorIndices.length - 1];
    if (lastAnc < flatWords.length - 1) {
      const tailEnd =
        totalDurationMs > 0
          ? totalDurationMs
          : Math.max(
              flatWords[lastAnc].endMs + 400,
              sanitizedCaps[sanitizedCaps.length - 1].endMs
            );
      placeUnmatchedRunAcrossActiveSpeech(
        flatWords.slice(lastAnc + 1),
        flatWords[lastAnc].endMs,
        tailEnd,
        resolvedActive,
        rmsFrames
      );
    }
  }

  // 4) Reassemble initial captions + apply VAD onset snap + Reading-Speed Guard
  const rawAssembled = [];
  for (let cIdx = 0; cIdx < sanitizedCaps.length; cIdx++) {
    const capWords = flatWords
      .filter((fw) => fw.capIdx === cIdx)
      .map((fw) => ({
        text: fw.text,
        startMs: fw.startMs,
        endMs: fw.endMs,
        anchorWhisperIdx: fw.anchorWhisperIdx,
        anchorWhisperEndIdx: fw.anchorWhisperEndIdx,
        isStopword: fw.isStopword,
      }));
    if (capWords.length === 0) continue;
    rawAssembled.push({
      words: capWords,
      startMs: capWords[0].startMs,
      endMs: capWords[capWords.length - 1].endMs,
      heroText: sanitizedCaps[cIdx].heroText || null,
      heroRank: sanitizedCaps[cIdx].heroRank || 0,
    });
  }

  const maxTimelineEnd =
    totalDurationMs > 0
      ? totalDurationMs
      : rawAssembled.length > 0
        ? rawAssembled[rawAssembled.length - 1].endMs + 400
        : 0;

  for (let idx = 0; idx < rawAssembled.length; idx++) {
    const cap = rawAssembled[idx];
    const prevEnd = idx > 0 ? rawAssembled[idx - 1].endMs : 0;
    const nextStart =
      idx + 1 < rawAssembled.length ? rawAssembled[idx + 1].startMs : maxTimelineEnd;

    // VAD / Whisper onset lead
    const vadSeg = findNearestVadStart(cap.startMs, resolvedActive, 350);
    if (vadSeg) {
      const vIdx = resolvedActive.indexOf(vadSeg);
      const prevVadEnd = vIdx > 0 ? resolvedActive[vIdx - 1].endMs : -9999;
      if (vIdx === 0 || vadSeg.startMs - prevVadEnd >= 180) {
        const snapped = Math.max(prevEnd, Math.max(0, vadSeg.startMs - 40));
        if (snapped < cap.startMs) {
          cap.startMs = snapped;
          cap.words[0].startMs = snapped;
        }
      }
    } else {
      const leadStart = Math.max(prevEnd, Math.max(0, cap.startMs - 60));
      if (leadStart < cap.startMs) {
        cap.startMs = leadStart;
        cap.words[0].startMs = leadStart;
      }
    }

    // Reading-Speed Guard for >= 4 word captions compressed below wordCount * 220ms
    const availableSpan = Math.max(0, nextStart - prevEnd);
    const minTargetDur = Math.min(availableSpan, cap.words.length * 220);
    if (cap.words.length >= 4 && cap.endMs - cap.startMs < minTargetDur) {
      const { activeStart, activeEnd } = findActiveBoundsInSpan(
        prevEnd,
        nextStart,
        resolvedActive,
        rmsFrames,
        -34
      );
      let newStart = Math.max(prevEnd, Math.min(cap.startMs, activeStart));
      let newEnd = Math.min(nextStart, Math.max(cap.endMs, activeEnd));
      if (newEnd - newStart < minTargetDur) {
        const deficit = minTargetDur - (newEnd - newStart);
        const expandBefore = Math.min(newStart - prevEnd, Math.ceil(deficit / 2));
        newStart -= expandBefore;
        const expandAfter = Math.min(nextStart - newEnd, deficit - expandBefore);
        newEnd += expandAfter;
        if (newEnd - newStart < minTargetDur) {
          newStart = Math.max(prevEnd, newStart - (minTargetDur - (newEnd - newStart)));
        }
      }
      cap.startMs = newStart;
      cap.endMs = Math.max(newStart + cap.words.length * 40, newEnd);
      cap.words = distributeSpanByWeight(cap.words, cap.startMs, cap.endMs);
    } else {
      for (let w = 0; w < cap.words.length; w++) {
        if (w > 0 && cap.words[w].startMs < cap.words[w - 1].endMs) {
          cap.words[w].startMs = cap.words[w - 1].endMs;
        }
        cap.words[w].endMs = Math.max(cap.words[w].startMs + 40, cap.words[w].endMs);
      }
      cap.startMs = cap.words[0].startMs;
      cap.endMs = cap.words[cap.words.length - 1].endMs;
    }
  }

  // 4b) Final Time-Drift Guard (> 1.2s): verify captions against nearest matched content word Whisper timestamps
  if (localWhisperWords.length > 0) {
    for (let idx = 0; idx < rawAssembled.length; idx++) {
      const cap = rawAssembled[idx];
      const matchedContent = cap.words.filter(
        (w) => w.anchorWhisperIdx !== -1 && !w.isStopword
      );
      const matchedAny =
        matchedContent.length > 0
          ? matchedContent
          : cap.words.filter((w) => w.anchorWhisperIdx !== -1);
      if (matchedAny.length === 0) continue;

      const firstWIdx = Math.min(...matchedAny.map((w) => w.anchorWhisperIdx));
      const lastWIdx = Math.max(...matchedAny.map((w) => w.anchorWhisperEndIdx));
      const wStart = localWhisperWords[firstWIdx].startMs;
      const wEnd = localWhisperWords[lastWIdx].endMs;
      const capMid = (cap.startMs + cap.endMs) / 2;
      const wMid = (wStart + wEnd) / 2;
      const outsideGap =
        cap.endMs < wStart ? wStart - cap.endMs : cap.startMs > wEnd ? cap.startMs - wEnd : 0;

      if (outsideGap > 1200 || Math.abs(capMid - wMid) > 1200) {
        const prevEnd = idx > 0 ? rawAssembled[idx - 1].endMs : 0;
        const nextStart =
          idx + 1 < rawAssembled.length ? rawAssembled[idx + 1].startMs : maxTimelineEnd;
        const firstAnchorWordIdx = cap.words.findIndex((w) => w.anchorWhisperIdx !== -1);
        const lastAnchorWordIdx =
          cap.words.length -
          1 -
          [...cap.words].reverse().findIndex((w) => w.anchorWhisperIdx !== -1);
        const leadPad = Math.max(0, firstAnchorWordIdx) * 180;
        const tailPad = Math.max(0, cap.words.length - 1 - lastAnchorWordIdx) * 180;

        const targetS = Math.max(prevEnd, Math.min(nextStart - cap.words.length * 40, wStart - leadPad));
        const targetE = Math.min(
          nextStart,
          Math.max(targetS + cap.words.length * 40, wEnd + tailPad)
        );
        const { activeStart, activeEnd } = findActiveBoundsInSpan(
          targetS,
          targetE,
          resolvedActive,
          rmsFrames,
          -34
        );
        const finalS = Math.max(prevEnd, Math.min(targetS, activeStart));
        const finalE = Math.min(
          nextStart,
          Math.max(finalS + cap.words.length * 40, Math.max(targetE, activeEnd))
        );
        cap.startMs = finalS;
        cap.endMs = finalE;
        cap.words = distributeSpanByWeight(cap.words, finalS, finalE);
      }
    }
  }

  // 5) Preserve Gemini's readable 1.0s-2.2s beats! Only split if BOTH long (>= 1900ms) AND far over ceiling
  const profile = resolvePacingProfile(pacingMode, customMaxWords, maxWordsPerCaption);
  const finalCaptions = [];
  const splitFn = typeof groupWordsFn === 'function' ? groupWordsFn : groupWordsIntoCaptions;
  const softMaxWords = pacingMode === 'reels' ? Math.max(6, profile.maxWords + 3) : profile.maxWords + 2;
  const softMaxChars = pacingMode === 'reels' ? Math.max(42, profile.maxChars + 18) : profile.maxChars + 14;

  for (const cap of rawAssembled) {
    const cleanCapWords = cap.words.map(({ text, startMs, endMs }) => ({
      text,
      startMs,
      endMs,
    }));
    const flatText = cleanCapWords.map((w) => w.text).join(' ');
    const flatLen = flatText.length;
    const capDur = cap.endMs - cap.startMs;

    if (
      capDur >= 1900 &&
      (cleanCapWords.length > softMaxWords || flatLen > softMaxChars)
    ) {
      const splitCaps = splitFn(cleanCapWords, {
        pacingMode,
        customMaxWords,
        maxWordsPerCaption: profile.maxWords,
        maxCharsPerLine,
        maxLines,
        strictCeiling: true,
        pauseSplitMs: 220,
      });
      const normHero = cap.heroText
        ? cap.heroText.replace(/[.,،!?؟]+$/g, '').trim().toLowerCase()
        : null;
      for (const sc of splitCaps) {
        const scFlat = sc.words.map((w) => w.text).join(' ').toLowerCase();
        const keepsHero = Boolean(normHero && scFlat.includes(normHero));
        finalCaptions.push({
          ...sc,
          ...(keepsHero ? { heroText: cap.heroText, heroRank: cap.heroRank } : {}),
        });
      }
    } else {
      finalCaptions.push({
        id: finalCaptions.length + 1,
        startMs: cap.startMs,
        endMs: cap.endMs,
        text: formatCaptionLines(cleanCapWords, maxLines, maxCharsPerLine),
        words: cleanCapWords,
        ...(cap.heroText ? { heroText: cap.heroText, heroRank: cap.heroRank } : {}),
      });
    }
  }

  return finalCaptions.map((c, idx) => ({ ...c, id: idx + 1 }));
}

function encodeCompressedMp3Base64(audioPath) {
  const tempMp3 = path.join(
    os.tmpdir(),
    `darija_gemini_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.mp3`
  );
  try {
    execFileSync(
      resolveFfmpegBin(),
      ['-y', '-v', 'error', '-i', audioPath, '-ar', '16000', '-ac', '1', '-b:a', '32k', '-f', 'mp3', tempMp3],
      { encoding: 'utf8' }
    );
    return fs.readFileSync(tempMp3).toString('base64');
  } finally {
    fs.rmSync(tempMp3, { force: true });
  }
}

async function callGeminiEndpoint({
  apiKey,
  model,
  parts,
  timeoutMs = PRIMARY_TIMEOUT_MS,
  thinkingBudget = 512,
}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const generationConfig = {
    responseMimeType: 'application/json',
    temperature: 0.1,
    maxOutputTokens: 8192,
  };
  if (typeof thinkingBudget === 'number' && Number.isFinite(thinkingBudget) && thinkingBudget >= 0) {
    generationConfig.thinkingConfig = { thinkingBudget };
  }

  const res = await fetch(url, {
    method: 'POST',
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig,
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const err = new Error(`Gemini API HTTP ${res.status} (${model}): ${bodyText.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error(`Gemini API returned empty content (${model})`);
  }
  return JSON.parse(rawText);
}

function extractCaptionsArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (Array.isArray(parsed?.captions)) return parsed.captions;
  if (Array.isArray(parsed?.segments)) return parsed.segments;
  return null;
}

/**
 * Find uncovered active-speech intervals >= 1100ms where RMS speech energy > -34 dB
 * and zero captions overlap.
 */
export function findUncoveredSpeechGaps(
  captions,
  activeIntervals = [],
  rmsFrames = [],
  { minGapMs = 1100, thresholdDb = -34, maxGaps = 4 } = {}
) {
  const uncovered = [];
  const capRanges = (captions || []).map((c) => ({
    startMs: Math.max(0, c.startMs - 120),
    endMs: c.endMs + 120,
  }));

  for (const iv of activeIntervals) {
    let pieces = [{ startMs: iv.startMs, endMs: iv.endMs }];
    for (const cr of capRanges) {
      const nextPieces = [];
      for (const p of pieces) {
        if (cr.endMs <= p.startMs || cr.startMs >= p.endMs) {
          nextPieces.push(p);
        } else {
          if (cr.startMs > p.startMs) {
            nextPieces.push({ startMs: p.startMs, endMs: cr.startMs });
          }
          if (cr.endMs < p.endMs) {
            nextPieces.push({ startMs: cr.endMs, endMs: p.endMs });
          }
        }
      }
      pieces = nextPieces;
    }

    for (const p of pieces) {
      if (p.endMs - p.startMs >= minGapMs) {
        const peakDb =
          rmsFrames && rmsFrames.length > 0
            ? maxDbInRange(rmsFrames, p.startMs, p.endMs)
            : -20;
        if (peakDb > thresholdDb) {
          uncovered.push({ startMs: p.startMs, endMs: p.endMs, peakDb: +peakDb.toFixed(1) });
        }
      }
    }
  }

  uncovered.sort((a, b) => a.startMs - b.startMs);
  return uncovered.slice(0, maxGaps);
}

/**
 * Deterministic post-check: recover any spoken jump-cut / transition >= 1.1s
 * that was dropped by Gemini or Whisper, and splice recovered captions chronologically.
 */
export async function recoverMissingSpeechGaps({
  captions,
  wavPath,
  vadSegments = [],
  rmsFrames = null,
  activeIntervals = null,
  totalDurationMs = 0,
  language = 'darija',
  script = 'arabic',
  brandKeywords = [],
  apiKey = null,
  geminiSpeedMode = 'fast',
  pacingMode = 'reels',
  customMaxWords = 3,
  maxWordsPerCaption = null,
  maxCharsPerLine = 24,
  maxLines = 1,
  transcribeSliceFn = null,
  groupWordsFn = null,
}) {
  let resolvedRms = rmsFrames;
  if (!resolvedRms && wavPath && fs.existsSync(wavPath)) {
    const samples = readWavInt16Samples(wavPath);
    resolvedRms = computeRmsFrames50ms(samples, 16000);
  }
  const resolvedActive =
    activeIntervals ||
    computeActiveSpeechIntervals({
      rmsFrames: resolvedRms || [],
      vadSegments,
      thresholdDb: -34,
    });

  const gaps = findUncoveredSpeechGaps(captions, resolvedActive, resolvedRms || [], {
    minGapMs: 1100,
    thresholdDb: -34,
    maxGaps: 4,
  });

  if (gaps.length === 0) {
    return { captions, recoveredGaps: [] };
  }

  const resolvedKey = resolveGeminiApiKey(apiKey);
  const ffmpegBin = resolveFfmpegBin();
  const recoveredGaps = [];
  let workingCaptions = captions.map((c) => ({
    ...c,
    words: c.words.map((w) => ({ ...w })),
  }));

  for (const gap of gaps) {
    const sliceStartMs = Math.max(0, gap.startMs - 150);
    const sliceEndMs =
      totalDurationMs > 0 ? Math.min(totalDurationMs, gap.endMs + 150) : gap.endMs + 150;
    const tempWav = path.join(
      os.tmpdir(),
      `darija_gap_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.wav`
    );

    let recoveredText = '';
    try {
      if (wavPath && fs.existsSync(wavPath)) {
        execFileSync(
          ffmpegBin,
          [
            '-y',
            '-v',
            'error',
            '-ss',
            (sliceStartMs / 1000).toFixed(3),
            '-to',
            (sliceEndMs / 1000).toFixed(3),
            '-i',
            wavPath,
            '-ar',
            '16000',
            '-ac',
            '1',
            '-c:a',
            'pcm_s16le',
            tempWav,
          ],
          { encoding: 'utf8' }
        );
      }

      if (typeof transcribeSliceFn === 'function') {
        recoveredText = String((await transcribeSliceFn({ gap, sliceWav: tempWav })) || '').trim();
      } else if (resolvedKey && fs.existsSync(tempWav)) {
        const base64Audio = encodeCompressedMp3Base64(tempWav);
        const cleanBrands = Array.isArray(brandKeywords)
          ? brandKeywords.map((b) => String(b || '').trim()).filter(Boolean)
          : [];
        const slicePrompt = [
          `Transcribe ONLY the exact spoken words in this short audio slice (language hint: ${language}).`,
          getScriptInstruction(language),
          ...(cleanBrands.length > 0
            ? [`Preserve exact brand spellings: ${cleanBrands.join(', ')}.`]
            : []),
          'Return strictly valid JSON: { "text": string }.',
        ].join('\n');

        const parsed = await callGeminiEndpoint({
          apiKey: resolvedKey,
          model: geminiSpeedMode === 'fast' ? FAST_MODEL : ACCURATE_MODEL,
          parts: [
            { text: slicePrompt },
            { inlineData: { mimeType: 'audio/mp3', data: base64Audio } },
          ],
          timeoutMs: 20000,
          thinkingBudget: 512,
        });
        recoveredText = String(parsed?.text || '').trim();
      }
    } catch (err) {
      console.warn(`[recoverMissingSpeechGaps] Failed for ${gap.startMs}-${gap.endMs}ms:`, err.message);
    } finally {
      fs.rmSync(tempWav, { force: true });
    }

    if (script === 'latin' && recoveredText) {
      recoveredText = sanitizeStrayArabiziDigits(recoveredText);
    }
    const tokens = recoveredText.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;

    const weightedWords = distributeSpanByWeight(
      tokens.map((t) => ({ text: t })),
      gap.startMs,
      gap.endMs
    );

    const profile = resolvePacingProfile(pacingMode, customMaxWords, maxWordsPerCaption);
    const splitFn = typeof groupWordsFn === 'function' ? groupWordsFn : groupWordsIntoCaptions;
    const flatRecoveredLen = tokens.join(' ').length;

    const newCaps =
      weightedWords.length > profile.maxWords || flatRecoveredLen > profile.maxChars
        ? splitFn(weightedWords, {
            pacingMode,
            customMaxWords,
            maxWordsPerCaption: profile.maxWords,
            maxCharsPerLine,
            maxLines,
            strictCeiling: true,
            pauseSplitMs: 220,
          })
        : [
            {
              id: 0,
              startMs: weightedWords[0].startMs,
              endMs: weightedWords[weightedWords.length - 1].endMs,
              text: formatCaptionLines(weightedWords, maxLines, maxCharsPerLine),
              words: weightedWords,
            },
          ];

    workingCaptions.push(...newCaps);
    recoveredGaps.push({
      startMs: gap.startMs,
      endMs: gap.endMs,
      text: tokens.join(' '),
    });
  }

  workingCaptions.sort((a, b) => a.startMs - b.startMs);
  workingCaptions = workingCaptions.map((c, idx) => ({ ...c, id: idx + 1 }));

  return { captions: workingCaptions, recoveredGaps };
}

/**
 * Audio-first transcription & natural phrase grouping using Gemini REST API,
 * aligned back onto local Whisper word anchors + Silero VAD/RMS speech windows.
 */
export async function cleanupWithGemini({
  captions,
  whisperWords = [],
  vadSegments = [],
  rmsFrames = [],
  activeIntervals = null,
  durationMs = 0,
  audioPath = null,
  language = 'darija',
  script = 'arabic',
  mode = 'audio',
  apiKey = null,
  model = null,
  geminiSpeedMode = 'accurate',
  brandKeywords = [],
  pacingMode = 'reels',
  customMaxWords = 3,
  maxWordsPerCaption = null,
  maxCharsPerLine = 24,
  maxLines = 1,
  groupWordsFn = null,
  dualWhisper = false,
}) {
  const resolvedKey = resolveGeminiApiKey(apiKey);
  if (!resolvedKey) {
    throw new Error('GEMINI_API_KEY not found in options, environment, or .env');
  }

  const tStart = performance.now();
  const inferredDur =
    durationMs ||
    (captions.length > 0 ? captions[captions.length - 1].endMs : 0);

  let resolvedRms = rmsFrames;
  if ((!resolvedRms || resolvedRms.length === 0) && audioPath && fs.existsSync(audioPath)) {
    const samples = readWavInt16Samples(audioPath);
    resolvedRms = computeRmsFrames50ms(samples, 16000);
  }
  const resolvedActive =
    activeIntervals ||
    computeActiveSpeechIntervals({
      rmsFrames: resolvedRms || [],
      vadSegments,
      thresholdDb: -34,
    });

  const parts = [
    {
      text: buildAudioFirstPrompt({
        captions,
        whisperWords,
        vadSegments: resolvedActive.length > 0 ? resolvedActive : vadSegments,
        durationMs: inferredDur,
        language,
        script,
        mode,
        brandKeywords,
        pacingMode,
        customMaxWords,
        maxWordsPerCaption,
        maxLines,
      }),
    },
  ];

  if (mode === 'audio' && audioPath && fs.existsSync(audioPath)) {
    const base64Audio = encodeCompressedMp3Base64(audioPath);
    parts.push({
      inlineData: {
        mimeType: 'audio/mp3',
        data: base64Audio,
      },
    });
  }

  const requestedModel =
    model && model !== 'gemini-3.8-flash' && model !== 'gemini-3.5-flash-lite'
      ? model
      : geminiSpeedMode === 'fast'
        ? FAST_MODEL
        : ACCURATE_MODEL;
  let activeModel = requestedModel;
  const activeThinkingBudget = geminiSpeedMode === 'fast' ? 512 : 1024;
  let fallbackReason = null;
  let parsed;

  try {
    parsed = await callGeminiEndpoint({
      apiKey: resolvedKey,
      model: activeModel,
      parts,
      timeoutMs: PRIMARY_TIMEOUT_MS,
      thinkingBudget: activeThinkingBudget,
    });
  } catch (err) {
    const isRetryable =
      err.status === 429 ||
      err.status === 404 ||
      err.status === 503 ||
      err.status === 500 ||
      err.status === 502 ||
      err.status === 504 ||
      err.name === 'TimeoutError' ||
      err.name === 'AbortError';
    if (isRetryable && activeModel !== FALLBACK_MODEL) {
      const reasonDetail = err.status ? `HTTP ${err.status}` : err.name || err.message;
      fallbackReason = `${activeModel} failed (${reasonDetail}); retried with ${FALLBACK_MODEL}`;
      console.warn(`[gemini-cleanup] ${fallbackReason}`);
      activeModel = FALLBACK_MODEL;
      parsed = await callGeminiEndpoint({
        apiKey: resolvedKey,
        model: activeModel,
        parts,
        timeoutMs: FALLBACK_TIMEOUT_MS,
        thinkingBudget: 512,
      });
    } else {
      throw err;
    }
  }

  let rawCaptions = extractCaptionsArray(parsed);

  if (!Array.isArray(rawCaptions) || rawCaptions.length === 0) {
    throw new Error('Gemini returned empty or invalid captions array');
  }

  // Post-validation guard for Darija: retry ONCE if phonetic French-in-Arabic, romanized Darija, macrons, or glued mixed tokens appear
  if (language === 'darija') {
    const invalidReason = validateDarijaArabicOutput(rawCaptions, whisperWords);
    if (invalidReason) {
      console.warn(`[gemini-cleanup] Validation failed (${invalidReason}); retrying once.`);
      const retryParts = [
        {
          text:
            'CORRECTION REQUIRED: Write Moroccan Darija in Arabic script AND write ALL French/English/brand words in proper Latin script with French accents. NEVER spell French words in Arabic letters and NEVER romanize Darija.\n\n' +
            parts[0].text,
        },
        ...parts.slice(1),
      ];
      const retryParsed = await callGeminiEndpoint({
        apiKey: resolvedKey,
        model: activeModel,
        parts: retryParts,
        timeoutMs: FALLBACK_TIMEOUT_MS,
        thinkingBudget: activeThinkingBudget,
      });
      const retryCaptions = extractCaptionsArray(retryParsed);
      if (!Array.isArray(retryCaptions) || retryCaptions.length === 0) {
        throw new Error(`Gemini retry failed (${invalidReason})`);
      }
      const retryInvalid = validateDarijaArabicOutput(retryCaptions, whisperWords);
      if (retryInvalid) {
        throw new Error(`Gemini output rejected after retry (${retryInvalid})`);
      }
      rawCaptions = retryCaptions;
    }
  }

  const alignedCaptions = alignCleanedCaptionsToLocalWords(
    rawCaptions,
    whisperWords,
    vadSegments,
    inferredDur,
    {
      script,
      pacingMode,
      customMaxWords,
      maxWordsPerCaption,
      maxLines,
      maxCharsPerLine,
      rmsFrames: resolvedRms,
      activeIntervals: resolvedActive,
      groupWordsFn,
      dualWhisper,
    }
  );

  const latencySec = +((performance.now() - tStart) / 1000).toFixed(4);
  console.log(
    `[gemini-cleanup] Answered by ${activeModel} (${mode}/${geminiSpeedMode}) in ${latencySec}s -> ${alignedCaptions.length} captions`
  );

  return {
    captions: alignedCaptions,
    words: alignedCaptions.flatMap((c) => c.words),
    modelUsed: activeModel,
    latencySec,
    fallbackReason,
    rmsFrames: resolvedRms,
    activeIntervals: resolvedActive,
  };
}
