import test from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { inspectChineseCase } from './chinese-preflight.mjs';
import { inferenceDraft } from './spec-defaults.mjs';

test('draft full-source case reports missing inputs without consuming its identity', async (t) => {
  const temporary = await fsp.realpath(os.tmpdir());
  const base = await fsp.mkdtemp(path.join(temporary, 'auralis-chinese-preflight-'));
  t.after(() => fsp.rm(base, { recursive: true, force: true }));
  const cache = path.join(base, '.cache/ui-e2e');
  const seedDirectory = path.join(cache, 'seeds/invalid-venv');
  await fsp.mkdir(seedDirectory, { recursive: true });
  const runtime = JSON.stringify({
    python_executable: path.join(seedDirectory, 'tts/runtime/base/python.exe'),
    package_root: path.join(seedDirectory, 'tts/packages/installed'),
  });
  await fsp.writeFile(path.join(seedDirectory, 'tts-runtime.json'), runtime);
  const spec = {
    ...inferenceDraft('full-source'),
    version: 1,
    case_id: 'chinese-test-v1',
    candidate_sha256: 'a'.repeat(64),
    source_url: 'https://www.youtube.com/watch?v=HRaa8kb1EhE',
    source_subtitle_sha256: '868dc24073183cfd9e5f41ded3eb0cca34b6faad53e008a8b50ddb6f79c49735',
    track: { language: 'zh', format: 'srt', automatic: false },
    max_attempts: 1,
    runtime_seed: {
      directory: path.relative(base, seedDirectory),
      files: [
        {
          path: 'tts-runtime.json',
          size_bytes: Buffer.byteLength(runtime),
          sha256: crypto.createHash('sha256').update(runtime).digest('hex'),
        },
      ],
    },
    engines: ['voxcpm2', 'espeech'].map((engine_id) => ({
      engine_id,
      profile_id: 'profile',
      voice_id: 'voice',
      reference_id: 'reference',
    })),
  };
  const report = await inspectChineseCase(spec, {
    root: base,
    storage: cache,
    candidateIdentity: async () => {
      throw new Error('candidate absent');
    },
    requireQuiescent: async () => ({ competing_processes: 0 }),
    statfs: async () => ({ bavail: 1, bsize: 4096 }),
  });
  assert.equal(report.status, 'blocked');
  assert.equal(report.checks.find((item) => item.id === 'chinese-source').status, 'passed');
  assert.equal(report.checks.find((item) => item.id === 'inference-policy').status, 'blocked');
  assert.equal(report.checks.find((item) => item.id === 'full-case-freeze').status, 'blocked');
  assert.deepEqual(report.checks.find((item) => item.id === 'disk-reserve').detail, {
    available_bytes: 4096,
    required_bytes: 64 * 1024 ** 3,
  });
  assert.equal(report.checks.find((item) => item.id === 'candidate').detail, 'candidate absent');
  assert.match(
    report.checks.find((item) => item.id === 'runtime-seed').detail,
    /Runtime seed must use its portable venv interpreter/,
  );
  assert.equal(report.checks.find((item) => item.id === 'case-identity').status, 'passed');
  await assert.rejects(fsp.access(path.join(cache, 'cases', 'chinese-test-v1.json')));
});
