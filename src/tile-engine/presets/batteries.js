// Every battery in the home, lowest first.
export function draw({ home }) {
  const batteries = home.accessories
    .filter((a) => typeof a.readings.battery === 'number')
    .sort((a, b) => a.readings.battery - b.readings.battery);
  if (!batteries.length) return tile({ title: 'Batteries', body: line('Nothing here reports a battery', { quiet: true }) });

  const low = batteries.filter((a) => a.readings.low_battery).length;
  return tile({
    title: 'Batteries',
    right: low ? low + ' low' : 'All fine',
    tone: low ? 'notice' : 'calm',
    body: bars(batteries.slice(0, 4).map((a) => ({ label: a.name, value: a.readings.battery, text: round(a.readings.battery) + '%' })), { max: 100 }),
  });
}
