// One tile for the whole home: the most pressing thing has it, and the next is named underneath.
export function draw({ home, now }) {
  const all = home.accessories;
  const forHow = (a, name) => (a.since(name) == null ? '' : span(now.ms - a.since(name)));
  const wants = [];
  for (const a of all.where('leak')) wants.push({ rank: 0, tone: 'alert', title: a.room ?? home.name, words: 'Water at ' + a.name, line: forHow(a, 'leak') || 'Now' });
  for (const a of all.where('smoke')) wants.push({ rank: 0, tone: 'alert', title: a.room ?? home.name, words: a.name, line: 'Smoke or gas' });
  for (const a of all.where('open')) wants.push({ rank: 1, tone: 'notice', title: a.room ?? home.name, words: a.name + ' is open', line: forHow(a, 'open') });
  for (const a of all.where('locked', false)) wants.push({ rank: 1, tone: 'notice', title: a.room ?? home.name, words: a.name + ' is unlocked', line: forHow(a, 'locked') });
  for (const a of all.filter((a) => !a.reachable)) wants.push({ rank: 2, tone: 'notice', title: a.room ?? home.name, words: a.name, line: 'Not responding' });
  for (const a of all.where('low_battery')) wants.push({ rank: 3, tone: 'calm', title: a.room ?? home.name, words: a.name, line: 'Battery is low' });
  wants.sort((a, b) => a.rank - b.rank);

  const first = wants[0];
  const next = wants[1];
  const more = wants.length > 2 ? ' and ' + (wants.length - 2) + ' more' : '';
  return faces([
    first && { when: true, title: first.title, tone: first.tone, right: now.time, body: [words(first.words), first.line ? line(first.line) : '', next ? line('Next: ' + next.words + more, { quiet: true }) : ''] },
    { title: home.name, tone: now.hour >= 22 || now.hour < 6 ? 'night' : 'calm', body: [figure(now.time), line('Nothing needs you', { quiet: true })] },
  ]);
}
