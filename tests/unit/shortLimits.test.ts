import { describe, expect, it } from 'vitest';
import ffmpeg from 'fluent-ffmpeg';
import {
  PRO_SHORT_MAX_SECONDS,
  SHORT_MAX_SECONDS,
  shortMaxSeconds,
  shortTrimOptions,
  taskTrimSeconds,
} from '../../src/common/shortLimits.js';

describe('Short length limits', () => {
  it('are 2 minutes, and 3 minutes for 3Speak Pro', () => {
    expect(SHORT_MAX_SECONDS).toBe(120);
    expect(PRO_SHORT_MAX_SECONDS).toBe(180);
  });
});

describe('shortMaxSeconds', () => {
  it('gives a Pro Short 180 seconds', () => {
    expect(shortMaxSeconds({ short: true, premium: true })).toBe(180);
  });

  it('gives a free Short 120 seconds', () => {
    expect(shortMaxSeconds({ short: true, premium: false })).toBe(120);
  });

  it('does not limit a Pro video that is not a Short', () => {
    expect(shortMaxSeconds({ short: false, premium: true })).toBeNull();
  });

  it('does not limit a free video that is not a Short', () => {
    expect(shortMaxSeconds({ short: false, premium: false })).toBeNull();
    expect(shortMaxSeconds({})).toBeNull();
  });

  it('treats a missing premium flag as not Pro', () => {
    expect(shortMaxSeconds({ short: true })).toBe(120);
  });

  it("treats premium: 'true' (a string) as not Pro", () => {
    // Bad input from an API caller must never unlock the longer limit.
    expect(shortMaxSeconds({ short: true, premium: 'true' as unknown as boolean })).toBe(120);
    expect(shortMaxSeconds({ short: true, premium: 1 as unknown as boolean })).toBe(120);
  });

  it("does not treat short: 'true' (a string) as a Short", () => {
    expect(shortMaxSeconds({ short: 'true' as unknown as boolean, premium: true })).toBeNull();
  });
});

describe('shortTrimOptions', () => {
  it('builds -t for a Pro Short', () => {
    expect(shortTrimOptions(180)).toEqual(['-t', '180']);
  });

  it('builds -t for a free Short', () => {
    expect(shortTrimOptions(120)).toEqual(['-t', '120']);
  });

  it('adds nothing for a full-length video', () => {
    expect(shortTrimOptions(null)).toEqual([]);
    expect(shortTrimOptions(undefined)).toEqual([]);
  });

  it('adds nothing for a value that is not a usable length', () => {
    expect(shortTrimOptions(0)).toEqual([]);
    expect(shortTrimOptions(-5)).toEqual([]);
    expect(shortTrimOptions(Number.NaN)).toEqual([]);
    expect(shortTrimOptions(Number.POSITIVE_INFINITY)).toEqual([]);
  });

  it.each([
    ['Pro Short', { short: true, premium: true }, '180'],
    ['free Short', { short: true, premium: false }, '120'],
  ])('ends up in the FFmpeg command line for a %s', (_label, job, seconds) => {
    // Same calls the passthrough path and the worker make, so this checks that
    // fluent-ffmpeg passes the array through as two separate arguments.
    const command = ffmpeg('source.mp4')
      .outputOptions(shortTrimOptions(shortMaxSeconds(job)))
      .format('hls')
      .output('index.m3u8');
    const args: string[] = (command as unknown as { _getArguments(): string[] })._getArguments();
    const at = args.indexOf('-t');
    expect(at).toBeGreaterThan(-1);
    expect(args[at + 1]).toBe(seconds);
    expect(args.filter((a) => a === '-t')).toHaveLength(1);
  });

  it('leaves -t out of the FFmpeg command line for a Pro video that is not a Short', () => {
    const job = { short: false, premium: true };
    const trim = shortTrimOptions(shortMaxSeconds(job));
    let command = ffmpeg('source.mp4');
    if (trim.length > 0) command = command.outputOptions(trim);
    const args: string[] = (command.format('hls').output('index.m3u8') as unknown as { _getArguments(): string[] })._getArguments();
    expect(args).not.toContain('-t');
  });
});

describe('taskTrimSeconds (worker thread)', () => {
  it('uses the length the main thread sent', () => {
    expect(taskTrimSeconds({ isShortVideo: true, shortMaxSeconds: 180 })).toBe(180);
    expect(taskTrimSeconds({ isShortVideo: true, shortMaxSeconds: 120 })).toBe(120);
  });

  it('falls back to 120 for a Short from older main-thread code', () => {
    expect(taskTrimSeconds({ isShortVideo: true })).toBe(120);
  });

  it('falls back to 120 when the length is not a usable number', () => {
    expect(taskTrimSeconds({ isShortVideo: true, shortMaxSeconds: 0 })).toBe(120);
    expect(taskTrimSeconds({ isShortVideo: true, shortMaxSeconds: Number.NaN })).toBe(120);
  });

  it('does not trim a video that is not a Short', () => {
    expect(taskTrimSeconds({ isShortVideo: false })).toBeNull();
    expect(taskTrimSeconds({})).toBeNull();
  });
});
