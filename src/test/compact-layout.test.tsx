import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useCompactLayout, useIsMobile } from '@/hooks/use-mobile';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('uses compact tablet navigation without treating a tablet as a phone', () => {
  let width = 820;
  const listeners: (() => void)[] = [];
  vi.spyOn(window, 'innerWidth', 'get').mockImplementation(() => width);
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    get matches() { return width <= Number(query.match(/\d+/)?.[0]); },
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    removeEventListener: vi.fn(),
  } as unknown as MediaQueryList));
  const { result } = renderHook(() => ({ compact: useCompactLayout(), phone: useIsMobile() }));
  expect(result.current).toEqual({ compact: true, phone: false });
  act(() => { width = 1180; listeners.forEach(fn => fn()); });
  expect(result.current).toEqual({ compact: true, phone: false });
  act(() => { width = 390; listeners.forEach(fn => fn()); });
  expect(result.current).toEqual({ compact: true, phone: true });
  act(() => { width = 1280; listeners.forEach(fn => fn()); });
  expect(result.current).toEqual({ compact: false, phone: false });
});