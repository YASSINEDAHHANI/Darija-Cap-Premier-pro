import { csi } from "./utils/bolt";
import { child_process, fs, os, path, zlib } from "./cep/node";
import type {
  BaseStyleId,
  CaptionSegment,
  HeroIntensity,
  HeroStyleId,
  LanguageMode,
  MaxLines,
  MogrtTimelinePlan,
  PacingMode,
  PaletteSettings,
  PresetCatalog,
  ScriptMode,
  StyledPlanOutput,
  SystemFontItem,
  TimelineAudioClipsResult,
} from "../types/darijacap";
import { deriveGradientPair } from "./colorUtils";
import type { ReadFontFile } from "./captionFonts";
import { scanSystemFonts } from "./fontScanner";
import {
  applyClientHeroDensity,
  groupWordsForPreview,
  resolvePacingProfile,
} from "./captionUtils";
import {
  PLACEHOLDER_PRESET_CATALOG,
  scanPresetsFromDisk,
} from "./presetDiscovery";
import {
  ensureMaterializedNativeMogrt,
  findNativeStyle,
  NATIVE_BASE_STYLES,
  NATIVE_HERO_STYLES,
} from "./nativeMogrtBuilder";
import { MOCK_WORDS_STREAM } from "./mockData";

export const isCepEnvironment = (): boolean =>
  typeof window !== "undefined" && typeof window.cep !== "undefined";

function resolveRuntimeRoot(): string {
  if (!isCepEnvironment()) return "";
  const rawExtRoot = csi.getSystemPath("extension");
  let realExtRoot = rawExtRoot;
  try {
    realExtRoot = fs.realpathSync(rawExtRoot);
  } catch {
    realExtRoot = rawExtRoot;
  }

  const candidates = [
    path.resolve(realExtRoot, "..", "..", "..", "runtime"),
    path.resolve(realExtRoot, "..", "..", "runtime"),
    path.resolve(realExtRoot, "..", "runtime"),
    path.resolve(realExtRoot, "runtime"),
    path.resolve(rawExtRoot, "..", "..", "..", "runtime"),
    path.resolve(rawExtRoot, "..", "runtime"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "engine", "transcribe.mjs"))) {
      return candidate;
    }
  }
  return candidates[0];
}

function resolveFfmpegExecutable(runtimeRoot: string): string {
  if (!isCepEnvironment()) return "ffmpeg";
  const exeName = os.platform() === "win32" ? "ffmpeg.exe" : "ffmpeg";
  const bundled = path.join(runtimeRoot, "bin", exeName);
  if (fs.existsSync(bundled)) return bundled;

  const check = child_process.spawnSync(exeName, ["-version"], {
    encoding: "utf8",
  });
  if (check.status === 0) return exeName;

  if (os.platform() === "win32" && process.platform === "win32" && process.env.LOCALAPPDATA) {
    const wingetBase = path.join(
      process.env.LOCALAPPDATA,
      "Microsoft",
      "WinGet",
      "Packages"
    );
    if (fs.existsSync(wingetBase)) {
      const dirs = fs
        .readdirSync(wingetBase)
        .filter((d) => d.toLowerCase().includes("ffmpeg"));
      for (const d of dirs) {
        const sub = path.join(wingetBase, d);
        for (const sd of fs.readdirSync(sub)) {
          const candidate = path.join(sub, sd, "bin", exeName);
          if (fs.existsSync(candidate)) return candidate;
        }
      }
    }
  }

  return exeName;
}

function resolveNodeExecutable(): string {
  if (!isCepEnvironment()) return "node";
  const exeName = os.platform() === "win32" ? "node.exe" : "node";
  const check = child_process.spawnSync(exeName, ["-v"], { encoding: "utf8" });
  if (check.status === 0) return exeName;

  if (os.platform() === "win32") {
    const winCandidates = [
      "C:\\Program Files\\nodejs\\node.exe",
      path.join(os.homedir(), "AppData", "Local", "Programs", "nodejs", "node.exe"),
    ];
    for (const c of winCandidates) {
      if (fs.existsSync(c)) return c;
    }
  }
  return exeName;
}

