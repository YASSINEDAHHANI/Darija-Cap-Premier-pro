/**
 * Local speech recognition backends. Nothing here leaves the machine: the Darija model runs in a
 * private llama-server bound to 127.0.0.1 that lives only for the duration of one job.
 *
 *  - Darija (code-switched): fihrIA-ASR 1.7B. Darija in Arabic script, French/English in Latin script.
 *  - Other languages, or when fihrIA is not installed: whisper.cpp.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { levenshtein } from './darija-utils.mjs';
import { coreOf } from './segment.mjs';

const RUNTIME_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = (...p) => path.join(RUNTIME_ROOT, 'bin', ...p);
const model = (name) => path.join(RUNTIME_ROOT, 'models', name);

export const LLAMA_SERVER = bin('llama', 'llama-server.exe');
// 8-bit makes fewer word errors than 4-bit and is just as practical on a GPU; without one, 4-bit is faster.
export const FIHRIA_8BIT = model('fihria-asr-1.7b-Q8_0.gguf');
export const FIHRIA_4BIT = model('fihria-asr-1.7b-Q4_K_M.gguf');
// What each needs (3.1 / 2.4 GB) plus room for Premiere: an overfull GPU is slower than the CPU.
const GPU_MIB_FOR_8BIT = 4000;
const GPU_MIB_FOR_4BIT = 3000;
export const FIHRIA_MMPROJ = model('mmproj-fihria-asr-1.7b-BF16.gguf');
export const WHISPER_CLI = bin('whisper', 'whisper-cli.exe');
export const WHISPER_TURBO = model('ggml-large-v3-turbo-q5_0.bin');
export const WHISPER_DARIJA = model('ggml-medium-darija-q5_0.bin');

const installed = (files) => files.filter((f) => fs.existsSync(f));
export const isFihriaInstalled = () =>
  installed([LLAMA_SERVER, FIHRIA_MMPROJ]).length === 2 && installed([FIHRIA_8BIT, FIHRIA_4BIT]).length > 0;

export function writeWav(file, int16) {
  const head = Buffer.alloc(44);
  const bytes = int16.length * 2;
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + bytes, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(16000, 24);
  head.writeUInt32LE(32000, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(bytes, 40);
  const wav = Buffer.concat([head, Buffer.from(int16.buffer, int16.byteOffset, bytes)]);
  if (file) fs.writeFileSync(file, wav);
  return wav;
}

/** Collapse decoder loops: any 1-6 word phrase repeated more than `max` times in a row. */
export function collapseLoops(text, max = 2) {
  const words = text.split(/\s+/).filter(Boolean);
  for (let size = 6; size >= 1; size--) {
    for (let i = 0; i + size * (max + 1) <= words.length; ) {
      let repeats = 1;
      const same = (at) => {
        for (let k = 0; k < size; k++) if (words[i + k] !== words[at + k]) return false;
        return true;
      };
      while (i + size * (repeats + 1) <= words.length && same(i + size * repeats)) repeats++;
      if (repeats > max) words.splice(i + size, size * (repeats - 1));
      i++;
    }
  }
  return words.join(' ');
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

// Integrated graphics report plenty of (shared) memory but run this model slower than the CPU.
const GRAPHICS_CARD = /NVIDIA|GeForce|Quadro|Radeon.*\b(?:RX|R9|VII|Pro)\b|Arc.*\b[AB]\d{3}/i;

/** The graphics card with the most free memory in `llama-server --list-devices`, or null. */
export function pickGraphicsCard(listing) {
  return [...String(listing).matchAll(/^\s*(\w+): (.+) \(\d+ MiB, (\d+) MiB free\)/gm)]
    .map(([, id, name, free]) => ({ id, name, freeMiB: Number(free) }))
    .filter((d) => GRAPHICS_CARD.test(d.name))
    .reduce((best, d) => (best && best.freeMiB >= d.freeMiB ? best : d), null);
}

function findGraphicsCard() {
  const res = spawnSync(LLAMA_SERVER, ['--list-devices'], { cwd: path.dirname(LLAMA_SERVER), encoding: 'utf8', windowsHide: true, timeout: 15000 });
  return pickGraphicsCard(`${res.stdout}\n${res.stderr}`);
}

/** What to try, best first. Premiere may be using most of the card, so there is always a way down. */
export function planAttempts(weights, card) {
  const [eightBit, fourBit] = [FIHRIA_8BIT, FIHRIA_4BIT].map((f) => (weights.includes(f) ? f : null));
  const free = card?.freeMiB ?? 0;
  const onCard = [free >= GPU_MIB_FOR_8BIT && eightBit, free >= GPU_MIB_FOR_4BIT && fourBit];
  return [...onCard.filter(Boolean).map((file) => ({ file, device: card.id })), { file: fourBit ?? eightBit, device: 'none' }];
}

// One 24 s slice is about 330 tokens of audio, at most 512 of text, plus the keywords.
const CONTEXT_TOKENS = 2048;
// Under 0.1 s there is no word to hear, and the server refuses an empty recording.
const MIN_SLICE_SAMPLES = 1600;
// Speech has about 15 letters per second, fast speech 20.
const MAX_LETTERS_PER_SEC = 30;

async function startFihria({ file, device }) {
  const port = await freePort();
  const args = [
    '-m', file, '--mmproj', FIHRIA_MMPROJ, '--jinja',
    '-c', String(CONTEXT_TOKENS), '-np', '1', '--host', '127.0.0.1', '--port', String(port),
    '--device', device, ...(device === 'none' ? ['-ngl', '0', '--no-mmproj-offload'] : ['-ngl', '99']),
  ];
  const proc = spawn(LLAMA_SERVER, args, { cwd: path.dirname(LLAMA_SERVER), windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  let exited = false;
  proc.stderr.on('data', (d) => {
    log = (log + d).slice(-4000);
  });
  proc.on('error', (e) => {
    exited = true;
    log += e.message;
  });
  proc.on('exit', () => {
    exited = true;
  });
  const stop = () => {
    if (!exited) proc.kill();
  };
  process.once('exit', stop);

  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline && !exited) {
    const ok = await fetch(`${base}/health`).then((r) => r.ok, () => false);
    if (ok) return { base, stop };
    await new Promise((r) => setTimeout(r, 150));
  }
  stop();
  throw new Error(`Local Darija model did not start: ${log.split(/\r?\n/).filter(Boolean).slice(-2).join(' ')}`);
}

// The tag runs straight into the text ("language Darijaplusieurs séances"), so match names exactly.
const LANG_NAMES = 'Darija|Arabic|French|English|Spanish|Italian|German|Portuguese|Dutch|Turkish|None';
const ASR_OUTPUT = new RegExp(`^\\s*language\\s+(?:(?:${LANG_NAMES})(?:,\\s*)?)+\\s*(?:<asr_text>)?`);

/**
 * One reading of a slice: its words, each with the model's confidence (log-probability) in the
 * pieces it was written from. Works on bytes because a piece may hold only part of a letter.
 */
export function parseReading(pieces) {
  const raw = Buffer.concat(pieces.map((p) => Buffer.from(p.bytes))).toString('utf8');
  let tagBytes = Buffer.byteLength(raw.match(ASR_OUTPUT)?.[0] ?? '');
  const words = [];
  let word = null;
  for (const { bytes, logprob } of pieces) {
    let counted = null;
    for (const byte of bytes) {
      if (tagBytes > 0) {
        tagBytes--;
      } else if (byte <= 32) {
        word = null;
      } else {
        if (!word) words.push((word = { bytes: [], confidence: [] }));
        word.bytes.push(byte);
        if (counted !== word) word.confidence.push(logprob);
        counted = word;
      }
    }
  }
  return words.map((w) => ({ text: Buffer.from(w.bytes).toString('utf8'), confidence: w.confidence }));
}

const textOf = (words) => words.map((w) => w.text).join(' ');
export const textOfReading = (words) => collapseLoops(textOf(words));

/**
 * False for a whole sentence made up over a short noise. A phrase repeated endlessly does not count
 * against a reading: the loop is collapsed later and the rest of the text is good.
 */
export const isPlausible = (words, seconds) => textOfReading(words).length <= 5 + seconds * MAX_LETTERS_PER_SEC;

/** A word as it sounds, whatever way it is spelled. */
const spokenKey = (text) =>
  text.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u0640\u064B-\u065F\u0670]/g, '')
    .replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^\p{L}\p{N}%]/gu, '');

