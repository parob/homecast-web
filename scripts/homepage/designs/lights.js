// How many lights are on, as a row of lamps: one for each light, lit when it is.
export function draw({ home }) {
  const lights = home.accessories.filter((a) => a.kind === 'light');
  const on = lights.filter((a) => a.readings.on === true);
  if (!lights.length) return tile({ title: 'Lights', body: line('This home has no lights', { quiet: true }) });
  if (!on.length) return tile({ title: 'Lights', tone: 'night', body: [words('All off'), dots(0, lights.length)] });

  const names = on.slice(0, 2).map((a) => a.name).join(', ') + (on.length > 2 ? ' and ' + (on.length - 2) + ' more' : '');
  return tile({
    title: 'Lights',
    right: on.length + ' of ' + lights.length,
    tone: 'active',
    body: [figure(on.length, on.length === 1 ? 'light on' : 'lights on'), dots(on.length, lights.length), line(names, { spare: true })],
  });
}
