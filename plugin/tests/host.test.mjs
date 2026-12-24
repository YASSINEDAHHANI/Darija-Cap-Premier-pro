// Runs the real ExtendScript placement code against a small Premiere look-alike.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { bundle } from "./load.mjs";

const TPS = 254016000000;
const code = await bundle("jsx/ppro/ppro.ts", { format: "iife", globalName: "host", target: "es2015" });

const time = (sec) => ({ get seconds() { return sec; }, get ticks() { return String(Math.round(sec * TPS)); }, set ticks(v) { assert.match(String(v), /^\d+$/); sec = Number(v) / TPS; } });

/** `textScale`: what Premiere sets the text layer's Scale to on import. `lang: "fr"` translates names. */
function premiere({ tracks = 2, fps = 25, clips = [], defaultDur = 5, textScale = 100, lockTextScale = false, lang = "en", tracksPerCall = Infinity, throwOnMissingTrack = false } = {}) {
  const log = { mgtOnNative: 0 };
  const videoTracks = { numTracks: 0 };
  const addTrack = () => {
    const list = [];
    videoTracks[videoTracks.numTracks++] = {
      list,
      clips: new Proxy({}, { get: (_, k) => (k === "numItems" ? list.length : list[k]) }),
    };
  };
  for (let i = 0; i < tracks; i++) addTrack();
  const param = (displayName, value, locked = false) => ({ displayName, value, keys: [], values: [], getValue() { return this.value; }, setValue(v) { if (!locked) this.value = v; }, setTimeVarying() {}, addKey(t) { this.keys.push(t); }, setValueAtKey(t, v) { this.values.push(v); }, setInterpolationTypeAtKey() {}, setColorValue(...a) { this.color = a; return true; }, getColorValue() { throw new Error("getColorValue must never be probed"); } });
  const coll = (list) => Object.assign([...list], { numItems: list.length, getParamForDisplayName: (n) => list.find((p) => p.displayName === n) || null });
  const tr = (en, fr) => (lang === "fr" ? fr : en);
  const put = (track, name, start, end, inPoint = 0, props = [], native = false) => {
    const list = videoTracks[track].list;
    // Overwrite edit, like Premiere: trims or removes whatever is underneath.
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (c.end.seconds <= start + 1e-6 || c.start.seconds >= end - 1e-6) continue;
      if (c.start.seconds < start - 1e-6) c.end = time(start); else list.splice(i, 1);
      if (c.user) log.damagedUserClip = c.name;
    }
    const comps = [
      { displayName: tr("Motion", "Trajectoire"), matchName: "AE.ADBE Motion", properties: coll([param("Position", [0.5, 0.5]), param(tr("Scale", "Échelle"), 100)]) },
      { displayName: tr("Opacity", "Opacité"), matchName: "AE.ADBE Opacity", properties: coll([param(tr("Opacity", "Opacité"), 100)]) },
      ...(native ? [{ displayName: tr("Text", "Texte"), matchName: "AE.ADBE Text", properties: coll([param("Source Text", ""), param("Scale", textScale, lockTextScale)]) }] : []),
    ];
    const item = {
      name, start: time(start), end: time(end), inPoint: time(inPoint), outPoint: time(inPoint + end - start),
      components: Object.assign(comps, { numItems: comps.length }), props,
      get projectItem() { throw new Error("projectItem must not be touched"); },
      getMGTComponent() { if (inPoint > 100) log.mgtOnNative++; return { properties: coll(props) }; },
      remove() { list.splice(list.indexOf(item), 1); },
    };
    list.push(item);
    list.sort((a, b) => a.start.seconds - b.start.seconds);
    return item;
  };
  for (const c of clips) put(c.track, c.name, c.start, c.end).user = !c.name.startsWith("[DC] ");
  const seq = {
    sequenceID: "seq-1", timebase: String(TPS / fps), videoTracks,
    importMGT(path, ticks, track) {
      if (track >= videoTracks.numTracks) {
        if (throwOnMissingTrack) throw new Error("Bad argument");
        return null;
      }
      const start = Number(ticks) / TPS;
      const native = path.includes("native");
      const props = native ? [] : [param("FIRE", JSON.stringify({ textEditValue: "FIRE", fontEditValue: ["Impact"], fontTextRunLength: [4] })), param("Start", 0), param("End", 0)];
      return put(track, "tpl", start, start + defaultDur, native ? 3600 : 0, props, native);
    },
  };
  const qe = { project: { getActiveSequence: () => ({ addTracks: (n) => { for (let i = 0; i < Math.min(n, tracksPerCall); i++) addTrack(); } }) } };
  const ctx = vm.createContext({ app: { project: { activeSequence: seq }, enableQE() {} }, qe, Time: function () { return time(0); }, console });
  vm.runInContext(code, ctx);
  return { apply: (plan) => vm.runInContext("host", ctx).applyMogrtsToTimeline(JSON.stringify(plan)), videoTracks, log };
}

