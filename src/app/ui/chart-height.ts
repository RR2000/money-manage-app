import {DestroyRef, DOCUMENT, inject, Signal, signal} from '@angular/core';

/**
 * The height of the main chart of a page: about half of the window on a phone (its legend goes under it), a bit less
 * on a wide screen, never so low that the parts are slivers nor so tall that the figure above it leaves the screen.
 */
export function cardChartHeight(windowHeight: number, windowWidth: number): number {
  return windowWidth < 600 ? Math.min(380, Math.max(260, Math.round(windowHeight * .42)))
    : Math.min(460, Math.max(300, Math.round(windowHeight * .45)));
}

/** The height of the main chart of a page, following the window (call it in an injection context). */
export function pageChartHeight(): Signal<number> {
  const win = inject(DOCUMENT).defaultView;
  const height = signal(cardChartHeight(win?.innerHeight ?? 800, win?.innerWidth ?? 1280));
  if (win) {
    const resize = () => height.set(cardChartHeight(win.innerHeight, win.innerWidth));
    win.addEventListener('resize', resize, {passive: true});
    inject(DestroyRef).onDestroy(() => win.removeEventListener('resize', resize));
  }
  return height.asReadonly();
}