function encodeFileUrl(absPath: string): string {
  const segments = absPath.split(/[/\\]+/).filter(Boolean);
  const encoded = segments
    .map((seg, idx) =>
      idx === 0 && /^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg)
    )
    .join("/");
  return absPath.startsWith("/") ? `file:///${encoded}` : `file:///${encoded}`;
}

export function loadPresetCatalog(): PresetCatalog {
  if (!isCepEnvironment()) {
    return PLACEHOLDER_PRESET_CATALOG;
  }

  try {
    const runtimeRoot = resolveRuntimeRoot();
    const presetsDir = path.join(runtimeRoot, "presets");
    return scanPresetsFromDisk(
      presetsDir,
      fs,
      path,
      (group, filename) => {
        const abs = path.join(presetsDir, group, filename);
        return encodeFileUrl(abs);
      },
      zlib
    );
  } catch {
    return PLACEHOLDER_PRESET_CATALOG;
  }
}

export async function fetchPresetCatalog(): Promise<PresetCatalog> {
  if (isCepEnvironment()) {
    return loadPresetCatalog();
  }
  try {
    const res = await fetch("/__presets/catalog", { cache: "no-store" });
    if (!res.ok) return PLACEHOLDER_PRESET_CATALOG;
    return (await res.json()) as PresetCatalog;
  } catch {
    return PLACEHOLDER_PRESET_CATALOG;
  }
}

/** Every font Premiere can use on this PC. The panel stays responsive while they are read. */
export async function fetchSystemFonts(): Promise<SystemFontItem[]> {
  try {
    if (isCepEnvironment()) {
      return await scanSystemFonts({
        fs,
        path,
        env: process.env,
        homeDir: os.homedir(),
        spawnSync: child_process.spawnSync,
      });
    }
    const res = await fetch("/__fonts", { cache: "no-store" });
    return res.ok ? ((await res.json()) as SystemFontItem[]) : [];
  } catch (err) {
    console.warn("[DarijaCap] Font scan failed:", err);
    return [];
  }
}

export const readFontFile: ReadFontFile = async (font) => {
  if (!isCepEnvironment()) {
    const res = await fetch(`/__fonts/file/${encodeURIComponent(font.postScriptName)}`);
    if (!res.ok) throw new Error(`No file for ${font.postScriptName}`);
    return res.arrayBuffer();
  }
  if (!font.filePath) throw new Error(`No file for ${font.postScriptName}`);
  const bytes = fs.readFileSync(font.filePath);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};

export interface WavExtractionDebugSummary {
  effectiveStartSec: number;
  totalDurationSec: number;
  sliceCount: number;
  slices: Array<{
    clipName: string;
    relStartSec: number;
    relEndSec: number;
    durationSec: number;
  }>;
  ffprobeDurationSec: number;
}

