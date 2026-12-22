import fs from 'node:fs';
import { transcribeDarija } from './transcribe.mjs';

function emit(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

async function main() {
  const configPath = process.argv[2];
  if (!configPath || !fs.existsSync(configPath)) {
    emit({ type: 'error', message: 'Missing or invalid job config JSON path.' });
    process.exit(1);
  }

  const job = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  const { wavPath, options = {} } = job;

  try {
    const result = await transcribeDarija(wavPath, {
      ...options,
      pacingMode: options.pacingMode || 'reels',
      customMaxWords:
        typeof options.customMaxWords === 'number' ? options.customMaxWords : 3,
      onProgress: (stage, detail) => {
        emit({ type: 'progress', stage, detail });
      },
    });
    emit({ type: 'result', data: result });
  } catch (err) {
    emit({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }
}

main();
