import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/Logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

const { VideoProcessor } = await import('../../src/services/VideoProcessor.js');

// Every H.264 level_idc that exists (Annex A). Anything else in the SPS makes
// Chrome's hardware decoder refuse the stream (MEDIA_ERR_DECODE).
const VALID_LEVEL_IDC = new Set([9, 10, 11, 12, 13, 20, 21, 22, 30, 31, 32, 40, 41, 42, 50, 51, 52, 60, 61, 62]);

function processor(): any {
  // Skip the constructor: it starts a worker pool and needs a built dist/.
  return Object.create(VideoProcessor.prototype);
}

// h264_vaapi only knows the names '1', '1.1', ..., '4', '4.1', ...; any other
// string is read as a plain number. h264_qsv has no names at all. A '-level'
// value must therefore already be the level_idc number for every encoder.
function levelIdcAsHardwareEncodersReadIt(value: string): number {
  return Math.round(Number(value));
}

describe('H.264 levels handed to FFmpeg', () => {
  it.each(['1080p', '720p', '480p'])('%s uses a level_idc number every encoder reads the same way', (name) => {
    const { level } = processor().getProfileSettings(name);
    expect(level).toMatch(/^\d+$/);
    expect(VALID_LEVEL_IDC.has(levelIdcAsHardwareEncodersReadIt(level))).toBe(true);
  });

  it('keeps the intended levels (4.1 / 4.0 / 3.1)', () => {
    const vp = processor();
    expect(vp.getProfileSettings('1080p').level).toBe('41');
    expect(vp.getProfileSettings('720p').level).toBe('40');
    expect(vp.getProfileSettings('480p').level).toBe('31');
  });

  it('forces a valid level when an HEVC source is transcoded', () => {
    const strategy = processor().determineEncodingStrategy({
      container: 'mp4', videoCodec: 'hevc', audioCodec: 'aac', pixelFormat: 'yuv420p', bitDepth: 8,
      hdrMetadata: false, rotationDegrees: 0, resolution: { width: 1280, height: 720 }, framerate: 30,
      duration: 10, videoStreamCount: 1, audioStreamCount: 1, extraStreams: [], issues: [],
    });
    const opts: string[] = strategy.extraOptions;
    const i = opts.indexOf('-level');
    expect(i).toBeGreaterThan(-1);
    const level = opts[i + 1] ?? '';
    expect(level).toMatch(/^\d+$/);
    expect(VALID_LEVEL_IDC.has(levelIdcAsHardwareEncodersReadIt(level))).toBe(true);
  });
});
