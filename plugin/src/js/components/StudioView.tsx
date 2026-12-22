import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Download,
  Merge,
  RefreshCw,
  Search,
  Sliders,
  Sparkles,
  Type,
  X,
} from "lucide-react";
import type {
  ApplyTimelineMode,
  BasePresetItem,
  BaseStyleId,
  CaptionSegment,
  ColorMode,
  HeroIntensity,
  HeroPresetItem,
  HeroStyleId,
  MogrtLayoutMode,
  PaletteSettings,
  PresetCatalog,
  SystemFontItem,
} from "../types/darijacap";
import { buildHeroShadeMap, deriveGradientPair } from "../lib/colorUtils";
import type { TranslationDict } from "../lib/i18n";
import { WordPopover } from "./WordPopover";

interface StudioViewProps {
  t: TranslationDict;
  presetCatalog: PresetCatalog;
  captions: CaptionSegment[];
  timelineOffsetMs?: number;
  onUpdateWord: (
    captionId: number,
    wordIdx: number,
    nextText: string,
    nextHeroStyle: HeroStyleId | null
  ) => void;
  onSplitCaption: (captionId: number, wordIdx: number) => void;
  onMergeWithPrev: (captionId: number) => void;
  onRetagHeroes: () => void;
  baseStyleId: BaseStyleId;
  onChangeBaseStyleId: (id: BaseStyleId) => void;
  activeHeroStyles: HeroStyleId[];
  onToggleHeroStyle: (id: HeroStyleId) => void;
  heroIntensity: HeroIntensity;
  onChangeHeroIntensity: (val: HeroIntensity) => void;
  palette: PaletteSettings;
  onChangePalette: (next: PaletteSettings) => void;
  layoutMode: MogrtLayoutMode;
  onChangeLayoutMode: (mode: MogrtLayoutMode) => void;
  stackGapPercent: number;
  onChangeStackGapPercent: (gap: number) => void;
  scalePercent: number;
  onChangeScalePercent: (scale: number) => void;
  systemFonts: SystemFontItem[];
  baseFontPostScript: string;
  onChangeBaseFontPostScript: (psName: string) => void;
  heroFontPostScript: string;
  onChangeHeroFontPostScript: (psName: string) => void;
  applyMode: ApplyTimelineMode;
  onChangeApplyMode: (mode: ApplyTimelineMode) => void;
  onExportSrt: () => void;
  onApplyToTimeline: () => void;
  isApplying: boolean;
  statusBanner: string | null;
}

type StudioSubPane = "captions" | "styles";
type CaptionFilter = "all" | "hero";
type ActiveSwatchKey = "text" | "highlight" | "hero" | null;

