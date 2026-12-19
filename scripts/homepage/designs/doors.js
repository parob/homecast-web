// Everything that opens or locks, as one ring: full when the home is shut.
export function draw({ home }) {
  const items = home.accessories
    .filter((a) => a.readings.open != null || a.readings.locked != null)
    .map((a) => {
      const open = a.readings.open === true;
      const unlocked = a.readings.locked === false;
      const wrong = open || unlocked || !a.reachable;
      const state = !a.reachable ? 'Not responding' : open ? 'Open' : unlocked ? 'Unlocked' : a.readings.locked === true ? 'Locked' : 'Closed';
      return { name: a.name, state, tone: wrong ? 'warn' : undefined, wrong };
    })
    .sort((a, b) => Number(b.wrong) - Number(a.wrong));
  if (!items.length) return tile({ title: 'Doors and locks', body: line('Nothing in this home opens or locks', { quiet: true }) });

  const wrong = items.filter((item) => item.wrong).length;
  const shut = items.length - wrong;
  const listed = items.length > 3 ? [...items.slice(0, 2), { name: 'and ' + (items.length - 2) + ' more' }] : items;
  // The count sits inside the ring, which is drawn in the tile's own accent.
  const gauge = html`<div style="position: relative; display: flex; flex: none; font-size: 0.86em; width: 30em; height: 30em">${ring(shut / items.length)}<div style="position: absolute; left: 0; top: 0; width: 30em; height: 30em; display: flex; flex-direction: column; align-items: center; justify-content: center"><span style="font-size: 11em; line-height: 1; font-weight: 700; letter-spacing: -0.03em">${shut}</span><span class="hc-cell-label" style="font-size: 3.6em">of ${items.length} shut</span></div></div>`;
  return tile({
    title: 'Doors and locks',
    right: wrong ? wrong + ' to check' : 'All shut',
    tone: wrong ? 'notice' : 'calm',
    body: html`<div style="display: flex; align-items: center; gap: 4.2em">${gauge}<div style="flex: 1; min-width: 0; display: flex; flex-direction: column">${rows(listed)}</div></div>`,
  });
}
