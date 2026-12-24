// Opens the graphics the plugin generates and checks what Premiere will read from them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { load } from "./load.mjs";

const { buildNativeMogrtBytes, NATIVE_BASE_STYLES } = await load("js/lib/nativeMogrtBuilder.ts");
const template = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "runtime", "presets", "native", "_template.mogrt");

function unzip(buf) {
  const out = {};
  let at = buf.readUInt32LE(buf.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])) + 16);
  while (buf.readUInt32LE(at) === 0x02014b50) {
    const [method, size, nameLen, extra, comment, local] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20), buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32), buf.readUInt32LE(at + 42)];
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    out[buf.toString("utf8", at + 46, at + 46 + nameLen)] = method ? zlib.inflateRawSync(raw) : raw;
    at += 46 + nameLen + extra + comment;
  }
  return out;
}

function open(opts) {
  const { bytes, cacheKey } = buildNativeMogrtBytes(template, { style: NATIVE_BASE_STYLES[0], ...opts }, fs, zlib);
  const outer = unzip(Buffer.from(bytes));
  const xml = zlib.gunzipSync(Object.values(unzip(outer["project.prgraphic"]))[0]).toString("utf8");
  const source = Buffer.from(xml.match(/<Name>Source Text<\/Name>[\s\S]*?BinaryHash="[^"]*">([^<]*)</)[1], "base64");
  const text = JSON.parse(source.toString("utf16le", 8).replace(/\0+$/, ""));
  return { cacheKey, xml, definition: JSON.parse(outer["definition.json"].toString("utf8")), text: text.mTextParam };
}

test("the graphic has the sequence's own frame, so Premiere does not shrink it", () => {
  for (const [frameWidth, frameHeight] of [[1080, 1920], [2160, 3840], [1920, 1080]]) {
    const { xml, definition } = open({ text: "", defaultText: "تعرف", isRTL: true, frameWidth, frameHeight });
    const rects = [...xml.matchAll(/<FrameRect>([^<]*)</g)].map((m) => m[1]);
    assert.equal(rects.length, 3);
    for (const r of rects) assert.equal(r, `0,0,${frameWidth},${frameHeight}`);
    for (const info of Object.values(definition.sourceInfoLocalized)) assert.deepEqual(info.framesize.size, { x: frameWidth, y: frameHeight });
  }
});

test("exact text, direction, shaping and size are baked in", () => {
  const ar = open({ defaultText: "كيفاش", isRTL: true, fontPostScript: "Cairo-Bold", fontSize: 145, letterHeight: 104 });
  assert.equal(ar.text.mStyleSheet.mText, "كيفاش");
  assert.deepEqual([ar.text.mRTL, ar.text.mIndic, ar.text.mLigatures], [true, true, true]);
  assert.deepEqual(ar.text.mStyleSheet.mFontName.mParamValues, [[0, "Cairo-Bold"]]);
  assert.deepEqual(ar.text.mStyleSheet.mFontSize.mParamValues, [[0, 145]]);
  // Centred on its letters: the baseline sits half a letter below the middle of the frame.
  const [, x, y] = ar.xml.match(/<Name>Position<\/Name>[\s\S]*?<StartKeyframe>-?\d+,([\d.]+),([\d.]+),/).map(Number);
  assert.equal(x, 0.5);
  assert.ok(Math.abs(y - (0.5 + 52 / 1920)) < 1e-4);
  assert.equal(open({ defaultText: "Séance", isRTL: false }).text.mRTL, false);
});

test("different words, sizes or frames never share a template ID", () => {
  const variants = [{}, { defaultText: "b" }, { fontSize: 120 }, { frameWidth: 2160, frameHeight: 3840 }, { isRTL: true }, { fillHex: "#FF0000" }, { letterHeight: 90 }];
  const made = variants.map((v) => open({ defaultText: "a", isRTL: false, ...v }));
  assert.equal(new Set(made.map((m) => m.definition.capsuleID)).size, variants.length);
  assert.equal(new Set(made.map((m) => m.cacheKey)).size, variants.length);
  assert.equal(open({ defaultText: "a", isRTL: false }).cacheKey, made[0].cacheKey);
});

test("outline and shadow grow with the text but stay whole numbers", () => {
  const style = NATIVE_BASE_STYLES.find((s) => s.strokeVisible);
  const small = open({ style, defaultText: "a", isRTL: false, fontSize: style.defaultFontSize }).text;
  const big = open({ style, defaultText: "a", isRTL: false, fontSize: style.defaultFontSize * 2 }).text;
  assert.equal(big.mShadowBlur, small.mShadowBlur * 2);
  assert.equal(big.mStyleSheet.mStrokeWidth.mParamValues[0][1], small.mStyleSheet.mStrokeWidth.mParamValues[0][1] * 2);
  assert.ok(Number.isInteger(open({ style, defaultText: "a", isRTL: false, fontSize: 131 }).text.mShadowBlur));
});
