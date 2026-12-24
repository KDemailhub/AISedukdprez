import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getNavigationDirection,
  getSlideMotionVariants,
  computeBuildStepTransition,
  extractImageUrlsFromHtml,
  getAdjacentSlideImageUrls,
  saveViewPlace,
  restoreViewPlace,
} from './uxCraft.ts';

test('getNavigationDirection distinguishes forward, backward, and unchanged indices', () => {
  assert.equal(getNavigationDirection(0, 1), 1);
  assert.equal(getNavigationDirection(3, 1), -1);
  assert.equal(getNavigationDirection(2, 2), 0);
  assert.equal(getNavigationDirection(-1, 2), 0);
});

test('getSlideMotionVariants reverses slide and zoom motion when navigating backward', () => {
  const fwd = getSlideMotionVariants('slide', 1);
  const bwd = getSlideMotionVariants('slide', -1);
  assert.ok(fwd.initial.x > 0 && fwd.exit.x < 0);
  assert.ok(bwd.initial.x < 0 && bwd.exit.x > 0);

  const zoomFwd = getSlideMotionVariants('zoom', 1);
  const zoomBwd = getSlideMotionVariants('zoom', -1);
  assert.ok(zoomFwd.initial.scale < 1 && zoomFwd.exit.scale > 1);
  assert.ok(zoomBwd.initial.scale > 1 && zoomBwd.exit.scale < 1);

  assert.deepEqual(getSlideMotionVariants('none', 1), { initial: {}, animate: {}, exit: {} });
});

test('computeBuildStepTransition reveals steps progressively before advancing slides and rewinds before going back', () => {
  // Disabled mode passes straight through to slide change
  assert.deepEqual(
    computeBuildStepTransition({ enabled: false, totalSteps: 4, currentStep: 1, direction: 'next' }),
    { handled: false, nextStep: 4, slideAction: 'next' },
  );

  // Enabled mode steps 1 -> 2 -> 3 -> next slide
  assert.deepEqual(
    computeBuildStepTransition({ enabled: true, totalSteps: 3, currentStep: 1, direction: 'next' }),
    { handled: true, nextStep: 2, slideAction: 'none' },
  );
  assert.deepEqual(
    computeBuildStepTransition({ enabled: true, totalSteps: 3, currentStep: 2, direction: 'next' }),
    { handled: true, nextStep: 3, slideAction: 'none' },
  );
  assert.deepEqual(
    computeBuildStepTransition({ enabled: true, totalSteps: 3, currentStep: 3, direction: 'next' }),
    { handled: false, nextStep: 3, slideAction: 'next' },
  );

  // Rewinding steps 3 -> 2 -> 1 -> previous slide
  assert.deepEqual(
    computeBuildStepTransition({ enabled: true, totalSteps: 3, currentStep: 3, direction: 'prev' }),
    { handled: true, nextStep: 2, slideAction: 'none' },
  );
  assert.deepEqual(
    computeBuildStepTransition({ enabled: true, totalSteps: 3, currentStep: 1, direction: 'prev' }),
    { handled: false, nextStep: 1, slideAction: 'prev' },
  );
});

test('extractImageUrlsFromHtml & getAdjacentSlideImageUrls prioritize next slide then previous slide without duplicates', () => {
  const html = '<p>Look</p><img src="https://cdn.test/a.jpg" alt="A"><img src="/api/storage/media/b.png">';
  assert.deepEqual(extractImageUrlsFromHtml(html), [
    'https://cdn.test/a.jpg',
    '/api/storage/media/b.png',
  ]);

  const topics = [
    { id: 't1', content: '<img src="/img/prev.jpg">', background_image: null },
    { id: 't2', content: '<img src="/img/curr.jpg">', background_image: null },
    { id: 't3', content: '<img src="/img/next-inline.jpg">', background_image: '/img/next-bg.jpg' },
  ];

  const urls = getAdjacentSlideImageUrls(topics, 't2', (id) => {
    if (id === 't3') return [{ type: 'image', url: '/img/next-attached.jpg' }, { type: 'video', url: '/vid/skip.mp4' }];
    if (id === 't1') return [{ type: 'model', poster_url: '/img/prev-3d.jpg' }];
    return [];
  });

  assert.deepEqual(urls, [
    '/img/next-bg.jpg',
    '/img/next-inline.jpg',
    '/img/next-attached.jpg',
    '/img/prev.jpg',
    '/img/prev-3d.jpg',
  ]);
});

test('saveViewPlace and restoreViewPlace round-trip filter and scroll state cleanly', () => {
  saveViewPlace('media-library-test', { query: 'IPR', scrollTop: 420, tags: ['ortho'] });
  const restored = restoreViewPlace('media-library-test', { query: '', scrollTop: 0, tags: [] as string[], sort: 'date-desc' });
  assert.deepEqual(restored, {
    query: 'IPR',
    scrollTop: 420,
    tags: ['ortho'],
    sort: 'date-desc',
  });
});
