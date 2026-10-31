import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitForMediaQuiescence } from './processes.mjs';

test('download release waits for a departing media helper', async () => {
  const snapshots = [[{ name: 'ffmpeg-x86_64-pc-windows-msvc.exe', pid: 42 }], []];
  let waits = 0;
  const result = await waitForMediaQuiescence(
    1000,
    async () => snapshots.shift(),
    async () => { waits += 1; },
  );
  assert.equal(waits, 1);
  assert.equal(result.competing_processes, 0);
});

test('download release rejects a model process and a media timeout', async () => {
  await assert.rejects(
    waitForMediaQuiescence(1000, async () => [{ name: 'llama-server.exe', pid: 99 }]),
    /Competing component processes: llama-server.exe:99/,
  );
  await assert.rejects(
    waitForMediaQuiescence(0, async () => [{ name: 'ffmpeg.exe', pid: 42 }]),
    /Media process did not exit/,
  );
});
