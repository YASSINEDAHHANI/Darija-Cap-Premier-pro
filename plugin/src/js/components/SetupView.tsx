import React, { useState } from "react";
import { AudioLines, ChevronDown, Loader2, Sparkles, X } from "lucide-react";
import type {
  HeroIntensity,
  LanguageMode,
  MaxLines,
  PacingMode,
  RangeMode,
  SequenceInfo,
  TranscriptionProgress,
} from "../types/darijacap";
import type { TranslationDict } from "../lib/i18n";

interface SetupViewProps {
  t: TranslationDict;
  sequenceInfo: SequenceInfo;
  rangeMode: RangeMode;
  onChangeRangeMode: (mode: RangeMode) => void;
  selectedTrackIndex: number;
  onChangeTrackIndex: (idx: number) => void;
  language: LanguageMode;
  onChangeLanguage: (lang: LanguageMode) => void;
  pacingMode: PacingMode;
  onChangePacingMode: (mode: PacingMode) => void;
  customMaxWords: number;
  onChangeCustomMaxWords: (n: number) => void;
  maxLines: MaxLines;
  onChangeMaxLines: (lines: MaxLines) => void;
  continuousCaptions: boolean;
  onChangeContinuousCaptions: (val: boolean) => void;
  autoHeroFx: boolean;
  onChangeAutoHeroFx: (val: boolean) => void;
  heroIntensity: HeroIntensity;
  onChangeHeroIntensity: (val: HeroIntensity) => void;
  brandKeywords: string[];
  onChangeBrandKeywords: (keywords: string[]) => void;
  progress: TranscriptionProgress;
  errorMessage: string | null;
  onGenerate: () => void;
}

const CAPTION_LANGUAGES: LanguageMode[] = [
  "darija",
  "auto",
  "ar",
  "fr",
  "en",
  "es",
  "it",
  "de",
  "pt",
  "nl",
  "tr",
];

