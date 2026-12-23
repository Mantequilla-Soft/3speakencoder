import { tmpdir } from 'os';
import { join } from 'path';
import ffmpeg from 'fluent-ffmpeg';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/Logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}));

// The worker talks to the main thread through parentPort. This stand-in lets
// the test hand it a task without starting a thread.
const port = vi.hoisted(() => ({
  onMessage: undefined as ((msg: unknown) => Promise<void>) | undefined,
}));
vi.mock('worker_threads', () => ({
  parentPort: {
    on: (_event: string, listener: (msg: unknown) => Promise<void>) => { port.onMessage = listener; },
    postMessage: vi.fn(),
  },
}));

await import('../../src/workers/VideoEncodingWorker.js');
const { HardwareDetector } = await import('../../src/services/HardwareDetector.js');

// No FFmpeg and no GPU: run() is replaced, so the tests check the command line only.
let args: string[];

beforeEach(() => {
  args = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(ffmpeg.prototype as any, 'run').mockImplementation(function (this: any) {
    args = this._getArguments();
    this.emit('error', new Error('not started: unit test'));
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function encode(fields: Record<string, unknown>): Promise<void> {
  await port.onMessage!({
    taskId: 'test-480p',
    sourceFile: 'source.mp4',
    profile: { name: '480p', height: 480 },
    profileDir: 'out',
    outputPath: join('out', 'index.m3u8'),
    codec: { name: 'h264_nvenc', type: 'hardware' },
    timeoutMs: 1000,
    profileSettings: {
      profile: 'main', level: '3.1', bitrate: '1400k', maxrate: '1498k', bufsize: '2100k', audioBitrate: '96k',
    },
    silenceFile: 'silence.aac',
    ...fields,
  });
}

const filters = () => args[args.indexOf('-vf') + 1];
const UPLOAD = "format=nv12,hwupload_cuda,scale_cuda=w='ceil(oh*dar/2)*2':h=480";

// With CUDA decoding (-hwaccel) FFmpeg can't auto-rotate the frames, and phone
// videos come out sideways. So frames are decoded in software, then uploaded.
describe('NVENC encode command', () => {
  it.each([true, false])('decodes in software and uploads the frames (hasAudio: %s)', async (hasAudio) => {
    await encode({ hasAudio });
    expect(args).toContain('h264_nvenc');
    expect(args).not.toContain('-hwaccel');
    expect(filters()).toBe(UPLOAD);
  });

  it('runs the software rotate filter before the upload', async () => {
    await encode({ hasAudio: true, strategy: { inputOptions: [], videoFilters: ['transpose=1'] } });
    expect(args).not.toContain('-hwaccel');
    expect(filters()).toBe(`transpose=1,${UPLOAD}`);
  });
});

describe('NVENC startup test', () => {
  it('uses the same pipeline, with a frame that is large enough for NVENC', async () => {
    const detector: any = new HardwareDetector(tmpdir());
    await detector.testCodec('h264_nvenc');
    expect(args).toContain('color=c=black:s=256x256:r=1:d=1');
    expect(args).not.toContain('-hwaccel');
    expect(filters()).toBe('format=nv12,hwupload_cuda,scale_cuda=-2:256');
  });
});
