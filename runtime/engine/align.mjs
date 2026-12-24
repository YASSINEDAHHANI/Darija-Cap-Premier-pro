/**
 * Local CTC forced alignment: known transcript + audio -> exact word timings.
 *
 * Uses Meta's omniASR-CTC-300M (Apache-2.0, INT8 ONNX, DirectML or CPU). Its character vocabulary
 * covers Arabic AND Latin letters, so one pass aligns code-switched Darija/French/English.
 *
 * The text comes from the speech recognizer; this module only decides WHEN each word is spoken:
 *  - every letter is matched through a cross-script phonetic class (b/p/ب/پ share evidence),
 *  - silent letters may be skipped at a small cost,
 *  - digits are aligned using their most likely spoken form (Darija or French/English),
 *  - word edges are snapped to the real acoustic energy between neighbouring words.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RUNTIME_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ALIGN_MODEL_PATH = path.join(RUNTIME_ROOT, 'models', 'omniasr-ctc-300m-v2.int8.onnx');
export const ALIGN_TOKENS_PATH = path.join(RUNTIME_ROOT, 'models', 'omniasr-ctc-300m-v2.tokens.txt');

const SAMPLE_RATE = 16000;
const FRAME_MS = 20; // wav2vec2 stride (320 samples)
const BLANK_ID = 0;
const ENERGY_STEP_MS = 10;
const SKIP_PENALTY = 3.2;
const NEG = -1e9;

// Letters that sound alike (or that recognizers swap) across Arabic and Latin script.
const PHONETIC_CLASSES = [
  'aàâáاأآىةeéèêëإ',
  'iîïíyيىئeéèêë',
  'oôóuùûúüwوؤ',
  'bpبپ',
  'vfڤف',
  'tdتطدضث',
  'kqcقكگg',
  'gjغجگڭ',
  'szcçصسزذظث',
  'rغرg',
  'lل',
  'mمنn',
  'nنمñ',
  'hهحخة',
  'xخكس',
  'jشجژ',
  'cش',
  "عءأaا'",
];

const VOWELISH = new Set([..."aàâáeéèêëiîïíoôóuùûúüyh'-اىيوةهءأإآئؤعs"]);

let sessionPromise = null;
let vocab = null;

export function isAlignerInstalled() {
  return fs.existsSync(ALIGN_MODEL_PATH) && fs.existsSync(ALIGN_TOKENS_PATH);
}

function loadVocab() {
  if (vocab) return vocab;
  vocab = new Map();
  for (const line of fs.readFileSync(ALIGN_TOKENS_PATH, 'utf8').split(/\r?\n/)) {
    const cut = line.lastIndexOf(' ');
    if (cut < 1) continue;
    const id = Number(line.slice(cut + 1));
    if (Number.isInteger(id)) vocab.set(line.slice(0, cut), id);
  }
  return vocab;
}

/**
 * CPU by default. DirectML is ~2.5x faster here but intermittently wedges the process on exit
 * (an unkillable node.exe that keeps its memory), so it is opt-in: DARIJACAP_ALIGN_DEVICE=gpu.
 */
async function createSession(ort) {
  const base = { graphOptimizationLevel: 'all', logSeverityLevel: 3 };
  if (process.platform === 'win32' && process.env.DARIJACAP_ALIGN_DEVICE === 'gpu') {
    try {
      const session = await ort.InferenceSession.create(ALIGN_MODEL_PATH, {
        ...base,
        executionProviders: ['dml'],
        enableMemPattern: false,
        executionMode: 'sequential',
      });
      await session.run({
        [session.inputNames[0]]: new ort.Tensor('float32', new Float32Array(SAMPLE_RATE), [1, SAMPLE_RATE]),
      });
      return { ort, session, device: 'gpu' };
    } catch {
      // No usable DirectML device: fall through to CPU.
    }
  }
  const session = await ort.InferenceSession.create(ALIGN_MODEL_PATH, {
    ...base,
    executionProviders: ['cpu'],
    intraOpNumThreads: Math.max(2, Math.min(16, Math.floor(os.cpus().length / 2))),
  });
  return { ort, session, device: 'cpu' };
}

async function getSession() {
  if (!sessionPromise) {
    sessionPromise = import('onnxruntime-node').then((mod) => createSession(mod.default ?? mod));
    sessionPromise.catch(() => {
      sessionPromise = null;
    });
  }
  return sessionPromise;
}