export function buildFfmpegExtractionArgs(
  clipsResult: TimelineAudioClipsResult,
  outWav: string
): { args: string[]; totalDurSec: number } {
  const clips = clipsResult.clips;
  const maxRelEnd = clips.reduce(
    (mx, c) => Math.max(mx, c.rangeOffsetEndSec),
    0
  );
  const totalDurSec = Math.max(
    0.1,
    clipsResult.durationSec > 0 ? clipsResult.durationSec : maxRelEnd
  );
  const totalDur = totalDurSec.toFixed(3);

  const args: string[] = ["-y", "-v", "error"];
  const filterParts: string[] = [];
  const mixInputs: string[] = [];

  clips.forEach((c, idx) => {
    const clipDurSec = Math.max(0.02, c.sourceOutSec - c.sourceInSec);
    const clipDur = clipDurSec.toFixed(3);
    const delayMs = Math.max(0, Math.round(c.rangeOffsetStartSec * 1000));
    const label = `a${idx}`;

    args.push(
      "-ss",
      c.sourceInSec.toFixed(3),
      "-t",
      clipDur,
      "-vn",
      "-i",
      c.mediaPath
    );

    // Pure timeline placement: resample + trim to exact slice dur + single adelay (no concat)
    filterParts.push(
      `[${idx}:a]aresample=16000,aformat=channel_layouts=mono,asetpts=PTS-STARTPTS,atrim=0:${clipDur},asetpts=PTS-STARTPTS,adelay=${delayMs}:all=1[${label}]`
    );
    mixInputs.push(`[${label}]`);
  });

  if (mixInputs.length === 1) {
    filterParts.push(
      `${mixInputs[0]}apad=whole_dur=${totalDur},atrim=0:${totalDur}[outa]`
    );
  } else {
    filterParts.push(
      `${mixInputs.join("")}amix=inputs=${
        mixInputs.length
      }:duration=longest:normalize=0,apad=whole_dur=${totalDur},atrim=0:${totalDur}[outa]`
    );
  }

  args.push(
    "-filter_complex",
    filterParts.join(";"),
    "-map",
    "[outa]",
    "-ar",
    "16000",
    "-ac",
    "1",
    "-c:a",
    "pcm_s16le",
    outWav
  );

  return { args, totalDurSec };
}