const base = (startSec, endSec, text = "واش سمعتي") => ({ startSec, endSec, text, mogrtPath: "native/a.mogrt", trackOffset: 0, isNative: true, animationId: "pop", xPosPercent: 50, yPosPercent: 69, scalePercent: 80 });
const hero = (startSec, endSec, text = "مجاني") => ({ startSec, endSec, text, mogrtPath: "FIRE.mogrt", trackOffset: 1, isHero: true, colorHex1: "#FF0000", colorHex2: "#00FF00", textPropNames: ["FIRE"], colorPropNames: ["Start", "End"], fontPostScriptName: "Cairo-Bold", fontEditEnabled: true, xPosPercent: 50, yPosPercent: 75, scalePercent: 80 });
const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test("clips land on whole frames, meet exactly, and native clips keep their 3600 s in-point", () => {
  const p = premiere({ fps: 25 });
  const res = p.apply({ clips: [base(0.513, 1.207), hero(0.9, 1.207), base(1.207, 2.031)] });
  assert.equal(res.ok, true);
  assert.deepEqual([...res.errors], []);
  const [a, b] = p.videoTracks[1].list;
  near(a.end.seconds, b.start.seconds);
  for (const c of [a, b]) {
    near((c.start.seconds * 25) % 1, 0, 1e-3);
    near(c.inPoint.seconds, 3600);
    near(c.outPoint.seconds - 3600, c.end.seconds - c.start.seconds);
    for (const k of c.components[0].properties[1].keys) assert.ok(k >= 3600 && k < 3600.3);
  }
  assert.equal(p.log.mgtOnNative, 0);
  const h = p.videoTracks[2].list[0];
  const text = JSON.parse(h.props[0].value);
  assert.equal(text.textEditValue, "مجاني");
  assert.deepEqual(text.fontEditValue, ["Cairo-Bold"]);
  assert.deepEqual(h.props[1].color, [255, 255, 0, 0, false]);
});

test("the default-length import never eats footage sitting just after the captions", () => {
  const p = premiere({ tracks: 3, clips: [{ track: 0, name: "talk.mp4", start: 0, end: 60 }, { track: 1, name: "broll.mp4", start: 11, end: 20 }] });
  p.apply({ clips: [base(8, 9), base(9, 10)] });
  assert.equal(p.log.damagedUserClip, undefined);
  assert.equal(p.videoTracks[1].list.length, 1);
  assert.equal(p.videoTracks[2].list.length, 2);
});

test("re-applying replaces only [DC] clips of the same range, on the same tracks", () => {
  const p = premiere({ tracks: 3, clips: [{ track: 0, name: "[DC] on V1", start: 0, end: 2 }, { track: 1, name: "logo.png", start: 40, end: 45 }] });
  const plan = { rangeStartSec: 0, rangeEndSec: 10, clips: [base(1, 2), hero(1.5, 2), base(2, 3), base(8, 9)] };
  p.apply(plan);
  const res = p.apply({ ...plan, clips: plan.clips.slice(0, 3) });
  assert.equal(res.removedCount, 4);
  assert.equal(p.videoTracks[0].list.length, 1);
  assert.deepEqual(p.videoTracks[1].list.map((c) => c.name.slice(0, 5)), ["[DC] ", "[DC] ", "logo."]);
  assert.equal(p.videoTracks[2].list.length, 1);
});

test("captions just outside the range survive", () => {
  const p = premiere({ tracks: 3, clips: [{ track: 1, name: "[DC] before", start: 4, end: 5 }] });
  p.apply({ rangeStartSec: 5, rangeEndSec: 8, clips: [base(5, 6)] });
  assert.ok(p.videoTracks[1].list.some((c) => c.name === "[DC] before"));
});

const word = (startSec, endSec, text, trackOffset, x) => ({ startSec, endSec, text, mogrtPath: "native/a.mogrt", trackOffset, isNative: true, animationId: "bounce", xPosPercent: x, yPosPercent: 72, scalePercent: 80 });

test("each word gets its own track, pops on whole frames and is visible from its first frame", () => {
  const p = premiere({ fps: 30 });
  const res = p.apply({ clips: [word(1, 2, "تعرف", 0, 70), word(1.4, 2, "كيفاش", 1, 35), word(2, 3, "الثمن", 0, 5)] });
  assert.deepEqual([...res.errors], []);
  assert.deepEqual(p.videoTracks[1].list.map((c) => c.name), ["[DC] تعرف", "[DC] الثمن"]);
  const w = p.videoTracks[2].list[0];
  near(w.end.seconds, 2);
  const [position, scale] = w.components[0].properties;
  assert.deepEqual([...position.value], [0.35, 0.72]);
  near(p.videoTracks[1].list[1].components[0].properties[0].value[0], 0.05); // near the edge, not pushed inwards
  assert.ok(scale.keys.length === 3 && scale.keys.every((k) => Math.abs((k * 30) % 1) < 1e-3 || Math.abs((k * 30) % 1) > 0.999));
  assert.ok(scale.keys[2] - 3600 <= 0.21, "the pop is not crisp");
  assert.ok(scale.values[0] < 80 && scale.values[1] > 80 && scale.values[2] === 80);
  const opacity = w.components[1].properties[0];
  assert.ok(opacity.values[0] > 0 && opacity.values.at(-1) === 100);
});

