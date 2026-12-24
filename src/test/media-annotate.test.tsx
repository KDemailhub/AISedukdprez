import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { render, cleanup, fireEvent } from '@testing-library/react';

// The viewer only needs to be exercised for its markers and its Annotate
// affordance; the drawing overlay and the presenter overlays are proved by
// their own suites.
vi.mock('@/components/presenter/DrawingCanvas', () => ({
  DrawingCanvas: () => <div data-testid="drawing-canvas" />,
}));
vi.mock('@/components/presenter/PresenterOverlays', () => ({
  PresenterOverlays: () => null,
}));

import { MediaExpandedView } from '@/components/media/MediaExpandedView';
import type { MediaItem } from '@/hooks/useMedia';

const picture: MediaItem = {
  id: 'm1',
  user_id: 'u1',
  name: 'tooth.png',
  display_name: 'tooth',
  type: 'image',
  storage_path: 'kdx/u1/tooth.png',
  file_size: 1234,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  url: 'https://cdn.example/tooth.png',
  tags: ['ipr'],
};

const ACTIVE = '[data-drawing-capture-target="active"]';

function open(props: Partial<React.ComponentProps<typeof MediaExpandedView>> = {}) {
  return render(
    <MediaExpandedView
      media={picture}
      onClose={() => {}}
      annotatable
      onSaveAnnotation={async () => {}}
      {...props}
    />,
  );
}

afterEach(() => { cleanup(); document.body.innerHTML = ''; });

describe('Media Library viewer — annotation surface', () => {
  it('offers Annotate for a picture and marks the picture as the capture target', () => {
    const { getByTitle } = open();
    // Nothing is marked until the tools are actually open.
    expect(document.querySelector(ACTIVE)).toBeNull();

    fireEvent.click(getByTitle('Annotate this picture (D)'));
    const marked = document.querySelector(ACTIVE);
    expect(marked, 'the enlarged picture must be the capture target').not.toBeNull();
    expect(marked!.querySelector('img')).not.toBeNull();
    expect(marked).not.toBe(document.body);
    // Above the dim backdrop — the paint-order defect that made enlarged
    // pictures render near-black elsewhere.
    expect((marked as HTMLElement).className).toContain('z-10');
  });

  it('never offers Annotate for a missing file or a document, but does for video', () => {
    const { queryByTitle, rerender } = open({ media: { ...picture, file_missing: true } });
    expect(queryByTitle('Annotate this picture (D)')).toBeNull();

    // Videos ARE annotatable: marks sit on the glass and the replay GIF can
    // keep the clip moving. The clip itself is never overwritten.
    rerender(
      <MediaExpandedView media={{ ...picture, type: 'video' }} onClose={() => {}} annotatable onSaveAnnotation={async () => {}} />,
    );
    expect(queryByTitle('Annotate this picture (D)')).not.toBeNull();
    expect(document.querySelector('video[data-capture-media="1"]')).not.toBeNull();

    rerender(
      <MediaExpandedView media={{ ...picture, type: 'document' }} onClose={() => {}} annotatable onSaveAnnotation={async () => {}} />,
    );
    expect(queryByTitle('Annotate this picture (D)')).toBeNull();
  });

  it('warns that an animated source will be frozen before the first stroke', () => {
    const { getByTitle, getByText } = open({ media: { ...picture, name: 'flow.gif', display_name: 'flow' } });
    fireEvent.click(getByTitle('Annotate this picture (D)'));
    expect(getByText(/frozen at the current frame/i)).toBeTruthy();
  });

  /* ------------------------------------------------- the marker cannot leak */

  it('leaves no active marker behind on ANY exit route', () => {
    // 1. Close button / parent clears the media.
    let view = open();
    fireEvent.click(view.getByTitle('Annotate this picture (D)'));
    expect(document.querySelector(ACTIVE)).not.toBeNull();
    view.rerender(<MediaExpandedView media={null} onClose={() => {}} annotatable onSaveAnnotation={async () => {}} />);
    expect(document.querySelector(ACTIVE), 'stale marker after close').toBeNull();
    cleanup();

    // 2. Escape while annotating turns the tools off.
    view = open();
    fireEvent.click(view.getByTitle('Annotate this picture (D)'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.querySelector(ACTIVE), 'stale marker after Escape').toBeNull();
    cleanup();

    // 3. Browser back / route change: React unmounts us mid-annotation.
    view = open();
    fireEvent.click(view.getByTitle('Annotate this picture (D)'));
    view.unmount();
    expect(document.querySelector(ACTIVE), 'stale marker after unmount').toBeNull();
    cleanup();

    // 4. Moving to the next picture starts clean.
    view = open();
    fireEvent.click(view.getByTitle('Annotate this picture (D)'));
    view.rerender(
      <MediaExpandedView media={{ ...picture, id: 'm2' }} onClose={() => {}} annotatable onSaveAnnotation={async () => {}} />,
    );
    expect(document.querySelector(ACTIVE), 'stale marker after switching picture').toBeNull();
  });

  /* ------------------------------------------------------- keyboard scoping */

  it('D does not fire while the search field has focus', () => {
    const { getByTestId, queryByTestId } = open();
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(window, { key: 'd' });
    expect(queryByTestId('drawing-canvas')).toBeNull();

    input.blur();
    fireEvent.keyDown(window, { key: 'd' });
    expect(getByTestId('drawing-canvas')).toBeTruthy();
  });
});

/* ------------------------------------------------------- save semantics */

describe('annotation save semantics', () => {
  const src = readFileSync('src/components/MediaLibraryView.tsx', 'utf8');
  const handler = src.slice(src.indexOf('const handleSaveAnnotation'), src.indexOf('const expandedDerivedFrom'));

  it('creates a new item and never updates or overwrites the source', () => {
    expect(handler).toMatch(/uploadMediaBlob\(/);
    expect(handler).not.toMatch(/\.update\(/);
    expect(handler).not.toMatch(/upsert\(/);
    expect(handler).not.toMatch(/\bid:\s*source\.id/);
  });

  it('records provenance in metadata, with no schema change', () => {
    expect(handler).toMatch(/derived_from/);
    expect(handler).toMatch(/media_id:\s*source\.id/);
  });

  it('treats copying the source tags as a convenience, not a precondition', () => {
    const tagBlock = handler.slice(handler.indexOf('bulkAddTags') - 200);
    expect(tagBlock).toMatch(/catch/);
  });

  it('reports a refused save instead of claiming success', () => {
    expect(handler).toMatch(/if \(!result\.ok\)/);
    expect(handler).toMatch(/throw new Error/);
    expect(handler.indexOf('if (!result.ok)')).toBeLessThan(handler.indexOf('Annotation saved'));
  });
});

describe('saved annotation playback wiring', () => {
  it('keeps saved GIF pictures renderable in every attachment surface', () => {
    const files = [
      'src/components/MediaLibraryView.tsx',
      'src/components/PresenterView.tsx',
      'src/components/podcast/PodcastView.tsx',
      'src/components/canvas/CinematicPresenter.tsx',
    ].map((path) => readFileSync(path, 'utf8'));
    files.forEach((source) => expect(source).toMatch(/ResilientMediaImage/));
  });
});
