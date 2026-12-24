import test from "node:test";
import assert from "node:assert/strict";
import { load } from "./load.mjs";

const { buildMogrtTimelinePlan } = await load("js/lib/mogrtPlanner.ts");
const { TYPICAL_METRICS } = await load("js/lib/captionFonts.ts");

const presets = {
  hasRealBase: true,
  hasRealHero: true,
  base: [{ id: "native-clean-shadow", name: "Clean", mogrtPath: "base.mogrt", engine: "native" }],
  hero: [
    { id: "fire", name: "Fire", mogrtPath: "FIRE.mogrt", textPropNames: ["FIRE"], colorPropNames: ["A", "B"], fontSizePx: 158, fontEditEnabled: true },
    { id: "gold-text", name: "Gold", mogrtPath: "GOLD.mogrt", textPropNames: ["Gold text"], colorPropNames: [], fontSizePx: 124 },
    { id: "esmerald", name: "Esmerald", mogrtPath: "ESMERALD.mogrt", textPropNames: ["T"], colorPropNames: [], fontSizePx: 124, fontEditEnabled: true },
    { id: "fast", name: "Fast", mogrtPath: "FAST.mogrt", textPropNames: ["T"], colorPropNames: [], fontSizePx: 158, fontEditEnabled: true },
  ],
};
const LEAD = { fire: 1130, "gold-text": 190, esmerald: 240, fast: 50 };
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
const near = (a, b, eps = 0.0015) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const widthPct = (c) => (TYPICAL_METRICS[c.isRTL ? "ar" : "lat"].width(c.text) * c.fontSizePx * c.scalePercent) / 1080;

/** What the viewer reads: words of one line, ordered by where they sit on screen. */
function lines(p) {
  const rows = new Map();
  for (const c of p.clips) {
    const key = `${c.isHero ? "H" : "B"}${c.endSec}@${c.yPosPercent}`;
    rows.set(key, [...(rows.get(key) || []), c]);
  }
  return [...rows.values()].map((row) =>
    row.sort((a, b) => (a.isRTL ? b.xPosPercent - a.xPosPercent : a.xPosPercent - b.xPosPercent)).map((c) => c.text).join(" ")
  );
}

function checkInvariants(p, caps, offset = 0) {
  const spoken = caps.flatMap((c) => c.words).flatMap((w) => w.text.split(/\s+/));
  assert.deepEqual(p.clips.flatMap((c) => c.text.split(" ")).sort(), [...spoken].sort(), "every word is shown exactly once");
  const all = caps.flatMap((k) => k.words);

  for (const c of p.clips) {
    assert.ok(!(AR.test(c.text) && LAT.test(c.text)), `mixed scripts in one clip: ${c.text}`);
    if (AR.test(c.text)) assert.equal(c.isRTL, true);
    if (LAT.test(c.text)) assert.equal(c.isRTL, false);
    assert.ok(c.endSec > c.startSec && c.startSec >= 0);
    // A Base word appears one frame before it is spoken at most; a Hero by its own ramp-in time.
    const lead = c.isHero ? LEAD[c.heroStyleId] : 31;
    const first = c.text.split(" ")[0];
    assert.ok(all.some((w) => w.text.split(" ")[0] === first && c.startSec * 1000 >= w.startMs + offset - lead - 1), `"${first}" appears too early`);
    if (!c.isHero) assert.ok(c.xPosPercent - widthPct(c) / 2 > 5 && c.xPosPercent + widthPct(c) / 2 < 95, `"${c.text}" leaves the safe area`);
  }
  for (let track = 0; track <= p.maxTrackOffset; track++) {
    const on = p.clips.filter((c) => c.trackOffset === track);
    for (let i = 1; i < on.length; i++) assert.ok(on[i].startSec >= on[i - 1].endSec - 1e-6, "overlap on a track");
  }
  for (const a of p.clips) for (const b of p.clips) {
    if (a === b || a.isHero || b.isHero || a.startSec >= b.endSec || b.startSec >= a.endSec || a.yPosPercent !== b.yPosPercent) continue;
    // Words of one line sit side by side.
    assert.ok(Math.abs(a.xPosPercent - b.xPosPercent) > (widthPct(a) + widthPct(b)) / 2, `"${a.text}" and "${b.text}" overlap`);
  }
}

