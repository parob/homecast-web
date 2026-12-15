import { useLayoutEffect, useRef } from 'react';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import template from './template.html?raw';
import pageStyles from './page.css?inline';
import symbols from './symbols.css?inline';
import { startShowcase } from './page';

// Isolate the preview's typography, SVG ids and controls from the app theme.
// Only bundled markup goes into this root. The demo itself runs in opaque frames.
export default function Showcase() {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = host.current!;
    const root = element.shadowRoot ?? element.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${pageStyles}\n${symbols}</style>${template}`;
    const stop = startShowcase(root);
    return () => {
      stop();
      root.replaceChildren();
    };
  }, []);
  return <div ref={host} data-homepage="" />;
}
