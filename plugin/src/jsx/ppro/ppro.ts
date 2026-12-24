import { forEachAudioTrack, forEachClip, getChildByName } from "./ppro-utils";

var TICKS_PER_SECOND = 254016000000;

export interface SequenceTrackInfo {
  index: number;
  label: string;
  name: string;
  clipCount: number;
}

export interface SequenceInfoResult {
  ok: boolean;
  error?: string;
  sequenceName: string;
  sequenceId: string;
  projectPath: string;
  durationSec: number;
  inPointSec: number;
  outPointSec: number;
  hasInOut: boolean;
  sequenceZeroPointMs: number;
  frameWidth: number;
  frameHeight: number;
  tracks: SequenceTrackInfo[];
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
  rangeMode: "inOut" | "full";
  rangeStartSec: number;
  rangeEndSec: number;
  durationSec: number;
  sequenceZeroPointMs: number;
  clips: TimelineAudioClipSegment[];
  warnings?: string[];
}

export interface ApplyCaptionsResult {
  ok: boolean;
  addedToTrack: boolean;
  trackLabel?: string;
  binName: string;
  srtPath: string;
  planPath?: string;
  message: string;
}

export interface MogrtTimelineClipInput {
  startSec: number;
  endSec: number;
  text: string;
  mogrtPath: string;
  trackOffset: number;
  isHero?: boolean;
  isNative?: boolean;
  isRTL?: boolean;
  styleId?: string;
  presetName?: string;
  colorHex1?: string;
  colorHex2?: string;
  shadowHex?: string;
  textPropNames?: string[];
  colorPropNames?: string[];
  xPosPercent?: number;
  yPosPercent?: number;
  scalePercent?: number;
  animationId?: string;
  fontPostScriptName?: string | null;
  fontEditEnabled?: boolean;
}

export interface MogrtTimelinePlanInput {
  /** Set on follow-up batches of a plan: the caption track the first batch started on. */
  baseTrackIndex?: number;
  replacePrevious?: boolean;
  rangeStartSec?: number;
  rangeEndSec?: number;
  maxTrackOffset?: number;
  /** Extent of the whole plan, when `clips` holds only its first batch. */
  spanStartSec?: number;
  spanEndSec?: number;
  sequenceId?: string;
  clips: MogrtTimelineClipInput[];
}

export interface ApplyMogrtsResult {
  ok: boolean;
  appliedCount: number;
  removedCount?: number;
  baseTrack: number;
  heroTrack: number;
  ceilingHitCount?: number;
  colorDebug?: string;
  errors: string[];
  message: string;
}

function formatTimecodeHMS(totalSec: number): string {
  var clamped = Math.max(0, Math.floor(totalSec));
  var hrs = Math.floor(clamped / 3600);
  var mins = Math.floor((clamped % 3600) / 60);
  var secs = clamped % 60;
  var pad2 = function (n: number) {
    return n < 10 ? "0" + n : String(n);
  };
  return pad2(hrs) + ":" + pad2(mins) + ":" + pad2(secs);
}

// importMGT() drops a template at its full default length before we can trim it, so the
// target tracks must also be free for this long after the last caption.
var IMPORT_TAIL_SEC = 15;

/** Decimal string for a tick count; never exponent notation, even hours into a sequence. */
function ticksToString(ticks: number): string {
  var n = Math.max(0, Math.round(ticks));
  if (n < 10000000) return String(n);
  var high = Math.floor(n / 10000000);
  var low = String(n - high * 10000000);
  while (low.length < 7) low = "0" + low;
  return String(high) + low;
}

/** Snaps clip edges to whole sequence frames so adjacent captions meet without gaps or overlaps. */
function snapClipsToFrames(seq: Sequence, clips: MogrtTimelineClipInput[]): void {
  var ticksPerFrame = parseFloat(String((seq as any).timebase));
  if (isNaN(ticksPerFrame) || ticksPerFrame <= 0) return;
  for (var i = 0; i < clips.length; i++) {
    var startFrame = Math.round((clips[i].startSec * TICKS_PER_SECOND) / ticksPerFrame);
    var endFrame = Math.round((clips[i].endSec * TICKS_PER_SECOND) / ticksPerFrame);
    if (endFrame <= startFrame) endFrame = startFrame + 1;
    clips[i].startSec = (startFrame * ticksPerFrame) / TICKS_PER_SECOND;
    clips[i].endSec = (endFrame * ticksPerFrame) / TICKS_PER_SECOND;
  }
}

function ticksToSeconds(ticksStr: string): number {
  var n = parseFloat(String(ticksStr));
  if (!isNaN(n)) {
    return n / TICKS_PER_SECOND;
  }
  try {
    var t = new Time();
    t.ticks = String(ticksStr);
    return t.seconds;
  } catch (e) {
    return 0;
  }
}

function timeObjToSeconds(t: Time | undefined, fallbackSec: number): number {
  if (!t) return fallbackSec;
  if (typeof t.ticks !== "undefined") {
    var n = parseFloat(String(t.ticks));
    if (!isNaN(n)) return n / TICKS_PER_SECOND;
  }
  if (typeof t.seconds === "number" && !isNaN(t.seconds)) {
    return t.seconds;
  }
  return fallbackSec;
}

function getSequenceZeroPointMs(seq: Sequence): number {
  try {
    var zp = (seq as any).zeroPoint;
    if (typeof zp !== "undefined" && zp !== null) {
      var sec = ticksToSeconds(String(zp));
      if (!isNaN(sec) && sec >= 0) {
        return Math.round(sec * 1000);
      }
    }
  } catch (e) {
    // ignore
  }
  return 0;
}

function getFrameSize(seq: Sequence): { width: number; height: number } {
  try {
    var w = Number((seq as any).frameSizeHorizontal);
    var h = Number((seq as any).frameSizeVertical);
    if (w > 0 && h > 0) return { width: w, height: h };
    var settings = (seq as any).getSettings();
    w = Number(settings.videoFrameWidth);
    h = Number(settings.videoFrameHeight);
    if (w > 0 && h > 0) return { width: w, height: h };
  } catch (e) {
    // fall through to a vertical Reel
  }
  return { width: 1080, height: 1920 };
}

