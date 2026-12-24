import test from "node:test";
import assert from "node:assert/strict";
import { buildCaptions, dropHesitationMark, resolvePacingProfile, scriptOf, scriptRuns, segmentWords } from "../segment.mjs";
import { findMissedSpeech, keepHeard, planChunks, tokenize } from "../transcribe.mjs";
import { alignWords, isAlignerInstalled, releaseAligner } from "../align.mjs";
import { collapseLoops, FIHRIA_4BIT, FIHRIA_8BIT, isPlausible, mergeReadings, parseReading, pickGraphicsCard, planAttempts, textOfReading } from "../asr.mjs";
import { applyBrandKeywords, applyLoanwordDictionary, FRENCH_IN_ARABIC_LETTERS } from "../darija-utils.mjs";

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

test("on-screen rows are counted the way the timeline shows them", () => {
  const rows = (text) => scriptRuns(say(text));
  assert.equal(rows("و l'équipe"), 1);
  assert.equal(rows("l'offre و le pack"), 2);
  assert.equal(rows("بـ 5900 درهم"), 1);
  assert.equal(rows("كل séance بوحدها"), 3);
});

test("pacing profile limits are respected", () => {
  assert.ok(resolvePacingProfile("reels").maxWords <= 3);
  assert.equal(scriptOf("séances"), "lat");
  assert.equal(scriptOf("درهم"), "ar");
});

