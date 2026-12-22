import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { buildMogrtTimelinePlan } = await load("js/lib/mogrtPlanner.ts");

const presets = {
  hasRealBase: true,
  hasRealHero: true,
  base: [{ id: "native-clean-shadow", name: "Clean", mogrtPath: "base.mogrt", engine: "native" }],
  hero: [
    { id: "fire", name: "Fire", mogrtPath: "FIRE.mogrt", textPropNames: ["FIRE"], colorPropNames: ["A", "B"], fontSizePx: 158 },
    { id: "gold", name: "Gold", mogrtPath: "GOLD.mogrt", textPropNames: ["Gold text"], colorPropNames: [], fontSizePx: 124 },
  ],
};
const palette = { textColor: "#FFFFFF", textColorMode: "single", highlightColor: "#3B82F6", highlightColorMode: "single", heroColor: "#FF7A1A", heroColorMode: "gradient-deep", verticalPositionPct: 72 };

const words = (spec, from = 0) => {
  let t = from;
  return spec.map(([text, dur, hero = null, gap = 0]) => {
    t += gap;
    const w = { text, startMs: t, endMs: t + dur, heroStyleId: hero };
    t += dur;
    return w;
  });
};
const cap = (ws, extra = {}) => ({ id: 1, startMs: ws[0].startMs, endMs: ws[ws.length - 1].endMs, text: ws.map((w) => w.text).join(" "), words: ws, ...extra });
const plan = (caps, s = {}, at = 0) => buildMogrtTimelinePlan(caps, { baseStyleId: "native-clean-shadow", palette, ...s }, presets, at);

const AR = /[\u0621-\u064A]/;
const LAT = /[A-Za-zÀ-ÿ]/;

function checkInvariants(p, caps, offset = 0) {
  const spoken = caps.flatMap((c) => c.words).flatMap((w) => w.text.split(/\s+/));
  const shown = p.clips.flatMap((c) => c.text.split(" "));
  assert.deepEqual([...shown].sort(), [...spoken].sort(), "every word is shown exactly once");
  for (const c of p.clips) {
    assert.ok(!(AR.test(c.text) && LAT.test(c.text)), `mixed scripts in one clip: ${c.text}`);
    if (AR.test(c.text)) assert.equal(c.isRTL, true);
    if (LAT.test(c.text)) assert.equal(c.isRTL, false);
    assert.ok(c.endSec > c.startSec);
    const first = c.text.split(" ")[0];
    const starts = caps.flatMap((k) => k.words.map((w, i) => ({ t: w.text.split(" ")[0], s: i === 0 ? Math.min(k.startMs, w.startMs) : w.startMs })));
    assert.ok(starts.some((s) => s.t === first && c.startSec * 1000 >= s.s + offset - 1), `"${first}" appears before it is spoken`);
  }
  for (const track of [0, 1]) {
    const on = p.clips.filter((c) => c.trackOffset === track);
    for (let i = 1; i < on.length; i++) assert.ok(on[i].startSec >= on[i - 1].endSec - 1e-6, "overlap on a track");
  }
  // Two rows on screen together never share a position.
  for (const a of p.clips) for (const b of p.clips)
    if (a !== b && a.startSec < b.endSec && b.startSec < a.endSec) assert.notEqual(a.yPosPercent, b.yPosPercent);
}

test("the brief's example stays pure per clip and keeps numbers with their unit", () => {
  const caps = [
    cap(words([["واش", 250], ["سمعتي", 400], ["مزيان؟", 500]]), { endsSentence: true }),
    cap(words([["4", 250], ["séances", 500], ["chez", 250], ["Néo", 300], ["Aura", 400]], 1500)),
    cap(words([["ب", 120], ["500", 600], ["درهم", 400], ["d'économie", 700]], 3300), { endsSentence: true }),
  ];
  for (const maxLines of [1, 2]) for (const layoutMode of ["stacked", "alternating"]) {
    const p = plan(caps, { maxLines, layoutMode });
    checkInvariants(p, caps);
    assert.ok(p.clips.some((c) => c.text.includes("500 درهم")));
    assert.ok(p.clips.some((c) => c.text.includes("4 séances")));
    assert.ok(p.clips.some((c) => c.text.includes("Néo Aura")));
  }
});

test("a Hero word is stacked with its Base line instead of flashing alone", () => {
  const caps = [cap(words([["هاد", 200], ["العرض", 400], ["مجاني", 500, "fire"]]))];
  const p = plan(caps);
  checkInvariants(p, caps);
  const base = p.clips.find((c) => !c.isHero);
  const hero = p.clips.find((c) => c.isHero);
  assert.equal(base.endSec, hero.endSec);
  assert.equal(hero.startSec, 0.6);
  assert.ok(base.yPosPercent < hero.yPosPercent);
  assert.equal(base.trackOffset, 0);
  assert.equal(hero.trackOffset, 1);
});