function getSafeInOut(seq: Sequence, durationSec: number) {
  var rawIn = -1;
  var rawOut = -1;

  try {
    if (typeof (seq as any).getInPointAsTime === "function") {
      rawIn = timeObjToSeconds((seq as any).getInPointAsTime(), -1);
    } else if (typeof seq.getInPoint === "function") {
      rawIn = parseFloat(seq.getInPoint());
    }
  } catch (e) {
    rawIn = -1;
  }

  try {
    if (typeof (seq as any).getOutPointAsTime === "function") {
      rawOut = timeObjToSeconds((seq as any).getOutPointAsTime(), -1);
    } else if (typeof seq.getOutPoint === "function") {
      rawOut = parseFloat(seq.getOutPoint());
    }
  } catch (e) {
    rawOut = -1;
  }

  var validIn = !isNaN(rawIn) && rawIn >= 0 && rawIn < durationSec - 0.01;
  var validOut = !isNaN(rawOut) && rawOut > 0.01 && rawOut <= durationSec + 0.05;
  var inPointSec = validIn ? rawIn : 0;
  var outPointSec =
    validOut && rawOut > inPointSec ? Math.min(durationSec, rawOut) : durationSec;
  var hasInOut = (validIn || validOut) && outPointSec > inPointSec + 0.05;

  return {
    inPointSec: inPointSec,
    outPointSec: outPointSec,
    hasInOut: hasInOut,
  };
}

function findSequenceByProjectItem(projItem: ProjectItem): Sequence | null {
  if (!app.project || !app.project.sequences) return null;
  var numSeqs = app.project.sequences.numSequences;
  for (var i = 0; i < numSeqs; i++) {
    var s = app.project.sequences[i];
    if (s.projectItem && s.projectItem.nodeId === projItem.nodeId) {
      return s;
    }
  }
  for (var j = 0; j < numSeqs; j++) {
    var s2 = app.project.sequences[j];
    if (s2.name === projItem.name) {
      return s2;
    }
  }
  return null;
}

/**
 * Recursively maps a TrackItem (regular media or Nested Sequence) into physical media slices
 * with exact top-level sequence timelineStartSec / timelineEndSec.
 * Note: parentWinStartSec === outerStartBaseSec at the top call so offsets are never double-counted.
 */
function collectClipAudioSegments(
  clip: TrackItem,
  trackIndex: number,
  trackName: string,
  parentWinStartSec: number,
  parentWinEndSec: number,
  outerStartBaseSec: number,
  outerSpeedRatio: number,
  depth: number,
  outClips: TimelineAudioClipSegment[],
  warnings: string[]
) {
  if ((clip as any).disabled) return;
  var projItem = clip.projectItem;
  if (!projItem) return;

  var clipTlStart = timeObjToSeconds(clip.start, 0);
  var clipTlEnd = timeObjToSeconds(clip.end, clipTlStart);
  var overlapStart = Math.max(clipTlStart, parentWinStartSec);
  var overlapEnd = Math.min(clipTlEnd, parentWinEndSec);
  if (overlapEnd <= overlapStart + 0.005) return;

  var outerStartSec =
    outerStartBaseSec + (overlapStart - parentWinStartSec) / outerSpeedRatio;
  var outerEndSec =
    outerStartBaseSec + (overlapEnd - parentWinStartSec) / outerSpeedRatio;

  var clipInSec = timeObjToSeconds(clip.inPoint, 0);
  var clipOutSec = timeObjToSeconds(clip.outPoint, clipTlEnd - clipTlStart);
  var tlDur = clipTlEnd - clipTlStart;
  var srcDur = clipOutSec - clipInSec;
  var localSpeed = tlDur > 0 && srcDur > 0 ? srcDur / tlDur : 1;

  var srcWinStart = Math.max(0, clipInSec + (overlapStart - clipTlStart) * localSpeed);
  var srcWinEnd = Math.max(
    srcWinStart + 0.01,
    clipInSec + (overlapEnd - clipTlStart) * localSpeed
  );

  var isNested =
    typeof projItem.isSequence === "function" && projItem.isSequence();
  if (isNested) {
    if (depth >= 5) {
      warnings.push("Skipped deeply nested sequence (>5): " + projItem.name);
      return;
    }
    var nestedSeq = findSequenceByProjectItem(projItem);
    if (!nestedSeq) {
      warnings.push("Could not resolve nested sequence: " + projItem.name);
      return;
    }

    forEachAudioTrack(nestedSeq, function (nTrack) {
      if (typeof (nTrack as any).isMuted === "function" && (nTrack as any).isMuted()) {
        return;
      }
      forEachClip(nTrack, function (nClip) {
        collectClipAudioSegments(
          nClip,
          trackIndex,
          trackName + " > " + nestedSeq!.name,
          srcWinStart,
          srcWinEnd,
          outerStartSec,
          outerSpeedRatio * localSpeed,
          depth + 1,
          outClips,
          warnings
        );
      });
    });
    return;
  }

  var mediaPath = projItem.getMediaPath ? projItem.getMediaPath() : "";
  if (!mediaPath) {
    warnings.push("Skipped audio item with no media path: " + (clip.name || projItem.name));
    return;
  }

  outClips.push({
    trackIndex: trackIndex,
    trackName: trackName,
    clipName: clip.name || projItem.name || "Audio Clip",
    mediaPath: mediaPath,
    sourceInSec: srcWinStart,
    sourceOutSec: srcWinEnd,
    timelineStartSec: outerStartSec,
    timelineEndSec: outerEndSec,
    rangeOffsetStartSec: 0,
    rangeOffsetEndSec: 0,
  });
}

export const getSequenceInfo = (): SequenceInfoResult => {
  if (!app.project || !app.project.activeSequence) {
    return {
      ok: false,
      error: "No active sequence open in Premiere Pro.",
      sequenceName: "",
      sequenceId: "",
      projectPath: app.project ? app.project.path || "" : "",
      durationSec: 0,
      inPointSec: 0,
      outPointSec: 0,
      hasInOut: false,
      sequenceZeroPointMs: 0,
      frameWidth: 1080,
      frameHeight: 1920,
      tracks: [],
    };
  }

  var seq = app.project.activeSequence;
  var durationSec = ticksToSeconds(seq.end);
  var inOut = getSafeInOut(seq, durationSec);
  var zeroPointMs = getSequenceZeroPointMs(seq);
  var frame = getFrameSize(seq);

  var trackList: SequenceTrackInfo[] = [];
  var totalClips = 0;

  forEachAudioTrack(seq, function (track, idx) {
    var count = track.clips ? track.clips.numItems : 0;
    totalClips += count;
    if (count > 0) {
      var rawName = track.name ? String(track.name) : "Audio " + (idx + 1);
      var shortLabel = "Track A" + (idx + 1);
      if (rawName && rawName !== "Audio " + (idx + 1)) {
        shortLabel += " · " + rawName;
      }
      trackList.push({
        index: idx,
        label: shortLabel,
        name: rawName,
        clipCount: count,
      });
    }
  });

  var tracks: SequenceTrackInfo[] = [
    {
      index: -1,
      label: "All Audio (" + totalClips + " clips)",
      name: "All Audio",
      clipCount: totalClips,
    },
  ];
  for (var i = 0; i < trackList.length; i++) {
    tracks.push(trackList[i]);
  }

  return {
    ok: true,
    sequenceName: seq.name,
    sequenceId: seq.sequenceID,
    projectPath: app.project.path || "",
    durationSec: durationSec,
    inPointSec: inOut.inPointSec,
    outPointSec: inOut.outPointSec,
    hasInOut: inOut.hasInOut,
    sequenceZeroPointMs: zeroPointMs,
    frameWidth: frame.width,
    frameHeight: frame.height,
    tracks: tracks,
  };
};