// Costs for lining up two readings. "corps" and "cours" are one word heard in two ways.
const SAME = 0;
const SIMILAR = 6;
const UNPAIRED = 10;
const DIFFERENT = 11;
const wordDistance = (x, y) =>
  x === y ? SAME : levenshtein(x, y) <= Math.max(x.length, y.length) * 0.4 ? SIMILAR : DIFFERENT;

/** Mean confidence in words [from, to), and if asked in what follows: doubt about a missing word shows there. */
function confidenceIn(words, from, to, withNext) {
  const next = withNext ? (words[to]?.confidence.slice(0, 1) ?? []) : [];
  const pieces = [...words.slice(from, to).flatMap((w) => w.confidence), ...next];
  return pieces.length ? pieces.reduce((sum, p) => sum + p, 0) / pieces.length : -0.7;
}

const SWITCH_MARGIN = 0.05;
const MAX_SWITCH_WORDS = 4; // a longer difference is a made-up sentence, not a better reading

/** The first reading, corrected where the second one heard or spelled something else and is surer of it. */
export function mergeReadings(first, second) {
  const [n, m] = [first.length, second.length];
  const keys = second.map((w) => spokenKey(w.text));
  const apart = first.map((w) => keys.map((key) => wordDistance(spokenKey(w.text), key)));
  // Cost of lining up everything from (i, j) to the end, so that the walk below goes forward.
  const cost = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n; i >= 0; i--) {
    for (let j = m; j >= 0; j--) {
      if (i === n || j === m) cost[i][j] = (n - i + m - j) * UNPAIRED;
      else cost[i][j] = Math.min(cost[i + 1][j + 1] + apart[i][j], cost[i + 1][j] + UNPAIRED, cost[i][j + 1] + UNPAIRED);
    }
  }
  const out = [];
  let i = 0;
  let j = 0;
  const facing = () => i < n && j < m && cost[i][j] === cost[i + 1][j + 1] + apart[i][j];
  const isPair = () => facing() && apart[i][j] <= SIMILAR;
  while (i < n || j < m) {
    const [fromA, fromB] = [i, j];
    const onePair = isPair();
    if (onePair) {
      i++;
      j++;
    } else {
      while ((i < n || j < m) && !isPair()) {
        const both = facing();
        const onlyFirst = !both && i < n && cost[i][j] === cost[i + 1][j] + UNPAIRED;
        if (both || onlyFirst) i++;
        if (!onlyFirst) j++;
      }
    }
    const words = [first.slice(fromA, i), second.slice(fromB, j)];
    const sameSpelling = coreOf(textOf(words[0])) === coreOf(textOf(words[1]));
    const surer = confidenceIn(second, fromB, j, !onePair) > confidenceIn(first, fromA, i, !onePair) + SWITCH_MARGIN;
    out.push(...words[!sameSpelling && surer && Math.max(i - fromA, j - fromB) <= MAX_SWITCH_WORDS ? 1 : 0]);
  }
  return out;
}

