import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { load } from "./load.mjs";

const { scanSystemFontsSync, scanSystemFonts, searchFonts, resolveFont, findFont, parseFontFaces } = await load("js/lib/fontScanner.ts");

// --- A tiny font writer: just the tables the scanner reads ---------------------------------
const u16 = (...v) => v.flatMap((x) => [(x >> 8) & 255, x & 255]);
const u32 = (...v) => v.flatMap((x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
const utf16 = (s) => [...s].flatMap((c) => u16(c.charCodeAt(0)));

function nameTable(names) {
  const records = [];
  const strings = [];
  for (const [id, text] of names) {
    const bytes = utf16(text);
    records.push(...u16(3, 1, 0x0409, id, bytes.length, strings.length));
    strings.push(...bytes);
  }
  return [...u16(0, names.length, 6 + records.length), ...records, ...strings];
}

function cmapTable(codePoints) {
  const segments = [...codePoints.map((cp) => [cp, cp]).sort((a, b) => a[0] - b[0]), [0xffff, 0xffff]];
  const n = segments.length;
  const body = [
    ...u16(n * 2, 0, 0, 0),
    ...segments.flatMap(([, end]) => u16(end)),
    ...u16(0),
    ...segments.flatMap(([start]) => u16(start)),
    ...segments.flatMap(([start]) => u16(start === 0xffff ? 1 : (5 - start) & 0xffff)),
    ...segments.flatMap(() => u16(0)),
  ];
  return [...u16(0, 1, 3, 1), ...u32(12), ...u16(4, body.length + 6, 0), ...body];
}

const fixed = (v) => u32(Math.round(v * 65536));
const fvarTable = (instances) => [
  ...u16(1, 0, 16, 2, 1, 20, instances.length, 8),
  ...[..."wght"].map((c) => c.charCodeAt(0)), ...fixed(200), ...fixed(400), ...fixed(900), ...u16(0, 256),
  ...instances.flatMap(([nameId, weight]) => [...u16(nameId, 0), ...fixed(weight)]),
];

function sfnt(tables, at = 0) {
  const entries = Object.entries(tables);
  let offset = at + 12 + entries.length * 16;
  const directory = [];
  const body = [];
  for (const [tag, bytes] of entries) {
    directory.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(0, offset, bytes.length));
    body.push(...bytes);
    offset += bytes.length;
  }
  return [...u32(0x4f54544f), ...u16(entries.length, 0, 0, 0), ...directory, ...body];
}

const LATIN = [0x41, 0x61, 0xe9];
const ARABIC = [0x0627, 0x0628, 0x062d, 0x0645];
const font = (family, style, { ps, weight = 400, letters = LATIN, extra = {}, names = [] } = {}) => ({
  name: nameTable([[1, family], [2, style], [4, `${family} ${style}`], [6, ps ?? `${family.replace(/\s/g, "")}-${style}`], ...names]),
  "OS/2": [...u16(4, 0, weight, 5)],
  cmap: cmapTable(letters),
  ...extra,
});
const collection = (...faces) => {
  const head = 12 + faces.length * 4;
  const offsets = [];
  const body = [];
  for (const f of faces) {
    offsets.push(head + body.length);
    body.push(...sfnt(f, head + body.length));
  }
  return [...[..."ttcf"].map((c) => c.charCodeAt(0)), ...u16(1, 0), ...u32(faces.length, ...offsets), ...body];
};

function machine() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dc-fonts-"));
  const put = (file, bytes) => {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, Buffer.from(bytes));
    return full;
  };
  const env = {
    WINDIR: path.join(root, "Windows"),
    LOCALAPPDATA: path.join(root, "Users", "Zoé", "AppData", "Local"),
    APPDATA: path.join(root, "Users", "Zoé", "AppData", "Roaming"),
    CommonProgramFiles: path.join(root, "Common"),
  };
  return { root, put, env, done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("finds Windows, per-user, registry, Adobe, collection and variable fonts", async () => {
  const m = machine();
  try {
    m.put("Windows/Fonts/plain.ttf", sfnt(font("Plain", "Regular")));
    m.put("Windows/Fonts/pair.ttc", collection(font("Pair", "Regular"), font("Pair", "Bold", { weight: 700 })));
    m.put("Windows/Fonts/broken.ttf", [1, 2, 3]);
    m.put("Windows/Fonts/readme.txt", sfnt(font("NotAFont", "Regular")));
    m.put("Users/Zoé/AppData/Local/Microsoft/Windows/Fonts/mine.otf", sfnt(font("Mine", "Black", { weight: 900, letters: [...LATIN, ...ARABIC] })));
    const registered = m.put("Polices achetées/Déco.otf", sfnt(font("Deco Text", "Bold", { weight: 700 })));
    // Creative Cloud: hidden files, no extension, next to metadata.
    m.put("Users/Zoé/AppData/Roaming/Adobe/CoreSync/plugins/livetype/r/24531", sfnt(font("Synced Sans", "Bold", { weight: 700 })));
    m.put("Users/Zoé/AppData/Roaming/Adobe/CoreSync/plugins/livetype/r/.24532", sfnt(font("Synced Sans", "Italic")));
    m.put("Users/Zoé/AppData/Roaming/Adobe/CoreSync/plugins/livetype/r/notes.xml", sfnt(font("Metadata", "Regular")));
    m.put("Users/Zoé/AppData/Roaming/Adobe/User Owned Fonts/uploaded", sfnt(font("Uploaded", "Regular")));
    m.put("Common/Adobe/Fonts/shared.otf", sfnt(font("Shared", "Regular")));
    m.put("Windows/Fonts/flex.ttf", sfnt(font("Flex", "Regular", {
      extra: { fvar: fvarTable([[257, 400], [258, 700]]) },
      names: [[25, "Flex"], [256, "Weight"], [257, "Regular"], [258, "Bold"]],
    })));

    const calls = [];
    const deps = {
      fs, path, env: m.env,
      spawnSync: (cmd, args) => {
        calls.push([cmd, ...args].join(" "));
        const line = args.at(-1).includes("HKCU") ? `    Deco (TrueType)    REG_SZ    ${registered}` : "    Plain (TrueType)    REG_EXPAND_SZ    plain.ttf";
        return { status: 0, stdout: `\r\n${line}\r\n` };
      },
    };
    const fonts = scanSystemFontsSync(deps);
    const names = fonts.map((f) => f.postScriptName).sort();
    assert.deepEqual(names, ["DecoText-Bold", "Flex-Bold", "Flex-Regular", "Mine-Black", "Pair-Bold", "Pair-Regular", "Plain-Regular",
      "Shared-Regular", "SyncedSans-Bold", "SyncedSans-Italic", "Uploaded-Regular"]);
    assert.ok(calls.every((c) => c.includes("chcp 65001")), "registry text is read as UTF-8");

    const by = (n) => findFont(fonts, n);
    assert.equal(by("SyncedSans-Bold").source, "adobe");
    assert.equal(by("SyncedSans-Bold").displayName, "Synced Sans Bold");
    assert.equal(by("SyncedSans-Bold").familyName, "Synced Sans");
    assert.equal(by("Pair-Bold").collection, true);
    assert.deepEqual(by("Flex-Bold").variation, { wght: 700 });
    assert.equal(by("Flex-Bold").weight, 700);
    assert.equal(by("Mine-Black").arabic, true);
    assert.equal(by("Plain-Regular").arabic, false);
    assert.equal(by("Plain-Regular").latin, true);
    assert.deepEqual((await scanSystemFonts(deps)).map((f) => f.postScriptName), fonts.map((f) => f.postScriptName));
  } finally {
    m.done();
  }
});

test("a static font wins over the same style of a variable font", () => {
  const m = machine();
  try {
    const flex = font("Flex", "Regular", { extra: { fvar: fvarTable([[258, 700]]) }, names: [[25, "Flex"], [258, "Bold"]] });
    m.put("Windows/Fonts/a-flex.ttf", sfnt(flex));
    m.put("Windows/Fonts/b-flexbold.ttf", sfnt(font("Flex", "Bold", { weight: 700 })));
    const [bold] = scanSystemFontsSync({ fs, path, env: m.env });
    assert.equal(bold.postScriptName, "Flex-Bold");
    assert.equal(bold.fileName, "b-flexbold.ttf");
  } finally {
    m.done();
  }
});

test("search ignores case, accents, separators and word order", () => {
  const f = (displayName, postScriptName) => ({ displayName, familyName: displayName, postScriptName });
  const fonts = [f("Arial Black", "Arial-Black"), f("Cairo Bold", "Cairo-Bold"), f("Époque Bold", "Epoque-Bold"), f("Old Cairo", "OldCairo")];
  const names = (q) => searchFonts(fonts, q).map((x) => x.displayName);
  assert.deepEqual(names("CAIRO"), ["Cairo Bold", "Old Cairo"]);
  assert.deepEqual(names("bold cairo"), ["Cairo Bold"]);
  assert.deepEqual(names("cairo-bold"), ["Cairo Bold"]);
  assert.deepEqual(names("epoque"), ["Époque Bold"]);
  assert.equal(names("").length, 4);
  assert.deepEqual(names("nothing"), []);
});

test("a caption never uses a font that cannot write its script", () => {
  const f = (postScriptName, arabic, weight = 700) => ({ postScriptName, displayName: postScriptName, familyName: postScriptName, arabic, latin: true, weight });
  const fonts = [f("Aaa-Thin", true, 100), f("Poppins-Bold", false), f("SegoeUI-Bold", true)];
  assert.equal(resolveFont(fonts, "Poppins-Bold", "lat").postScriptName, "Poppins-Bold");
  assert.equal(resolveFont(fonts, "Poppins-Bold", "ar").postScriptName, "SegoeUI-Bold");
  assert.equal(resolveFont(fonts, "", "ar").postScriptName, "SegoeUI-Bold", "missing default falls back to an installed bold face");
  assert.equal(resolveFont([], "Cairo-Bold", "ar"), undefined);
});

test("damaged files never break the scan", () => {
  const good = sfnt(font("Plain", "Regular"));
  for (let cut = 0; cut < good.length; cut += 7) {
    const bytes = Uint8Array.from(good.slice(0, cut));
    assert.doesNotThrow(() => parseFontFaces((o, n) => (o < bytes.length ? bytes.subarray(o, o + n) : null)));
  }
});

test("reads this computer's real fonts", { skip: process.platform !== "win32" }, () => {
  const started = performance.now();
  const fonts = scanSystemFontsSync({ fs, path, env: process.env, homeDir: os.homedir(), spawnSync });
  const ms = performance.now() - started;
  assert.ok(fonts.length >= 50, `only ${fonts.length} fonts`);
  assert.ok(findFont(fonts, "ArialMT") && findFont(fonts, "SegoeUI-Bold")?.arabic);
  assert.equal(new Set(fonts.map((f) => f.postScriptName.toLowerCase())).size, fonts.length, "no duplicates");
  console.log(`  ${fonts.length} fonts, ${fonts.filter((f) => f.arabic).length} with Arabic, ${fonts.filter((f) => f.variation).length} variable styles, ${Math.round(ms)} ms`);
});