export const getTimelineAudioClips = (
  rangeMode: "inOut" | "full",
  trackIndex: number
): TimelineAudioClipsResult => {
  if (!app.project || !app.project.activeSequence) {
    return {
      ok: false,
      error: "No active sequence open in Premiere Pro.",
      sequenceName: "",
      projectPath: app.project ? app.project.path || "" : "",
      rangeMode: rangeMode,
      rangeStartSec: 0,
      rangeEndSec: 0,
      durationSec: 0,
      sequenceZeroPointMs: 0,
      clips: [],
    };
  }

  var seq = app.project.activeSequence;
  var seqDuration = ticksToSeconds(seq.end);
  var inOut = getSafeInOut(seq, seqDuration);
  var zeroPointMs = getSequenceZeroPointMs(seq);

  var useInOut = rangeMode === "inOut" && inOut.hasInOut;
  var scanStartSec = useInOut ? inOut.inPointSec : 0;
  var scanEndSec = useInOut ? inOut.outPointSec : seqDuration;
  var clips: TimelineAudioClipSegment[] = [];
  var warnings: string[] = [];

  forEachAudioTrack(seq, function (track, idx) {
    if (trackIndex >= 0 && idx !== trackIndex) return;
    if (typeof (track as any).isMuted === "function" && (track as any).isMuted()) {
      return;
    }

    var trackName = track.name ? String(track.name) : "Audio " + (idx + 1);
    forEachClip(track, function (clip) {
      var clipStart = timeObjToSeconds(clip.start, 0);
      var clipEnd = timeObjToSeconds(clip.end, clipStart);
      var overlapStart = Math.max(clipStart, scanStartSec);
      var overlapEnd = Math.min(clipEnd, scanEndSec);
      if (overlapEnd <= overlapStart + 0.005) return;

      // Pass scanStartSec as BOTH parentWinStartSec and outerStartBaseSec so timeline offsets are never doubled
      collectClipAudioSegments(
        clip,
        idx,
        trackName,
        scanStartSec,
        scanEndSec,
        scanStartSec,
        1,
        0,
        clips,
        warnings
      );
    });
  });

  // Determine effectiveStartSec & effectiveEndSec:
  // - inOut mode: In..Out window
  // - full mode: earliest extracted clip's timelineStartSec .. latest clip's timelineEndSec (avoids transcribing 13m of leading empty space!)
  var effectiveStartSec = scanStartSec;
  var effectiveEndSec = scanEndSec;
  if (!useInOut && clips.length > 0) {
    var minStart = clips[0].timelineStartSec;
    var maxEnd = clips[0].timelineEndSec;
    for (var k = 1; k < clips.length; k++) {
      if (clips[k].timelineStartSec < minStart) minStart = clips[k].timelineStartSec;
      if (clips[k].timelineEndSec > maxEnd) maxEnd = clips[k].timelineEndSec;
    }
    effectiveStartSec = minStart;
    effectiveEndSec = maxEnd;
  }

  for (var c = 0; c < clips.length; c++) {
    clips[c].rangeOffsetStartSec = Math.max(0, clips[c].timelineStartSec - effectiveStartSec);
    clips[c].rangeOffsetEndSec = Math.max(
      clips[c].rangeOffsetStartSec + 0.01,
      clips[c].timelineEndSec - effectiveStartSec
    );
  }

  clips.sort(function (a, b) {
    if (a.rangeOffsetStartSec !== b.rangeOffsetStartSec) {
      return a.rangeOffsetStartSec - b.rangeOffsetStartSec;
    }
    return a.trackIndex - b.trackIndex;
  });

  return {
    ok: true,
    sequenceName: seq.name,
    projectPath: app.project.path || "",
    rangeMode: rangeMode,
    rangeStartSec: effectiveStartSec,
    rangeEndSec: effectiveEndSec,
    durationSec: Math.max(0, effectiveEndSec - effectiveStartSec),
    sequenceZeroPointMs: zeroPointMs,
    clips: clips,
    warnings: warnings,
  };
};