test("a caption that is only a Hero word joins the line before it", () => {
  const caps = [cap(words([["شوفي", 400], ["هاد", 300]])), cap(words([["العرض", 600, "gold"]], 750))];
  const p = plan(caps);
  checkInvariants(p, caps);
  const [base, hero] = [p.clips.find((c) => !c.isHero), p.clips.find((c) => c.isHero)];
  assert.equal(base.endSec, hero.endSec);
  assert.notEqual(base.yPosPercent, hero.yPosPercent);
});

test("a Hero never joins across a sentence end", () => {
  const caps = [cap(words([["شكرا.", 700]]), { endsSentence: true }), cap(words([["العرض", 900, "gold"]], 800))];
  const p = plan(caps);
  checkInvariants(p, caps);
  assert.ok(p.clips.find((c) => !c.isHero).endSec <= 0.8);
});

test("a very short script switch is stacked rather than flashed", () => {
  const caps = [cap(words([["غادي", 180], ["pro", 220], ["max", 500]]))];
  const p = plan(caps, { maxLines: 1 });
  checkInvariants(p, caps);
  for (const c of p.clips) assert.ok(c.endSec - c.startSec >= 0.6, `${c.text} flashes`);
});

test("number and unit share the Hero style", () => {
  const caps = [cap(words([["غير", 300], ["500", 500, "fire"], ["درهم", 400]]))];
  assert.equal(plan(caps).clips.find((c) => c.isHero).text, "500 درهم");
});

test("long text is fitted inside the 9:16 frame and scale never exceeds the setting", () => {
  const caps = [cap(words([["dépilation", 800, "fire"], ["professionnelle", 900, "fire"]]))];
  for (const c of plan(caps, { scalePercent: 80 }).clips) {
    assert.ok(c.scalePercent <= 80);
    assert.ok(c.text.length * 0.58 * 158 * (c.scalePercent / 100) <= 1080 * 0.9 + 1);
  }
});

test("stack gap and range offset are applied", () => {
  const caps = [cap(words([["هاد", 300], ["العرض", 600, "fire"]]))];
  const p = plan(caps, { stackGapPercent: 10 }, 12000);
  checkInvariants(p, caps, 12000);
  const ys = p.clips.map((c) => c.yPosPercent).sort();
  assert.equal(ys[1] - ys[0], 10);
  assert.equal(p.clips[0].startSec, 12);
});

test("random code-switched captions keep every invariant", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pool = ["واش", "ديال", "العرض", "مزيان", "زوين", "chez", "consultation", "pro", "séances", "500", "4", "درهم", "les", "laser"];
  for (let run = 0; run < 400; run++) {
    const caps = [];
    let t = 0;
    for (let k = 0; k < 6; k++) {
      const n = 1 + Math.floor(rnd() * 5);
      const ws = words(Array.from({ length: n }, () => [pool[Math.floor(rnd() * pool.length)], 80 + Math.floor(rnd() * 600), rnd() < 0.2 ? "fire" : null, Math.floor(rnd() * 120)]), t);
      const c = cap(ws, { endsSentence: rnd() < 0.3 });
      t = c.endMs + Math.floor(rnd() * 900);
      caps.push(c);
    }
    for (const maxLines of [1, 2]) for (const layoutMode of ["stacked", "alternating"]) checkInvariants(plan(caps, { maxLines, layoutMode }), caps);
  }
});

test("Arabic punctuation does not turn a French word into an Arabic one", () => {
  const caps = [cap(words([["ديري", 400], ["plusieurs،", 700], ["صافي؟", 600]]))];
  const p = plan(caps);
  checkInvariants(p, caps);
  assert.equal(p.clips.find((c) => c.text === "plusieurs،").isRTL, false);
});

test("a Hero word or script change lasting an instant never flashes", () => {
  const caps = [
    cap(words([["شوفي", 500], ["العرض", 60, "fire"]])),
    cap(words([["تستافدي", 600], ["pack", 180]], 560)),
    cap(words([["de", 200], ["6", 300], ["séances", 500]], 1340)),
  ];
  const p = plan(caps);
  checkInvariants(p, caps);
  for (const c of p.clips) assert.ok(c.endSec - c.startSec >= 0.299, `${c.text} lasts ${c.endSec - c.startSec}`);
});