test("a graphic that Premiere shrank on import gets its real size back", () => {
  const fixed = premiere({ textScale: 56.25 });
  fixed.apply({ clips: [word(1, 2, "a", 0, 50), word(1.4, 2, "b", 1, 50)] });
  for (const t of [1, 2]) assert.equal(fixed.videoTracks[t].list[0].components[2].properties[1].value, 100);
  assert.equal(fixed.videoTracks[1].list[0].components[0].properties[1].values.at(-1), 80);

  const locked = premiere({ textScale: 50, lockTextScale: true });
  locked.apply({ clips: [word(1, 2, "a", 0, 50)] });
  assert.equal(locked.videoTracks[1].list[0].components[0].properties[1].values.at(-1), 160);
});

test("position and scale also work when Premiere is not in English", () => {
  const p = premiere({ lang: "fr" });
  p.apply({ clips: [word(1, 2, "a", 0, 30)] });
  const [position, scale] = p.videoTracks[1].list[0].components[0].properties;
  assert.deepEqual([...position.value], [0.3, 0.72]);
  assert.equal(scale.values.at(-1), 80);
});

test("a plan placed in batches ends up exactly like one placed at once", () => {
  const clips = Array.from({ length: 20 }, (_, i) => (i % 5 === 4 ? { ...hero(i * 0.5, i * 0.5 + 0.5), trackOffset: 3 } : word(i * 0.5, i * 0.5 + 0.5, `w${i}`, i % 3, 50)));
  const plan = { maxTrackOffset: 3, rangeStartSec: 0, rangeEndSec: 10, sequenceId: "seq-1", clips };
  const layout = (p) => Array.from({ length: p.videoTracks.numTracks }, (_, t) => p.videoTracks[t].list.map((c) => [c.name, +c.start.seconds.toFixed(3), +c.end.seconds.toFixed(3)]));
  const footage = [{ track: 0, name: "talk.mp4", start: 0, end: 60 }, { track: 1, name: "[DC] old", start: 2, end: 3 }];
  const once = premiere({ clips: footage });
  once.apply(plan);

  const batched = premiere({ clips: footage });
  let baseTrack = 0;
  for (let from = 0; from < clips.length; from += 8) {
    const res = batched.apply({ ...plan, spanStartSec: 0, spanEndSec: 10, clips: clips.slice(from, from + 8), ...(from ? { baseTrackIndex: baseTrack - 1, replacePrevious: false } : {}) });
    assert.equal(res.ok, true);
    if (!from) baseTrack = res.baseTrack;
  }
  assert.deepEqual(layout(batched), layout(once));
  assert.equal(batched.log.damagedUserClip, undefined);
});

test("placement stops when another sequence is opened", () => {
  const p = premiere();
  const res = p.apply({ sequenceId: "other", clips: [word(1, 2, "a", 0, 50)] });
  assert.equal(res.ok, false);
  assert.equal(p.videoTracks[1].list.length, 0);
});

test("a Hero starting before the range does not remove the caption in front of it", () => {
  const p = premiere({ tracks: 3, clips: [{ track: 1, name: "[DC] before", start: 4, end: 5 }] });
  p.apply({ rangeStartSec: 5, rangeEndSec: 8, clips: [{ ...hero(4.8, 6), trackOffset: 1 }, word(5.5, 6, "a", 0, 50)] });
  assert.ok(p.videoTracks[1].list.some((c) => c.name === "[DC] before" && c.end.seconds === 5));
});

const threeTracks = { maxTrackOffset: 2, clips: [word(1, 3, "Le", 0, 30), word(1.2, 3, "motif", 1, 50), word(1.5, 3, "complet", 2, 70)] };

test("when tracks cannot be added, no word is placed over another one", () => {
  for (const throwOnMissingTrack of [false, true]) {
    const p = premiere({ tracks: 2, tracksPerCall: 0, throwOnMissingTrack });
    const res = p.apply(threeTracks);
    assert.equal(res.appliedCount, 1);
    assert.deepEqual(p.videoTracks[1].list.map((c) => c.name), ["[DC] Le"]);
    near(p.videoTracks[1].list[0].end.seconds, 3);
    assert.match(res.errors[0], /up to V4/);
  }
});

test("all tracks are added even if Premiere adds them one at a time", () => {
  const p = premiere({ tracks: 2, tracksPerCall: 1 });
  const res = p.apply(threeTracks);
  assert.deepEqual([...res.errors], []);
  assert.equal(res.appliedCount, 3);
  assert.equal(p.videoTracks.numTracks, 4);
});
