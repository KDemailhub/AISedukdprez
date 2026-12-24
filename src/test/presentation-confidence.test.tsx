import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act } from '@testing-library/react';
import { LibraryPanel } from '@/components/media/LibraryPanel';
import { PresenterOverlays } from '@/components/presenter/PresenterOverlays';
import { slideImageFromTarget } from '@/lib/authoringLayout';
import { SlideImageViewer } from '@/components/presentation/SlideImageViewer';
vi.mock('@/hooks/useWatermarkSettings', () => ({ useWatermarkSettings: () => ({ settings: {} }) }));
vi.mock('@/components/presenter/PresenterMagnifier', () => ({ PresenterMagnifier: () => <div aria-label="Magnified slide detail" /> }));
afterEach(cleanup);
const press = (key: string) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
describe('Presentation image selection', () => {
  it('opens the same image when its badge is clicked', () => {
    const wrapper = document.createElement('span'); wrapper.className = 'inkd-zoomable';
    const img = document.createElement('img'); wrapper.appendChild(img);
    expect(slideImageFromTarget(img)).toBe(img);
    expect(slideImageFromTarget(wrapper)).toBe(img);
    expect(slideImageFromTarget(document.createElement('p'))).toBeNull();
  });
  it('enlargement owns arrows and Escape, without reaching playback', () => {
    const list = [{ url: '/a.png', name: 'First' }, { url: '/b.png', name: 'Second' }];
    const change = vi.fn(), playback = vi.fn();
    render(<SlideImageViewer image={{ ...list[0], list, idx: 0 }} onChange={change} />);
    window.addEventListener('keydown', playback);
    press('ArrowRight'); expect(change).toHaveBeenCalledWith({ ...list[1], list, idx: 1 });
    press('Escape'); expect(change).toHaveBeenCalledWith(null);
    expect(playback).not.toHaveBeenCalled(); window.removeEventListener('keydown', playback);
  });
});
describe('Docked Library management', () => {
  it('keeps media and folder destination interactive together', () => {
    const drop = vi.fn();
    render(<div><LibraryPanel open docked title="Folders" onOpenChange={vi.fn()}><button onDrop={drop}>Target folder</button></LibraryPanel><button draggable>Source media</button></div>);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Source media' })).not.toHaveAttribute('aria-hidden');
    fireEvent.drop(screen.getByRole('button', { name: 'Target folder' })); expect(drop).toHaveBeenCalledTimes(1);
  });
  it('closes its pane without a media action', () => {
    const close = vi.fn();
    render(<LibraryPanel open docked title="Tags" onOpenChange={close}>Tags</LibraryPanel>);
    fireEvent.click(screen.getByRole('button', { name: 'Close tags panel' })); expect(close).toHaveBeenCalledWith(false);
  });
});
describe('Presentation tool safety', () => {
  it('M toggles magnifier; touch exit and Escape clear it', () => {
    render(<PresenterOverlays enabled />);
    press('m'); expect(screen.getByLabelText('Magnified slide detail')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Turn off presentation tools' }));
    expect(screen.queryByLabelText('Magnified slide detail')).toBeNull();
    press('m'); press('Escape'); expect(screen.queryByLabelText('Magnified slide detail')).toBeNull();
  });
  it('does not magnify while typing or during drawing', () => {
    const { rerender } = render(<><input aria-label="Search" /><PresenterOverlays enabled /></>);
    screen.getByRole('textbox').focus(); press('m'); expect(screen.queryByLabelText('Magnified slide detail')).toBeNull();
    screen.getByRole('textbox').blur(); rerender(<PresenterOverlays enabled={false} />);
    press('m'); expect(screen.queryByLabelText('Magnified slide detail')).toBeNull();
  });
  it('tracks the exact pointer coordinates without a second laser', () => {
    render(<PresenterOverlays enabled />); press('l');
    act(() => { window.dispatchEvent(new MouseEvent('pointermove', { clientX: 321, clientY: 234 })); });
    const dot = document.querySelector('[data-presenter-tools] .rounded-full.pointer-events-none') as HTMLElement;
    expect(dot.style.left).toBe('311px'); expect(dot.style.top).toBe('224px');
    expect(dot.style.width).toBe('20px');
  });
});