function probeWavDurationSec(
  ffprobeBin: string,
  wavPath: string,
  fallbackSec: number
): number {
  try {
    const out = child_process.execFileSync(
      ffprobeBin,
      [
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        wavPath,
      ],
      { encoding: "utf8" }
    );
    const parsed = parseFloat(String(out || "").trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallbackSec;
  } catch {
    return fallbackSec;
  }
}

export async function extractSequenceAudioToWav(
  clipsResult: TimelineAudioClipsResult,
  onProgress?: (stage: string, detail: string) => void
): Promise<{ wavPath: string; debugSummary: WavExtractionDebugSummary }> {
  onProgress?.("Extracting audio...", `${clipsResult.clips.length} slices`);
  const runtimeRoot = resolveRuntimeRoot();
  const ffmpegBin = resolveFfmpegExecutable(runtimeRoot);
  const ffprobeBin = ffmpegBin.toLowerCase().endsWith("ffmpeg.exe")
    ? ffmpegBin.slice(0, -10) + "ffprobe.exe"
    : ffmpegBin === "ffmpeg"
      ? "ffprobe"
      : path.join(path.dirname(ffmpegBin), "ffprobe");

  const workDir = path.join(os.tmpdir(), "darijacap_work");
  fs.mkdirSync(workDir, { recursive: true });
  const outWav = path.join(workDir, `seq_${Date.now()}.wav`);

  const clips = clipsResult.clips;
  if (clips.length === 0) {
    throw new Error("No audio clips found in the selected range/track.");
  }

  const { args, totalDurSec } = buildFfmpegExtractionArgs(clipsResult, outWav);
  await spawnPromise(ffmpegBin, args);

  const ffprobeDurationSec = probeWavDurationSec(
    ffprobeBin,
    outWav,
    totalDurSec
  );

  const debugSummary: WavExtractionDebugSummary = {
    effectiveStartSec: +clipsResult.rangeStartSec.toFixed(3),
    totalDurationSec: +totalDurSec.toFixed(3),
    sliceCount: clips.length,
    slices: clips.map((c) => ({
      clipName: c.clipName,
      relStartSec: +c.rangeOffsetStartSec.toFixed(3),
      relEndSec: +c.rangeOffsetEndSec.toFixed(3),
      durationSec: +(c.sourceOutSec - c.sourceInSec).toFixed(3),
    })),
    ffprobeDurationSec: +ffprobeDurationSec.toFixed(3),
  };

  console.log("[DarijaCap Audio Extract]", JSON.stringify(debugSummary));

  return { wavPath: outWav, debugSummary };
}

function spawnPromise(cmd: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = child_process.spawn(cmd, args, { windowsHide: true });
    let stderr = "";
    proc.stderr?.on("data", (d) => {
      stderr += d.toString();
    });
    proc.on("error", (err) => reject(err));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(cmd)} failed (${code}): ${stderr}`));
    });
  });
}

export interface RunTranscribeParams {
  wavPath: string;
  language: LanguageMode;
  script: ScriptMode;
  pacingMode: PacingMode;
  customMaxWords: number;
  maxLines: MaxLines;
  continuousCaptions: boolean;
  brandKeywords: string[];
  autoHeroFx: boolean;
  heroIntensity: HeroIntensity;
  activeHeroStyles: HeroStyleId[];
  onProgress?: (stage: string, detail: string) => void;
}

export interface TranscriptionStats {
  mock?: boolean;
  warnings?: string[];
  [key: string]: unknown;
}

export interface TranscriptionRunOutput {
  captions: CaptionSegment[];
  srt: string;
  stats: TranscriptionStats;
}

export async function runTranscriptionEngine(
  params: RunTranscribeParams
): Promise<TranscriptionRunOutput> {
  if (!isCepEnvironment()) {
    params.onProgress?.("Extracting audio...", "");
    await sleep(250);
    params.onProgress?.("Transcribing...", "");
    await sleep(320);
    params.onProgress?.("Tagging Hero words...", "");
    await sleep(180);

    const packed = groupWordsForPreview(
      MOCK_WORDS_STREAM,
      params.pacingMode,
      params.maxLines,
      params.customMaxWords
    );
    const captions = applyClientHeroDensity(packed, {
      autoHeroFx: params.autoHeroFx,
      heroIntensity: params.heroIntensity,
      activeHeroStyles: params.activeHeroStyles,
      brandKeywords: params.brandKeywords,
    });

    return {
      captions,
      srt: buildSrtContent(captions),
      stats: { mock: true },
    };
  }

  const runtimeRoot = resolveRuntimeRoot();
  const bridgePath = path.join(runtimeRoot, "engine", "cli-bridge.mjs");
  const nodeBin = resolveNodeExecutable();

  const pacingProfile = resolvePacingProfile(
    params.pacingMode,
    params.customMaxWords
  );
  const maxCharsPerLine =
    params.maxLines === 2
      ? Math.max(18, Math.ceil(pacingProfile.maxChars * 0.6))
      : pacingProfile.maxChars;
  const jobDir = path.join(os.tmpdir(), "darijacap_work");
  fs.mkdirSync(jobDir, { recursive: true });
  const jobPath = path.join(jobDir, `job_${Date.now()}.json`);

  fs.writeFileSync(
    jobPath,
    JSON.stringify({
      wavPath: params.wavPath,
      options: {
        language: params.language,
        script: params.language === "darija" ? params.script : "arabic",
        brandKeywords: params.brandKeywords,
        pacingMode: params.pacingMode,
        customMaxWords: params.customMaxWords,
        maxWordsPerCaption: pacingProfile.maxWords,
        maxLines: params.maxLines,
        maxCharsPerLine,
        continuousCaptions: params.continuousCaptions,
        autoHeroFx: params.autoHeroFx,
        heroIntensity: params.heroIntensity,
        activeHeroStyles: params.activeHeroStyles,
      },
    }),
    "utf8"
  );

  return new Promise((resolve, reject) => {
    const proc = child_process.spawn(nodeBin, [bridgePath, jobPath], {
      cwd: runtimeRoot,
      windowsHide: true,
    });

    // Decode as a stream: an Arabic letter can straddle two chunks.
    proc.stdout?.setEncoding("utf8");
    proc.stderr?.setEncoding("utf8");

    let stdoutBuffer = "";
    let stderrBuffer = "";
    let finalResult: TranscriptionRunOutput | null = null;
    let errorMsg: string | null = null;

    proc.stdout?.on("data", (chunk) => {
      stdoutBuffer += chunk.toString();
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const evt = JSON.parse(line);
          if (evt.type === "progress") {
            params.onProgress?.(evt.stage, evt.detail || "");
          } else if (evt.type === "result") {
            finalResult = evt.data;
            // Do not depend on a clean process exit once the captions are here.
            setTimeout(() => settle(0), 2000);
          } else if (evt.type === "error") {
            errorMsg = evt.message;
          }
        } catch {
          // Ignore non-JSON log lines
        }
      }
    });

    proc.stderr?.on("data", (d) => {
      stderrBuffer += d.toString();
    });

    let settled = false;
    const settle = (code: number | null, spawnError?: Error) => {
      if (settled) return;
      settled = true;
      if (proc.exitCode === null) proc.kill();
      for (const file of [jobPath, params.wavPath]) {
        try {
          fs.rmSync(file, { force: true });
        } catch {
          // ignore
        }
      }
      if (spawnError) {
        reject(spawnError);
        return;
      }
      if (errorMsg) {
        reject(new Error(errorMsg));
        return;
      }
      if (code !== 0 || !finalResult) {
        reject(
          new Error(
            `Transcription engine exited (${code}): ${stderrBuffer.slice(0, 400)}`
          )
        );
        return;
      }
      resolve(finalResult);
    };
    proc.on("error", (err) => settle(null, err));
    proc.on("close", (code) => settle(code));
  });
}

function formatSrtTimestamp(ms: number): string {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3600000);
  const mins = Math.floor((clamped % 3600000) / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const millis = clamped % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(
    2,
    "0"
  )}:${String(secs).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
}

export function buildSrtContent(
  captions: CaptionSegment[],
  offsetMs = 0
): string {
  const safeOffset = Math.max(0, Math.round(offsetMs));
  const blocks = captions.map((c, idx) => {
    const rawText = c.text || c.words.map((w) => w.text).join(" ");
    const normalizedText = rawText.replace(/\r?\n/g, "\r\n");
    return `${idx + 1}\r\n${formatSrtTimestamp(
      c.startMs + safeOffset
    )} --> ${formatSrtTimestamp(c.endMs + safeOffset)}\r\n${normalizedText}`;
  });
  return blocks.length > 0 ? `${blocks.join("\r\n\r\n")}\r\n` : "";
}

export function buildStyledPlan(params: {
  sequenceName: string;
  rangeStartSec: number;
  language: LanguageMode;
  script: ScriptMode;
  baseStyleId: BaseStyleId;
  activeHeroStyles: HeroStyleId[];
  palette: PaletteSettings;
  captions: CaptionSegment[];
}): StyledPlanOutput {
  const offsetMs = Math.round(params.rangeStartSec * 1000);
  return {
    version: "1.0",
    generatedAt: new Date().toISOString(),
    sequenceName: params.sequenceName,
    rangeStartSec: params.rangeStartSec,
    language: params.language,
    script: params.script,
    baseStyleId: params.baseStyleId,
    activeHeroStyles: params.activeHeroStyles,
    palette: {
      text: deriveGradientPair(
        params.palette.textColor,
        params.palette.textColorMode
      ),
      highlight: deriveGradientPair(
        params.palette.highlightColor,
        params.palette.highlightColorMode
      ),
      hero: deriveGradientPair(
        params.palette.heroColor,
        params.palette.heroColorMode
      ),
      verticalPositionPct: params.palette.verticalPositionPct,
    },
    captions: params.captions.map((c) => ({
      id: c.id,
      startMs: c.startMs,
      endMs: c.endMs,
      timelineStartMs: offsetMs + c.startMs,
      timelineEndMs: offsetMs + c.endMs,
      text: c.text || c.words.map((w) => w.text).join(" "),
      words: c.words.map((w) => ({
        ...w,
        timelineStartMs: offsetMs + w.startMs,
        timelineEndMs: offsetMs + w.endMs,
      })),
    })),
  };
}

function formatFileStamp(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(
    date.getHours()
  )}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

export function writeExportArtifacts(params: {
  projectPath: string;
  sequenceName: string;
  srtContent: string;
  styledPlan: StyledPlanOutput;
}): { srtPath: string; planPath: string; exportDir: string; srtFileName: string } {
  const safeSeq =
    (params.sequenceName || "sequence").replace(/[^a-zA-Z0-9_-]+/g, "_") ||
    "sequence";
  const stamp = formatFileStamp();
  let srtFileName = `${safeSeq}_captions_${stamp}.srt`;

  if (!isCepEnvironment()) {
    return {
      exportDir: "browser-download",
      srtPath: srtFileName,
      srtFileName,
      planPath: "darijacap_styled_plan.json",
    };
  }

  const baseDir = params.projectPath
    ? path.dirname(params.projectPath)
    : os.tmpdir();
  const exportDir = path.join(baseDir, "DarijaCap_Exports");
  fs.mkdirSync(exportDir, { recursive: true });

  let srtPath = path.join(exportDir, srtFileName);
  if (fs.existsSync(srtPath)) {
    srtFileName = `${safeSeq}_captions_${stamp}_${Date.now() % 1000}.srt`;
    srtPath = path.join(exportDir, srtFileName);
  }
  const planPath = path.join(exportDir, "darijacap_styled_plan.json");

  // Prepend UTF-8 BOM + ensure CRLF line endings for Premiere Pro 2026 Arabic + Latin import
  const crlfSrt = params.srtContent.replace(/\r?\n/g, "\r\n");
  const bomSrt = crlfSrt.startsWith("\uFEFF") ? crlfSrt : `\uFEFF${crlfSrt}`;
  fs.writeFileSync(srtPath, bomSrt, "utf8");
  fs.writeFileSync(planPath, JSON.stringify(params.styledPlan, null, 2), "utf8");

  return { exportDir, srtPath, srtFileName, planPath };
}

export function downloadSrtFile(sequenceName: string, srtContent: string): string {
  const safeSeq =
    (sequenceName || "captions").replace(/[^a-zA-Z0-9_-]+/g, "_") || "captions";
  const fileName = `${safeSeq}.srt`;

  if (isCepEnvironment() && window.cep?.fs?.showSaveDialogEx) {
    const res = window.cep.fs.showSaveDialogEx(
      "Export DarijaCap SRT",
      "",
      ["srt"],
      fileName,
      "SubRip Subtitle (*.srt)"
    );
    if (res && res.err === 0 && res.data) {
      const crlfSrt = srtContent.replace(/\r?\n/g, "\r\n");
      const bomSrt = crlfSrt.startsWith("\uFEFF") ? crlfSrt : `\uFEFF${crlfSrt}`;
      fs.writeFileSync(res.data, bomSrt, "utf8");
      return `Saved ${path.basename(res.data)}`;
    }
    return "Export cancelled";
  }

  const blob = new Blob([srtContent], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return `Downloaded ${fileName}`;
}

export function materializeNativePlanMogrts(
  plan: MogrtTimelinePlan
): MogrtTimelinePlan {
  if (!isCepEnvironment()) return plan;
  const runtimeRoot = resolveRuntimeRoot();
  if (!runtimeRoot) return plan;

  const updatedClips = plan.clips.map((clip) => {
    if (!clip.isNative) return clip;
    const style =
      (clip.styleId ? findNativeStyle(clip.styleId) : undefined) ||
      (clip.isHero ? NATIVE_HERO_STYLES[0] : NATIVE_BASE_STYLES[0]);
    try {
      const materializedPath = ensureMaterializedNativeMogrt(
        runtimeRoot,
        {
          style,
          fillHex: clip.colorHex1 || style.defaultFillHex,
          shadowHex: clip.shadowHex || style.shadowHex,
          fontPostScript: clip.fontPostScriptName || style.defaultFontPostScript,
          fontSize: clip.fontSizePx,
          letterHeight: clip.letterHeightPx,
          frameWidth: plan.frameWidth,
          frameHeight: plan.frameHeight,
          isRTL: Boolean(clip.isRTL),
          defaultText: clip.text,
        },
        fs,
        path,
        zlib
      );
      return {
        ...clip,
        mogrtPath: materializedPath,
      };
    } catch (err) {
      console.warn("[DarijaCap] Failed to materialize native MOGRT:", err);
      return clip;
    }
  });

  return {
    ...plan,
    clips: updatedClips,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
