// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { TutorialDialog } from '../TutorialDialog';
import { LayoutEditProvider } from '@/contexts/LayoutEditContext';

// The card measures itself so it can be clamped to the viewport by its real
// height rather than an assumed one. jsdom has no ResizeObserver, and the
// measurement is not what any of these tests are about.
if (!window.ResizeObserver) {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
}

// Walk the tutorial forward N times by clicking the Next button.
// `findByRole` waits up to 1s for the button to appear — covers the dialog's
// initial warm-up state (where only a loading spinner is rendered until the
// host's demo data sentinel is visible) without explicit timing in each test.
async function advance(n: number) {
  for (let i = 0; i < n; i++) {
    const next = await screen.findByRole('button', { name: /next/i });
    await act(async () => { fireEvent.click(next); });
    await act(async () => { await new Promise(r => setTimeout(r, 200)); });
  }
}

function Wrapper({ onClose }: { onClose: () => void }) {
  const [open, setOpen] = useState(true);
  return (
    <TutorialDialog
      open={open}
      onOpenChange={(o) => { if (!o) { setOpen(false); onClose(); } }}
      onComplete={() => { setOpen(false); onClose(); }}
    />
  );
}

// Attach a real bounding rect to a DOM element so getBoundingClientRect returns
// non-zero values inside jsdom (where it returns 0,0,0,0 by default).
function withRect(el: HTMLElement, rect: { top: number; left: number; width: number; height: number }) {
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({
      ...rect,
      bottom: rect.top + rect.height,
      right: rect.left + rect.width,
      x: rect.left,
      y: rect.top,
      toJSON: () => ({}),
    }),
  });
}

describe('TutorialDialog', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    // Force a desktop-width viewport so useIsMobile resolves false; we test
    // mobile-only branches via a dedicated test below.
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = '';
  });

  it('uses the Share menu on a wide touch device without firing a context menu', async () => {
    const widgets = document.createElement('div');
    widgets.dataset.tour = 'widget-area';
    withRect(widgets, { top: 100, left: 200, width: 500, height: 300 });
    document.body.appendChild(widgets);

    const header = document.createElement('button');
    header.dataset.tour = 'header-menu';
    withRect(header, { top: 10, left: 800, width: 40, height: 40 });
    header.addEventListener('click', () => {
      const share = document.createElement('div');
      share.dataset.tour = 'share-menu-item';
      withRect(share, { top: 70, left: 700, width: 140, height: 40 });
      document.body.appendChild(share);
    });
    document.body.appendChild(header);
    const contextMenu = vi.fn();
    document.addEventListener('contextmenu', contextMenu);
    try {
      render(<LayoutEditProvider value={{ touchMode: true, editMode: false }}>
        <Wrapper onClose={vi.fn()} />
      </LayoutEditProvider>);
      await advance(3);
      expect(screen.getByText(/Use this menu to share/)).toBeDefined();
      await advance(1);
      expect(document.querySelector('[data-tour="share-menu-item"]')).not.toBeNull();
      expect(contextMenu).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('contextmenu', contextMenu);
    }
  });

  it('uses the same Share menu with a mouse — the left menu has no Share of its own', async () => {
    const widgets = document.createElement('div');
    widgets.dataset.tour = 'widget-area';
    withRect(widgets, { top: 100, left: 200, width: 500, height: 300 });
    document.body.appendChild(widgets);

    const homes = document.createElement('div');
    homes.dataset.tour = 'sidebar-homes';
    withRect(homes, { top: 80, left: 0, width: 200, height: 400 });
    document.body.appendChild(homes);

    const header = document.createElement('button');
    header.dataset.tour = 'header-menu';
    withRect(header, { top: 10, left: 800, width: 40, height: 40 });
    header.addEventListener('click', () => {
      const share = document.createElement('div');
      share.dataset.tour = 'share-menu-item';
      withRect(share, { top: 70, left: 700, width: 140, height: 40 });
      document.body.appendChild(share);
    });
    document.body.appendChild(header);
    const contextMenu = vi.fn();
    document.addEventListener('contextmenu', contextMenu);
    try {
      render(<Wrapper onClose={vi.fn()} />);
      await advance(3);
      expect(screen.getByText(/Use this menu to share/)).toBeDefined();
      await advance(1);
      expect(document.querySelector('[data-tour="share-menu-item"]')).not.toBeNull();
      expect(contextMenu).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('contextmenu', contextMenu);
    }
  });
});
