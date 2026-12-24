# Darija-Cap-Premier-pro

Offline captions for Premiere Pro (Windows): Moroccan Darija in Arabic script, French and English in Latin script.

## Not included in this repository

- `runtime/models/`: `fihria-asr-1.7b-Q8_0.gguf`, `fihria-asr-1.7b-Q4_K_M.gguf`, `mmproj-fihria-asr-1.7b-BF16.gguf`, `omniasr-ctc-300m-v2.int8.onnx`, `omniasr-ctc-300m-v2.tokens.txt`, `ggml-large-v3-turbo-q5_0.bin`, `ggml-medium-darija-q5_0.bin`, `ggml-silero-v6.2.0.bin`
- `runtime/bin/llama/` (llama.cpp, win-vulkan-x64) and `runtime/bin/whisper/` (whisper.cpp)
- The After Effects `.mogrt` templates in `runtime/presets/hero/` and `runtime/presets/base/`

## Speech model

Two versions of the Darija model can be installed. The engine picks one by itself:

| File | Used when |
|---|---|
| `fihria-asr-1.7b-Q8_0.gguf` | a graphics card has at least 4 GB free (fewer word errors) |
| `fihria-asr-1.7b-Q4_K_M.gguf` | it has at least 3 GB free, or there is no graphics card and the CPU does the work |

Only the 4-bit file is published ready to use. The 8-bit one is made from the published BF16 file with llama.cpp:
`llama-quantize fihria-asr-1.7b-BF16.gguf fihria-asr-1.7b-Q8_0.gguf Q8_0`

## Hero effect timing

Each Hero effect starts before its word by the time it needs to become readable. To adjust one, add an entry to `hero` in `runtime/presets/presets.json`, for example `{ "id": "esmerald", "leadInMs": 260 }`. The id is the file name in lower case, with dashes for spaces.

## Build and test

```
cd runtime/engine
npm install
npm test

cd ../../plugin
npm install
npm run build
npm test
```
