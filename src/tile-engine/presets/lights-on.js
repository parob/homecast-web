// How many lights are on, and which.
export function draw({ home }) {
  const lights = home.accessories.filter((a) => a.kind === 'light');
  const on = lights.filter((a) => a.readings.on === true);
  if (!lights.length) return tile({ title: 'Lights', body: line('This home has no lights', { quiet: true }) });
  if (!on.length) return tile({ title: 'Lights', tone: 'night', body: [words('All off'), line(lights.length + ' lights', { quiet: true })] });

  const names = on.slice(0, 3).map((a) => a.name).join(', ') + (on.length > 3 ? ' and ' + (on.length - 3) + ' more' : '');
  return tile({ title: 'Lights', tone: 'active', body: [figure(on.length, on.length === 1 ? 'light on' : 'lights on'), line(names, { spare: true })] });
}
