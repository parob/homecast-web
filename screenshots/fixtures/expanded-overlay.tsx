import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ExpandedOverlay } from '../../src/components/shared/ExpandedOverlay';
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '../../src/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogTitle } from '../../src/components/ui/dialog';
import '../../src/index.css';

function Fixture() {
  const [opened, setOpened] = useState(false);
  const [nested, setNested] = useState(false);
  const [dialog, setDialog] = useState(false);
  const innerScroll = new URLSearchParams(location.search).has('inner');
  // `?top` opens the widget right under the header, so the panel overlaps it.
  const atTop = new URLSearchParams(location.search).has('top');
  // `?short` is a panel that fits under the widget instead of filling the
  // screen, so the header stays clear of it, as it is above most real panels.
  const short = new URLSearchParams(location.search).has('short');
  return <>
    {/* The real header's resting level, AppHeader's z-[10001], set from a
        stylesheet as a class would be: what raises it over an open widget is
        index.css's rule, so that is what is tested. An inline z-index would
        outrank the rule and test nothing. */}
    <style>{'header[data-fixture-header] { z-index: 10001; }'}</style>
    <header data-fixture-header data-expanded-overlay-dismiss style={{ position: 'fixed', inset: '0 0 auto', display: 'flex', justifyContent: 'space-between', padding: 16, pointerEvents: 'none' }}>
      {['Home title', 'Header menu'].map(name => <DropdownMenu key={name}>
        <DropdownMenuTrigger asChild><button style={{ pointerEvents: 'auto' }}>{name}</button></DropdownMenuTrigger>
        <DropdownMenuContent><DropdownMenuItem>{name} action</DropdownMenuItem></DropdownMenuContent>
      </DropdownMenu>)}
    </header>
    <main data-page-scroller style={innerScroll ? { position: 'fixed', inset: 0, overflowY: 'auto' } : undefined}>
      <div style={{ height: 2500, padding: atTop ? '8px 24px' : '200px 24px' }}>
        <div style={{ width: 200 }}>
          <button onClick={() => setOpened(true)}>Open widget</button>
          <ExpandedOverlay isExpanded={opened} onClose={() => { setOpened(false); setNested(false); }}>
            <section data-panel-content style={{ height: short ? 240 : 1600, padding: short ? '24px' : '100px 24px' }}>
              <button onClick={() => setOpened(false)}>Close widget</button>
              <button onClick={() => setDialog(true)}>Open dialog</button>
              <div>
                <button onClick={() => setNested(true)}>Open nested widget</button>
                <ExpandedOverlay isExpanded={nested} onClose={() => setNested(false)}>
                  <div style={{ height: 1200, padding: '100px 24px' }}><button onClick={() => setNested(false)}>Close nested widget</button></div>
                </ExpandedOverlay>
              </div>
            </section>
          </ExpandedOverlay>
        </div>
      </div>
    </main>
    <Dialog open={dialog} onOpenChange={setDialog}>
      <DialogContent><DialogTitle>Widget dialog</DialogTitle><div data-dialog-scroll style={{ height: 160, overflowY: 'auto' }}><div style={{ height: 1200 }}>Scrollable dialog content</div></div></DialogContent>
    </Dialog>
  </>;
}
createRoot(document.getElementById('root')!).render(<Fixture />);
