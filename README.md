# Darija-Cap-Premier-pro

Offline captions for Premiere Pro (Windows): Moroccan Darija in Arabic script, French and English in Latin script.

## Not included in this repository

- `runtime/models/`: `fihria-asr-1.7b-Q4_K_M.gguf`, `mmproj-fihria-asr-1.7b-BF16.gguf`, `omniasr-ctc-300m-v2.int8.onnx`, `omniasr-ctc-300m-v2.tokens.txt`, `ggml-large-v3-turbo-q5_0.bin`, `ggml-medium-darija-q5_0.bin`, `ggml-silero-v6.2.0.bin`
- `runtime/bin/llama/` (llama.cpp, win-vulkan-x64) and `runtime/bin/whisper/` (whisper.cpp)
- The After Effects `.mogrt` templates in `runtime/presets/hero/` and `runtime/presets/base/`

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
