import React, { useCallback, useEffect, useState } from "react";
import { HeaderShell, type PanelTab } from "../components/HeaderShell";
import { SetupView } from "../components/SetupView";
import { StudioView } from "../components/StudioView";
import { SettingsDrawer } from "../components/SettingsDrawer";
import {
  buildSrtContent,
  buildStyledPlan,
  downloadSrtFile,
  extractSequenceAudioToWav,
  fetchPresetCatalog,
  fetchSystemFonts,
  isCepEnvironment,
  loadPresetCatalog,
  materializeNativePlanMogrts,
  readFontFile,
  runTranscriptionEngine,
  writeExportArtifacts,
} from "../lib/audioExtractor";
import {
  applyMogrtPlanToTimeline,
  applySrtAndPlanToTimeline,
  fetchSequenceInfo,
  fetchTimelineAudioClips,
} from "../lib/premiereBridge";
import { FONT_AUTO, FONT_SAME_AS_BASE, prepareCaptionFonts } from "../lib/captionFonts";
import {
  buildMogrtTimelinePlan,
  DEFAULT_SCALE_PERCENT,
  DEFAULT_STACK_GAP_PERCENT,
} from "../lib/mogrtPlanner";
import {
  applyClientHeroDensity,
  formatCaptionTextLines,
  groupWordsForPreview,
  mergeCaptionWithPrevious,
  splitCaptionAtWord,
} from "../lib/captionUtils";
import { TRANSLATIONS } from "../lib/i18n";
import { MOCK_SEQUENCE_INFO, MOCK_WORDS_STREAM } from "../lib/mockData";
import type {
  ApplyTimelineMode,
  BaseStyleId,
  CaptionSegment,
  HeroIntensity,
  HeroStyleId,
  LanguageMode,
  MaxLines,
  MogrtLayoutMode,
  PacingMode,
  PaletteSettings,
  PresetCatalog,
  RangeMode,
  ScriptMode,
  SequenceInfo,
  SystemFontItem,
  ThemeId,
  TranscriptionProgress,
  UiLanguage,
} from "../types/darijacap";

const STORAGE_KEY_UI_LANG = "darijacap.uiLanguage";
const STORAGE_KEY_THEME = "darijacap.theme";
// ".v2": sizes saved before captions had their real size would make them too big or too tight now.
const STORAGE_KEY_SCALE = "darijacap.scalePercent.v2";
const STORAGE_KEY_STACK_GAP = "darijacap.stackGapPercent.v2";
const STORAGE_KEY_BASE_FONT = "darijacap.baseFont";
const STORAGE_KEY_HERO_FONT = "darijacap.heroFont";