test("Base words pop in one by one on their own beat and clear together", () => {
  const caps = [cap(words([["تعرف", 420], ["كيفاش", 510], ["الثمن", 380]]))];
  const p = plan(caps);
  checkInvariants(p, caps);
  assert.deepEqual(p.clips.map((c) => c.text), ["تعرف", "كيفاش", "الثمن"]);
  p.clips.forEach((c, i) => {
    near(c.startSec, Math.max(0, caps[0].words[i].startMs - 30) / 1000);
    assert.equal(c.endSec, caps[0].endMs / 1000);
    assert.equal(c.trackOffset, i);
    assert.equal(c.isNative, true);
    assert.notEqual(c.animationId, "none");
  });
  assert.deepEqual(lines(p), ["تعرف كيفاش الثمن"]);
});

test("words are laid out in reading order for both scripts", () => {
  const caps = [cap(words([["Le", 180], ["motif", 320], ["de", 160], ["consultation", 700]])), cap(words([["فيهم", 300], ["تسوس", 500]], 1500))];
  const p = plan(caps);
  checkInvariants(p, caps);
  assert.deepEqual(lines(p), ["Le motif", "de consultation", "فيهم تسوس"]);
  // Too wide for one line in this font: it builds up on two lines and clears as one block.
  assert.equal(new Set(p.clips.filter((c) => !c.isRTL).map((c) => c.endSec)).size, 1);
});

test("Base captions fill a Reel: letters about 80 px tall, lines about half the frame or more", () => {
  const caps = [cap(words([["تعرف", 420], ["كيفاش", 510]]))];
  const p = plan(caps);
  for (const c of p.clips) {
    const letterPx = (c.letterHeightPx * c.scalePercent) / 100;
    assert.ok(letterPx > 74 && letterPx < 90, `${letterPx} px`);
  }
  const left = Math.min(...p.clips.map((c) => c.xPosPercent - widthPct(c) / 2));
  const right = Math.max(...p.clips.map((c) => c.xPosPercent + widthPct(c) / 2));
  assert.ok(right - left > 45 && right - left < 88, `${right - left} %`);
});

test("sizes follow the sequence frame", () => {
  const caps = [cap(words([["تعرف", 420], ["كيفاش", 510]]))];
  const hd = plan(caps, { frameWidth: 1080, frameHeight: 1920 }).clips;
  const uhd = plan(caps, { frameWidth: 2160, frameHeight: 3840 }).clips;
  hd.forEach((c, i) => {
    near(uhd[i].fontSizePx / c.fontSizePx, 2, 0.02);
    near(uhd[i].xPosPercent, c.xPosPercent, 0.3);
  });
});

test("the brief's example stays pure per clip and keeps numbers with their unit", () => {
  const caps = [
    cap(words([["واش", 250], ["سمعتي", 400], ["مزيان؟", 500]]), { endsSentence: true }),
    cap(words([["4", 250], ["séances", 500], ["chez", 250], ["Néo", 300], ["Aura", 400]], 1500)),
    cap(words([["ب", 120], ["500", 600], ["درهم", 400], ["d'économie", 700]], 3300), { endsSentence: true }),
  ];
  for (const maxLines of [1, 2]) for (const layoutMode of ["stacked", "alternating"]) {
    const p = plan(caps, { maxLines, layoutMode });
    checkInvariants(p, caps);
    for (const phrase of ["500 درهم", "4 séances", "Néo Aura"]) assert.ok(lines(p).some((l) => l.includes(phrase)), `${phrase}: ${lines(p).join(" | ")}`);
  }
});

test("a one-letter Darija prefix pops in with its word", () => {
  const caps = [cap(words([["جينا", 300], ["ب", 90], ["500", 500], ["درهم", 400]]))];
  const p = plan(caps);
  checkInvariants(p, caps);
  assert.ok(p.clips.some((c) => c.text === "ب 500"));
});

test("a phrase never clears on a dangling connector", () => {
  for (const [ws, whole] of [
    [[["Le", 200], ["motif", 400], ["de", 200], ["consultation", 800, "esmerald"]], "Le motif de"],
    [[["جينا", 300], ["في", 200], ["la", 180], ["consultation", 700]], "جينا في"],
  ]) {
    for (const layoutMode of ["stacked", "alternating"]) {
      const caps = [cap(words(ws))];
      const p = plan(caps, { layoutMode });
      checkInvariants(p, caps);
      assert.ok(lines(p).includes(whole), lines(p).join(" | "));
      const ends = new Set(p.clips.map((c) => c.endSec));
      assert.equal(ends.size, 1, "the connector's line cleared before the word it leads to");
    }
  }
});

