/**
 * 📱 How long a Short may run.
 *
 * A Short is encoded at 480p only and trimmed to its first N seconds. Shorts
 * from 3Speak Pro creators may run 3 minutes, everyone else's 2 minutes. This
 * file is the one place that decides it: the main thread (VideoProcessor) and
 * the encoding worker thread both read it, so it must not import the logger,
 * the config or anything else with side effects.
 *
 * Pro comes from the job's `premium` flag, which the embed gateway sets from
 * the owner's account. Only a real boolean `true` counts: a missing flag or
 * the string 'true' is not Pro.
 */

/** Longest Short for everyone, in seconds. */
export const SHORT_MAX_SECONDS = 120;

/** Longest Short for a 3Speak Pro creator (job.premium === true), in seconds. */
export const PRO_SHORT_MAX_SECONDS = 180;

export interface ShortLengthFlags {
  short?: boolean | undefined;
  premium?: boolean | undefined;
}

/**
 * The longest this job's video may run, in seconds: 180 for a 3Speak Pro
 * Short, 120 for any other Short. Returns null when the job is not a Short,
 * which means the video keeps its full length.
 */
export function shortMaxSeconds(job: ShortLengthFlags): number | null {
  if (job.short !== true) return null;
  return job.premium === true ? PRO_SHORT_MAX_SECONDS : SHORT_MAX_SECONDS;
}

/**
 * FFmpeg output options that trim a video to `maxSeconds`. Empty when there
 * is no limit (not a Short) or the value is not a usable number of seconds.
 */
export function shortTrimOptions(maxSeconds: number | null | undefined): string[] {
  if (typeof maxSeconds !== 'number' || !Number.isFinite(maxSeconds) || maxSeconds <= 0) return [];
  return ['-t', String(maxSeconds)];
}

/**
 * Trim length for a task handed to the encoding worker thread. A task from an
 * older main thread (for example during a self-update) only carries
 * `isShortVideo`, so a Short without a usable length keeps the standard limit.
 */
export function taskTrimSeconds(task: { isShortVideo?: boolean | undefined; shortMaxSeconds?: number | undefined }): number | null {
  const { shortMaxSeconds: seconds } = task;
  if (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0) return seconds;
  return task.isShortVideo === true ? SHORT_MAX_SECONDS : null;
}

/** FFmpeg timemark ("HH:MM:SS.xx") in seconds, or null when it cannot be read. */
export function timemarkToSeconds(timemark: string | undefined): number | null {
  const match = /^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/.exec(timemark ?? '');
  if (!match) return null;
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

/**
 * Encode progress for a video that is being trimmed. fluent-ffmpeg measures
 * progress against the whole source, so a Short cut from a longer video stops
 * at for example 60% and then jumps to 100%. With a trim, progress is also
 * measured against the trim length and the larger of the two wins: the trim is
 * the real end when the source is longer, the source end when it is shorter.
 */
export function trimmedProgressPercent(
  percent: number | undefined,
  timemark: string | undefined,
  trimSeconds: number | null
): number | undefined {
  if (trimSeconds === null || !(trimSeconds > 0)) return percent;
  const elapsed = timemarkToSeconds(timemark);
  if (elapsed === null) return percent;
  return Math.min(100, Math.max(percent ?? 0, (elapsed / trimSeconds) * 100));
}
