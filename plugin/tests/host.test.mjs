// Runs the real ExtendScript placement code against a small Premiere look-alike.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { bundle } from "./load.mjs";

const TPS = 254016000000;
const code = await bundle("jsx/ppro/ppro.ts", { format: "iife", globalName: "host", target: "es2015" });

const time = (sec) => ({ get seconds() { return sec; }, get ticks() { return String(Math.round(sec * TPS)); }, set ticks(v) { assert.match(String(v), /^\d+$/); sec = Number(v) / TPS; } });

function premiere({ tracks = 2, fps = 25, clips = [], defaultDur = 5 } = {}) {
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
  const param = (displayName, value) => ({ displayName, value, keys: [], getValue() { return this.value; }, setValue(v) { this.value = v; }, setTimeVarying() {}, addKey(t) { this.keys.push(t); }, setValueAtKey() {}, setInterpolationTypeAtKey() {}, setColorValue(...a) { this.color = a; return true; }, getColorValue() { throw new Error("getColorValue must never be probed"); } });
  const coll = (list) => Object.assign([...list], { numItems: list.length, getParamForDisplayName: (n) => list.find((p) => p.displayName === n) || null });
  const put = (track, name, start, end, inPoint = 0, props = []) => {
    const list = videoTracks[track].list;
    // Overwrite edit, like Premiere: trims or removes whatever is underneath.
    for (let i = list.length - 1; i >= 0; i--) {
      const c = list[i];
      if (c.end.seconds <= start + 1e-6 || c.start.seconds >= end - 1e-6) continue;
      if (c.start.seconds < start - 1e-6) c.end = time(start); else list.splice(i, 1);
      if (c.user) log.damagedUserClip = c.name;
    }
    const comps = [
      { displayName: "Motion", matchName: "ADBE Motion", properties: coll([param("Position", [0.5, 0.5]), param("Scale", 100)]) },
      { displayName: "Opacity", matchName: "ADBE Opacity", properties: coll([param("Opacity", 100)]) },
    ];
    const item = {
      name, start: time(start), end: time(end), inPoint: time(inPoint), outPoint: time(inPoint + end - start),
      components: Object.assign(comps, { numItems: 2 }), props,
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
    timebase: String(TPS / fps), videoTracks,
    importMGT(path, ticks, track) {
      if (track >= videoTracks.numTracks) return null;
      const start = Number(ticks) / TPS;
      const native = path.includes("native");
      const props = native ? [] : [param("FIRE", JSON.stringify({ textEditValue: "FIRE", fontEditValue: ["Impact"], fontTextRunLength: [4] })), param("Start", 0), param("End", 0)];
      return put(track, "tpl", start, start + defaultDur, native ? 3600 : 0, props);
    },
  };
  const qe = { project: { getActiveSequence: () => ({ addTracks: (n) => { for (let i = 0; i < n; i++) addTrack(); } }) } };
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