export async function alignerDevice() {
  return (await getSession()).device;
}

export async function releaseAligner() {
  if (!sessionPromise) return;
  const { session } = await sessionPromise;
  sessionPromise = null;
  await session.release?.();
}

/** Run the acoustic model on Int16 samples -> per-frame log-probabilities. */
export async function computeEmissions(int16) {
  const { ort, session } = await getSession();
  const n = Math.max(int16.length, 800);
  const x = new Float32Array(n);
  let mean = 0;
  for (let i = 0; i < int16.length; i++) mean += int16[i];
  mean /= int16.length || 1;
  let variance = 0;
  for (let i = 0; i < int16.length; i++) variance += (int16[i] - mean) ** 2;
  const std = Math.sqrt(variance / (int16.length || 1)) || 1;
  for (let i = 0; i < int16.length; i++) x[i] = (int16[i] - mean) / std;

  const out = await session.run({
    [session.inputNames[0]]: new ort.Tensor('float32', x, [1, n]),
  });
  const logits = out[session.outputNames[0]];
  const [, frames, classes] = logits.dims;
  const data = Float32Array.from(logits.data);
  for (let t = 0; t < frames; t++) {
    const base = t * classes;
    let max = -Infinity;
    for (let c = 0; c < classes; c++) if (data[base + c] > max) max = data[base + c];
    let sum = 0;
    for (let c = 0; c < classes; c++) sum += Math.exp(data[base + c] - max);
    const norm = max + Math.log(sum);
    for (let c = 0; c < classes; c++) data[base + c] -= norm;
  }
  return { data, frames, classes };
}

/** Greedy CTC decode: independent evidence of what was spoken (used for diagnostics). */
export function greedyDecode({ data, frames, classes }) {
  const inverse = new Map([...loadVocab()].map(([tok, id]) => [id, tok]));
  let prev = -1;
  let out = '';
  for (let t = 0; t < frames; t++) {
    let best = 0;
    for (let c = 1; c < classes; c++) {
      if (data[t * classes + c] > data[t * classes + best]) best = c;
    }
    if (best !== prev && best > 3) out += inverse.get(best) ?? '';
    prev = best;
  }
  return out;
}

// --- Spoken forms of digits --------------------------------------------------------------

const DARIJA_ONES = ['صفر', 'واحد', 'جوج', 'تلاتة', 'ربعة', 'خمسة', 'ستة', 'سبعة', 'تمنية', 'تسعود', 'عشرة',
  'حداش', 'طناش', 'تلطاش', 'ربعطاش', 'خمسطاش', 'سطاش', 'سبعطاش', 'تمنطاش', 'تسعطاش'];
const DARIJA_TENS = ['', '', 'عشرين', 'تلاتين', 'ربعين', 'خمسين', 'ستين', 'سبعين', 'تمانين', 'تسعين'];
const DARIJA_HUNDREDS = ['', 'مية', 'ميتين', 'تلتمية', 'ربعمية', 'خمسمية', 'ستمية', 'سبعمية', 'تمنمية', 'تسعمية'];
const FR_ONES = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf', 'dix', 'onze',
  'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix sept', 'dix huit', 'dix neuf'];
const FR_TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre vingt', 'quatre vingt'];

function darijaNumber(n) {
  if (n < 20) return DARIJA_ONES[n];
  if (n < 100) {
    const ones = n % 10;
    return ones ? `${DARIJA_ONES[ones]} و ${DARIJA_TENS[Math.floor(n / 10)]}` : DARIJA_TENS[n / 10];
  }
  if (n < 1000) {
    const rest = n % 100;
    return DARIJA_HUNDREDS[Math.floor(n / 100)] + (rest ? ` و ${darijaNumber(rest)}` : '');
  }
  if (n < 1e6) {
    const k = Math.floor(n / 1000);
    const rest = n % 1000;
    const head = k === 1 ? 'ألف' : k === 2 ? 'ألفين' : `${darijaNumber(k)} ألف`;
    return head + (rest ? ` و ${darijaNumber(rest)}` : '');
  }
  return `${darijaNumber(Math.floor(n / 1e6))} مليون`;
}

