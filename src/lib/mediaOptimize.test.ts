import test from 'node:test';
import assert from 'node:assert/strict';
import {
  shouldOptimizeImageFile,
  computeTargetDimensions,
  runWithConcurrency,
  honestProgressRatio,
} from './mediaOptimize';

test('shouldOptimizeImageFile skips non-raster, GIF, SVG, and small files', () => {
  assert.equal(shouldOptimizeImageFile('photo.jpg', 'image/jpeg', 120_000, 500_000), false);
  assert.equal(shouldOptimizeImageFile('anim.gif', 'image/gif', 2_000_000, 500_000), false);
  assert.equal(shouldOptimizeImageFile('icon.svg', 'image/svg+xml', 2_000_000, 500_000), false);
  assert.equal(shouldOptimizeImageFile('clip.mp4', 'video/mp4', 5_000_000, 500_000), false);
  assert.equal(shouldOptimizeImageFile('guide.pdf', 'application/pdf', 5_000_000, 500_000), false);
  assert.equal(shouldOptimizeImageFile('slide.png', 'image/png', 1_500_000, 500_000), true);
  assert.equal(shouldOptimizeImageFile('scan.jpg', 'image/jpeg', 800_000, 500_000), true);
  assert.equal(shouldOptimizeImageFile('arch.webp', 'image/webp', 900_000, 500_000), true);
});

test('computeTargetDimensions preserves aspect ratio and never upscales', () => {
  assert.deepEqual(computeTargetDimensions(1200, 800, 2400), { width: 1200, height: 800 });
  assert.deepEqual(computeTargetDimensions(4800, 3200, 2400), { width: 2400, height: 1600 });
  assert.deepEqual(computeTargetDimensions(1800, 3600, 2400), { width: 1200, height: 2400 });
  assert.deepEqual(computeTargetDimensions(0, 0, 2400), { width: 1, height: 1 });
});

test('runWithConcurrency preserves output order and enforces concurrency cap', async () => {
  const empty = await runWithConcurrency([], 4, async (x: number) => x * 2);
  assert.deepEqual(empty, []);

  let active = 0;
  let peak = 0;
  const inputs = [5, 1, 4, 2, 3, 6, 7];
  const outputs = await runWithConcurrency(inputs, 3, async (val) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, val * 5));
    active -= 1;
    return val * 10;
  });
  assert.equal(peak <= 3, true, `expected peak concurrency <= 3, got ${peak}`);
  assert.deepEqual(outputs, [50, 10, 40, 20, 30, 60, 70]);
});

test('honestProgressRatio accelerates smoothly and stays anchored to real work', () => {
  assert.equal(honestProgressRatio(0, 0), 0);
  assert.equal(honestProgressRatio(0, 10), 0);
  const early = honestProgressRatio(2, 10);
  const mid = honestProgressRatio(5, 10);
  const late = honestProgressRatio(8, 10);
  assert.equal(early < 0.2, true, `early progress should not overshoot linear: ${early}`);
  assert.equal(mid > early && late > mid, true, 'curve must be strictly monotonic');
  assert.equal(late - mid > mid - early, true, 'curve should accelerate toward finish');
  assert.equal(honestProgressRatio(10, 10), 1);
  assert.equal(honestProgressRatio(12, 10), 1);
});
