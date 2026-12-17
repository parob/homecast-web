// One tile for the whole home: the most pressing thing has it, and the next is named underneath.
export function draw({ home, now }) {
  const all = home.accessories;
  // How long it has been so, where the home knows: under a minute is "Just now", never "0 min".
  const forHow = (a, name) => {
    const since = a.since(name);
    if (since == null) return '';
    return now.ms - since < 60000 ? 'Just now' : span(now.ms - since);
  };
  const wants = [];
  const want = (rank, tone, a, words, detail, brief) => wants.push({ rank, tone, title: a.room ?? home.name, words, line: detail, brief });
  for (const a of all.where('leak')) want(0, 'alert', a, 'Water at ' + a.name, forHow(a, 'leak') || 'Now', 'water at ' + a.name);
  for (const a of all.where('smoke')) want(0, 'alert', a, a.name, 'Smoke or gas', a.name + ', smoke or gas');
  for (const a of all.where('open')) want(1, 'notice', a, a.name + ' is open', forHow(a, 'open'), a.name + ' is open');
  for (const a of all.where('locked', false)) want(1, 'notice', a, a.name + ' is unlocked', forHow(a, 'locked'), a.name + ' is unlocked');
  for (const a of all.filter((a) => !a.reachable)) want(2, 'notice', a, a.name, 'Not responding', a.name + ' is not responding');
  for (const a of all.where('low_battery')) want(3, 'calm', a, a.name, 'Battery is low', a.name + ' battery is low');
  wants.sort((a, b) => a.rank - b.rank);

  const first = wants[0];
  const next = wants[1];
  const more = wants.length > 2 ? ' and ' + (wants.length - 2) + ' more' : '';
  return faces([
    first && { when: true, title: first.title, tone: first.tone, right: now.time, body: [words(first.words), first.line ? line(first.line) : '', next ? line('Next: ' + next.brief + more, { quiet: true, spare: true }) : ''] },
    { title: home.name, tone: now.hour >= 22 || now.hour < 6 ? 'night' : 'calm', body: [figure(now.time), line('Nothing needs you', { quiet: true })] },
  ]);
}
