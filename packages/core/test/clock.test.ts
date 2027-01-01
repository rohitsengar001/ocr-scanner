import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { createClock } from '../src/engine/page-reader';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Creates a clock that has measured one step of this length. */
async function clockWithStep(milliseconds: number, deadline?: number) {
  const clock = createClock(deadline);
  const step = clock.measure(new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
  await vi.advanceTimersByTimeAsync(milliseconds);
  await step;
  return clock;
}

it('ends optional work in time', async () => {
  const clock = await clockWithStep(10);
  clock.limit(1000);
  expect(clock.hasTime()).toBe(true);
  await vi.advanceTimersByTimeAsync(1001);
  expect(clock.hasTime()).toBe(false);
});

it('allows more time on a busy computer, but not after the deadline', async () => {
  const slow = await clockWithStep(500);
  slow.limit(1000, 10);
  await vi.advanceTimersByTimeAsync(4000);
  expect(slow.hasTime()).toBe(true);
  await vi.advanceTimersByTimeAsync(1001);
  expect(slow.hasTime()).toBe(false);

  const late = await clockWithStep(500, performance.now() + 3000);
  late.limit(1000, 100);
  await vi.advanceTimersByTimeAsync(2000);
  expect(late.hasTime()).toBe(false);
});