function savedNumber(key: string, min: number, max: number, fallback: number): number {
  const saved = Number(localStorage.getItem(key) ?? NaN);
  return saved >= min && saved <= max ? saved : fallback;
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<PanelTab>("setup");
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [uiLanguage, setUiLanguage] = useState<UiLanguage>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_UI_LANG);
    return saved === "fr" || saved === "ar" || saved === "en" ? saved : "en";
  });
  const [themeId, setThemeId] = useState<ThemeId>(() => {
    const saved = localStorage.getItem(STORAGE_KEY_THEME);
    return saved === "obsidian-blue" ||
      saved === "ember-dark" ||
      saved === "graphite-mono" ||
      saved === "studio-light"
      ? saved
      : "obsidian-blue";
  });

  const t = TRANSLATIONS[uiLanguage];
  const [presetCatalog, setPresetCatalog] = useState<PresetCatalog>(() =>
    loadPresetCatalog()
  );

  const [sequenceInfo, setSequenceInfo] = useState<SequenceInfo>(
    isCepEnvironment()
      ? {
          ok: false,
          sequenceName: "",
          sequenceId: "",
          projectPath: "",
          durationSec: 0,
          inPointSec: 0,
          outPointSec: 0,
          hasInOut: false,
          tracks: [
            { index: -1, label: "All Audio", name: "All Audio", clipCount: 0 },
          ],
          isMock: false,
        }
      : MOCK_SEQUENCE_INFO
  );

  // Setup state
  const [rangeMode, setRangeMode] = useState<RangeMode>("inOut");
  const [selectedTrackIndex, setSelectedTrackIndex] = useState<number>(-1);
  const [language, setLanguage] = useState<LanguageMode>("darija");
  const script: ScriptMode = "arabic";
  const [pacingMode, setPacingMode] = useState<PacingMode>("reels");
  const [customMaxWords, setCustomMaxWords] = useState<number>(3);
  const [maxLines, setMaxLines] = useState<MaxLines>(1);
  const [continuousCaptions, setContinuousCaptions] = useState<boolean>(true);
  const [autoHeroFx, setAutoHeroFx] = useState<boolean>(true);
  const [heroIntensity, setHeroIntensity] = useState<HeroIntensity>("med");
  const [brandKeywords, setBrandKeywords] = useState<string[]>([]);

  // Studio presets & palette state
  const [baseStyleId, setBaseStyleId] = useState<BaseStyleId>(
    () => presetCatalog.base[0]?.id || "native-clean-shadow"
  );
  const [activeHeroStyles, setActiveHeroStyles] = useState<HeroStyleId[]>([]);
  const [palette, setPalette] = useState<PaletteSettings>({
    textColor: "#FFFFFF",
    textColorMode: "single",
    highlightColor: "#3B82F6",
    highlightColorMode: "gradient-deep",
    heroColor: "#FF7A1A",
    heroColorMode: "gradient-deep",
    verticalPositionPct: 72,
  });

  // Captions state
  const [captions, setCaptions] = useState<CaptionSegment[]>(() => {
    if (isCepEnvironment()) return [];
    return groupWordsForPreview(MOCK_WORDS_STREAM, "reels", 1, 3);
  });
  const [rangeStartSec, setRangeStartSec] = useState<number>(0);
  const [rangeEndSec, setRangeEndSec] = useState<number>(0);
  const [sequenceZeroPointMs, setSequenceZeroPointMs] = useState<number>(0);

  // Pipeline status
  const [progress, setProgress] = useState<TranscriptionProgress>({
    active: false,
    stage: "",
    detail: "",
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [applyMode, setApplyMode] = useState<ApplyTimelineMode>("mogrts");
  const [layoutMode, setLayoutMode] = useState<MogrtLayoutMode>(() => {
    const saved = localStorage.getItem("darijacap.layoutMode.v2");
    return saved === "alternating" ? "alternating" : "stacked";
  });
  const [stackGapPercent, setStackGapPercent] = useState<number>(() =>
    savedNumber(STORAGE_KEY_STACK_GAP, 2, 18, DEFAULT_STACK_GAP_PERCENT)
  );
  const [scalePercent, setScalePercent] = useState<number>(() =>
    savedNumber(STORAGE_KEY_SCALE, 50, 120, DEFAULT_SCALE_PERCENT)
  );
  const [systemFonts, setSystemFonts] = useState<SystemFontItem[]>([]);
  const [fontsLoading, setFontsLoading] = useState(true);
  const [baseFontPostScript, setBaseFontPostScript] = useState<string>(
    () => localStorage.getItem(STORAGE_KEY_BASE_FONT) ?? FONT_AUTO
  );
  const [heroFontPostScript, setHeroFontPostScript] = useState<string>(
    () => localStorage.getItem(STORAGE_KEY_HERO_FONT) ?? FONT_SAME_AS_BASE
  );
  const [applyProgress, setApplyProgress] = useState("");
  const [isApplying, setIsApplying] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  // Keep layout fixed LTR across all UI languages; apply selected theme
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", themeId);
    document.documentElement.setAttribute("dir", "ltr");
  }, [themeId]);

  const syncPresets = useCallback(async () => {
    const nextCatalog = await fetchPresetCatalog();
    setPresetCatalog(nextCatalog);

    const validBaseIds = new Set(nextCatalog.base.map((b) => b.id));
    setBaseStyleId((prev) =>
      validBaseIds.has(prev) ? prev : nextCatalog.base[0]?.id || prev
    );

    const validHeroIds = nextCatalog.hero.map((h) => h.id);
    const validHeroSet = new Set(validHeroIds);
    setActiveHeroStyles((prev) => {
      const kept = prev.filter((id) => validHeroSet.has(id));
      if (kept.length !== prev.length) {
        setCaptions((prevCaps) =>
          applyClientHeroDensity(prevCaps, {
            autoHeroFx,
            heroIntensity,
            activeHeroStyles: kept,
            brandKeywords,
          })
        );
      }
      return kept;
    });
  }, [autoHeroFx, heroIntensity, brandKeywords]);

  const refreshAll = useCallback(async () => {
    await syncPresets();
    try {
      const info = await fetchSequenceInfo();
      setSequenceInfo(info);
      if (info.ok && !info.hasInOut && rangeMode === "inOut") {
        setRangeMode("full");
      }
      if (!info.ok && info.error) {
        setErrorMessage(info.error);
      } else {
        setErrorMessage(null);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Unable to query Premiere Pro."
      );
    }
  }, [rangeMode, syncPresets]);

  const scanFonts = useCallback(async () => {
    setFontsLoading(true);
    const fonts = await fetchSystemFonts();
    if (fonts.length > 0) setSystemFonts(fonts);
    setFontsLoading(false);
  }, []);

  useEffect(() => {
    refreshAll();
    scanFonts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleUiLanguageChange = (lang: UiLanguage) => {
    setUiLanguage(lang);
    localStorage.setItem(STORAGE_KEY_UI_LANG, lang);
  };

  const handleThemeChange = (nextTheme: ThemeId) => {
    setThemeId(nextTheme);
    localStorage.setItem(STORAGE_KEY_THEME, nextTheme);
  };

  const handlePacingModeChange = (nextPacing: PacingMode) => {
    setPacingMode(nextPacing);
    if (!isCepEnvironment()) {
      const packed = groupWordsForPreview(
        MOCK_WORDS_STREAM,
        nextPacing,
        maxLines,
        customMaxWords
      );
      setCaptions(
        applyClientHeroDensity(packed, {
          autoHeroFx,
          heroIntensity,
          activeHeroStyles,
          brandKeywords,
        })
      );
    }
  };

  const handleCustomMaxWordsChange = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(10, Math.round(nextCount)));
    setCustomMaxWords(clamped);
    if (!isCepEnvironment() && pacingMode === "custom") {
      const packed = groupWordsForPreview(
        MOCK_WORDS_STREAM,
        "custom",
        maxLines,
        clamped
      );
      setCaptions(
        applyClientHeroDensity(packed, {
          autoHeroFx,
          heroIntensity,
          activeHeroStyles,
          brandKeywords,
        })
      );
    }
  };

  const handleMaxLinesChange = (nextLines: MaxLines) => {
    setMaxLines(nextLines);
    if (!isCepEnvironment()) {
      const packed = groupWordsForPreview(
        MOCK_WORDS_STREAM,
        pacingMode,
        nextLines,
        customMaxWords
      );
      setCaptions(
        applyClientHeroDensity(packed, {
          autoHeroFx,
          heroIntensity,
          activeHeroStyles,
          brandKeywords,
        })
      );
    } else {
      setCaptions((prev) =>
        prev.map((cap) => ({
          ...cap,
          text: formatCaptionTextLines(cap.words, nextLines, 22),
        }))
      );
    }
  };

  const applyHeroDensityToCurrent = useCallback(
    (
      nextAuto: boolean,
      nextDensity: HeroIntensity,
      nextPool: HeroStyleId[]
    ) => {
      setCaptions((prev) =>
        applyClientHeroDensity(prev, {
          autoHeroFx: nextAuto,
          heroIntensity: nextDensity,
          activeHeroStyles: nextPool,
          brandKeywords,
        })
      );
    },
    [brandKeywords]
  );

  const handleAutoHeroFxChange = (val: boolean) => {
    setAutoHeroFx(val);
    applyHeroDensityToCurrent(val, heroIntensity, activeHeroStyles);
  };

  const handleHeroIntensityChange = (val: HeroIntensity) => {
    setHeroIntensity(val);
    applyHeroDensityToCurrent(autoHeroFx, val, activeHeroStyles);
  };

  const handleToggleHeroStyle = (styleId: HeroStyleId) => {
    const nextPool = activeHeroStyles.includes(styleId)
      ? activeHeroStyles.filter((id) => id !== styleId)
      : [...activeHeroStyles, styleId];
    setActiveHeroStyles(nextPool);
    applyHeroDensityToCurrent(autoHeroFx, heroIntensity, nextPool);
  };

  const handleGenerate = async () => {
    setErrorMessage(null);
    setStatusBanner(null);
    setProgress({ active: true, stage: "Extracting audio...", detail: "" });

    try {
      const clipsRes = await fetchTimelineAudioClips(
        rangeMode,
        selectedTrackIndex
      );
      if (!clipsRes.ok) {
        throw new Error(clipsRes.error || "Could not read sequence clips.");
      }

      let wavPath = "";
      if (isCepEnvironment()) {
        const extracted = await extractSequenceAudioToWav(
          clipsRes,
          (stage, detail) => setProgress({ active: true, stage, detail })
        );
        wavPath = extracted.wavPath;
      }

      const result = await runTranscriptionEngine({
        wavPath,
        language,
        script,
        pacingMode,
        customMaxWords,
        maxLines,
        continuousCaptions,
        brandKeywords,
        autoHeroFx,
        heroIntensity,
        activeHeroStyles,
        onProgress: (stage, detail) =>
          setProgress({ active: true, stage, detail }),
      });

      setCaptions(result.captions);
      setRangeStartSec(clipsRes.rangeStartSec || 0);
      setRangeEndSec(clipsRes.rangeEndSec || 0);
      setSequenceZeroPointMs(clipsRes.sequenceZeroPointMs || 0);
      setProgress({ active: false, stage: "", detail: "" });
      if (result.stats?.warnings?.length) {
        setStatusBanner(result.stats.warnings.join(" "));
      }
      setActiveTab("studio");
    } catch (err) {
      setProgress({ active: false, stage: "", detail: "" });
      setErrorMessage(
        err instanceof Error ? err.message : "Transcription failed."
      );
    }
  };

  const handleUpdateWord = (
    captionId: number,
    wordIdx: number,
    nextText: string,
    nextHeroStyle: HeroStyleId | null
  ) => {
    setCaptions((prev) =>
      prev.map((cap) => {
        if (cap.id !== captionId) return cap;
        const nextWords = cap.words.map((w, idx) =>
          idx === wordIdx
            ? { ...w, text: nextText, heroStyleId: nextHeroStyle }
            : w
        );
        return {
          ...cap,
          words: nextWords,
          text: formatCaptionTextLines(nextWords, maxLines, 22),
        };
      })
    );
  };

  const handleSplitCaption = (captionId: number, wordIdx: number) => {
    setCaptions((prev) =>
      splitCaptionAtWord(prev, captionId, wordIdx, maxLines)
    );
  };

  const handleMergeWithPrev = (captionId: number) => {
    setCaptions((prev) => mergeCaptionWithPrevious(prev, captionId, maxLines));
  };

  const handleRetagHeroes = () => {
    applyHeroDensityToCurrent(true, heroIntensity, activeHeroStyles);
    setAutoHeroFx(true);
    setStatusBanner(t.studio.rebalancedNotice);
  };

  const handleExportSrt = () => {
    const srt = buildSrtContent(captions, 0);
    const msg = downloadSrtFile(sequenceInfo.sequenceName, srt);
    setStatusBanner(msg);
  };

  const handleApplyToTimeline = async () => {
    setIsApplying(true);
    setStatusBanner(null);
    try {
      const effectiveStartMs = Math.round(rangeStartSec * 1000);
      if (applyMode === "mogrts") {
        // Captions are laid out for the frame of the sequence they land on.
        const target = await fetchSequenceInfo();
        if (!target.ok) throw new Error(target.error || "No active sequence.");
        const rawPlan = buildMogrtTimelinePlan(
          captions,
          {
            baseStyleId,
            palette,
            maxLines,
            sequenceName: target.sequenceName || "Sequence",
            rangeEndSec,
            layoutMode,
            stackGapPercent,
            scalePercent,
            frameWidth: target.frameWidth,
            frameHeight: target.frameHeight,
            fonts: await prepareCaptionFonts(
              systemFonts.length > 0 ? systemFonts : await fetchSystemFonts(),
              { base: baseFontPostScript, hero: heroFontPostScript },
              readFontFile
            ),
          },
          presetCatalog,
          effectiveStartMs
        );
        const mogrtPlan = materializeNativePlanMogrts({
          ...rawPlan,
          ...(target.isMock ? {} : { sequenceId: target.sequenceId }),
        });
        const res = await applyMogrtPlanToTimeline(mogrtPlan, (done, total) =>
          setApplyProgress(`${done}/${total}`)
        );
        if (res.errors && res.errors.length > 0) {
          console.warn("[DarijaCap] MOGRT apply notes:", res.errors);
        }
        setStatusBanner(
          res.errors && res.errors.length > 0 && res.appliedCount > 0
            ? `${res.message} (warning: ${res.errors.length})`
            : res.message
        );
        return;
      }

      const bakeOffsetMs = effectiveStartMs + sequenceZeroPointMs;
      const srtContent = buildSrtContent(captions, bakeOffsetMs);
      const styledPlan = buildStyledPlan({
        sequenceName: sequenceInfo.sequenceName || "Sequence",
        rangeStartSec: bakeOffsetMs / 1000,
        language,
        script,
        baseStyleId,
        activeHeroStyles,
        palette,
        captions,
      });

      const { srtPath, planPath } = writeExportArtifacts({
        projectPath: sequenceInfo.projectPath,
        sequenceName: sequenceInfo.sequenceName,
        srtContent,
        styledPlan,
      });

      const res = await applySrtAndPlanToTimeline(
        srtPath,
        bakeOffsetMs / 1000,
        planPath,
        captions.length
      );
      setStatusBanner(res.message);
    } catch (err) {
      const reason = (err as { message?: string } | null)?.message;
      setStatusBanner(`Failed to apply captions. ${reason || ""}`.trim());
    } finally {
      setIsApplying(false);
      setApplyProgress("");
    }
  };

  return (
    <div
      data-theme={themeId}
      dir="ltr"
      className="darijacap-panel w-full h-screen bg-canvas-obsidian obsidian-wash flex flex-col overflow-hidden select-none"
    >
      <HeaderShell
        t={t}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenSettings={() => setSettingsOpen(true)}
        sequenceName={sequenceInfo.sequenceName}
        isMock={sequenceInfo.isMock}
        onRefreshSequence={refreshAll}
        captionCount={captions.length}
      />

      {activeTab === "setup" ? (
        <SetupView
          t={t}
          sequenceInfo={sequenceInfo}
          rangeMode={rangeMode}
          onChangeRangeMode={setRangeMode}
          selectedTrackIndex={selectedTrackIndex}
          onChangeTrackIndex={setSelectedTrackIndex}
          language={language}
          onChangeLanguage={setLanguage}
          pacingMode={pacingMode}
          onChangePacingMode={handlePacingModeChange}
          customMaxWords={customMaxWords}
          onChangeCustomMaxWords={handleCustomMaxWordsChange}
          maxLines={maxLines}
          onChangeMaxLines={handleMaxLinesChange}
          continuousCaptions={continuousCaptions}
          onChangeContinuousCaptions={setContinuousCaptions}
          autoHeroFx={autoHeroFx}
          onChangeAutoHeroFx={handleAutoHeroFxChange}
          heroIntensity={heroIntensity}
          onChangeHeroIntensity={handleHeroIntensityChange}
          brandKeywords={brandKeywords}
          onChangeBrandKeywords={setBrandKeywords}
          progress={progress}
          errorMessage={errorMessage}
          onGenerate={handleGenerate}
        />
      ) : (
        <StudioView
          t={t}
          presetCatalog={presetCatalog}
          captions={captions}
          timelineOffsetMs={Math.round(rangeStartSec * 1000) + sequenceZeroPointMs}
          onUpdateWord={handleUpdateWord}
          onSplitCaption={handleSplitCaption}
          onMergeWithPrev={handleMergeWithPrev}
          onRetagHeroes={handleRetagHeroes}
          baseStyleId={baseStyleId}
          onChangeBaseStyleId={setBaseStyleId}
          activeHeroStyles={activeHeroStyles}
          onToggleHeroStyle={handleToggleHeroStyle}
          heroIntensity={heroIntensity}
          onChangeHeroIntensity={handleHeroIntensityChange}
          palette={palette}
          onChangePalette={setPalette}
          layoutMode={layoutMode}
          onChangeLayoutMode={(mode) => {
            setLayoutMode(mode);
            localStorage.setItem("darijacap.layoutMode.v2", mode);
          }}
          stackGapPercent={stackGapPercent}
          onChangeStackGapPercent={(val) => {
            setStackGapPercent(val);
            localStorage.setItem(STORAGE_KEY_STACK_GAP, String(val));
          }}
          scalePercent={scalePercent}
          onChangeScalePercent={(val) => {
            setScalePercent(val);
            localStorage.setItem(STORAGE_KEY_SCALE, String(val));
          }}
          systemFonts={systemFonts}
          fontsLoading={fontsLoading}
          onRescanFonts={scanFonts}
          baseFontPostScript={baseFontPostScript}
          onChangeBaseFontPostScript={(name) => {
            setBaseFontPostScript(name);
            localStorage.setItem(STORAGE_KEY_BASE_FONT, name);
          }}
          heroFontPostScript={heroFontPostScript}
          onChangeHeroFontPostScript={(name) => {
            setHeroFontPostScript(name);
            localStorage.setItem(STORAGE_KEY_HERO_FONT, name);
          }}
          applyMode={applyMode}
          onChangeApplyMode={setApplyMode}
          onExportSrt={handleExportSrt}
          onApplyToTimeline={handleApplyToTimeline}
          isApplying={isApplying}
          applyProgress={applyProgress}
          statusBanner={statusBanner}
        />
      )}

      <SettingsDrawer
        t={t}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        uiLanguage={uiLanguage}
        onChangeUiLanguage={handleUiLanguageChange}
        themeId={themeId}
        onChangeThemeId={handleThemeChange}
      />
    </div>
  );
};
