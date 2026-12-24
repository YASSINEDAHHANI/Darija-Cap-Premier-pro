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

const CLIPS_PER_CALL = 8;

/**
 * Places the plan a few clips at a time: Premiere stays responsive and the panel can show progress.
 * The first call clears the old captions and picks the tracks, the next ones continue on them.
 */
export async function applyMogrtPlanToTimeline(
  plan: MogrtTimelinePlan,
  onProgress?: (done: number, total: number) => void
) {
  const { clips, ...rest } = plan;
  const total = clips.length;
  const captionTracks = `V2–V${(plan.maxTrackOffset ?? 0) + 2}`;
  if (!isCepEnvironment()) {
    console.info("[DarijaCap Preview] MOGRT Timeline Plan:", plan);
    return {
      ok: true,
      appliedCount: total,
      colorDebug: `Preview: ${plan.baseTrackClipsCount} Base, ${plan.heroTrackClipsCount} Hero (${plan.layoutMode})`,
      errors: [] as string[],
      message: `Preview: planned ${plan.baseTrackClipsCount} words and ${plan.heroTrackClipsCount} Hero effects on ${captionTracks}.`,
    };
  }

  const errors: string[] = [];
  let appliedCount = 0;
  let removedCount = 0;
  let baseTrack = 0;
  let failure = "";
  const span = {
    spanStartSec: Math.min(...clips.map((c) => c.startSec)),
    spanEndSec: Math.max(...clips.map((c) => c.endSec)),
  };
  for (let from = 0; from < total; from += CLIPS_PER_CALL) {
    onProgress?.(from, total);
    const res = await evalTS(
      "applyMogrtsToTimeline",
      JSON.stringify({
        ...rest,
        ...span,
        ...(from > 0 ? { baseTrackIndex: baseTrack - 1, replacePrevious: false } : {}),
        clips: clips.slice(from, from + CLIPS_PER_CALL),
      })
    );
    errors.push(...res.errors);
    appliedCount += res.appliedCount;
    removedCount += res.removedCount || 0;
    if (from === 0) baseTrack = res.baseTrack;
    if (res.colorDebug) console.info("[DarijaCap]", res.colorDebug);
    if (!res.ok) {
      failure = res.message;
      break;
    }
  }
  onProgress?.(total, total);

  const tracks = `V${baseTrack}–V${baseTrack + (plan.maxTrackOffset ?? 0)}`;
  return {
    ok: appliedCount > 0,
    appliedCount,
    errors,
    message: failure
      ? appliedCount > 0
        ? `Failed after ${appliedCount} of ${total} clips: ${failure}`
        : failure
      : appliedCount < total
        ? `Placed ${appliedCount} of ${total} clips. ${errors[0] || ""}`.trim()
        : `Placed ${plan.baseTrackClipsCount} word clips${plan.heroTrackClipsCount ? ` and ${plan.heroTrackClipsCount} Hero effects` : ""} on ${tracks}${removedCount ? ` (replaced ${removedCount} previous)` : ""}`,
  };
}
