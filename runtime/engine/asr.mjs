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

const RUNTIME_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const bin = (...p) => path.join(RUNTIME_ROOT, 'bin', ...p);
const model = (name) => path.join(RUNTIME_ROOT, 'models', name);

export const LLAMA_SERVER = bin('llama', 'llama-server.exe');
export const FIHRIA_MODEL = model('fihria-asr-1.7b-Q4_K_M.gguf');
export const FIHRIA_MMPROJ = model('mmproj-fihria-asr-1.7b-BF16.gguf');
export const WHISPER_CLI = bin('whisper', 'whisper-cli.exe');
export const WHISPER_TURBO = model('ggml-large-v3-turbo-q5_0.bin');
export const WHISPER_DARIJA = model('ggml-medium-darija-q5_0.bin');

export const isFihriaInstalled = () => [LLAMA_SERVER, FIHRIA_MODEL, FIHRIA_MMPROJ].every((f) => fs.existsSync(f));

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

async function startFihria({ gpu = true } = {}) {
  const port = await freePort();
  const args = [
    '-m', FIHRIA_MODEL, '--mmproj', FIHRIA_MMPROJ, '--jinja',
    '-c', '8192', '-np', '1', '--host', '127.0.0.1', '--port', String(port),
    ...(gpu ? ['-ngl', '99'] : ['-ngl', '0', '--no-mmproj-offload']),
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
export const stripLanguageTag = (raw) => raw.replace(ASR_OUTPUT, '').replace(/<\|[^|]*\|>|<asr_text>/g, '').trim();

/** Open the Darija recognizer; the returned `transcribe` handles one <=30s Int16 slice. */
export async function openFihria() {
  let server;
  let device = 'gpu';
  try {
    server = await startFihria({ gpu: true });
  } catch {
    device = 'cpu';
    server = await startFihria({ gpu: false });
  }
  return {
    name: 'fihrIA-ASR 1.7B',
    device,
    close: server.stop,
    async transcribe(int16) {
      const seconds = int16.length / 16000;
      const res = await fetch(`${server.base}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(180000),
        body: JSON.stringify({
          temperature: 0,
          // ~8 tokens/s of speech is already fast; the cap stops runaway decoding.
          max_tokens: Math.min(512, Math.ceil(40 + seconds * 14)),
          messages: [
            { role: 'system', content: '' },
            {
              role: 'user',
              content: [{ type: 'input_audio', input_audio: { data: writeWav(null, int16).toString('base64'), format: 'wav' } }],
            },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Local Darija model error ${res.status}: ${(await res.text()).slice(0, 200)}`);
      const raw = (await res.json()).choices?.[0]?.message?.content ?? '';
      return collapseLoops(stripLanguageTag(raw));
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
