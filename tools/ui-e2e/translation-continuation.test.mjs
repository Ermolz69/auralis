import assert from 'node:assert/strict';
import test from 'node:test';
import { continueTranslation } from './translation-continuation.mjs';

test('one failed attempt waits for process release before resuming once', async () => {
  const order = [];
  const result = await continueTranslation(
    { phase: 'failed', status: 'Ошибка: 301/501' },
    2,
    async () => order.push('released'),
    async () => {
      order.push('resumed');
      return { phase: 'ready', status: 'Переведён: 501/501' };
    },
  );
  assert.deepEqual(order, ['released', 'resumed']);
  assert.deepEqual(result, {
    phase: 'ready',
    status: 'Переведён: 501/501',
    attempts: 2,
    failures: ['Ошибка: 301/501'],
  });
});

test('the frozen attempt limit prevents another model start', async () => {
  let starts = 0;
  await assert.rejects(
    continueTranslation(
      { phase: 'failed', status: 'Ошибка: 301/501' },
      1,
      async () => {},
      async () => starts++,
    ),
    /after 1 attempt/,
  );
  assert.equal(starts, 0);
});

test('a second failure stops without a third model start', async () => {
  let starts = 0;
  await assert.rejects(
    continueTranslation(
      { phase: 'failed', status: 'Ошибка: 301/501' },
      2,
      async () => {},
      async () => {
        starts++;
        return { phase: 'failed', status: 'Ошибка: 390/501' };
      },
    ),
    /after 2 attempt.*390\/501/,
  );
  assert.equal(starts, 1);
});