test("transcript clean-up helpers", () => {
  const looped = collapseLoops(Array(30).fill("شكرا").join(" "));
  assert.ok(looped.split(" ").length < 6);
  assert.ok(tokenize("واش سمعتي مزيان؟ 4 séances").length >= 5);
  const brand = (text) => applyBrandKeywords(say(text), ["Néo Aura", "Flora Vallée"]).map((w) => w.text).join(" ");
  assert.equal(brand("chez neo aura"), "chez Néo Aura");
  assert.equal(brand("ديال Floravali، غادي"), "ديال Flora Vallée، غادي");
  assert.equal(brand("في Flhora Valley"), "في Flora Vallée");
  assert.equal(brand("la floraison والعناية"), "la floraison والعناية");
  const [first, second] = applyBrandKeywords([{ text: "Floravali", startMs: 1000, endMs: 1600 }], ["Flora Vallée"]);
  assert.ok(first.startMs === 1000 && first.endMs === second.startMs && second.endMs === 1600);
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

const DANGLING = /(^|\s)(de|d'|du|des|le|la|les|et|à|en|pour|avec|un|une|في|ف|ديال|من|باش|على|و|مع|the|of|to|and|\S*ـ)$/i;

test("a caption never ends on a connector, even when the speaker pauses after it", () => {
  const cases = [
    ["Le motif de consultation هو الألم", { pauses: { 2: 900 } }],
    ["عندنا العرض ديال 4 séances individuelles", { pauses: { 2: 1100 } }],
    ["كنوجدو السنان باش نوصلو لمرحلة التركيب", { pauses: { 2: 800 } }],
    ["غادي نبداو في الأول من الفحص ديال السنان", { pauses: { 2: 750, 4: 750 } }],
    ["بغينا نـ confirmer معاك le rendez-vous", { pauses: { 1: 800, 4: 900 } }],
    ["on commence par la pose et le contrôle de la couronne", { pauses: { 3: 800, 5: 900, 8: 850 } }],
  ];
  for (const [text, options] of cases) {
    for (const pacingMode of ["reels", "longform"]) {
      const words = say(text, options);
      const out = texts(caption(words, { pacingMode }));
      for (const line of out) assert.ok(!DANGLING.test(line), `"${line}" is left hanging: ${out.join(" | ")}`);
      assert.equal(out.join(" "), text, "a word was lost");
    }
  }
});

test("dots after a connector are a hesitation, not the end of a phrase", () => {
  const cut = (upToConnector, rest, clean = dropHesitationMark) => {
    const pauses = { [upToConnector.split(" ").length - 1]: 900 };
    return texts(caption(say(`${upToConnector} ${rest}`, { pauses }).map((w) => ({ ...w, text: clean(w.text) }))));
  };
  assert.deepEqual(cut("Le motif de...", "consultation"), ["Le motif de consultation"]);
  assert.deepEqual(cut("جبتها من...", "المغرب"), ["جبتها من المغرب"]);
  assert.deepEqual(cut("التركيب ديال،", "الأسنان"), ["التركيب ديال الأسنان"]);
  assert.deepEqual(cut("Le prix et.", "la qualité"), ["Le prix et la qualité"]);
  assert.equal(cut("Le motif de...", "consultation", (t) => t).length, 2); // what the dots did before
  // Anything else keeps its marks: these really end.
  for (const text of ["صافي...", "consultation.", "pour qui ?", "chez qui?", "un."]) assert.equal(dropHesitationMark(text), text);
});

test("a word written twice but said once is shown once", () => {
  const at = (text, startMs, endMs, score = -1) => ({ text, startMs, endMs, score });
  const once = keepHeard([at("هذا", 0, 220), at("pause.", 220, 600, -8), at("pause.", 600, 640), at("نخليوه", 640, 900)]);
  assert.deepEqual(once.kept.map((w) => [w.text, w.startMs, w.endMs]), [["هذا", 0, 220], ["pause.", 220, 640], ["نخليوه", 640, 900]]);
  assert.deepEqual(once.dropped, ["pause."]);
  assert.equal(keepHeard([at("لا", 0, 360), at("لا", 360, 500)]).kept.length, 2);
  assert.deepEqual(keepHeard([at("صافي", 0, 300), at("oui", 300, 400, -9)]).dropped, ["oui"]);
});

test("words of one phrase are not left alone on screen", () => {
  for (const [text, options] of [
    ["كنبداو الخدمة فعملية التركيب ديال الضرس", {}],
    ["السنان لي فيهم تسوس كنعالجوهم قبل", {}],
    ["درنا ليها couronne provisoire اليوم", {}],
  ]) {
    const out = texts(caption(say(text, options), { pacingMode: "reels" }));
    assert.ok(!out.some((t) => !t.includes(" ")), `one-word caption: ${out.join(" | ")}`);
  }
  // A word with real silence on both sides is a phrase of its own.
  assert.ok(texts(caption(say("هادي هي النتيجة مزيان دابا نكملو الخدمة", { pauses: { 2: 1500, 3: 1500 } }))).includes("مزيان"));
});

// What the model server returns: pieces of text as bytes, which may cut a letter in two.
const pieces = (...list) => list.map(([text, logprob]) => ({ bytes: [...Buffer.from(text)], logprob }));
const reading = (...list) => list.map(([text, ...confidence]) => ({ text, confidence }));

test("a reading becomes words with their confidence, without the language tag", () => {
  const seance = [...Buffer.from(" séance")];
  const words = parseReading([
    ...pieces(["language", 0], [" Darija", 0], ["عندك", -0.1], [" 6", -0.4]),
    { bytes: seance.slice(0, 3), logprob: -0.2 }, // half of the "é"
    { bytes: seance.slice(3), logprob: -0.3 },
    ...pieces(["s", -0.5], ["،", -0.6]),
  ]);
  assert.deepEqual(words, reading(["عندك", -0.1], ["6", -0.4], ["séances،", -0.2, -0.3, -0.5, -0.6]));
  assert.deepEqual(parseReading(pieces(["language", 0], [" None", 0])), []);
});

test("the surer of two readings wins, word by word", () => {
  const merge = (a, b) => textOfReading(mergeReadings(a, b));
  // Real case: the long slice skipped the "6"; the short one heard it, but took "corps" for "cours".
  assert.equal(
    merge(
      reading(["عندك", -0.68], ["séance", -0.47], ["corps", 0], ["complet.", 0]),
      reading(["عندك", 0], ["6", 0], ["séances", 0], ["cours", -0.64], ["complet", -0.1])
    ),
    "عندك 6 séances corps complet."
  );
  assert.equal(merge(reading(["6", 0], ["séances", 0], ["cours", -0.5], ["complet", -0.1]), reading(["6", 0], ["séances", 0], ["corps", -0.2], ["complet", 0])), "6 séances corps complet");
  // The same sounds: the surer spelling. Punctuation comes from the reading with more context.
  assert.equal(merge(reading(["séances", 0], ["dépilation", -0.46]), reading(["séances", 0], ["d'épilation", -0.01])), "séances d'épilation");
  assert.equal(merge(reading(["complet،", -0.5]), reading(["complet", 0])), "complet،");
  // Hardly surer: the first reading stays.
  assert.equal(merge(reading(["seulement", -0.29]), reading(["Solement", -0.28])), "seulement");
  // A made-up sentence never gets in, however sure the model is of it.
  assert.equal(merge(reading(["هاديك", -0.5]), reading(["هاديك", -0.5], ...Array(9).fill(["كلام", 0]))), "هاديك");
  assert.equal(merge(reading(["هاديك", -0.5]), []), "هاديك");
});

test("a sentence made up over a noise is refused, a stuck but real reading is kept", () => {
  const words = (text) => text.split(" ").map((w) => ({ text: w, confidence: [-0.1] }));
  assert.equal(isPlausible(words("السلام عليكم مرحبا بكم معنا في هاد الفيديو الجديد اليوم"), 0.7), false);
  assert.equal(isPlausible(words("غادي نشوفو le motif de consultation"), 2.5), true);
  const stuck = words("غادي نشوفو le motif de consultation " + "شكرا بزاف ".repeat(200).trim());
  assert.equal(isPlausible(stuck, 10), true);
  assert.equal(textOfReading(stuck), "غادي نشوفو le motif de consultation شكرا بزاف");
});

test("an article left alone by a French noun is not shown", () => {
  for (const [said, shown] of [
    ["تستافدي من الـ pack", "تستافدي من pack"],
    ["فالـ mobile والـ équipe", "فـ mobile و équipe"],
    ["للـ office", "لـ office"],
    ["لـ Barcelona كال ليا", "لـ Barcelona كال ليا"],
    ["هاديك الـ...", "هاديك..."],
  ]) assert.equal(tokenize(said).join(" "), shown);
});

test("French written in Arabic letters is put back in Latin letters", () => {
  const fix = (text) => applyLoanwordDictionary(say(text), FRENCH_IN_ARABIC_LETTERS, []).map((w) => w.text).join(" ");
  assert.equal(fix("دونك درنا ليها بروفيزوار ديجا"), "donc درنا ليها provisoire déjà");
  assert.equal(fix("هو الموتيف، صافي"), "هو le motif، صافي");
});

test("the model is chosen from the memory that is really free on the graphics card", () => {
  const listing = (free) => `Available devices:\n  Vulkan0: AMD Radeon(TM) 610M (8044 MiB, 7641 MiB free)\n  Vulkan1: NVIDIA GeForce RTX 4060 Laptop GPU (7956 MiB, ${free} MiB free)\n`;
  const all = [FIHRIA_8BIT, FIHRIA_4BIT];
  const plan = (files, free) => planAttempts(files, pickGraphicsCard(listing(free))).map((a) => `${a.file === FIHRIA_8BIT ? 8 : 4}:${a.device}`);
  assert.deepEqual(plan(all, 7188), ["8:Vulkan1", "4:Vulkan1", "4:none"]);
  assert.deepEqual(plan(all, 3300), ["4:Vulkan1", "4:none"]);
  assert.deepEqual(plan(all, 900), ["4:none"], "integrated graphics or a full card were used");
  assert.deepEqual(plan([FIHRIA_4BIT], 7188), ["4:Vulkan1", "4:none"]);
  assert.deepEqual(plan([FIHRIA_8BIT], 7188), ["8:Vulkan1", "8:none"]);
  assert.equal(pickGraphicsCard("Available devices:\n"), null);
  for (const name of ["AMD Radeon RX 7600", "Intel(R) Arc(TM) B580 Graphics", "NVIDIA RTX A2000"]) assert.equal(pickGraphicsCard(`  Vulkan0: ${name} (8000 MiB, 7000 MiB free)`)?.id, "Vulkan0", name);
  for (const name of ["Intel(R) UHD Graphics 770", "Intel(R) Arc(TM) 140V GPU (16GB)", "AMD Radeon(TM) Graphics"]) assert.equal(pickGraphicsCard(`  Vulkan0: ${name} (8000 MiB, 7000 MiB free)`), null, name);
});

test("a made-up transcript that cannot fit its audio does not stop the job", { skip: !isAlignerInstalled() }, async () => {
  const noise = Int16Array.from({ length: 16000 * 0.7 }, (_, i) => Math.round(Math.sin(i * 1.7) * 300));
  const invented = Array(4).fill("هادا كلام طويل بزاف ما يمكنش يتقال فهاد الوقت القصير وماشي ممكن يكون صحيح نهائيا").join(" ").split(" ");
  const placed = await alignWords(noise, invented);
  await releaseAligner();
  assert.equal(placed.length, invented.length);
  assert.ok(placed.every((w) => w.score < -8.5), "an impossible word was taken as heard");
});
