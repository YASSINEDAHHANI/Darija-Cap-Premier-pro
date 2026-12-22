import { evalTS } from "./utils/bolt";
import { isCepEnvironment } from "./audioExtractor";
import { MOCK_SEQUENCE_INFO } from "./mockData";
import type {
  MogrtTimelinePlan,
  RangeMode,
  SequenceInfo,
  TimelineAudioClipsResult,
} from "../types/darijacap";

export async function fetchSequenceInfo(): Promise<SequenceInfo> {
  if (!isCepEnvironment()) {
    return MOCK_SEQUENCE_INFO;
  }
  const res = await evalTS("getSequenceInfo");
  return {
    ...res,
    isMock: false,
  };
}

export async function fetchTimelineAudioClips(
  rangeMode: RangeMode,
  trackIndex: number
): Promise<TimelineAudioClipsResult> {
  if (!isCepEnvironment()) {
    return {
      ok: true,
      sequenceName: MOCK_SEQUENCE_INFO.sequenceName,
      projectPath: MOCK_SEQUENCE_INFO.projectPath,
      rangeMode,
      rangeStartSec: rangeMode === "inOut" ? MOCK_SEQUENCE_INFO.inPointSec : 0,
      rangeEndSec:
        rangeMode === "inOut"
          ? MOCK_SEQUENCE_INFO.outPointSec
          : MOCK_SEQUENCE_INFO.durationSec,
      durationSec:
        rangeMode === "inOut"
          ? MOCK_SEQUENCE_INFO.outPointSec - MOCK_SEQUENCE_INFO.inPointSec
          : MOCK_SEQUENCE_INFO.durationSec,
      clips: [],
    };
  }
  return evalTS("getTimelineAudioClips", rangeMode, trackIndex);
}

export async function applySrtAndPlanToTimeline(
  srtPath: string,
  startOffsetSec: number,
  planPath?: string,
  captionCount?: number
) {
  if (!isCepEnvironment()) {
    const fileName = srtPath.replace(/\\/g, "/").split("/").pop() || srtPath;
    return {
      ok: true,
      addedToTrack: true,
      binName: "DarijaCap Captions",
      srtPath,
      planPath,
      message: `Preview: Applied ${captionCount ?? 0} captions (${fileName}) + saved styled plan.`,
    };
  }
  return evalTS(
    "applyCaptionsToTimeline",
    srtPath,
    startOffsetSec,
    planPath,
    captionCount
  );
}

export async function applyMogrtPlanToTimeline(plan: MogrtTimelinePlan) {
  if (!isCepEnvironment()) {
    const baseCount = plan.baseTrackClipsCount;
    const heroCount = plan.heroTrackClipsCount;
    console.info("[DarijaCap Preview] MOGRT Timeline Plan:", {
      layoutMode: plan.layoutMode,
      stackGapPercent: plan.stackGapPercent,
      totalClips: plan.clips.length,
      baseClips: baseCount,
      heroClips: heroCount,
      effectiveStartSec: plan.effectiveStartMs / 1000,
      sampleClips: plan.clips.slice(0, 6),
    });
    const trackInfo = heroCount > 0 ? "V2 & V3" : "V2";
    return {
      ok: true,
      appliedCount: plan.clips.length,
      baseTrack: 2,
      heroTrack: 3,
      colorDebug: `Preview: ${baseCount} Base, ${heroCount} Hero (${plan.layoutMode})`,
      errors: [] as string[],
      message: `Preview: Planned ${plan.clips.length} MOGRTs (${baseCount} Base, ${heroCount} Hero, ${plan.layoutMode}) on ${trackInfo}.`,
    };
  }
  return evalTS("applyMogrtsToTimeline", JSON.stringify(plan));
}
