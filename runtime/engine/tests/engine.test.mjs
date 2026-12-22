import test from "node:test";
import assert from "node:assert/strict";
import { buildCaptions, resolvePacingProfile, scriptOf, segmentWords } from "../segment.mjs";
import { tokenize, planChunks, findMissedSpeech } from "../transcribe.mjs";
import { collapseLoops, stripLanguageTag } from "../asr.mjs";
import { applyBrandKeywords } from "../darija-utils.mjs";

const say = (text, { dur = 300, gap = 20, from = 0, pauses = {} } = {}) => {
  let t = from;
  return text.split(" ").map((w, i) => {
    const word = { text: w, startMs: t, endMs: t + dur };
    t += dur + (pauses[i] ?? gap);
    return word;
  });
};
const caption = (words, { pacingMode, customMaxWords, brandKeywords } = {}) =>
  buildCaptions(segmentWords(words, { profile: resolvePacingProfile(pacingMode, customMaxWords), brandKeywords }));
const texts = (caps) => caps.map((c) => c.words.map((w) => w.text).join(" "));

test("the brief's example is cut into natural phrases", () => {
  const words = say("واش سمعتي مزيان؟ 4 séances chez Néo Aura ب 500 درهم d'économie", { pauses: { 2: 500 } });
  const caps = caption(words, { pacingMode: "reels", brandKeywords: ["Néo Aura"] });
  const out = texts(caps);
  assert.equal(out[0], "واش سمعتي مزيان؟");
  for (const glued of ["4 séances", "Néo Aura", "500 درهم"]) assert.ok(out.some((t) => t.includes(glued)), `${glued} was split: ${out.join(" | ")}`);
  assert.equal(caps[0].endsSentence, true);
});

test("captions never start early, never overlap, and never lose a word", () => {
  const words = say("هاد العرض ديالنا غادي يعجبك بزاف. دابا عندنا consultation gratuite فالمركز ديالنا و 2400 درهم غير هاد الشهر", { dur: 220, pauses: { 5: 700, 9: 300 } });
  for (const pacingMode of ["reels", "longform", "custom"]) {
    const caps = caption(words, { pacingMode, customMaxWords: 4 });
    assert.deepEqual(caps.flatMap((c) => c.words.map((w) => w.text)), words.map((w) => w.text.replace(".", "")));
    caps.forEach((c, i) => {
      assert.ok(c.startMs >= c.words[0].startMs - 60, "caption starts too early");
      assert.ok(c.endMs >= c.words[c.words.length - 1].endMs - 1, "caption ends before its last word");
      if (i) assert.ok(c.startMs >= caps[i - 1].endMs, "captions overlap");
    });
    const stop = caps.findIndex((c) => c.words.some((w) => w.text === "بزاف"));
    assert.equal(caps[stop].words.at(-1).text, "بزاف", "a sentence ran into the next one");
  }
});

test("pacing profile limits are respected", () => {
  assert.ok(resolvePacingProfile("reels").maxWords <= 3);
  assert.equal(scriptOf("séances"), "lat");
  assert.equal(scriptOf("درهم"), "ar");
});

test("transcript clean-up helpers", () => {
  assert.equal(stripLanguageTag("language Darija<asr_text>واش سمعتي").trim(), "واش سمعتي");
  const looped = collapseLoops(Array(30).fill("شكرا").join(" "));
  assert.ok(looped.split(" ").length < 6);
  assert.ok(tokenize("واش سمعتي مزيان؟ 4 séances").length >= 5);
  assert.deepEqual(applyBrandKeywords(say("chez neo aura"), ["Néo Aura"]).map((w) => w.text), ["chez", "Néo", "Aura"]);
});

test("chunks cover all speech and missed speech is found", () => {
  const speech = Array.from({ length: 30 }, (_, i) => ({ startMs: i * 4000, endMs: i * 4000 + 3500 }));
  const chunks = planChunks(speech, new Int16Array(16000 * 120), 120000);
  for (const s of speech) assert.ok(chunks.some((c) => c.startMs <= s.startMs && c.endMs >= s.endMs), "speech fell between chunks");
  const missed = findMissedSpeech([{ startMs: 0, endMs: 3400 }], speech.slice(0, 2));
  assert.deepEqual(missed, [{ startMs: 4000, endMs: 7500 }]);
});

test("a short word after a script change is not stranded at the end of a caption", () => {
  // Real timings: "pack" lasted 0.24 s before "de 6 séances".
  const words = [["تقدري", 18250, 18700], ["تستافدي", 18700, 19350], ["من", 19350, 19590], ["pack", 19590, 19830], ["de", 19830, 20000], ["6", 20000, 20300], ["séances", 20300, 20800]]
    .map(([text, startMs, endMs]) => ({ text, startMs, endMs }));
  const out = texts(caption(words, { pacingMode: "reels" }));
  assert.ok(!out.some((t) => t.endsWith(" pack")), out.join(" | "));
  assert.ok(out.some((t) => t.includes("6 séances")));
});

test("no caption is ever shorter than 0.3 s", () => {
  const words = [["هذا", 1430, 2060], ["pause.", 2060, 2100], ["نخليوه.", 2100, 3070], ["oui.", 20150, 20300], ["إلا", 20300, 20600], ["كنتي", 20600, 21090]]
    .map(([text, startMs, endMs]) => ({ text, startMs, endMs }));
  const caps = caption(words, { pacingMode: "reels" });
  for (const c of caps) assert.ok(c.endMs - c.startMs >= 300, `${c.text} lasts ${c.endMs - c.startMs} ms`);
  assert.equal(caps.flatMap((c) => c.words).length, words.length);
});

test("punctuation follows the script of its word", () => {
  assert.deepEqual(tokenize("ديري plusieurs، صافي? oui؟"), ["ديري", "plusieurs,", "صافي؟", "oui?"]);
});