export const applyCaptionsToTimeline = (
  srtPath: string,
  bakedOffsetSec?: number,
  planPath?: string,
  captionCount?: number
): ApplyCaptionsResult => {
  var binName = "DarijaCap Captions";
  if (!app.project) {
    return {
      ok: false,
      addedToTrack: false,
      binName: binName,
      srtPath: srtPath,
      planPath: planPath,
      message: "No Premiere Pro project is open.",
    };
  }

  var root = app.project.rootItem;
  var targetBin = getChildByName(root, binName);
  if (!targetBin) {
    targetBin = root.createBin(binName);
  }

  var normTarget = srtPath.replace(/\\/g, "/").toLowerCase();
  var srtFileName = srtPath.replace(/\\/g, "/").split("/").pop() || srtPath;
  var srtFileNameLower = srtFileName.toLowerCase();

  var imported = app.project.importFiles([srtPath], true, targetBin, false);
  if (!imported) {
    return {
      ok: false,
      addedToTrack: false,
      binName: binName,
      srtPath: srtPath,
      planPath: planPath,
      message: "Failed to import SRT file (" + srtFileName + ") into Premiere Pro.",
    };
  }

  var newSrtItem: ProjectItem | undefined;
  for (var i = targetBin.children.numItems - 1; i >= 0; i--) {
    var child = targetBin.children[i];
    var childPath = child.getMediaPath
      ? child.getMediaPath().replace(/\\/g, "/").toLowerCase()
      : "";
    var childName = child.name ? String(child.name).toLowerCase() : "";
    if (childPath === normTarget || childName === srtFileNameLower) {
      newSrtItem = child;
      break;
    }
  }

  if (!newSrtItem) {
    return {
      ok: false,
      addedToTrack: false,
      binName: binName,
      srtPath: srtPath,
      planPath: planPath,
      message:
        'Imported "' +
        srtFileName +
        '" into "' +
        binName +
        '", but could not match the new project item.',
    };
  }

  var seq = app.project.activeSequence;
  var addedToTrack = false;
  var displayOffsetSec =
    typeof bakedOffsetSec === "number" && !isNaN(bakedOffsetSec)
      ? Math.max(0, bakedOffsetSec)
      : 0;
  var newTrackIdx = -1;

  if (seq && typeof (seq as any).createCaptionTrack === "function") {
    var capTracksBefore = (seq as any).captionTracks;
    var countBefore = capTracksBefore ? capTracksBefore.numTracks : 0;

    if (capTracksBefore && countBefore > 0) {
      for (var m = 0; m < countBefore; m++) {
        var oldTr = capTracksBefore[m];
        if (oldTr && typeof oldTr.setMute === "function") {
          try {
            oldTr.setMute(1);
          } catch (muteErr) {
            // ignore
          }
        }
      }
    }

    // Pass 0 since exact timeline offset (effectiveStartMs + sequenceZeroPointMs) is baked into the SRT timestamps
    try {
      var res = (seq as any).createCaptionTrack(newSrtItem, 0, 0);
      addedToTrack = res !== false;
    } catch (e1) {
      try {
        var res2 = (seq as any).createCaptionTrack(newSrtItem, 0);
        addedToTrack = res2 !== false;
      } catch (e2) {
        addedToTrack = false;
      }
    }

    var capTracksAfter = (seq as any).captionTracks;
    var countAfter = capTracksAfter ? capTracksAfter.numTracks : 0;
    if (countAfter > countBefore) {
      addedToTrack = true;
      newTrackIdx = countAfter - 1;
    } else if (addedToTrack && countAfter > 0) {
      newTrackIdx = countAfter - 1;
    }

    if (capTracksAfter && countAfter > 0 && newTrackIdx >= 0) {
      for (var tIdx = 0; tIdx < countAfter; tIdx++) {
        var tr = capTracksAfter[tIdx];
        if (tr && typeof tr.setMute === "function") {
          try {
            tr.setMute(tIdx === newTrackIdx ? 0 : 1);
          } catch (visErr) {
            // ignore
          }
        }
      }
    }
  }

  var trackLabel = newTrackIdx >= 0 ? "C" + (newTrackIdx + 1) : "C1";
  var tc = formatTimecodeHMS(displayOffsetSec);
  var countPrefix =
    typeof captionCount === "number" && captionCount > 0
      ? captionCount + " captions"
      : "captions";

  var msg = addedToTrack
    ? "Applied " +
      countPrefix +
      " on " +
      trackLabel +
      " at " +
      tc +
      " (" +
      srtFileName +
      ")"
    : 'Imported "' +
      srtFileName +
      '" into "' +
      binName +
      '" bin (baked at ' +
      tc +
      ") + saved styled plan.";

  return {
    ok: true,
    addedToTrack: addedToTrack,
    trackLabel: addedToTrack ? trackLabel : undefined,
    binName: binName,
    srtPath: srtPath,
    planPath: planPath,
    message: msg,
  };
};

function trimStr(s: string): string {
  return String(s || "").replace(/^\s+|\s+$/g, "");
}

function isArray(v: any): boolean {
  return Object.prototype.toString.call(v) === "[object Array]";
}