function frenchNumber(n) {
  if (n < 20) return FR_ONES[n];
  if (n < 100) {
    const t = Math.floor(n / 10);
    const base = t === 7 || t === 9 ? (t - 1) * 10 : t * 10;
    const rest = n - base;
    return FR_TENS[t] + (rest ? ` ${FR_ONES[rest]}` : '');
  }
  if (n < 1000) {
    const h = Math.floor(n / 100);
    const rest = n % 100;
    return `${h > 1 ? `${FR_ONES[h]} ` : ''}cent${rest ? ` ${frenchNumber(rest)}` : ''}`;
  }
  if (n < 1e6) {
    const k = Math.floor(n / 1000);
    const rest = n % 1000;
    return `${k > 1 ? `${frenchNumber(k)} ` : ''}mille${rest ? ` ${frenchNumber(rest)}` : ''}`;
  }
  return `${frenchNumber(Math.floor(n / 1e6))} million`;
}

/** Candidate spoken forms of one display token; a single entry when it has no digits. */
export function spokenVariants(text) {
  const latinDigits = String(text).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
  if (!/\d/.test(latinDigits)) return [latinDigits];
  const expand = (toWords) =>
    latinDigits
      .replace(/(\d)[\s.,](?=\d{3}\b)/g, '$1')
      .replace(/%/g, toWords === frenchNumber ? ' pour cent' : ' فالمية')
      .replace(/\d+/g, (d) => (Number(d) < 1e9 ? ` ${toWords(Number(d))} ` : ''));
  return [expand(darijaNumber), expand(frenchNumber)];
}

// --- Trellis ----------------------------------------------------------------------------

function phoneticUnits(text) {
  const v = loadVocab();
  const units = [];
  const clean = text.toLowerCase().normalize('NFC').replace(/[\u064B-\u065F\u0670\u0640]/g, '');
  for (const ch of clean) {
    if (!/[\p{L}']/u.test(ch)) continue;
    const ids = new Map();
    const own = v.get(ch);
    if (own !== undefined) ids.set(own, 0);
    for (const cls of PHONETIC_CLASSES) {
      if (!cls.includes(ch)) continue;
      for (const alt of cls) {
        const id = v.get(alt);
        if (id !== undefined && !ids.has(id)) ids.set(id, -0.7);
      }
    }
    if (ids.size === 0) continue;
    units.push({ ch, ids: [...ids], optional: VOWELISH.has(ch) });
  }
  return units;
}

function viterbi(emissions, units) {
  const { data, frames, classes } = emissions;
  const L = units.length;
  const S = 2 * L + 1;
  if (L === 0 || frames < 1) return null;

  const unitScore = new Float32Array(L * frames);
  for (let t = 0; t < frames; t++) {
    for (let u = 0; u < L; u++) {
      let best = NEG;
      for (const [id, bias] of units[u].ids) {
        const s = data[t * classes + id] + bias;
        if (s > best) best = s;
      }
      unitScore[t * L + u] = Math.max(best, -14);
    }
  }

  let prev = new Float64Array(S).fill(NEG);
  let cur = new Float64Array(S);
  const back = new Uint8Array(S * frames);
  prev[0] = Math.max(data[BLANK_ID], -14);
  prev[1] = unitScore[0];
  const skipCost = (u) => (units[u].optional ? SKIP_PENALTY * 0.45 : SKIP_PENALTY * 1.6);

  for (let t = 1; t < frames; t++) {
    const blank = Math.max(data[t * classes + BLANK_ID], -14);
    for (let s = 0; s < S; s++) {
      let best = prev[s];
      let move = 0;
      const consider = (from, cost) => {
        if (from >= 0 && prev[from] - cost > best) {
          best = prev[from] - cost;
          move = s - from;
        }
      };
      consider(s - 1, 0);
      if (s & 1) {
        const u = s >> 1;
        // unit -> unit directly; identical neighbours need a blank between them
        if (u > 0 && units[u - 1].ch !== units[u].ch) consider(s - 2, 0);
        if (u > 0) consider(s - 3, skipCost(u - 1)); // blank before the skipped unit
        if (u > 1) consider(s - 4, skipCost(u - 1)); // unit before the skipped unit
      } else if (s >= 2) {
        consider(s - 2, skipCost((s >> 1) - 1));
      }
      cur[s] = best + (s & 1 ? unitScore[t * L + (s >> 1)] : blank);
      back[t * S + s] = move;
    }
    [prev, cur] = [cur, prev];
  }

  let s = prev[S - 1] >= prev[S - 2] ? S - 1 : S - 2;
  const total = prev[s];
  if (total <= NEG / 2) return null;
  const first = new Int32Array(L).fill(-1);
  const last = new Int32Array(L).fill(-1);
  const sum = new Float64Array(L);
  const count = new Int32Array(L);
  for (let t = frames - 1; t >= 0; t--) {
    if (s & 1) {
      const u = s >> 1;
      first[u] = t;
      if (last[u] < 0) last[u] = t;
      sum[u] += unitScore[t * L + u];
      count[u]++;
    }
    if (t > 0) s -= back[t * S + s];
  }
  return { total, first, last, sum, count };
}

// --- Energy envelope ---------------------------------------------------------------------

export function energyEnvelope(int16) {
  const step = (SAMPLE_RATE * ENERGY_STEP_MS) / 1000;
  const n = Math.ceil(int16.length / step);
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i * step - step / 2);
    const b = Math.min(int16.length, (i + 1) * step + step / 2);
    let sum = 0;
    for (let j = a; j < b; j++) sum += int16[j] * int16[j];
    db[i] = 10 * Math.log10(sum / Math.max(1, b - a) / (32768 * 32768) + 1e-10);
  }
  const sorted = Float32Array.from(db).sort();
  const floor = sorted[Math.floor(n * 0.08)] ?? -80;
  const peak = sorted[Math.floor(n * 0.95)] ?? -20;
  return { db, threshold: Math.min(peak - 12, Math.max(floor + 9, peak - 32)) };
}

