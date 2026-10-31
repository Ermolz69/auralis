import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitForComponentQuiescence } from './processes.mjs';

test('download release waits for all departing component processes', async () => {
  const snapshots = [
    [{ name: 'ffmpeg-x86_64-pc-windows-msvc.exe', pid: 42 }],
    [{ name: 'python.exe', pid: 43 }],
    [],
  ];
  let waits = 0;
  const result = await waitForComponentQuiescence(
    1000,
    async () => snapshots.shift(),
    async () => { waits += 1; },
    0,
  );
  assert.equal(waits, 2);
  assert.equal(result.competing_processes, 0);
});

test('quiescence restarts its idle window when a late media process appears', async () => {
  const snapshots = [
    [],
    [],
    [{ name: 'ffmpeg-x86_64-pc-windows-msvc.exe', pid: 42 }],
    [],
    [],
    [],
  ];
  let ticks = 0;
  const result = await waitForComponentQuiescence(
    10000,
    async () => snapshots.shift(),
    async () => { ticks += 1; },
    2000,
    () => ticks * 1000,
  );
  assert.equal(ticks, 5);
  assert.equal(result.competing_processes, 0);
});

test('download release times out while any model or media process persists', async () => {
  await assert.rejects(
    waitForComponentQuiescence(0, async () => [{ name: 'llama-server.exe', pid: 99 }]),
    /Component process did not exit.*llama-server.exe:99/,
  );
  await assert.rejects(
    waitForComponentQuiescence(0, async () => [{ name: 'ffmpeg.exe', pid: 42 }]),
    /Component process did not exit.*ffmpeg.exe:42/,
  );
});
