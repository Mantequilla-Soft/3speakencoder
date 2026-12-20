import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

vi.mock('../../src/services/Logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

const { VideoProcessor } = await import('../../src/services/VideoProcessor.js');
const { taskTrimSeconds } = await import('../../src/common/shortLimits.js');

// processVideo() with download, probe, FFmpeg and IPFS replaced by stubs, so
// the test sees exactly which trim length reaches the encode step.
let tempDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'short-limits-'));
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

function fakeOutput(profile: string) {
  return { profile, path: `${profile}/index.m3u8`, size: 0, duration: 0, segments: [], playlist: `${profile}/index.m3u8` };
}

function makeProcessor(opts: { passthrough: boolean }) {
  // Skip the constructor: it starts a worker pool and needs a built dist/.
  const vp: any = Object.create(VideoProcessor.prototype);
  vp.config = {};
  vp.tempDir = tempDir;
  vp.ipfsService = { uploadDirectory: vi.fn(async () => 'bafytestcid') };
  vp.downloadVideo = vi.fn(async (_uri: string, out: string) => { await writeFile(out, ''); });
  vp.probeInputFile = vi.fn(async () => ({
    resolution: { width: 1080, height: 1920 },
    rotationDegrees: 0,
    issues: [],
  }));
  vp.determineEncodingStrategy = vi.fn(() => ({
    inputOptions: [], mapOptions: [], videoFilters: [], extraOptions: [],
    codecPriority: opts.passthrough ? ['copy'] : ['libx264'],
    reason: 'test', hasAudio: true,
  }));
  vp.encodeProfile = vi.fn(async (_src: string, profile: { name: string }) => fakeOutput(profile.name));
  vp.createPassthroughHLS = vi.fn(async () => fakeOutput('480p'));
  vp.createMasterPlaylist = vi.fn(async () => {});
  return vp;
}

function job(fields: Record<string, unknown>): any {
  return {
    id: `job-${Math.random().toString(36).slice(2)}`,
    status: 'queued',
    created_at: new Date().toISOString(),
    input: { uri: 'ipfs://bafysource', size: 0 },
    metadata: { video_owner: 'badadib', video_permlink: 'test' },
    storageMetadata: { app: 'test', key: 'badadib/test', type: 'direct' },
    profiles: [],
    output: [],
    ...fields,
  };
}

// encodeProfile(sourceFile, profile, workDir, progressCallback, strategy, shortMaxSeconds, keyInfoPath)
const ENCODE_TRIM_ARG = 5;
// createPassthroughHLS(sourceFile, outputsDir, progressCallback, shortMaxSeconds, hasAudio, keyInfoPath, probe)
const PASSTHROUGH_TRIM_ARG = 3;

describe('VideoProcessor.processVideo: Short trim length (transcode path)', () => {
  it('trims a Pro Short to 180 seconds, 480p only', async () => {
    const vp = makeProcessor({ passthrough: false });
    await vp.processVideo(job({ short: true, premium: true }));
    expect(vp.encodeProfile).toHaveBeenCalledTimes(1);
    expect(vp.encodeProfile.mock.calls[0][1].name).toBe('480p');
    expect(vp.encodeProfile.mock.calls[0][ENCODE_TRIM_ARG]).toBe(180);
  });

  it('trims a free Short to 120 seconds, 480p only', async () => {
    const vp = makeProcessor({ passthrough: false });
    await vp.processVideo(job({ short: true, premium: false }));
    expect(vp.encodeProfile).toHaveBeenCalledTimes(1);
    expect(vp.encodeProfile.mock.calls[0][1].name).toBe('480p');
    expect(vp.encodeProfile.mock.calls[0][ENCODE_TRIM_ARG]).toBe(120);
  });

  it.each([
    ['missing', undefined],
    ["the string 'true'", 'true'],
  ])('trims a Short with premium %s to 120 seconds', async (_label, premium) => {
    const vp = makeProcessor({ passthrough: false });
    await vp.processVideo(job({ short: true, ...(premium !== undefined ? { premium } : {}) }));
    expect(vp.encodeProfile.mock.calls[0][ENCODE_TRIM_ARG]).toBe(120);
  });

  it('does not trim a Pro video that is not a Short, and keeps all qualities', async () => {
    const vp = makeProcessor({ passthrough: false });
    await vp.processVideo(job({ short: false, premium: true }));
    const profiles = vp.encodeProfile.mock.calls.map((c: any[]) => c[1].name);
    expect(profiles).toEqual(['1080p', '720p', '480p']);
    for (const call of vp.encodeProfile.mock.calls) {
      expect(call[ENCODE_TRIM_ARG]).toBeNull();
    }
  });
});

describe('VideoProcessor.processVideo: Short trim length (passthrough path)', () => {
  it('trims a Pro Short to 180 seconds', async () => {
    const vp = makeProcessor({ passthrough: true });
    await vp.processVideo(job({ short: true, premium: true }));
    expect(vp.encodeProfile).not.toHaveBeenCalled();
    expect(vp.createPassthroughHLS.mock.calls[0][PASSTHROUGH_TRIM_ARG]).toBe(180);
  });

  it('trims a free Short to 120 seconds', async () => {
    const vp = makeProcessor({ passthrough: true });
    await vp.processVideo(job({ short: true, premium: false }));
    expect(vp.createPassthroughHLS.mock.calls[0][PASSTHROUGH_TRIM_ARG]).toBe(120);
  });

  it('does not trim a Pro video that is not a Short', async () => {
    const vp = makeProcessor({ passthrough: true });
    await vp.processVideo(job({ short: false, premium: true }));
    expect(vp.createPassthroughHLS.mock.calls[0][PASSTHROUGH_TRIM_ARG]).toBeNull();
  });
});

describe('VideoProcessor.attemptEncode: task handed to the worker thread', () => {
  function processorWithFakePool() {
    const vp: any = Object.create(VideoProcessor.prototype);
    const submitted: any[] = [];
    vp.workerManager = {
      on: vi.fn(),
      off: vi.fn(),
      submitTask: vi.fn(async (task: any) => { submitted.push(task); return fakeOutput('480p'); }),
    };
    return { vp, submitted };
  }

  const encode = (vp: any, shortMaxSeconds: number | null) => vp.attemptEncode(
    'source.mp4', { name: '480p', height: 480 }, tempDir, join(tempDir, 'index.m3u8'),
    { name: 'libx264', type: 'software' }, 1000, undefined, null, 6, shortMaxSeconds, undefined,
  );

  it('carries 180 seconds for a Pro Short, and the worker trims to it', async () => {
    const { vp, submitted } = processorWithFakePool();
    await encode(vp, 180);
    expect(submitted[0]).toMatchObject({ isShortVideo: true, shortMaxSeconds: 180 });
    expect(taskTrimSeconds(submitted[0])).toBe(180);
  });

  it('carries 120 seconds for a free Short', async () => {
    const { vp, submitted } = processorWithFakePool();
    await encode(vp, 120);
    expect(submitted[0]).toMatchObject({ isShortVideo: true, shortMaxSeconds: 120 });
    expect(taskTrimSeconds(submitted[0])).toBe(120);
  });

  it('carries no trim for a full-length video', async () => {
    const { vp, submitted } = processorWithFakePool();
    await encode(vp, null);
    expect(submitted[0].isShortVideo).toBe(false);
    expect(submitted[0]).not.toHaveProperty('shortMaxSeconds');
    expect(taskTrimSeconds(submitted[0])).toBeNull();
  });
});