/**
 * Decide where one word stops and the next begins, between the last sound of the left word
 * and the first sound of the right one. A real silence yields a gap, otherwise a shared edge.
 */
function splitBetween(env, leftMs, rightMs) {
  const a = Math.max(0, Math.round(leftMs / ENERGY_STEP_MS));
  const b = Math.min(env.db.length - 1, Math.round(rightMs / ENERGY_STEP_MS));
  if (b <= a) return [rightMs, rightMs];

  let best = null;
  let runStart = -1;
  for (let i = a; i <= b + 1; i++) {
    const silent = i <= b && env.db[i] < env.threshold;
    if (silent && runStart < 0) runStart = i;
    if (!silent && runStart >= 0) {
      if (!best || i - runStart > best[1] - best[0]) best = [runStart, i];
      runStart = -1;
    }
  }
  if (best && best[1] - best[0] >= 6) {
    return [best[0] * ENERGY_STEP_MS, best[1] * ENERGY_STEP_MS];
  }

  // Continuous speech: CTC fires slightly after the true onset, so favour the quietest
  // point in the later part of the interval.
  let edge = b;
  let low = Infinity;
  for (let i = a; i <= b; i++) {
    const bias = ((b - i) / (b - a)) * 6;
    if (env.db[i] + bias < low) {
      low = env.db[i] + bias;
      edge = i;
    }
  }
  return [edge * ENERGY_STEP_MS, edge * ENERGY_STEP_MS];
}

function onsetBefore(env, ms, maxBackMs) {
  let i = Math.min(env.db.length - 1, Math.round(ms / ENERGY_STEP_MS));
  const stop = Math.max(0, i - Math.round(maxBackMs / ENERGY_STEP_MS));
  while (i > stop && env.db[i - 1] >= env.threshold) i--;
  return i * ENERGY_STEP_MS;
}

function offsetAfter(env, ms, maxAheadMs) {
  let i = Math.min(env.db.length - 1, Math.round(ms / ENERGY_STEP_MS));
  const stop = Math.min(env.db.length - 1, i + Math.round(maxAheadMs / ENERGY_STEP_MS));
  while (i < stop && env.db[i + 1] >= env.threshold) i++;
  return (i + 1) * ENERGY_STEP_MS;
}

/**
 * A word cannot last 2 s. When unrecognized speech surrounds it, its letters get scattered over
 * that speech; keep only the densest cluster so the word is not shown before it is spoken.
 */
function compactSpan(heard) {
  let part = heard;
  while (part.length > 0) {
    const span = [part[0][0], part[part.length - 1][1]];
    if ((span[1] - span[0]) * FRAME_MS <= 450 + part.length * 110) return span;
    let cut = 0;
    let widest = 300 / FRAME_MS;
    for (let i = 1; i < part.length; i++) {
      const gap = part[i][0] - part[i - 1][1];
      if (gap > widest) {
        widest = gap;
        cut = i;
      }
    }
    if (!cut) return span;
    part = cut > part.length / 2 ? part.slice(0, cut) : part.slice(cut);
  }
  return null;
}

