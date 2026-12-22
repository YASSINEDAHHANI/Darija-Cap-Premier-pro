/**
 * DarijaCap transcription engine. 100% local, no network, no API key.
 *
 *   media -> 16 kHz mono -> speech detection -> speech recognition (what was said)
 *         -> CTC forced alignment (when each word was said) -> sentence segmentation -> captions
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { alignerDevice, alignWords, energyEnvelope, isAlignerInstalled, releaseAligner } from './align.mjs';
import { isFihriaInstalled, openFihria, whisperTranscribe } from './asr.mjs';
import {
  applyBrandKeywords,
  applyLoanwordDictionary,
  assignHeroStyles,
  fixDarijaWordSpelling,
  readWavInt16Samples,
  sanitizeStrayArabiziDigits,
  transliterateDarijaWord,
} from './darija-utils.mjs';
import { buildCaptions, coreOf, resolvePacingProfile, segmentWords } from './segment.mjs';

const RUNTIME_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VAD_CLI = path.join(RUNTIME_ROOT, 'bin', 'whisper', 'whisper-vad-speech-segments.exe');
const VAD_MODEL = path.join(RUNTIME_ROOT, 'models', 'ggml-silero-v6.2.0.bin');
const RATE = 16000;

const TARGET_CHUNK_MS = 14000;
const MAX_CHUNK_MS = 24000;
const CHUNK_PAD_MS = 160;
const NATURAL_CUT_MS = 650;
const UNHEARD_WORD_SCORE = -8.5; // no acoustic trace of the word at all
// Second-chance text must match the audio clearly, above all a lone word: models invent those.
const RECOVERED_SCORE = -5;
const RECOVERED_LONE_SCORE = -2.5;
const UNHEARD_CHUNK_SCORE = -7;
const MIN_MISSED_SPEECH_MS = 600;

function resolveMediaBinary(name) {
  const exe = `${name}.exe`;
  const local = path.join(RUNTIME_ROOT, 'bin', exe);
  if (fs.existsSync(local)) return local;
  if (spawnSync(exe, ['-version'], { windowsHide: true }).status === 0) return exe;
  const winget = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Packages');
  if (fs.existsSync(winget)) {
    for (const pkg of fs.readdirSync(winget).filter((d) => /ffmpeg/i.test(d))) {
      for (const sub of fs.readdirSync(path.join(winget, pkg))) {
        const candidate = path.join(winget, pkg, sub, 'bin', exe);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  throw new Error(`${name} was not found. Install FFmpeg or place ${exe} in runtime/bin.`);
}

function decodeAudio(input, tmpDir) {
  const wav = path.join(tmpDir, 'input_16k.wav');
  execFileSync(
    resolveMediaBinary('ffmpeg'),
    ['-y', '-v', 'error', '-i', input, '-vn', '-ar', String(RATE), '-ac', '1', '-c:a', 'pcm_s16le', wav],
    { windowsHide: true }
  );
  return { wav, pcm: readWavInt16Samples(wav) };
}

const toSample = (ms) => Math.max(0, Math.round((ms * RATE) / 1000));
const slicePcm = (pcm, startMs, endMs) => pcm.slice(toSample(startMs), Math.min(pcm.length, toSample(endMs)));

/** Silero VAD speech regions, or energy-based regions when the VAD binary is unavailable. */
function detectSpeech(wav, pcm, durationMs) {
  if (fs.existsSync(VAD_CLI) && fs.existsSync(VAD_MODEL)) {
    const res = spawnSync(
      VAD_CLI,
      ['-np', '-vt', '0.35', '-vsd', '200', '-vspd', '120', '-vp', '60', '-vm', VAD_MODEL, '-f', wav],
      { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
    );
    if (res.status === 0) {
      const regions = [];
      for (const m of `${res.stdout}\n${res.stderr}`.matchAll(/start\s*=\s*([\d.]+),\s*end\s*=\s*([\d.]+)/g)) {
        const startMs = Math.round(Number(m[1]) * 10);
        const endMs = Math.min(durationMs, Math.round(Number(m[2]) * 10));
        if (endMs > startMs) regions.push({ startMs, endMs });
      }
      return regions;
    }
  }
  return energyRegions(pcm, 0, durationMs, 250);
}

function energyRegions(pcm, startMs, endMs, mergeMs) {
  const { db, threshold } = energyEnvelope(slicePcm(pcm, startMs, endMs));
  const regions = [];
  db.forEach((v, i) => {
    if (v < threshold) return;
    const at = startMs + i * 10;
    const last = regions[regions.length - 1];
    if (last && at - last.endMs <= mergeMs) last.endMs = at + 10;
    else regions.push({ startMs: at, endMs: at + 10 });
  });
  return regions.filter((r) => r.endMs - r.startMs >= 80);
}

/** Group speech into recognizer-sized chunks, always cutting inside silence when there is any. */
export function planChunks(regions, pcm, durationMs) {
  const pieces = [];
  for (const r of regions) {
    let { startMs } = r;
    while (r.endMs - startMs > MAX_CHUNK_MS) {
      const from = startMs + 10000;
      const { db } = energyEnvelope(slicePcm(pcm, from, from + 9000));
      let low = Infinity;
      let at = 0;
      for (let i = 10; i < db.length - 10; i++) {
        let sum = 0;
        for (let k = -8; k <= 8; k++) sum += db[i + k];
        if (sum < low) {
          low = sum;
          at = i;
        }
      }
      pieces.push({ startMs, endMs: from + at * 10, hardCut: true });
      startMs = from + at * 10;
    }
    pieces.push({ startMs, endMs: r.endMs });
  }

  const groups = [];
  for (const p of pieces) {
    const cur = groups[groups.length - 1];
    const gap = cur ? p.startMs - cur.endMs : Infinity;
    const merged = cur ? p.endMs - cur.startMs : Infinity;
    const roomy = merged <= TARGET_CHUNK_MS && gap < 2000;
    const tightJoin = merged <= MAX_CHUNK_MS && gap < NATURAL_CUT_MS;
    if (cur && !cur.hardCut && (roomy || tightJoin)) {
      cur.endMs = p.endMs;
      cur.hardCut = p.hardCut;
    } else {
      groups.push({ ...p });
    }
  }
  return groups.map((g, i) => {
    const prevEnd = i > 0 ? groups[i - 1].endMs : 0;
    const nextStart = i + 1 < groups.length ? groups[i + 1].startMs : durationMs;
    return {
      startMs: Math.max((prevEnd + g.startMs) / 2, g.startMs - CHUNK_PAD_MS, 0),
      endMs: Math.min((g.endMs + nextStart) / 2, g.endMs + CHUNK_PAD_MS, durationMs),
    };
  });
}

// Subtitle credits that Whisper-family models invent over silence or music.
const STOCK_HALLUCINATION =
  /نانسي قنقر|اشتركوا? في القناة|ترجمة\s*[:و]|sous-titr(?:es|age).*(?:amara|soustitreur|radio-canada|st'? ?501)|amara\.org|thanks? (?:you )?for watching|merci d'avoir regardé/i;

/**
 * Text -> display tokens. A token never mixes scripts: a Darija prefix glued to a French word
 * ("بséance", "الpack") is separated so each on-screen clip can stay purely RTL or LTR.
 */
export function tokenize(text) {
  return text
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, '')
    .replace(/’/g, "'")
    .replace(/([\u0600-\u06FF])(?=[A-Za-zÀ-ÿ])/g, '$1 ')
    .replace(/([A-Za-zÀ-ÿ])(?=[\u0621-\u064A])/g, '$1 ')
    .replace(/(\d)(?=[\u0621-\u064A])/g, '$1 ')
    .replace(/([\u0621-\u064A])(?=\d)/g, '$1 ')
    .replace(/(\d)\s+(?=\d{3}(?!\d))/g, '$1')
    .split(/\s+/)
    .reduce((out, tok) => {
      if (!tok) return out;
      // The bare article "ال" before a Latin word has no spoken form of its own.
      if (/^[A-Za-zÀ-ÿ]/.test(tok) && out.at(-1) === 'ال') out.pop();
      if (coreOf(tok)) out.push(tok);
      else if (out.length && /^[.,،؛:!?؟…%€$]+$/.test(tok)) out[out.length - 1] += tok;
      return out;
    }, [])
    .map(matchPunctuation);
}

/** Arabic marks belong on Arabic words and Latin marks on Latin ones: "plusieurs،" -> "plusieurs,". */
function matchPunctuation(token) {
  const [from, to] = /[\u0621-\u064A]/.test(token) ? [',;?', '،؛؟'] : /[A-Za-zÀ-ÿ]/.test(token) ? ['،؛؟', ',;?'] : ['', ''];
  return [...token].map((ch) => (from.includes(ch) ? to[from.indexOf(ch)] : ch)).join('');
}

function cleanTokens(text, { language, whisper, fixSpelling, customDictionary, brandKeywords }) {
  let words = tokenize(text).map((t) => ({ text: t, startMs: 0, endMs: 0 }));
  if (language === 'darija') {
    if (whisper && fixSpelling) words = words.map((w) => ({ ...w, text: fixDarijaWordSpelling(w.text) }));
    if (whisper || Object.keys(customDictionary).length > 0) {
      words = applyLoanwordDictionary(words, customDictionary, brandKeywords);
    }
  }
  return applyBrandKeywords(words, brandKeywords).map((w) => w.text);
}

async function timeWords(pcm, chunk, tokens) {
  const aligned = await alignWords(slicePcm(pcm, chunk.startMs, chunk.endMs), tokens);
  const mean = aligned.reduce((s, w) => s + w.score, 0) / (aligned.length || 1);
  if (mean < UNHEARD_CHUNK_SCORE) return { kept: [], dropped: aligned.map((w) => w.text) };
  const kept = [];
  const dropped = [];
  for (const w of aligned) {
    if (w.score < UNHEARD_WORD_SCORE) dropped.push(w.text);
    else kept.push({ ...w, startMs: Math.round(chunk.startMs + w.startMs), endMs: Math.round(chunk.startMs + w.endMs) });
  }
  return { kept, dropped };
}

/** Speech the recognizer skipped: voiced regions that no aligned word covers. */
export function findMissedSpeech(words, regions) {
  const missed = [];
  for (const r of regions) {
    let cursor = r.startMs;
    const inside = words.filter((w) => w.endMs > r.startMs && w.startMs < r.endMs);
    for (const w of [...inside, { startMs: r.endMs, endMs: r.endMs }]) {
      if (w.startMs - cursor >= MIN_MISSED_SPEECH_MS) missed.push({ startMs: cursor, endMs: w.startMs });
      cursor = Math.max(cursor, w.endMs);
    }
  }
  return missed;
}

function srtTime(ms) {
  const p = (n, w = 2) => String(Math.floor(n)).padStart(w, '0');
  return `${p(ms / 3600000)}:${p((ms / 60000) % 60)}:${p((ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

const toSrt = (captions) =>
  captions.map((c) => `${c.id}\n${srtTime(c.startMs)} --> ${srtTime(c.endMs)}\n${c.text}\n`).join('\n');

export async function transcribeDarija(inputMediaPath, options = {}) {
  const {
    language = 'darija',
    script = 'arabic',
    customDictionary = {},
    brandKeywords = [],
    pacingMode = 'reels',
    customMaxWords = 3,
    maxLines = 1,
    continuousCaptions = true,
    fixDarijaSpelling = true,
    autoHeroFx = true,
    heroIntensity = 'med',
    activeHeroStyles = [],
    onProgress = null,
  } = options;
  const notify = (stage, detail = '') => onProgress?.(stage, detail);

  if (!isAlignerInstalled()) {
    throw new Error('Word-timing model is missing from runtime/models (omniasr-ctc-300m-v2).');
  }
  const started = performance.now();
  const timings = {};
  const lap = (name, since) => {
    timings[name] = +((performance.now() - since) / 1000).toFixed(2);
  };
  const jobs = path.join(RUNTIME_ROOT, 'tmp', 'jobs');
  fs.mkdirSync(jobs, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(jobs, 'job-'));
  const warnings = [];
  let recognizer = null;

  try {
    let t = performance.now();
    notify('Listening for speech...');
    const { wav, pcm } = decodeAudio(path.resolve(inputMediaPath), tmpDir);
    const durationMs = Math.round((pcm.length / RATE) * 1000);
    const regions = detectSpeech(wav, pcm, durationMs);
    const chunks = planChunks(regions, pcm, durationMs);
    lap('speechDetection', t);

    const useFihria = language === 'darija' && isFihriaInstalled();
    if (language === 'darija' && !useFihria) {
      warnings.push('Darija model not installed: using Whisper, French words may be written in Arabic letters.');
    }
    const cleaning = { language, whisper: !useFihria, fixSpelling: fixDarijaSpelling, customDictionary, brandKeywords };

    t = performance.now();
    let detectedLanguage = language;
    let transcribeSlices;
    if (useFihria && chunks.length > 0) {
      notify('Loading Darija model...');
      recognizer = await openFihria();
      transcribeSlices = async (slices, label) => {
        const texts = [];
        for (const [i, slice] of slices.entries()) {
          notify(label, `${i + 1}/${slices.length}`);
          texts.push(await recognizer.transcribe(slice));
        }
        return texts;
      };
    } else {
      transcribeSlices = async (slices, label) => {
        if (slices.length === 0) return [];
        notify(label, `${slices.length}`);
        const out = whisperTranscribe(slices, { language, tmpDir });
        detectedLanguage = out.detectedLanguage ?? detectedLanguage;
        return out.texts;
      };
    }

    const texts = await transcribeSlices(chunks.map((c) => slicePcm(pcm, c.startMs, c.endMs)), 'Transcribing...');
    lap('recognition', t);

    t = performance.now();
    let words = [];
    const droppedWords = [];
    const place = async (chunk, text) => {
      if (!text || STOCK_HALLUCINATION.test(text)) return [];
      const tokens = cleanTokens(text, cleaning);
      if (tokens.length === 0) return [];
      const { kept, dropped } = await timeWords(pcm, chunk, tokens);
      droppedWords.push(...dropped);
      return kept;
    };
    for (const [i, chunk] of chunks.entries()) {
      notify('Timing words...', `${i + 1}/${chunks.length}`);
      words.push(...(await place(chunk, texts[i])));
    }

    // Second chance for speech that produced no words (quick phrases next to a pause).
    const missed = findMissedSpeech(words, regions).map((m) => ({
      startMs: Math.max(0, m.startMs - 80),
      endMs: Math.min(durationMs, m.endMs + 80),
    }));
    const recoveredTexts = await transcribeSlices(missed.map((m) => slicePcm(pcm, m.startMs, m.endMs)), 'Checking gaps...');
    const recovered = [];
    for (const [i, m] of missed.entries()) {
      const placed = await place(m, recoveredTexts[i]);
      const minScore = placed.length > 1 ? RECOVERED_SCORE : RECOVERED_LONE_SCORE;
      const found = placed.filter(
        (w) => w.score >= minScore && !words.some((x) => x.startMs < w.endMs - 40 && x.endMs > w.startMs + 40)
      );
      if (found.length > 0) recovered.push({ ...m, text: found.map((w) => w.text).join(' ') });
      words.push(...found);
    }
    words.sort((a, b) => a.startMs - b.startMs);
    for (let i = 1; i < words.length; i++) {
      words[i].startMs = Math.max(words[i].startMs, words[i - 1].endMs);
      words[i].endMs = Math.max(words[i].endMs, words[i].startMs + 20);
    }
    lap('alignment', t);

    if (language === 'darija' && script !== 'arabic') {
      words = words.map((w) => {
        const text = transliterateDarijaWord(w.text, script);
        return { ...w, text: script === 'latin' ? sanitizeStrayArabiziDigits(text) : text };
      });
    }

    const profile = resolvePacingProfile(pacingMode, customMaxWords);
    let captions = buildCaptions(segmentWords(words, { profile, brandKeywords }), {
      maxLines,
      maxCharsPerLine: maxLines === 2 ? Math.max(16, Math.ceil(profile.maxChars * 0.6)) : profile.maxChars,
      continuous: continuousCaptions,
      durationMs,
    });
    captions = assignHeroStyles(captions, { autoHeroFx, heroIntensity, activeHeroStyles, brandKeywords });

    const totalRuntimeSec = +((performance.now() - started) / 1000).toFixed(2);
    return {
      words: captions.flatMap((c) => c.words),
      captions,
      srt: toSrt(captions),
      stats: {
        durationSec: +(durationMs / 1000).toFixed(2),
        totalRuntimeSec,
        speedX: +(durationMs / 1000 / totalRuntimeSec).toFixed(1),
        timings,
        language,
        detectedLanguage,
        script,
        pacingMode,
        recognizer: recognizer ? `${recognizer.name} (${recognizer.device})` : 'whisper.cpp',
        aligner: chunks.length > 0 && words.length > 0 ? `omniASR-CTC (${await alignerDevice()})` : null,
        chunkCount: chunks.length,
        droppedWords,
        recovered,
        warnings,
      },
    };
  } finally {
    recognizer?.close();
    await releaseAligner().catch(() => {});
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [input, outBase, language = 'darija'] = process.argv.slice(2);
  if (!input) {
    console.error('Usage: node transcribe.mjs <media> [outBase] [language]');
    process.exit(1);
  }
  const result = await transcribeDarija(input, { language });
  if (outBase) {
    fs.writeFileSync(`${outBase}.json`, JSON.stringify(result, null, 2), 'utf8');
    fs.writeFileSync(`${outBase}.srt`, result.srt, 'utf8');
  }
  for (const c of result.captions) {
    console.log(`${(c.startMs / 1000).toFixed(2)}-${(c.endMs / 1000).toFixed(2)}  ${c.text.replace('\n', ' / ')}`);
  }
  console.log(JSON.stringify(result.stats));
}