function formatSecShort(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, "0")}:${rem.toFixed(1).padStart(4, "0")}`;
}

export const SetupView: React.FC<SetupViewProps> = ({
  t,
  sequenceInfo,
  rangeMode,
  onChangeRangeMode,
  selectedTrackIndex,
  onChangeTrackIndex,
  language,
  onChangeLanguage,
  pacingMode,
  onChangePacingMode,
  customMaxWords,
  onChangeCustomMaxWords,
  maxLines,
  onChangeMaxLines,
  continuousCaptions,
  onChangeContinuousCaptions,
  autoHeroFx,
  onChangeAutoHeroFx,
  heroIntensity,
  onChangeHeroIntensity,
  brandKeywords,
  onChangeBrandKeywords,
  progress,
  errorMessage,
  onGenerate,
}) => {
  const [keywordDraft, setKeywordDraft] = useState("");

  const addKeyword = (raw: string) => {
    const cleaned = raw.trim().replace(/,$/, "");
    if (!cleaned) return;
    if (!brandKeywords.some((k) => k.toLowerCase() === cleaned.toLowerCase())) {
      onChangeBrandKeywords([...brandKeywords, cleaned]);
    }
    setKeywordDraft("");
  };

  const removeKeyword = (target: string) => {
    onChangeBrandKeywords(brandKeywords.filter((k) => k !== target));
  };


  const activeRangeText =
    rangeMode === "inOut" && sequenceInfo.hasInOut
      ? `${formatSecShort(sequenceInfo.inPointSec)} – ${formatSecShort(
          sequenceInfo.outPointSec
        )}`
      : `00:00.0 – ${formatSecShort(sequenceInfo.durationSec)}`;

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <main className="flex-1 overflow-y-auto px-panel-pad py-3 flex flex-col gap-gutter-md">
        <div className="w-full max-w-[540px] mx-auto flex flex-col gap-gutter-md">
          {/* Card 1: Clip & Audio */}
          <section className="bg-surface-card sculpted-card rounded-card p-panel-pad flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-title text-card-title text-on-surface">
                {t.setup.clipAudio}
              </h2>
              <span className="font-mono text-[11px] text-on-surface-muted tabular-nums">
                {sequenceInfo.ok ? activeRangeText : t.setup.noSequence}
              </span>
            </div>

            <div
              role="group"
              aria-label={t.setup.clipAudio}
              className="grid grid-cols-2 bg-surface-track sculpted-track rounded-pill p-1 gap-1"
            >
              <button
                type="button"
                aria-pressed={rangeMode === "inOut"}
                onClick={() => onChangeRangeMode("inOut")}
                className={`rounded-pill py-1.5 font-control text-control-sm transition-colors duration-tactile ease-tactile ${
                  rangeMode === "inOut"
                    ? "cobalt-pill font-semibold"
                    : "text-on-surface-muted hover:text-on-surface"
                }`}
              >
                {t.setup.inOut}
              </button>
              <button
                type="button"
                aria-pressed={rangeMode === "full"}
                onClick={() => onChangeRangeMode("full")}
                className={`rounded-pill py-1.5 font-control text-control-sm transition-colors duration-tactile ease-tactile ${
                  rangeMode === "full"
                    ? "cobalt-pill font-semibold"
                    : "text-on-surface-muted hover:text-on-surface"
                }`}
              >
                {t.setup.fullSequence}
              </button>
            </div>

            <div className="flex items-center justify-between pt-0.5 gap-3">
              <div className="flex items-center gap-2 text-on-surface-muted">
                <AudioLines className="w-4 h-4" strokeWidth={1.6} />
                <span className="font-control text-control-md text-on-surface">
                  {t.setup.audioTrack}
                </span>
              </div>

              <div className="relative">
                <select
                  aria-label={t.setup.audioTrack}
                  value={selectedTrackIndex}
                  onChange={(e) => onChangeTrackIndex(Number(e.target.value))}
                  className="appearance-none bg-surface-well border border-border-subtle rounded-pill ps-3 pe-7 py-1 text-control-sm text-on-surface font-control focus:outline-none focus:border-cobalt-light cursor-pointer"
                >
                  {sequenceInfo.tracks.length > 0 ? (
                    sequenceInfo.tracks.map((tr) => (
                      <option key={tr.index} value={tr.index}>
                        {tr.label}
                      </option>
                    ))
                  ) : (
                    <option value={-1}>{t.setup.allAudio}</option>
                  )}
                </select>
                <ChevronDown
                  className="pointer-events-none w-3.5 h-3.5 absolute end-2.5 top-1/2 -translate-y-1/2 text-on-surface-muted"
                  strokeWidth={1.75}
                />
              </div>
            </div>
          </section>

          {/* Card 2: Language & Pacing */}
          <section className="bg-surface-card sculpted-card rounded-card p-panel-pad flex flex-col gap-gutter-md">
            <h2 className="font-title text-card-title text-on-surface">
              {t.setup.languagePacing}
            </h2>

            {/* Language Selector (Moroccan Darija pinned #1) */}
            <div className="relative">
              <select
                aria-label={t.setup.languagePacing}
                value={language}
                onChange={(e) => onChangeLanguage(e.target.value as LanguageMode)}
                className="w-full appearance-none bg-surface-well border border-border-subtle rounded-pill px-3.5 py-2 pe-8 text-control-md text-on-surface font-control focus:outline-none focus:border-cobalt-light cursor-pointer"
              >
                {CAPTION_LANGUAGES.map((code) => (
                  <option key={code} value={code}>
                    {t.languages[code]}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none w-3.5 h-3.5 absolute end-3 top-1/2 -translate-y-1/2 text-on-surface-muted"
                strokeWidth={1.75}
              />
            </div>

            <div className="border-t border-border-subtle" />

            {/* Pacing Mode Selector (Reels | Long-Form | Custom) */}
            <div className="flex flex-col gap-2">
              <span className="font-control text-control-sm text-on-surface">
                {t.setup.pacingLabel}
              </span>
              <div
                role="group"
                aria-label={t.setup.pacingLabel}
                className="grid grid-cols-3 bg-surface-track sculpted-track rounded-card p-1 gap-1"
              >
                {(
                  [
                    {
                      id: "reels" as const,
                      label: t.setup.pacingReels,
                      range: t.setup.pacingReelsRange,
                    },
                    {
                      id: "longform" as const,
                      label: t.setup.pacingLongform,
                      range: t.setup.pacingLongformRange,
                    },
                    {
                      id: "custom" as const,
                      label: t.setup.pacingCustom,
                      range:
                        pacingMode === "custom"
                          ? `${customMaxWords}w`
                          : t.setup.pacingCustomRange,
                    },
                  ] as const
                ).map((opt) => {
                  const active = pacingMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangePacingMode(opt.id)}
                      className={`rounded-preview py-1.5 px-2 flex flex-col items-center justify-center leading-tight transition-colors duration-tactile ease-tactile ${
                        active
                          ? "cobalt-pill font-semibold"
                          : "text-on-surface-muted hover:text-on-surface"
                      }`}
                    >
                      <span className="font-control text-control-sm">
                        {opt.label}
                      </span>
                      <span
                        className={`font-mono text-[10px] mt-0.5 tabular-nums ${
                          active ? "text-pure-white/80" : "text-on-surface-muted/75"
                        }`}
                      >
                        {opt.range}
                      </span>
                    </button>
                  );
                })}
              </div>

              {pacingMode === "custom" && (
                <div className="bg-surface-well/70 border border-border-subtle rounded-preview px-3 py-2 flex items-center justify-between gap-3">
                  <label
                    htmlFor="custom-max-words-slider"
                    className="font-control text-control-sm text-on-surface-muted shrink-0"
                  >
                    {t.setup.customMaxWordsLabel}
                  </label>
                  <input
                    id="custom-max-words-slider"
                    type="range"
                    min={1}
                    max={10}
                    step={1}
                    value={customMaxWords}
                    onChange={(e) =>
                      onChangeCustomMaxWords(Number(e.target.value))
                    }
                    className="flex-1 h-1.5 bg-surface-track rounded-pill appearance-none accent-cobalt-blue cursor-pointer"
                  />
                  <span className="font-mono text-control-sm text-on-surface font-semibold tabular-nums min-w-[52px] text-end">
                    {customMaxWords} {t.setup.wordsUnit}
                  </span>
                </div>
              )}
            </div>

            {/* Lines Toggle (1 Line | 2 Lines) + Auto Hero FX Switch */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
              <div className="flex items-center gap-2">
                <span className="text-micro-label text-on-surface-muted">
                  {t.setup.lines}
                </span>
                <div
                  role="group"
                  aria-label={t.setup.lines}
                  className="inline-flex bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5"
                >
                  {([1, 2] as const).map((lineOpt) => (
                    <button
                      key={lineOpt}
                      type="button"
                      aria-pressed={maxLines === lineOpt}
                      onClick={() => onChangeMaxLines(lineOpt)}
                      className={`rounded-pill px-2.5 py-1 font-control text-control-sm transition-colors duration-tactile ease-tactile ${
                        maxLines === lineOpt
                          ? "cobalt-pill font-semibold"
                          : "text-on-surface-muted hover:text-on-surface"
                      }`}
                    >
                      {lineOpt === 1 ? t.setup.oneLine : t.setup.twoLines}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="font-control text-control-sm text-on-surface">
                  {t.setup.autoHeroFx}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoHeroFx}
                  aria-label={t.setup.autoHeroFx}
                  onClick={() => onChangeAutoHeroFx(!autoHeroFx)}
                  className={`w-10 h-6 rounded-pill p-0.5 flex items-center transition-all duration-tactile ease-tactile cursor-pointer shrink-0 ${
                    autoHeroFx
                      ? "tangerine-switch justify-end"
                      : "bg-surface-track sculpted-track justify-start"
                  }`}
                >
                  <span className="w-5 h-5 rounded-pill bg-pure-white block" />
                </button>
              </div>
            </div>

            {autoHeroFx && (
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="inline-flex items-center gap-1.5 text-micro-label text-on-surface-muted">
                  <Sparkles className="w-3.5 h-3.5 text-tangerine-light" />
                  {t.setup.heroDensity}
                </span>
                <div className="inline-flex bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5">
                  {(
                    [
                      { id: "low", label: t.setup.densityLow },
                      { id: "med", label: t.setup.densityMed },
                      { id: "high", label: t.setup.densityHigh },
                    ] as const
                  ).map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() => onChangeHeroIntensity(lvl.id)}
                      className={`rounded-pill px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                        heroIntensity === lvl.id
                          ? "bg-tangerine-tint text-tangerine-light border border-tangerine/40"
                          : "text-on-surface-muted hover:text-on-surface"
                      }`}
                    >
                      {lvl.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-micro-label text-on-surface-muted">
                {t.setup.continuousCaptions}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={continuousCaptions}
                aria-label={t.setup.continuousCaptions}
                onClick={() => onChangeContinuousCaptions(!continuousCaptions)}
                className={`w-9 h-5 rounded-pill p-0.5 flex items-center transition-all duration-tactile ease-tactile cursor-pointer shrink-0 ${
                  continuousCaptions
                    ? "cobalt-pill justify-end"
                    : "bg-surface-track sculpted-track justify-start"
                }`}
              >
                <span className="w-4 h-4 rounded-pill bg-pure-white block" />
              </button>
            </div>
          </section>

          {/* Card 3: Brand & Keywords */}
          <section className="bg-surface-card sculpted-card rounded-card p-panel-pad flex flex-col gap-gutter-md">
            <div className="flex items-center justify-between">
              <h2 className="font-title text-card-title text-on-surface">
                {t.setup.brandKeywords}
              </h2>
              <span className="text-[11px] text-on-surface-muted">
                {t.setup.exactSpelling}
              </span>
            </div>

            <div className="bg-surface-well border border-border-subtle rounded-preview p-2.5 flex flex-wrap items-center gap-1.5 focus-within:border-cobalt-light">
              {brandKeywords.map((kw) => (
                <span
                  key={kw}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-pill bg-surface-card border border-border-subtle text-on-surface font-control text-control-sm"
                >
                  <span>{kw}</span>
                  <button
                    type="button"
                    onClick={() => removeKeyword(kw)}
                    aria-label={`${t.setup.removeKeyword} ${kw}`}
                    className="text-on-surface-muted hover:text-on-surface flex items-center"
                  >
                    <X className="w-3 h-3" strokeWidth={1.75} />
                  </button>
                </span>
              ))}
              <input
                type="text"
                value={keywordDraft}
                onChange={(e) => setKeywordDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addKeyword(keywordDraft);
                  }
                }}
                onBlur={() => {
                  if (keywordDraft.trim()) addKeyword(keywordDraft);
                }}
                placeholder={t.setup.addWordPlaceholder}
                className="flex-1 min-w-[90px] bg-transparent border-0 px-1 py-0.5 text-control-sm text-on-surface placeholder:text-on-surface-muted focus:outline-none"
              />
            </div>
          </section>
        </div>
      </main>

      {/* Sticky Bottom Action Bar */}
      <footer className="shrink-0 bg-canvas-obsidian/95 backdrop-blur-sm border-t border-[var(--dc-divider)] px-panel-pad pt-2.5 pb-4 flex flex-col gap-2">
        <div className="w-full max-w-[540px] mx-auto flex flex-col gap-2">
          {errorMessage ? (
            <div className="text-center text-micro-label text-tangerine-light px-2">
              {errorMessage}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2">
              <span
                className={`w-2 h-2 rounded-pill inline-block ${
                  progress.active ? "bg-cobalt-light animate-pulse" : "bg-status-ready"
                }`}
                aria-hidden="true"
              />
              <span className="font-label text-micro-label text-on-surface-muted">
                {progress.active
                  ? `${progress.stage}${progress.detail ? ` (${progress.detail})` : ""}`
                  : t.setup.readyOffline}
              </span>
            </div>
          )}

          <button
            type="button"
            disabled={progress.active}
            onClick={onGenerate}
            className="cobalt-cta w-full h-11 rounded-pill font-control text-control-md font-semibold flex items-center justify-center gap-2 hover:brightness-110 active:scale-[0.99] disabled:opacity-65 disabled:cursor-wait transition-all duration-tactile ease-tactile"
          >
            {progress.active && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {progress.active ? progress.stage : t.setup.generateCaptions}
            </span>
          </button>
        </div>
      </footer>
    </div>
  );
};