function formatCompactTime(ms: number, showHours = false): string {
  const totalSec = Math.max(0, ms / 1000);
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (showHours || hrs > 0) {
    return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(
      2,
      "0"
    )}:${secs.toFixed(2).padStart(5, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${secs.toFixed(2).padStart(5, "0")}`;
}

function getPreviewSeekTime(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0.35;
  return Math.min(0.45, duration * 0.35);
}

function isImagePreviewUrl(url: string): boolean {
  return /\.(gif|webp)(\?.*)?$/i.test(url);
}

const FontSearchSelect: React.FC<{
  label: string;
  value: string;
  onChange: (nextVal: string) => void;
  fonts: SystemFontItem[];
  allowSameAsBase?: boolean;
  defaultLabel: string;
  sameAsBaseLabel: string;
  searchPlaceholder: string;
  noMatchesLabel: string;
}> = ({
  label,
  value,
  onChange,
  fonts,
  allowSameAsBase = false,
  defaultLabel,
  sameAsBaseLabel,
  searchPlaceholder,
  noMatchesLabel,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 0);
    } else {
      setQuery("");
    }
  }, [open]);

  const selectedLabel = useMemo(() => {
    if (allowSameAsBase && (!value || value === "__same__")) {
      return sameAsBaseLabel;
    }
    if (!value || value === "__default__") {
      return defaultLabel;
    }
    const found = fonts.find((f) => f.postScriptName === value);
    return found ? found.displayName : value;
  }, [allowSameAsBase, defaultLabel, fonts, sameAsBaseLabel, value]);

  const filteredFonts = useMemo(() => {
    const rawQ = query.trim().toLowerCase();
    const normQ = rawQ.replace(/[\s_-]+/g, "");
    if (!rawQ) return fonts.slice(0, 80);

    return fonts
      .filter((f) => {
        const fields = [
          f.displayName,
          f.familyName || "",
          f.postScriptName,
          f.fileName || "",
        ];
        return fields.some((val) => {
          const lower = val.toLowerCase();
          if (lower.includes(rawQ)) return true;
          if (normQ && lower.replace(/[\s_-]+/g, "").includes(normQ)) return true;
          return false;
        });
      })
      .slice(0, 120);
  }, [fonts, query]);

  const exactPostScriptCandidate = query.trim().replace(/\s+/g, "-");

  return (
    <div ref={containerRef} className="relative flex flex-col gap-1">
      <span className="font-label text-[10px] text-on-surface-muted uppercase tracking-wide">
        {label}
      </span>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`w-full h-8 px-2.5 rounded-preview bg-surface-well border flex items-center justify-between gap-1.5 text-left transition-colors ${
          open
            ? "border-cobalt-light text-on-surface"
            : "border-border-subtle text-on-surface hover:border-on-surface-muted/40"
        }`}
      >
        <span className="font-control text-[11px] truncate flex-1">
          {selectedLabel}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-on-surface-muted shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div className="z-30 mt-0.5 rounded-preview bg-surface-card border border-border-subtle shadow-xl overflow-hidden">
          <div className="p-1.5 border-b border-[var(--dc-divider)] flex items-center gap-1.5 bg-surface-well/70">
            <Search className="w-3 h-3 text-on-surface-muted shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              className="flex-1 bg-transparent text-[11px] text-on-surface placeholder:text-on-surface-muted focus:outline-none min-w-0"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-on-surface-muted hover:text-on-surface"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-40 overflow-y-auto divide-y divide-[var(--dc-divider)]/60">
            {allowSameAsBase && (
              <button
                type="button"
                onClick={() => {
                  onChange("__same__");
                  setOpen(false);
                }}
                className={`w-full px-2.5 py-1.5 text-left text-[11px] flex items-center justify-between hover:bg-[var(--dc-hover-row)] ${
                  value === "__same__" || !value
                    ? "text-cobalt-light font-semibold"
                    : "text-on-surface"
                }`}
              >
                <span className="truncate">{sameAsBaseLabel}</span>
                {(value === "__same__" || !value) && (
                  <Check className="w-3 h-3 shrink-0" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onChange(allowSameAsBase ? "__default__" : "");
                setOpen(false);
              }}
              className={`w-full px-2.5 py-1.5 text-left text-[11px] flex items-center justify-between hover:bg-[var(--dc-hover-row)] ${
                (allowSameAsBase ? value === "__default__" : !value)
                  ? "text-cobalt-light font-semibold"
                  : "text-on-surface"
              }`}
            >
              <span className="truncate">{defaultLabel}</span>
              {(allowSameAsBase ? value === "__default__" : !value) && (
                <Check className="w-3 h-3 shrink-0" />
              )}
            </button>

            {filteredFonts.length === 0 ? (
              <div className="px-2.5 py-2 text-[10px] text-on-surface-muted text-center">
                {noMatchesLabel}
              </div>
            ) : (
              filteredFonts.map((f) => {
                const isSelected = value === f.postScriptName;
                return (
                  <button
                    key={f.postScriptName}
                    type="button"
                    onClick={() => {
                      onChange(f.postScriptName);
                      setOpen(false);
                    }}
                    className={`w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 hover:bg-[var(--dc-hover-row)] ${
                      isSelected
                        ? "text-cobalt-light font-semibold"
                        : "text-on-surface"
                    }`}
                  >
                    <span className="text-[11px] truncate">{f.displayName}</span>
                    <span className="font-mono text-[9.5px] text-on-surface-muted shrink-0 truncate max-w-[95px]">
                      {f.postScriptName}
                    </span>
                  </button>
                );
              })
            )}

            {exactPostScriptCandidate &&
              /^[!-~]+$/.test(exactPostScriptCandidate) && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(exactPostScriptCandidate);
                    setOpen(false);
                  }}
                  className="w-full px-2.5 py-1.5 text-left text-[10.5px] text-cobalt-light hover:bg-[var(--dc-hover-row)] flex items-center justify-between gap-1.5 bg-surface-well/40"
                >
                  <span className="truncate">
                    Use exact PostScript name: &quot;{exactPostScriptCandidate}&quot;
                  </span>
                </button>
              )}
          </div>
        </div>
      )}
    </div>
  );
};

const BasePresetCard: React.FC<{
  preset: BasePresetItem;
  active: boolean;
  fillHex: string;
  onSelect: () => void;
}> = ({ preset, active, fillHex, onSelect }) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onSelect}
    className={`group rounded-preview p-1.5 border flex flex-col gap-1 text-center transition-all duration-tactile ease-tactile ${
      active
        ? "bg-surface-well border-cobalt-light shadow-[0_0_0_1px_rgba(59,130,246,0.35)]"
        : "bg-surface-well/60 border-border-subtle hover:border-on-surface-muted/40"
    }`}
  >
    <div className="w-full h-11 bg-[#07080B] rounded-sm flex items-center justify-center overflow-hidden relative">
      <span
        className="font-title text-[12px] font-bold tracking-tight"
        style={{
          color: fillHex || "#FFFFFF",
          textShadow: preset.cssGlow || "0 3px 12px rgba(0,0,0,0.85)",
          WebkitTextStroke: preset.cssStroke ? "0.7px #09090B" : undefined,
        }}
      >
        {preset.name.split(" ")[0]}
      </span>
    </div>
    <span
      className={`font-label text-[11px] truncate px-0.5 ${
        active ? "text-on-surface font-medium" : "text-on-surface-muted"
      }`}
    >
      {preset.name}
    </span>
  </button>
);

const HeroPresetCard: React.FC<{
  preset: HeroPresetItem;
  active: boolean;
  shade: string;
  onToggle: () => void;
}> = ({ preset, active, shade, onToggle }) => {
  const videoRef = useRef<HTMLVideoElement>(null);

  const handleMouseEnter = () => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = 0;
    vid.play().catch(() => {});
  };

  const handleMouseLeave = () => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.pause();
    vid.currentTime = getPreviewSeekTime(vid.duration);
  };

  return (
    <button
      type="button"
      aria-pressed={active}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={onToggle}
      style={active ? { borderColor: shade } : undefined}
      className={`group rounded-preview p-1.5 border flex flex-col gap-1 text-left transition-all duration-tactile ease-tactile overflow-hidden ${
        active
          ? "bg-surface-well"
          : "bg-surface-well/50 border-border-subtle hover:border-on-surface-muted/40 opacity-75"
      }`}
    >
      <div className="w-full h-11 bg-[#07080B] rounded-sm flex items-center justify-center overflow-hidden relative">
        {preset.previewUrl ? (
          isImagePreviewUrl(preset.previewUrl) ? (
            <img
              src={preset.previewUrl}
              alt={preset.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <video
              ref={videoRef}
              src={preset.previewUrl}
              muted
              loop
              playsInline
              preload="metadata"
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                v.currentTime = getPreviewSeekTime(v.duration);
              }}
              className="w-full h-full object-cover"
            />
          )
        ) : (
          <span
            style={active ? { color: shade } : undefined}
            className={`inline-block origin-center font-title text-[12px] font-bold tracking-tight ${
              !active ? "text-on-surface-muted" : ""
            }`}
          >
            {preset.previewWord}
          </span>
        )}
      </div>

      <div className="flex items-center justify-between gap-1.5 px-0.5">
        <span
          className={`font-label text-[11px] truncate ${
            active ? "text-on-surface font-medium" : "text-on-surface-muted"
          }`}
        >
          {preset.name}
        </span>
        <span
          className="w-2.5 h-2.5 rounded-pill shrink-0 border border-black/20"
          style={{
            backgroundColor: shade,
            opacity: active ? 1 : 0.35,
          }}
          title={shade}
        />
      </div>
    </button>
  );
};

export const StudioView: React.FC<StudioViewProps> = ({
  t,
  presetCatalog,
  captions,
  timelineOffsetMs = 0,
  onUpdateWord,
  onSplitCaption,
  onMergeWithPrev,
  onRetagHeroes,
  baseStyleId,
  onChangeBaseStyleId,
  activeHeroStyles,
  onToggleHeroStyle,
  heroIntensity,
  onChangeHeroIntensity,
  palette,
  onChangePalette,
  layoutMode,
  onChangeLayoutMode,
  stackGapPercent,
  onChangeStackGapPercent,
  scalePercent,
  onChangeScalePercent,
  systemFonts,
  baseFontPostScript,
  onChangeBaseFontPostScript,
  heroFontPostScript,
  onChangeHeroFontPostScript,
  applyMode,
  onChangeApplyMode,
  onExportSrt,
  onApplyToTimeline,
  isApplying,
  statusBanner,
}) => {
  const [narrowPane, setNarrowPane] = useState<StudioSubPane>("captions");
  const [captionFilter, setCaptionFilter] = useState<CaptionFilter>("all");
  const [editingWord, setEditingWord] = useState<{
    captionId: number;
    wordIdx: number;
  } | null>(null);
  const [activeSwatch, setActiveSwatch] = useState<ActiveSwatchKey>(null);

  const heroShadeMap = useMemo(
    () => buildHeroShadeMap(presetCatalog.hero),
    [presetCatalog.hero]
  );

  const textGrad = useMemo(
    () => deriveGradientPair(palette.textColor, palette.textColorMode),
    [palette.textColor, palette.textColorMode]
  );
  const highlightGrad = useMemo(
    () =>
      deriveGradientPair(palette.highlightColor, palette.highlightColorMode),
    [palette.highlightColor, palette.highlightColorMode]
  );
  const heroGrad = useMemo(
    () => deriveGradientPair(palette.heroColor, palette.heroColorMode),
    [palette.heroColor, palette.heroColorMode]
  );

  const heroSegmentCount = useMemo(
    () =>
      captions.filter((c) => c.words.some((w) => Boolean(w.heroStyleId)))
        .length,
    [captions]
  );

  const visibleCaptions = useMemo(() => {
    if (captionFilter === "hero") {
      return captions.filter((c) =>
        c.words.some((w) => Boolean(w.heroStyleId))
      );
    }
    return captions;
  }, [captions, captionFilter]);

  const renderSwatchEditor = () => {
    if (!activeSwatch) return null;

    const currentHex =
      activeSwatch === "text"
        ? palette.textColor
        : activeSwatch === "highlight"
          ? palette.highlightColor
          : palette.heroColor;

    const currentMode =
      activeSwatch === "text"
        ? palette.textColorMode
        : activeSwatch === "highlight"
          ? palette.highlightColorMode
          : palette.heroColorMode;

    const pair = deriveGradientPair(currentHex, currentMode);

    const setHex = (hex: string) => {
      if (activeSwatch === "text") {
        onChangePalette({ ...palette, textColor: hex });
      } else if (activeSwatch === "highlight") {
        onChangePalette({ ...palette, highlightColor: hex });
      } else {
        onChangePalette({ ...palette, heroColor: hex });
      }
    };

    const setMode = (mode: ColorMode) => {
      if (activeSwatch === "text") {
        onChangePalette({ ...palette, textColorMode: mode });
      } else if (activeSwatch === "highlight") {
        onChangePalette({ ...palette, highlightColorMode: mode });
      } else {
        onChangePalette({ ...palette, heroColorMode: mode });
      }
    };

    const label =
      activeSwatch === "text"
        ? t.studio.textColor
        : activeSwatch === "highlight"
          ? t.studio.highlightColor
          : t.studio.heroColor;

    return (
      <div className="bg-surface-well border border-border-subtle rounded-preview p-2.5 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label className="relative w-6 h-6 rounded-pill overflow-hidden border border-border-subtle cursor-pointer shrink-0">
              <span
                className="block w-full h-full"
                style={{ background: pair.cssGradient }}
              />
              <input
                type="color"
                value={currentHex}
                onChange={(e) => setHex(e.target.value)}
                aria-label={label}
                className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
              />
            </label>
            <span className="text-micro-label text-on-surface font-medium">
              {label}
            </span>
          </div>
          <span
            dir="ltr"
            className="font-mono text-[11px] text-on-surface-muted uppercase"
          >
            {pair.mode === "single"
              ? pair.primary
              : `${pair.primary} → ${pair.secondary}`}
          </span>
        </div>

        <div className="grid grid-cols-3 bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5">
          {(
            [
              { id: "single", label: t.studio.singleColor },
              { id: "gradient-deep", label: t.studio.deepGrad },
              { id: "gradient-light", label: t.studio.lightGrad },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className={`rounded-pill py-1 text-[11px] transition-colors ${
                currentMode === m.id
                  ? "cobalt-pill font-semibold"
                  : "text-on-surface-muted hover:text-on-surface"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderCaptionsPane = () => (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 pb-2 shrink-0">
        <div className="inline-flex bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5">
          <button
            type="button"
            onClick={() => setCaptionFilter("all")}
            className={`px-2.5 py-0.5 rounded-pill text-[11px] font-control transition-colors ${
              captionFilter === "all"
                ? "cobalt-pill font-semibold"
                : "text-on-surface-muted hover:text-on-surface"
            }`}
          >
            {t.studio.allFilter} ({captions.length})
          </button>
          <button
            type="button"
            onClick={() => setCaptionFilter("hero")}
            className={`px-2.5 py-0.5 rounded-pill text-[11px] font-control transition-colors ${
              captionFilter === "hero"
                ? "cobalt-pill font-semibold"
                : "text-on-surface-muted hover:text-on-surface"
            }`}
          >
            {t.studio.heroOnlyFilter} ({heroSegmentCount})
          </button>
        </div>

        <button
          type="button"
          onClick={onRetagHeroes}
          disabled={captions.length === 0}
          className="h-7 px-2.5 rounded-pill bg-surface-card sculpted-card text-[11px] text-on-surface-muted hover:text-on-surface flex items-center gap-1 disabled:opacity-40"
        >
          <RefreshCw className="w-3 h-3" />
          <span>{t.studio.retag}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto flex flex-col gap-2 pr-0.5">
        {visibleCaptions.length === 0 ? (
          <div className="py-10 px-4 text-center text-[12px] text-on-surface-muted rounded-card bg-surface-card/60 border border-dashed border-border-subtle">
            {t.studio.noCaptionsMatch}
          </div>
        ) : (
          visibleCaptions.map((cap, idx) => (
            <div
              key={cap.id}
              className="rounded-card bg-surface-card sculpted-card p-2.5 flex flex-col gap-2 relative"
            >
              <div className="flex items-center justify-between gap-2 text-[10.5px] text-on-surface-muted">
                <span className="font-mono tabular-nums">
                  {formatCompactTime(cap.startMs + timelineOffsetMs)} →{" "}
                  {formatCompactTime(cap.endMs + timelineOffsetMs)}
                </span>
                {idx > 0 && captionFilter === "all" && (
                  <button
                    type="button"
                    onClick={() => onMergeWithPrev(cap.id)}
                    className="text-[10.5px] text-on-surface-muted hover:text-cobalt-light flex items-center gap-1"
                  >
                    <Merge className="w-3 h-3" />
                    <span>{t.studio.mergePrev}</span>
                  </button>
                )}
              </div>

              <div
                className="flex flex-wrap gap-1.5"
                dir={/[\u0600-\u06FF]/.test(cap.text) ? "rtl" : "ltr"}
              >
                {cap.words.map((word, wIdx) => {
                  const isHero = Boolean(word.heroStyleId);
                  const shade = word.heroStyleId
                    ? heroShadeMap[word.heroStyleId] || "#FF7A1A"
                    : undefined;
                  const isOpen =
                    editingWord &&
                    editingWord.captionId === cap.id &&
                    editingWord.wordIdx === wIdx;

                  return (
                    <div key={wIdx} className="relative">
                      <button
                        type="button"
                        dir="auto"
                        onClick={() =>
                          setEditingWord(
                            isOpen ? null : { captionId: cap.id, wordIdx: wIdx }
                          )
                        }
                        style={
                          isHero && shade
                            ? {
                                borderColor: shade,
                                color: shade,
                                backgroundColor: `${shade}20`,
                              }
                            : undefined
                        }
                        className={`px-2 py-0.5 rounded-preview border text-[12px] transition-colors ${
                          isHero
                            ? "font-bold"
                            : "bg-surface-well border-border-subtle text-on-surface hover:border-on-surface-muted/50"
                        }`}
                      >
                        {word.text}
                      </button>

                      {isOpen && (
                        <WordPopover
                          t={t}
                          wordText={word.text}
                          heroStyleId={word.heroStyleId || null}
                          heroPresets={presetCatalog.hero}
                          heroShadeMap={heroShadeMap}
                          canSplitHere={wIdx > 0}
                          onSplitHere={() => {
                            onSplitCaption(cap.id, wIdx);
                            setEditingWord(null);
                          }}
                          canMergePrev={idx > 0 && wIdx === 0}
                          onMergePrev={() => {
                            onMergeWithPrev(cap.id);
                            setEditingWord(null);
                          }}
                          onSave={(nextText, nextHero) => {
                            onUpdateWord(cap.id, wIdx, nextText, nextHero);
                            setEditingWord(null);
                          }}
                          onClose={() => setEditingWord(null)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const renderStylesPane = () => (
    <div className="flex-1 overflow-y-auto flex flex-col gap-2.5 pr-0.5">
      {/* Base Style (Premiere-Native GPU) */}
      <section className="rounded-card bg-surface-card sculpted-card p-2.5 flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className="font-label text-[11px] font-semibold text-on-surface uppercase tracking-wide">
            {t.studio.baseMotion}
          </span>
          <span className="px-1.5 py-0.5 rounded-pill bg-status-ready/15 text-status-ready text-[9.5px] font-medium">
            Native GPU
          </span>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {presetCatalog.base.map((preset) => (
            <BasePresetCard
              key={preset.id}
              preset={preset}
              active={baseStyleId === preset.id}
              fillHex={palette.textColor}
              onSelect={() => onChangeBaseStyleId(preset.id)}
            />
          ))}
        </div>
      </section>

      {/* Hero MOGRTs (AE VFX) */}
      <section className="rounded-card bg-surface-card sculpted-card p-2.5 flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-label text-[11px] font-semibold text-on-surface uppercase tracking-wide flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-tangerine" />
            {t.studio.heroFxPool}
          </span>
          <div className="inline-flex bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5">
            {(["low", "med", "high"] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onChangeHeroIntensity(lvl)}
                className={`px-2 py-0.5 rounded-pill text-[10px] uppercase font-control ${
                  heroIntensity === lvl
                    ? "cobalt-pill font-semibold"
                    : "text-on-surface-muted hover:text-on-surface"
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {presetCatalog.hero.map((preset) => (
            <HeroPresetCard
              key={preset.id}
              preset={preset}
              active={activeHeroStyles.includes(preset.id)}
              shade={heroShadeMap[preset.id] || preset.accentColor}
              onToggle={() => onToggleHeroStyle(preset.id)}
            />
          ))}
        </div>
      </section>

      {/* Fonts */}
      <section className="rounded-card bg-surface-card sculpted-card p-2.5 flex flex-col gap-2">
        <div className="grid grid-cols-2 gap-2">
          <FontSearchSelect
            label={t.studio.baseFont}
            value={baseFontPostScript}
            onChange={onChangeBaseFontPostScript}
            fonts={systemFonts}
            defaultLabel={t.studio.mogrtDefault}
            sameAsBaseLabel={t.studio.sameAsBase}
            searchPlaceholder={t.studio.searchFonts}
            noMatchesLabel={t.studio.noFontsMatch}
          />
          <FontSearchSelect
            label={t.studio.heroFont}
            value={heroFontPostScript}
            onChange={onChangeHeroFontPostScript}
            fonts={systemFonts}
            allowSameAsBase
            defaultLabel={t.studio.mogrtDefault}
            sameAsBaseLabel={t.studio.sameAsBase}
            searchPlaceholder={t.studio.searchFonts}
            noMatchesLabel={t.studio.noFontsMatch}
          />
        </div>
      </section>

      {/* Palette & Layout */}
      <section className="rounded-card bg-surface-card sculpted-card p-2.5 flex flex-col gap-2.5">
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { key: "text" as const, label: t.studio.textColor, grad: textGrad },
              {
                key: "highlight" as const,
                label: t.studio.highlightColor,
                grad: highlightGrad,
              },
              { key: "hero" as const, label: t.studio.heroColor, grad: heroGrad },
            ] as const
          ).map((sw) => (
            <button
              key={sw.key}
              type="button"
              onClick={() =>
                setActiveSwatch((prev) => (prev === sw.key ? null : sw.key))
              }
              className={`rounded-preview p-1.5 border flex items-center gap-1.5 transition-colors ${
                activeSwatch === sw.key
                  ? "bg-surface-well border-cobalt-light"
                  : "bg-surface-well/60 border-border-subtle hover:border-on-surface-muted/40"
              }`}
            >
              <span
                className="w-4 h-4 rounded-pill border border-white/20 shrink-0"
                style={{ background: sw.grad.cssGradient }}
              />
              <span className="text-[10.5px] text-on-surface truncate">
                {sw.label}
              </span>
            </button>
          ))}
        </div>

        {renderSwatchEditor()}

        <div className="grid grid-cols-2 bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5">
          <button
            type="button"
            onClick={() => onChangeLayoutMode("stacked")}
            className={`rounded-pill py-1 text-[11px] font-control transition-colors ${
              layoutMode === "stacked"
                ? "cobalt-pill font-semibold"
                : "text-on-surface-muted hover:text-on-surface"
            }`}
          >
            {t.studio.stacked}
          </button>
          <button
            type="button"
            onClick={() => onChangeLayoutMode("alternating")}
            className={`rounded-pill py-1 text-[11px] font-control transition-colors ${
              layoutMode === "alternating"
                ? "cobalt-pill font-semibold"
                : "text-on-surface-muted hover:text-on-surface"
            }`}
          >
            {t.studio.alternating}
          </button>
        </div>

        <label className="flex flex-col gap-1">
          <div className="flex justify-between text-[11px]">
            <span className="text-on-surface-muted">
              {t.studio.position}
            </span>
            <span className="font-mono text-on-surface tabular-nums">
              {palette.verticalPositionPct}%
            </span>
          </div>
          <input
            type="range"
            min={15}
            max={88}
            step={1}
            value={palette.verticalPositionPct}
            onChange={(e) =>
              onChangePalette({
                ...palette,
                verticalPositionPct: Number(e.target.value),
              })
            }
            className="w-full accent-[var(--dc-cobalt-light)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-on-surface-muted">{t.studio.stackGap}</span>
              <span className="font-mono text-on-surface tabular-nums">
                {stackGapPercent}%
              </span>
            </div>
            <input
              type="range"
              min={2}
              max={18}
              step={1}
              value={stackGapPercent}
              onChange={(e) => onChangeStackGapPercent(Number(e.target.value))}
              className="w-full accent-[var(--dc-cobalt-light)]"
            />
          </label>

          <label className="flex flex-col gap-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-on-surface-muted">{t.studio.scale}</span>
              <span className="font-mono text-on-surface tabular-nums">
                {scalePercent}%
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={120}
              step={2}
              value={scalePercent}
              onChange={(e) => onChangeScalePercent(Number(e.target.value))}
              className="w-full accent-[var(--dc-cobalt-light)]"
            />
          </label>
        </div>
      </section>
    </div>
  );

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden px-panel-pad py-2.5">
      {/* Mobile / narrow CEP pane switcher */}
      <div className="md:hidden grid grid-cols-2 bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5 mb-2.5 shrink-0">
        <button
          type="button"
          onClick={() => setNarrowPane("captions")}
          className={`rounded-pill py-1 font-control text-[11.5px] flex items-center justify-center gap-1.5 ${
            narrowPane === "captions"
              ? "cobalt-pill font-semibold"
              : "text-on-surface-muted"
          }`}
        >
          <Type className="w-3.5 h-3.5" />
          <span>{t.tabs.captions}</span>
        </button>
        <button
          type="button"
          onClick={() => setNarrowPane("styles")}
          className={`rounded-pill py-1 font-control text-[11.5px] flex items-center justify-center gap-1.5 ${
            narrowPane === "styles"
              ? "cobalt-pill font-semibold"
              : "text-on-surface-muted"
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>{t.tabs.stylesPalette}</span>
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 flex gap-3 overflow-hidden">
        <div
          className={`flex-1 min-w-0 flex flex-col min-h-0 ${
            narrowPane === "captions" ? "flex" : "hidden md:flex"
          }`}
        >
          {renderCaptionsPane()}
        </div>
        <div
          className={`flex-1 min-w-0 flex flex-col min-h-0 ${
            narrowPane === "styles" ? "flex" : "hidden md:flex"
          }`}
        >
          {renderStylesPane()}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex flex-col gap-1.5 pt-2.5 mt-1 border-t border-[var(--dc-divider)] shrink-0">
        {statusBanner && (
          <div
            className={`px-3 py-1.5 rounded-preview bg-surface-card border text-[11px] text-on-surface flex items-center gap-1.5 ${
              /fell back|failed|warning/i.test(statusBanner)
                ? "border-tangerine/50 text-tangerine-light"
                : "border-cobalt-light/30"
            }`}
          >
            <Check
              className={`w-3.5 h-3.5 shrink-0 ${
                /fell back|failed|warning/i.test(statusBanner)
                  ? "text-tangerine-light"
                  : "text-status-ready"
              }`}
            />
            <span className="truncate" title={statusBanner}>
              {statusBanner}
            </span>
          </div>
        )}

        <div className="grid grid-cols-2 bg-surface-track sculpted-track rounded-pill p-0.5 gap-0.5">
          {(
            [
              { id: "mogrts" as const, label: t.studio.applyModeMogrts },
              { id: "subtitles" as const, label: t.studio.applyModeSubtitles },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={applyMode === m.id}
              disabled={isApplying}
              onClick={() => onChangeApplyMode(m.id)}
              className={`rounded-pill py-1 font-control text-[11px] transition-colors disabled:opacity-60 ${
                applyMode === m.id
                  ? "cobalt-pill font-semibold"
                  : "text-on-surface-muted hover:text-on-surface"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={captions.length === 0 || isApplying}
            onClick={onExportSrt}
            className="h-9 px-3 rounded-pill bg-surface-card sculpted-card text-on-surface-muted hover:text-on-surface font-control text-[11.5px] flex items-center gap-1.5 disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{t.studio.srt}</span>
          </button>

          <button
            type="button"
            disabled={captions.length === 0 || isApplying}
            onClick={onApplyToTimeline}
            className="flex-1 h-9 rounded-pill cobalt-pill font-control text-[12px] font-semibold flex items-center justify-center gap-1.5 disabled:opacity-45"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {isApplying ? t.studio.applying : t.studio.applyToTimeline}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