test("a Hero word is stacked with its Base line instead of flashing alone", () => {
  const caps = [cap(words([["هاد", 200], ["العرض", 400], ["مجاني", 500, "fast"]]))];
  const p = plan(caps);
  checkInvariants(p, caps);
  const base = p.clips.filter((c) => !c.isHero);
  const hero = p.clips.find((c) => c.isHero);
  assert.equal(base.length, 2);
  for (const c of base) {
    assert.equal(c.endSec, hero.endSec);
    assert.ok(c.yPosPercent < hero.yPosPercent);
    assert.ok(c.trackOffset < hero.trackOffset);
  }
});

test("every Hero effect starts early by its own ramp-in, so it peaks on the spoken word", () => {
  for (const [id, lead] of Object.entries(LEAD)) {
    const caps = [cap(words([["هاد", 1500], ["العرض", 400], ["مجاني", 500, id]]))];
    const p = plan(caps);
    checkInvariants(p, caps);
    near(p.clips.find((c) => c.isHero).startSec, (1900 - lead) / 1000);
  }
});

test("Hero pre-roll never goes below 0 s and never overlaps a clip on its track", () => {
  const first = [cap(words([["مجاني", 500, "fire"], ["اليوم", 400]]))];
  assert.equal(plan(first).clips.find((c) => c.isHero).startSec, 0);
  assert.equal(plan(first, {}, 5000).clips.find((c) => c.isHero).startSec, 3.87);

  const back = [cap(words([["شوفي", 400], ["العرض", 500, "fire"]])), cap(words([["راه", 300], ["مجاني", 600, "fire"]], 950))];
  checkInvariants(plan(back), back);
});

test("a Hero opening a phrase does not cover the word before it", () => {
  const caps = [cap(words([["شوفي", 400], ["مزيان", 500]]), { endsSentence: true }), cap(words([["العرض", 700, "esmerald"], ["ديالنا", 400]], 900))];
  const p = plan(caps);
  checkInvariants(p, caps);
  const before = p.clips.find((c) => c.text === "مزيان");
  const hero = p.clips.find((c) => c.isHero);
  assert.ok(before.endSec <= hero.startSec + 0.031, "old phrase is still there while the effect ramps in");
  assert.ok(before.endSec - before.startSec >= 0.24, "last word was cut short");
});

test("a caption that is only a Hero word joins the line before it", () => {
  const caps = [cap(words([["شوفي", 400], ["هاد", 300]])), cap(words([["العرض", 600, "gold-text"]], 750))];
  const p = plan(caps);
  checkInvariants(p, caps);
  const [base, hero] = [p.clips.find((c) => !c.isHero), p.clips.find((c) => c.isHero)];
  assert.equal(base.endSec, hero.endSec);
  assert.notEqual(base.yPosPercent, hero.yPosPercent);
});

test("a Hero never joins across a sentence end", () => {
  const caps = [cap(words([["شكرا.", 700]]), { endsSentence: true }), cap(words([["العرض", 900, "gold-text"]], 800))];
  const p = plan(caps);
  checkInvariants(p, caps);
  assert.ok(p.clips.find((c) => !c.isHero).endSec <= 0.8);
});

test("a very short script switch is stacked rather than flashed", () => {
  const caps = [cap(words([["غادي", 180], ["pro", 220], ["max", 500]]))];
  const p = plan(caps, { maxLines: 1 });
  checkInvariants(p, caps);
  assert.equal(new Set(p.clips.map((c) => c.endSec)).size, 1);
  assert.equal(new Set(p.clips.map((c) => c.yPosPercent)).size, 2);
});

test("number and unit share the Hero style", () => {
  const caps = [cap(words([["غير", 300], ["500", 500, "fire"], ["درهم", 400]]))];
  assert.equal(plan(caps).clips.find((c) => c.isHero).text, "500 درهم");
});

test("long text is fitted inside the 9:16 frame and scale never exceeds the setting", () => {
  const caps = [
    cap(words([["dépilation", 800, "fire"], ["professionnelle", 900, "fire"]])),
    cap(words([["épilation", 500], ["professionnelle", 700], ["définitive", 600]], 2000)),
  ];
  const p = plan(caps, { scalePercent: 80 });
  checkInvariants(p, caps);
  for (const c of p.clips) assert.ok(c.scalePercent <= 80);
  for (const c of p.clips.filter((c) => c.isHero)) {
    assert.ok(TYPICAL_METRICS.lat.width(c.text) * 158 * (c.scalePercent / 100) <= 1080 * 0.88 + 1);
  }
});