async function askFihria(base, int16, context) {
  const seconds = int16.length / 16000;
  const res = await fetch(`${base}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(180000),
    body: JSON.stringify({
      temperature: 0,
      logprobs: true,
      // ~8 tokens/s of speech is already fast; the cap stops runaway decoding.
      max_tokens: Math.min(512, Math.ceil(40 + seconds * 14)),
      messages: [
        { role: 'system', content: context },
        {
          role: 'user',
          content: [{ type: 'input_audio', input_audio: { data: writeWav(null, int16).toString('base64'), format: 'wav' } }],
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Local Darija model error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const words = parseReading((await res.json()).choices?.[0]?.logprobs?.content ?? []);
  return isPlausible(words, seconds) ? words : [];
}

/**
 * Open the Darija recognizer; the returned `read` gives the words of one <=30s Int16 slice.
 * `keywords` (brands, product names) are given to the model as context: it then recognizes and
 * spells them right instead of guessing.
 */
export async function openFihria({ keywords = [] } = {}) {
  const attempts = planAttempts(installed([FIHRIA_8BIT, FIHRIA_4BIT]), findGraphicsCard());
  let server = null;
  let used;
  const startNext = async () => {
    server?.stop();
    server = null;
    while (!server) {
      used = attempts.shift();
      try {
        server = await startFihria(used);
      } catch (err) {
        if (attempts.length === 0) throw err;
      }
    }
  };
  await startNext();
  const context = keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 40).join(', ');
  return {
    get name() {
      return `fihrIA-ASR 1.7B ${used.file === FIHRIA_8BIT ? '8-bit' : '4-bit'}`;
    },
    get device() {
      return used.device === 'none' ? 'cpu' : 'gpu';
    },
    close: () => server?.stop(),
    async read(int16, { useContext = true } = {}) {
      if (int16.length < MIN_SLICE_SAMPLES) return [];
      for (;;) {
        try {
          return await askFihria(server.base, int16, useContext ? context : '');
        } catch (err) {
          // Premiere can take the GPU away in the middle of a job: carry on with the next option.
          if (attempts.length === 0) throw err;
          await startNext();
        }
      }
    },
  };
}

/** Transcribe many slices with one whisper.cpp process (the model is loaded once). */
export function whisperTranscribe(slices, { language, tmpDir }) {
  const darija = language === 'darija';
  const files = slices.map((pcm, i) => {
    const file = path.join(tmpDir, `slice_${i}.wav`);
    writeWav(file, pcm);
    return file;
  });
  const res = spawnSync(
    WHISPER_CLI,
    [
      '-m', darija ? WHISPER_DARIJA : WHISPER_TURBO,
      '-l', darija ? 'ar' : language,
      '-np', '-nt', '-ojf', '-sns', '-mc', '0',
      ...files.flatMap((f) => ['-of', f]),
      ...files,
    ],
    { encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024 }
  );
  if (res.status !== 0) throw new Error(`whisper-cli failed (${res.status}): ${String(res.stderr).slice(-300)}`);
  let detectedLanguage = null;
  const texts = files.map((f) => {
    const json = JSON.parse(fs.readFileSync(`${f}.json`, 'utf8').replace(/\uFFFD/g, ''));
    detectedLanguage ??= json.result?.language ?? null;
    const text = (json.transcription || []).map((s) => s.text).join(' ');
    return collapseLoops(text.replace(/[[(*♪][^\])*♪]*[\])*♪]/g, ' ').replace(/\s+/g, ' ').trim());
  });
  return { texts, detectedLanguage };
}
