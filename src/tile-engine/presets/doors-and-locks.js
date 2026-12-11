// Everything that opens or locks, with what needs a look first.
export function draw({ home }) {
  const items = home.accessories
    .filter((a) => a.readings.open != null || a.readings.locked != null)
    .map((a) => {
      const open = a.readings.open === true;
      const unlocked = a.readings.locked === false;
      const wrong = open || unlocked || !a.reachable;
      const state = !a.reachable ? 'Not responding' : open ? 'Open' : unlocked ? 'Unlocked' : a.readings.locked === true ? 'Locked' : 'Closed';
      return { mark: wrong ? 'warn' : 'ok', name: a.name, state, tone: wrong ? 'warn' : undefined, wrong };
    })
    .sort((a, b) => Number(b.wrong) - Number(a.wrong));
  if (!items.length) return tile({ title: 'Doors and locks', body: line('Nothing in this home opens or locks', { quiet: true }) });

  const wrong = items.filter((item) => item.wrong).length;
  const more = items.length > 4 ? [...items.slice(0, 3), { mark: 'dot', name: 'and ' + (items.length - 3) + ' more' }] : items;
  return tile({
    title: 'Doors and locks',
    right: wrong ? wrong + ' to check' : 'All shut',
    tone: wrong ? 'notice' : 'calm',
    body: rows(more),
  });
}