test("stack gap and range offset are applied", () => {
  const caps = [cap(words([["هاد", 300], ["العرض", 600, "fast"]]))];
  const p = plan(caps, { stackGapPercent: 10 }, 12000);
  checkInvariants(p, caps, 12000);
  const ys = [...new Set(p.clips.map((c) => c.yPosPercent))].sort();
  assert.equal(ys[1] - ys[0], 10);
  assert.equal(p.clips[0].startSec, 12);
});

test("random code-switched captions keep every invariant", () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pool = ["واش", "ديال", "العرض", "مزيان", "زوين", "chez", "consultation", "pro", "séances", "500", "4", "درهم", "les", "laser", "و"];
  const heroes = Object.keys(LEAD);
  for (let run = 0; run < 400; run++) {
    const caps = [];
    let t = 0;
    for (let k = 0; k < 6; k++) {
      const n = 1 + Math.floor(rnd() * 5);
      const ws = words(Array.from({ length: n }, () => [pool[Math.floor(rnd() * pool.length)], 80 + Math.floor(rnd() * 600), rnd() < 0.2 ? heroes[Math.floor(rnd() * 4)] : null, Math.floor(rnd() * 120)]), t);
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

test("nothing flashes: a phrase or its last word is always readable", () => {
  const caps = [
    cap(words([["شوفي", 500], ["العرض", 60, "fire"]])),
    cap(words([["تستافدي", 600], ["pack", 180]], 560)),
    cap(words([["de", 200], ["6", 300], ["séances", 500]], 1340)),
  ];
  const p = plan(caps);
  checkInvariants(p, caps);
  const phrases = new Map();
  for (const c of p.clips) phrases.set(c.endSec, Math.min(phrases.get(c.endSec) ?? Infinity, c.startSec));
  for (const [end, start] of phrases) assert.ok(end - start >= 0.299, `a phrase lasts ${end - start}`);
});

test("a one-letter connector stands beside its French word, in a clip of its own", () => {
  const p = plan([cap(words([["و", 120], ["l'équipe", 500], ["ديال", 300], ["Vallée", 500]]))]);
  const [w, equipe] = ["و", "l'équipe"].map((t) => p.clips.find((c) => c.text === t));
  assert.equal(w.yPosPercent, equipe.yPosPercent, "the connector is on another line");
  assert.ok(w.xPosPercent - widthPct(w) / 2 >= equipe.xPosPercent + widthPct(equipe) / 2, "it must be on the right, where Arabic starts");
  assert.ok(w.startSec < equipe.startSec, "each pops in when it is spoken");
  near(w.endSec, equipe.endSec);
  assert.notEqual(w.trackOffset, equipe.trackOffset);
  assert.equal(w.isRTL, true);
  assert.equal(equipe.isRTL, false);
  for (const c of p.clips) assert.ok(!(AR.test(c.text) && LAT.test(c.text)), `${c.text} mixes scripts`);

  // At the end of an Arabic line it goes down with the French word instead of hanging there.
  const q = plan([cap(words([["الثمن", 400], ["و", 120], ["les", 160], ["détails", 500]]))]);
  const y = Object.fromEntries(q.clips.map((c) => [c.text, c.yPosPercent]));
  assert.equal(y["و"], y["détails"]);
  assert.notEqual(y["و"], y["الثمن"]);

  // Before an Arabic word it is part of that word, as always; above a Hero effect it stays apart.
  assert.ok(plan([cap(words([["و", 120], ["درهم", 500]]))]).clips.some((c) => c.text === "و درهم"));
  const h = plan([cap(words([["و", 120], ["provisoire", 700, "fast"]]))]);
  assert.deepEqual(h.clips.filter((c) => c.isHero).map((c) => c.text), ["provisoire"]);
});

test("a long French phrase with a connector still fits the frame", () => {
  const p = plan([cap(words([["و", 100], ["consultation", 600], ["complètement", 600], ["gratuite", 500]]))]);
  for (const c of p.clips) {
    assert.ok(c.xPosPercent - widthPct(c) / 2 >= 5.9 && c.xPosPercent + widthPct(c) / 2 <= 94.1, `${c.text} leaves the safe area`);
  }
  assert.equal(p.clips.map((c) => c.text).sort().join(" "), "complètement consultation gratuite و");
});
