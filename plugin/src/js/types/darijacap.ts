export type LanguageMode =
  | "darija"
  | "auto"
  | "ar"
  | "fr"
  | "en"
  | "es"
  | "it"
  | "de"
  | "pt"
  | "nl"
  | "tr";

export type ScriptMode = "arabic" | "latin" | "arabizi";
export type PacingMode = "reels" | "longform" | "custom";
export type MaxLines = 1 | 2;

export interface PacingProfile {
  minWords: number;
  idealWords: number;
  maxWords: number;
  maxChars: number;
}
export type RangeMode = "inOut" | "full";
export type UiLanguage = "en" | "fr" | "ar";
export type ThemeId =
  | "obsidian-blue"
  | "ember-dark"
  | "graphite-mono"
  | "studio-light";

export type BaseStyleId = string;
export type HeroStyleId = string;
export type HeroIntensity = "low" | "med" | "high";
export type ColorMode = "single" | "gradient-deep" | "gradient-light";
export type ApplyTimelineMode = "mogrts" | "subtitles";
export type MogrtLayoutMode = "stacked" | "alternating";
export type NativeAnimationId = "bounce" | "pop" | "slide_up" | "fade" | "none";
export type PresetEngine = "native" | "ae";

export interface SystemFontItem {
  postScriptName: string;
  displayName: string;
  familyName: string;
  styleName?: string;
  weight?: number;
  /** Draws Arabic / Latin letters. */
  arabic?: boolean;
  latin?: boolean;
  source?: "windows" | "user" | "adobe";
  fileName?: string;
  filePath?: string;
  /** Face inside a .ttc / .otc collection. */
  collection?: boolean;
  /** Axis values when this is a named style of a variable font. */
  variation?: Record<string, number>;
}

export interface BasePresetItem {
  id: BaseStyleId;
  name: string;
  file: string;
  mogrtPath?: string;
  preview: string;
  engine?: PresetEngine;
  colorMode: ColorMode;
  textPropNames?: string[];
  colorPropNames?: string[];
  fontEditEnabled?: boolean;
  previewUrl?: string | null;
  isPlaceholder?: boolean;
  accentColor?: string;
  defaultFillHex?: string;
  cssGlow?: string;
  cssStroke?: string;
}

export interface HeroPresetItem {
  id: HeroStyleId;
  name: string;
  file: string;
  mogrtPath?: string;
  preview: string;
  engine?: PresetEngine;
  colorMode: ColorMode;
  textPropNames?: string[];
  colorPropNames?: string[];
  fontEditEnabled?: boolean;
  fontSizePx?: number;
  /** Overrides (presets.json): ms until the effect is readable, and until it first shows. */
  leadInMs?: number;
  hiddenMs?: number;
  tag: string;
  previewWord: string;
  accentColor: string;
  defaultFillHex?: string;
  fauxItalic?: boolean;
  cssGlow?: string;
  cssStroke?: string;
  previewUrl?: string | null;
  isPlaceholder?: boolean;
}

export interface PresetCatalog {
  base: BasePresetItem[];
  hero: HeroPresetItem[];
  hasRealBase: boolean;
  hasRealHero: boolean;
}

export interface CaptionWord {
  text: string;
  startMs: number;
  endMs: number;
  heroStyleId?: HeroStyleId | null;
}

export interface CaptionSegment {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
  words: CaptionWord[];
  endsSentence?: boolean;
  heroText?: string | null;
  heroRank?: number;
}

export interface TrackOption {
  index: number;
  label: string;
  name: string;
  clipCount: number;
}

export interface SequenceInfo {
  ok: boolean;
  error?: string;
  sequenceName: string;
  sequenceId: string;
  projectPath: string;
  durationSec: number;
  inPointSec: number;
  outPointSec: number;
  hasInOut: boolean;
  sequenceZeroPointMs?: number;
  frameWidth?: number;
  frameHeight?: number;
  tracks: TrackOption[];
  isMock?: boolean;
}

export interface TimelineAudioClipSegment {
  trackIndex: number;
  trackName: string;
  clipName: string;
  mediaPath: string;
  sourceInSec: number;
  sourceOutSec: number;
  timelineStartSec: number;
  timelineEndSec: number;
  rangeOffsetStartSec: number;
  rangeOffsetEndSec: number;
}

export interface TimelineAudioClipsResult {
  ok: boolean;
  error?: string;
  sequenceName: string;
  projectPath: string;
  rangeMode: RangeMode;
  rangeStartSec: number;
  rangeEndSec: number;
  durationSec: number;
  sequenceZeroPointMs?: number;
  clips: TimelineAudioClipSegment[];
  warnings?: string[];
}

export interface PaletteSettings {
  textColor: string;
  textColorMode: ColorMode;
  highlightColor: string;
  highlightColorMode: ColorMode;
  heroColor: string;
  heroColorMode: ColorMode;
  verticalPositionPct: number;
}

export interface TranscriptionProgress {
  active: boolean;
  stage: string;
  detail: string;
}

export interface StyledPlanOutput {
  version: string;
  generatedAt: string;
  sequenceName: string;
  rangeStartSec: number;
  language: LanguageMode;
  script: ScriptMode;
  baseStyleId: BaseStyleId;
  activeHeroStyles: HeroStyleId[];
  palette: {
    text: ReturnType<typeof import("../lib/colorUtils").deriveGradientPair>;
    highlight: ReturnType<typeof import("../lib/colorUtils").deriveGradientPair>;
    hero: ReturnType<typeof import("../lib/colorUtils").deriveGradientPair>;
    verticalPositionPct: number;
  };
  captions: Array<{
    id: number;
    startMs: number;
    endMs: number;
    timelineStartMs: number;
    timelineEndMs: number;
    text: string;
    words: Array<
      CaptionWord & { timelineStartMs: number; timelineEndMs: number }
    >;
  }>;
}

export interface PlannedMogrtClip {
  startSec: number;
  endSec: number;
  text: string;
  mogrtPath: string;
  trackOffset: number;
  isHero: boolean;
  isNative?: boolean;
  isRTL?: boolean;
  styleId?: string;
  heroStyleId?: string | null;
  presetName?: string;
  colorHex1: string;
  colorHex2?: string;
  shadowHex?: string;
  textPropNames: string[];
  colorPropNames: string[];
  xPosPercent: number;
  yPosPercent: number;
  scalePercent: number;
  animationId?: NativeAnimationId;
  /** Native text only: font size and tall-letter height, in sequence pixels at 100 % scale. */
  fontSizePx?: number;
  letterHeightPx?: number;
  fontPostScriptName: string | null;
  fontEditEnabled: boolean;
}

export interface MogrtTimelinePlan {
  version: string;
  sequenceName: string;
  effectiveStartMs: number;
  rangeStartSec: number;
  rangeEndSec?: number;
  layoutMode: MogrtLayoutMode;
  stackGapPercent: number;
  frameWidth: number;
  frameHeight: number;
  /** Guards a long placement against the user switching sequences. */
  sequenceId?: string;
  /** Set on follow-up batches: the first caption track, as an index. */
  baseTrackIndex?: number;
  replacePrevious?: boolean;
  baseTrackClipsCount: number;
  heroTrackClipsCount: number;
  maxTrackOffset?: number;
  clips: PlannedMogrtClip[];
}