/**
 * Align a list of display words to one audio chunk.
 * Returns [{ text, startMs, endMs, score }] in chunk-local time. `score` is the mean
 * log-probability of the word's letters (about -1 = clearly heard, below -6 = not heard).
 */
export async function alignWords(int16, texts) {
  const words = texts.map((t) => String(t || '').trim()).filter(Boolean);
  if (words.length === 0) return [];
  const emissions = await computeEmissions(int16);
  const env = energyEnvelope(int16);

  const variants = words.map(spokenVariants);
  const chosen = variants.map((v) => v[0]);
  const build = () => {
    const units = [];
    const spans = chosen.map((spoken) => {
      const from = units.length;
      units.push(...phoneticUnits(spoken));
      return [from, units.length];
    });
    return { units, spans };
  };

  let plan = build();
  let path_ = viterbi(emissions, plan.units);
  for (let w = 0; w < words.length; w++) {
    for (const alt of variants[w].slice(1)) {
      const keep = chosen[w];
      chosen[w] = alt;
      const altPlan = build();
      const altPath = viterbi(emissions, altPlan.units);
      if (altPath && (!path_ || altPath.total > path_.total)) {
        plan = altPlan;
        path_ = altPath;
      } else {
        chosen[w] = keep;
      }
    }
  }
  // More text than this audio can hold was made up by the recognizer: report every word as unheard.
  if (!path_) return words.map((text) => ({ text, startMs: 0, endMs: 0, score: -14 }));

  const chunkMs = (int16.length / SAMPLE_RATE) * 1000;
  const raw = words.map((text, w) => {
    const [from, to] = plan.spans[w];
    let sum = 0;
    let n = 0;
    const heard = [];
    for (let u = from; u < to; u++) {
      if (path_.first[u] < 0) {
        sum -= plan.units[u].optional ? 0 : 8;
        n += plan.units[u].optional ? 0 : 1;
        continue;
      }
      heard.push([path_.first[u], path_.last[u]]);
      sum += path_.sum[u] / path_.count[u];
      n++;
    }
    const span = compactSpan(heard);
    return { text, a: span && span[0] * FRAME_MS, b: span && (span[1] + 1) * FRAME_MS, score: n ? sum / n : -14 };
  });

  // Tokens without alignable letters (stray symbols) borrow a sliver next to their neighbour.
  for (let i = 0; i < raw.length; i++) {
    if (raw[i].a !== null) continue;
    const prevB = i > 0 ? raw[i - 1].b : 0;
    const next = raw.slice(i + 1).find((r) => r.a !== null);
    raw[i].a = prevB;
    raw[i].b = Math.min(prevB + 60, next ? Math.max(prevB, next.a) : chunkMs);
  }

  const out = raw.map((r) => ({ text: r.text, startMs: r.a, endMs: r.b, score: +r.score.toFixed(2) }));
  out[0].startMs = onsetBefore(env, raw[0].a, 200);
  for (let i = 0; i + 1 < out.length; i++) {
    if (raw[i + 1].a - raw[i].b > 500) {
      // Pause or unrecognized speech in between: each word keeps only its own sound.
      out[i].endMs = offsetAfter(env, raw[i].b, 250);
      out[i + 1].startMs = Math.max(out[i].endMs, onsetBefore(env, raw[i + 1].a, 200));
      continue;
    }
    const [leftEnd, rightStart] = splitBetween(env, raw[i].b - FRAME_MS / 2, raw[i + 1].a);
    out[i].endMs = leftEnd;
    out[i + 1].startMs = rightStart;
  }
  const tail = out[out.length - 1];
  tail.endMs = offsetAfter(env, raw[raw.length - 1].b, 350);

  let cursor = 0;
  for (const w of out) {
    w.startMs = Math.max(cursor, Math.round(w.startMs));
    w.endMs = Math.min(Math.round(chunkMs), Math.max(w.startMs + 40, Math.round(w.endMs)));
    if (w.endMs <= w.startMs) w.startMs = Math.max(0, w.endMs - 40);
    cursor = w.endMs;
  }
  return out;
}