function parseHexToRgb255(hex: string): [number, number, number] {
  var clean = trimStr(hex).replace(/^#/, "");
  if (clean.length === 3) {
    clean =
      clean.charAt(0) +
      clean.charAt(0) +
      clean.charAt(1) +
      clean.charAt(1) +
      clean.charAt(2) +
      clean.charAt(2);
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return [255, 255, 255];
  }
  return [
    parseInt(clean.substring(0, 2), 16),
    parseInt(clean.substring(2, 4), 16),
    parseInt(clean.substring(4, 6), 16),
  ];
}

function findParamByNames(
  props: ComponentParamCollection,
  names: string[] | undefined
): ComponentParam | null {
  if (!props || !names || names.length === 0) return null;

  for (var i = 0; i < names.length; i++) {
    var exactName = names[i];
    if (!exactName) continue;
    try {
      var direct = props.getParamForDisplayName(exactName);
      if (direct) return direct;
    } catch (e) {
      // fallback to linear scan
    }
  }

  var numItems = props.numItems || 0;
  for (var j = 0; j < names.length; j++) {
    var targetTrimLower = trimStr(names[j]).toLowerCase();
    if (!targetTrimLower) continue;
    for (var k = 0; k < numItems; k++) {
      var p = props[k];
      if (!p) continue;
      var dn = trimStr(String(p.displayName || "")).toLowerCase();
      if (dn === targetTrimLower) {
        return p;
      }
    }
  }
  return null;
}

function findFallbackTextParam(props: ComponentParamCollection): ComponentParam | null {
  if (!props) return null;
  try {
    var direct = props.getParamForDisplayName("Source Text");
    if (direct) return direct;
  } catch (e) {
    // ignore
  }
  var numItems = props.numItems || 0;
  for (var j = 0; j < numItems; j++) {
    var p2 = props[j];
    if (!p2) continue;
    var dn = String(p2.displayName || "").toLowerCase();
    if (dn.indexOf("text") !== -1 || dn.indexOf("texto") !== -1) {
      return p2;
    }
  }
  return null;
}

function findColorParamByName(
  props: ComponentParamCollection,
  name: string
): ComponentParam | null {
  if (!props || !name) return null;
  try {
    var direct = props.getParamForDisplayName(name);
    if (direct) return direct;
  } catch (e) {
    // ignore
  }
  var targetTrimLower = trimStr(name).toLowerCase();
  var numItems = props.numItems || 0;
  for (var i = 0; i < numItems; i++) {
    var p = props[i];
    if (!p) continue;
    var dn = trimStr(String(p.displayName || "")).toLowerCase();
    if (dn === targetTrimLower) {
      return p;
    }
  }
  return null;
}

function findHighestOccupiedVideoTrack(
  seq: Sequence,
  minSec: number,
  maxSec: number
): number {
  var highest = -1;
  if (!seq.videoTracks) return highest;
  var numTracks = seq.videoTracks.numTracks;
  for (var t = 0; t < numTracks; t++) {
    var track = seq.videoTracks[t];
    if (!track || !track.clips) continue;
    var numClips = track.clips.numItems;
    for (var c = 0; c < numClips; c++) {
      var clip = track.clips[c];
      if (!clip) continue;
      var cStart = timeObjToSeconds(clip.start, 0);
      var cEnd = timeObjToSeconds(clip.end, cStart);
      if (cEnd > minSec + 0.01 && cStart < maxSec - 0.01) {
        highest = t;
        break;
      }
    }
  }
  return highest;
}

function findComponentByMatchOrName(
  item: TrackItem,
  matchName: string,
  displayName: string
): Component | null {
  var comps = item.components;
  if (!comps || !comps.numItems) return null;
  for (var i = 0; i < comps.numItems; i++) {
    var comp = comps[i];
    if (!comp) continue;
    var mName = String((comp as any).matchName || "").replace(/^AE\./, "");
    var dName = comp.displayName ? String(comp.displayName) : "";
    if (mName === matchName || dName === displayName) {
      return comp;
    }
  }
  return null;
}

/** `index` is the control's fixed place in Motion / Opacity: names are translated, order is not. */
function findComponentProp(
  props: ComponentParamCollection,
  displayName: string,
  index: number
): ComponentParam | null {
  if (!props) return null;
  try {
    var direct = props.getParamForDisplayName(displayName);
    if (direct) return direct;
  } catch (e) {
    // ignore
  }
  for (var j = 0; j < props.numItems; j++) {
    var p = props[j];
    if (p && String(p.displayName || "") === displayName) return p;
  }
  return index >= 0 && index < props.numItems ? props[index] : null;
}

/**
 * Premiere shrinks an imported graphic whose frame differs from the sequence's (a 1920 px wide one
 * lands at 56 % on a Reel) by changing the text layer's Scale. Our graphics carry the sequence's
 * own frame, so this is a safety net. Returns null when the layer was untouched; otherwise puts it
 * back to 100 % and returns the factor Motion > Scale still has to make up for (normally 1).
 */
function restoreTextLayerScale(item: TrackItem): number | null {
  var text = findComponentByMatchOrName(item, "ADBE Text", "Text");
  if (!text || !text.properties) return null;
  try {
    var scale = findComponentProp(text.properties, "Scale", -1);
    if (!scale) return null;
    var current = Number(scale.getValue());
    if (!(current > 0) || Math.abs(current - 100) < 0.5) return null;
    scale.setValue(100, false);
    var after = Number(scale.getValue());
    return after > 0 ? 100 / after : 1;
  } catch (e) {
    return null;
  }
}

function addBezierKey(prop: ComponentParam, timeSec: number, val: any) {
  try {
    (prop as any).addKey(timeSec);
    (prop as any).setValueAtKey(timeSec, val, false);
    if (typeof (prop as any).setInterpolationTypeAtKey === "function") {
      // 5 = kfInterpMode_Bezier in Premiere Pro ExtendScript
      (prop as any).setInterpolationTypeAtKey(timeSec, 5, false);
    }
  } catch (e) {
    // fallback if keyframe API rejects interpolation
    try {
      (prop as any).setValueAtKey(timeSec, val, false);
    } catch (e2) {
      // ignore
    }
  }
}

function removePreviousDarijaCapClips(
  seq: Sequence,
  minSec: number,
  maxSec: number
): number {
  var removed = 0;
  if (!seq.videoTracks) return 0;
  var numTracks = seq.videoTracks.numTracks;
  // Never touch V1 (track index 0)
  for (var t = 1; t < numTracks; t++) {
    var track = seq.videoTracks[t];
    if (!track || !track.clips) continue;
    // Iterate backwards when removing TrackItems
    for (var c = track.clips.numItems - 1; c >= 0; c--) {
      var clip = track.clips[c];
      if (!clip) continue;
      var cName = String(clip.name || "");
      if (cName.indexOf("[DC] ") !== 0) continue;
      var cStart = timeObjToSeconds(clip.start, 0);
      var cEnd = timeObjToSeconds(clip.end, cStart);
      if (cEnd > minSec + 0.02 && cStart < maxSec - 0.02) {
        try {
          (clip as any).remove(false, false);
          removed++;
        } catch (remErr) {
          // ignore locked track
        }
      }
    }
  }
  return removed;
}

function updateItemMotionAndAnimation(
  item: TrackItem,
  xPosPercent: number | undefined,
  yPosPercent: number | undefined,
  scalePercent: number | undefined,
  animationId: string | undefined,
  clipDurSec: number,
  isNative: boolean,
  frameSec: number
) {
  var motionComp = findComponentByMatchOrName(item, "ADBE Motion", "Motion");
  var opacityComp = findComponentByMatchOrName(item, "ADBE Opacity", "Opacity");
  if (!motionComp || !motionComp.properties) return;

  var props = motionComp.properties;
  var posProp = findComponentProp(props, "Position", 0);
  var scaleProp = findComponentProp(props, "Scale", 1);
  var opProp =
    opacityComp && opacityComp.properties
      ? findComponentProp(opacityComp.properties, "Opacity", 0)
      : null;

  var targetX = 0.5;
  if (typeof xPosPercent === "number" && !isNaN(xPosPercent)) {
    targetX = Math.max(0.01, Math.min(0.99, xPosPercent / 100));
  } else if (posProp) {
    try {
      var curPos = posProp.getValue();
      if (curPos && typeof curPos[0] === "number" && !isNaN(curPos[0])) {
        targetX = curPos[0];
      }
    } catch (e) {
      targetX = 0.5;
    }
  }

  var targetY = 0.68;
  if (typeof yPosPercent === "number" && !isNaN(yPosPercent)) {
    targetY = Math.max(0.06, Math.min(0.94, yPosPercent / 100));
  } else if (posProp) {
    try {
      var curPosY = posProp.getValue();
      if (curPosY && typeof curPosY[1] === "number" && !isNaN(curPosY[1])) {
        targetY = curPosY[1];
      }
    } catch (e2) {
      targetY = 0.68;
    }
  }

  var targetScale =
    typeof scalePercent === "number" && !isNaN(scalePercent)
      ? Math.max(25, Math.min(220, scalePercent))
      : 90;

  var anim = isNative && animationId ? String(animationId) : "none";
  var keyBaseSec = timeObjToSeconds(item.inPoint, 0);
  var speedRatio = Math.min(1, Math.max(0.35, clipDurSec / 0.28));

  // Set static baselines first
  if (posProp) {
    try {
      posProp.setValue([targetX, targetY], false);
    } catch (pErr) {
      // ignore
    }
  }
  if (scaleProp) {
    try {
      scaleProp.setValue(targetScale, false);
    } catch (sErr) {
      // ignore
    }
  }

  if (anim === "none" || !isNative) {
    return;
  }

  if (anim === "bounce") {
    // One word popping in. Keys sit on whole frames so the peak is really seen, and the first
    // frame is already partly visible: the word shows on the beat, not a frame after it.
    var peakSec = Math.max(1, Math.round((0.08 * speedRatio) / frameSec)) * frameSec;
    var settleSec = peakSec + Math.max(1, Math.round((0.1 * speedRatio) / frameSec)) * frameSec;
    if (scaleProp && typeof (scaleProp as any).setTimeVarying === "function") {
      try {
        (scaleProp as any).setTimeVarying(true);
        addBezierKey(scaleProp, keyBaseSec, targetScale * 0.72);
        addBezierKey(scaleProp, keyBaseSec + peakSec, targetScale * 1.07);
        addBezierKey(scaleProp, keyBaseSec + settleSec, targetScale);
      } catch (bErr) {
        try {
          scaleProp.setValue(targetScale, false);
        } catch (e3) {}
      }
    }
    if (opProp && typeof (opProp as any).setTimeVarying === "function") {
      try {
        (opProp as any).setTimeVarying(true);
        addBezierKey(opProp, keyBaseSec, 40);
        addBezierKey(opProp, keyBaseSec + frameSec, 100);
      } catch (oErr) {}
    }
  } else if (anim === "pop") {
    if (scaleProp && typeof (scaleProp as any).setTimeVarying === "function") {
      try {
        (scaleProp as any).setTimeVarying(true);
        addBezierKey(scaleProp, keyBaseSec, targetScale * 0.84);
        addBezierKey(scaleProp, keyBaseSec + 0.13 * speedRatio, targetScale);
      } catch (popErr) {
        try {
          scaleProp.setValue(targetScale, false);
        } catch (e4) {}
      }
    }
    if (opProp && typeof (opProp as any).setTimeVarying === "function") {
      try {
        (opProp as any).setTimeVarying(true);
        addBezierKey(opProp, keyBaseSec, 0);
        addBezierKey(opProp, keyBaseSec + 0.08 * speedRatio, 100);
      } catch (oErr2) {}
    }
  } else if (anim === "slide_up") {
    if (posProp && typeof (posProp as any).setTimeVarying === "function") {
      try {
        (posProp as any).setTimeVarying(true);
        var startY = Math.min(0.96, targetY + 0.028);
        addBezierKey(posProp, keyBaseSec, [targetX, startY]);
        addBezierKey(posProp, keyBaseSec + 0.18 * speedRatio, [targetX, targetY]);
      } catch (slErr) {
        try {
          posProp.setValue([targetX, targetY], false);
        } catch (e5) {}
      }
    }
    if (opProp && typeof (opProp as any).setTimeVarying === "function") {
      try {
        (opProp as any).setTimeVarying(true);
        addBezierKey(opProp, keyBaseSec, 0);
        addBezierKey(opProp, keyBaseSec + 0.13 * speedRatio, 100);
      } catch (oErr3) {}
    }
  } else if (anim === "fade") {
    if (opProp && typeof (opProp as any).setTimeVarying === "function") {
      try {
        (opProp as any).setTimeVarying(true);
        addBezierKey(opProp, keyBaseSec, 0);
        addBezierKey(opProp, keyBaseSec + 0.16 * speedRatio, 100);
      } catch (fErr) {}
    }
  }
}

export const applyMogrtsToTimeline = (
  planJson: string | MogrtTimelinePlanInput
): ApplyMogrtsResult => {
  var errors: string[] = [];
  if (!app.project || !app.project.activeSequence) {
    return {
      ok: false,
      appliedCount: 0,
      baseTrack: 2,
      heroTrack: 3,
      errors: ["No active sequence open in Premiere Pro."],
      message: "No active sequence open in Premiere Pro.",
    };
  }

  var plan: MogrtTimelinePlanInput;
  try {
    plan =
      typeof planJson === "string"
        ? (JSON.parse(planJson) as MogrtTimelinePlanInput)
        : (planJson as MogrtTimelinePlanInput);
  } catch (parseErr) {
    var pErrMsg = "Invalid MOGRT timeline plan JSON: " + String(parseErr);
    return {
      ok: false,
      appliedCount: 0,
      baseTrack: 2,
      heroTrack: 3,
      errors: [pErrMsg],
      message: pErrMsg,
    };
  }

  var clips = plan && plan.clips ? plan.clips : [];
  if (clips.length === 0) {
    return {
      ok: false,
      appliedCount: 0,
      baseTrack: 2,
      heroTrack: 3,
      errors: ["Timeline plan contains 0 MOGRT clips."],
      message: "Nothing to apply (0 MOGRT clips).",
    };
  }

  var seq = app.project.activeSequence;
  if (plan.sequenceId && String(seq.sequenceID) !== String(plan.sequenceId)) {
    var seqMsg = "Another sequence was opened: captions were left as they are.";
    return {
      ok: false,
      appliedCount: 0,
      baseTrack: 2,
      heroTrack: 3,
      errors: [seqMsg],
      message: seqMsg,
    };
  }
  snapClipsToFrames(seq, clips);
  var frameSec = parseFloat(String((seq as any).timebase)) / TICKS_PER_SECOND;
  if (!(frameSec > 0.004 && frameSec < 0.2)) frameSec = 1 / 30;
  var minSec = clips[0].startSec;
  var maxSec = clips[0].endSec;
  var maxTrackOffset = typeof plan.maxTrackOffset === "number" ? plan.maxTrackOffset : 0;

  for (var i = 0; i < clips.length; i++) {
    if (clips[i].startSec < minSec) minSec = clips[i].startSec;
    if (clips[i].endSec > maxSec) maxSec = clips[i].endSec;
    var off = typeof clips[i].trackOffset === "number" ? Math.max(0, Math.floor(clips[i].trackOffset)) : 0;
    if (off > maxTrackOffset) maxTrackOffset = off;
  }
  if (typeof plan.spanStartSec === "number") minSec = Math.min(minSec, plan.spanStartSec);
  if (typeof plan.spanEndSec === "number") maxSec = Math.max(maxSec, plan.spanEndSec);

  // Safely clear only previous DarijaCap-tagged clips ("[DC] ...") in the target time range on V2+
  var removedCount = 0;
  if (plan.replacePrevious !== false) {
    // Clear the whole transcribed range, so no stale caption survives in a now-silent part of it.
    // Only the range: a Hero that starts early must not take the captions before it away.
    removedCount = removePreviousDarijaCapClips(
      seq,
      typeof plan.rangeStartSec === "number" ? plan.rangeStartSec : minSec,
      typeof plan.rangeEndSec === "number" ? Math.max(maxSec, plan.rangeEndSec) : maxSec
    );
  }

  var baseTrackIdx =
    typeof plan.baseTrackIndex === "number" && plan.baseTrackIndex >= 1
      ? Math.floor(plan.baseTrackIndex)
      : Math.max(1, findHighestOccupiedVideoTrack(seq, minSec, maxSec + IMPORT_TAIL_SEC) + 1);
  var maxNeededTrackIdx = baseTrackIdx + maxTrackOffset;

  // Ensure enough video tracks exist without ever overwriting V1
  var currentTrackCount = seq.videoTracks ? seq.videoTracks.numTracks : 0;
  if (currentTrackCount <= maxNeededTrackIdx) {
    try {
      app.enableQE();
      var qeApp = (typeof qe !== "undefined" ? qe : null) as any;
      if (qeApp && qeApp.project && typeof qeApp.project.getActiveSequence === "function") {
        var qeSeq = qeApp.project.getActiveSequence();
        if (qeSeq && typeof qeSeq.addTracks === "function") {
          // addTracks is undocumented: count what it really added, and ask again while it helps.
          var countBefore = -1;
          while (currentTrackCount <= maxNeededTrackIdx && currentTrackCount > countBefore) {
            countBefore = currentTrackCount;
            qeSeq.addTracks(maxNeededTrackIdx + 1 - currentTrackCount, currentTrackCount, 0);
            currentTrackCount = seq.videoTracks.numTracks;
          }
        }
      }
    } catch (qeErr) {
      errors.push("Could not auto-add extra video tracks via QE: " + String(qeErr));
    }
  }

  var appliedCount = 0;
  var ceilingHitCount = 0;
  var heroTotal = 0;
  var heroColored = 0;
  var heroLocked = 0;
  var baseTotal = 0;
  var baseColored = 0;
  var checkTextScale = true;

  for (var idx = 0; idx < clips.length; idx++) {
    var clip = clips[idx];
    var clipOffset = typeof clip.trackOffset === "number" ? Math.max(0, Math.floor(clip.trackOffset)) : 0;
    var targetTrackIdx = baseTrackIdx + clipOffset;
    var clipIsHero = Boolean(clip.isHero);
    var clipIsNative = Boolean(clip.isNative);

    if (!clip.mogrtPath) {
      errors.push("Skipped clip #" + (idx + 1) + ": missing .mogrt path.");
      continue;
    }

    var startTicksStr = ticksToString(clip.startSec * TICKS_PER_SECOND);

    var item: TrackItem | null = null;
    var importError = "importMGT returned null";
    try {
      item = seq.importMGT(clip.mogrtPath, startTicksStr, targetTrackIdx, 0);
    } catch (impErr) {
      importError = String(impErr);
    }

    if (!item) {
      // Never on another track instead: it would overwrite a word shown at the same time.
      var noTrack = targetTrackIdx >= (seq.videoTracks ? seq.videoTracks.numTracks : 0);
      errors.push(
        noTrack
          ? "Premiere could not add video track V" +
              (targetTrackIdx + 1) +
              ". Add tracks up to V" +
              (maxNeededTrackIdx + 1) +
              " (Sequence > Add Tracks), then apply again."
          : "Skipped clip at " +
              clip.startSec.toFixed(2) +
              "s on V" +
              (targetTrackIdx + 1) +
              ": " +
              importError +
              " (" +
              clip.mogrtPath +
              ")."
      );
      continue;
    }

    // Tag timeline clip name with "[DC] " so future re-generate cleanly replaces only DarijaCap clips
    try {
      var shortPreview = String(clip.text || "").replace(/\s+/g, " ").slice(0, 28);
      item.name = "[DC] " + (shortPreview || "Caption");
    } catch (nameErr) {
      // ignore
    }

    // Duration & right-edge extendability:
    // - For AE MOGRTs: keep item.inPoint at 0, trim shorter via outPoint + end while keeping full right handle.
    // - For Native Premiere Graphics: preserve natural synthetic media inPoint (e.g. 0s or 3600s), set outPoint = inPoint + dur, and allow extending BOTH shorter AND longer!
    try {
      var curInSec = timeObjToSeconds(item.inPoint, 0);
      if (!clipIsNative && curInSec > 0.0005 && curInSec < 100) {
        var zeroInTime = new Time();
        zeroInTime.ticks = "0";
        item.inPoint = zeroInTime;
        curInSec = 0;
      }

      var nativeStart =
        item.start && typeof item.start.seconds === "number" && !isNaN(item.start.seconds)
          ? item.start.seconds
          : clip.startSec;
      var nativeEnd =
        item.end && typeof item.end.seconds === "number" && !isNaN(item.end.seconds)
          ? item.end.seconds
          : timeObjToSeconds(item.end, clip.endSec);

      var desiredDurSec = Math.max(0.08, clip.endSec - nativeStart);
      if (clipIsNative || clip.endSec < nativeEnd - 0.002) {
        var outTime = new Time();
        outTime.ticks = ticksToString((curInSec + desiredDurSec) * TICKS_PER_SECOND);
        try {
          item.outPoint = outTime;
        } catch (outErr) {
          // fallback to item.end below
        }
        var endTime = new Time();
        endTime.ticks = ticksToString(clip.endSec * TICKS_PER_SECOND);
        item.end = endTime;
      } else {
        ceilingHitCount++;
      }
    } catch (endErr) {
      errors.push("Failed setting duration on clip #" + (idx + 1) + ": " + String(endErr));
    }

    if (clipIsHero) {
      heroTotal++;
    } else {
      baseTotal++;
    }

    // For Native Premiere Graphics: exact clip.text, Fill, Stroke, Shadow, Font & RTL are already baked directly into project.prgraphic!
    // Only invoke getMGTComponent() for After Effects .mogrt clips (DynamicLink-safe: no probing, no mid-loop UI redraws).
    var clipColorUpdated = false;
    if (clipIsNative) {
      clipColorUpdated = true;
    } else {
      try {
        var mgt = item.getMGTComponent();
        if (mgt && mgt.properties) {
          var props = mgt.properties;

          // 1) Color controls strictly matched by clip.colorPropNames (empty => skip completely)
          if (clip.colorPropNames && clip.colorPropNames.length > 0) {
            for (var cIdx = 0; cIdx < clip.colorPropNames.length; cIdx++) {
              var colorParam = findColorParamByName(props, clip.colorPropNames[cIdx]);
              if (!colorParam) continue;
              var hex =
                cIdx === 0
                  ? clip.colorHex1 || "#FFFFFF"
                  : clip.colorHex2 || clip.colorHex1 || "#FFFFFF";
              var rgb = parseHexToRgb255(hex);
              try {
                if (typeof colorParam.setColorValue === "function") {
                  var okColor = colorParam.setColorValue(
                    255,
                    rgb[0],
                    rgb[1],
                    rgb[2],
                    false
                  );
                  if (okColor !== false) {
                    clipColorUpdated = true;
                  }
                }
              } catch (colErr) {
                // ignore locked or invalid color control
              }
            }
          }

          // 2) Text control strictly matched by clip.textPropNames (+ schema-safe Font update if enabled)
          var textParam =
            findParamByNames(props, clip.textPropNames) ||
            findFallbackTextParam(props);
          if (textParam) {
            var curVal = textParam.getValue();
            var textForAe = String(clip.text || "").replace(/\r?\n/g, "\r");
            if (typeof curVal === "string" && curVal.indexOf("textEditValue") !== -1) {
              try {
                var parsedText = JSON.parse(curVal) as any;
                parsedText.textEditValue = textForAe;

                if (
                  isArray(parsedText.fontTextRunLength) &&
                  parsedText.fontTextRunLength.length === 1
                ) {
                  parsedText.fontTextRunLength = [textForAe.length];
                }

                if (
                  clip.fontPostScriptName &&
                  typeof clip.fontPostScriptName === "string" &&
                  /^[!-~]+$/.test(clip.fontPostScriptName) &&
                  clip.fontEditEnabled === true &&
                  parsedText.capPropFontEdit !== false
                ) {
                  if (isArray(parsedText.fontEditValue)) {
                    if (parsedText.fontEditValue.length === 0) {
                      parsedText.fontEditValue = [clip.fontPostScriptName];
                    } else {
                      for (var fe = 0; fe < parsedText.fontEditValue.length; fe++) {
                        parsedText.fontEditValue[fe] = clip.fontPostScriptName;
                      }
                    }
                  } else if (typeof parsedText.fontEditValue === "string") {
                    parsedText.fontEditValue = clip.fontPostScriptName;
                  } else if (
                    parsedText.fonteditinfo &&
                    typeof parsedText.fonteditinfo.fontEditValue === "string"
                  ) {
                    parsedText.fonteditinfo.fontEditValue = clip.fontPostScriptName;
                  }

                  if (
                    isArray(parsedText.fontTextRunAllFontName) &&
                    parsedText.fontTextRunAllFontName.length > 0
                  ) {
                    for (
                      var fi = 0;
                      fi < parsedText.fontTextRunAllFontName.length;
                      fi++
                    ) {
                      parsedText.fontTextRunAllFontName[fi] = clip.fontPostScriptName;
                    }
                  }
                }

                textParam.setValue(JSON.stringify(parsedText), false);
              } catch (jsonErr) {
                textParam.setValue(clip.text, false);
              }
            } else {
              textParam.setValue(clip.text, false);
            }
          } else {
            errors.push("Text property not found on MOGRT (" + clip.mogrtPath + ").");
          }
        }
      } catch (mgtErr) {
        errors.push("MGT property update error on clip #" + (idx + 1) + ": " + String(mgtErr));
      }
    }

    if (clipIsHero) {
      if (clipColorUpdated) heroColored++;
      else heroLocked++;
    } else if (clipColorUpdated) {
      baseColored++;
    }

    // Update Motion -> Position (X, Y), Scale, and apply GPU-native entrance keyframes
    try {
      var clipDurSec = Math.max(0.08, clip.endSec - clip.startSec);
      var scaleFix = 1;
      if (clipIsNative && checkTextScale) {
        var restored = restoreTextLayerScale(item);
        // Every graphic of a plan has the same frame: if one is untouched, they all are.
        if (restored === null) checkTextScale = false;
        else scaleFix = restored;
      }
      updateItemMotionAndAnimation(
        item,
        clip.xPosPercent,
        clip.yPosPercent,
        (typeof clip.scalePercent === "number" ? clip.scalePercent : 90) * scaleFix,
        clip.animationId,
        clipDurSec,
        clipIsNative,
        frameSec
      );
    } catch (posErr) {
      errors.push("Motion/animation update failed on clip #" + (idx + 1) + ": " + String(posErr));
    }

    appliedCount++;
  }

  var colorDebug =
    "Base colored: " +
    baseColored +
    "/" +
    baseTotal +
    (heroTotal > 0
      ? " · Hero colored: " +
        heroColored +
        "/" +
        heroTotal +
        (heroLocked > 0 ? " (" + heroLocked + " color-locked in AE)" : "")
      : "");

  var baseTrackNum = baseTrackIdx + 1;
  var topTrackNum = baseTrackIdx + maxTrackOffset + 1;
  var trackText =
    topTrackNum > baseTrackNum
      ? "V" + baseTrackNum + "–V" + topTrackNum
      : "V" + baseTrackNum;
  var message =
    appliedCount > 0
      ? "Placed " +
        appliedCount +
        " captions on " +
        trackText +
        (removedCount > 0 ? " (replaced " + removedCount + " previous)" : "") +
        (ceilingHitCount > 0
          ? " · " + ceilingHitCount + " hit AE ceiling"
          : "")
      : "Failed to apply captions (" + (errors[0] || "unknown error") + ")";

  return {
    ok: appliedCount > 0,
    appliedCount: appliedCount,
    removedCount: removedCount,
    baseTrack: baseTrackNum,
    heroTrack: topTrackNum,
    ceilingHitCount: ceilingHitCount,
    colorDebug: colorDebug,
    errors: errors,
    message: message,
  };
};
