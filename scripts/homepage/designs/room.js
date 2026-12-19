// One room in three figures, over how warm each hour of its day was.
export const settings = { room: { kind: 'room', label: 'Room' } };

export const history = {
  day: { reading: 'temperature', of: { room: 'room' }, span: '24 h', as: 'average' },
};

export function draw({ home, settings, history }) {
  const room = home.room(settings.room) ?? home.rooms.find((r) => r.reading('temperature') != null) ?? home.rooms[0];
  if (!room) return tile({ title: home.name, body: line('This home has no rooms yet', { quiet: true }) });

  const temp = room.reading('temperature');
  const humidity = room.reading('humidity');
  const lights = room.accessories.filter((a) => a.kind === 'light');
  const lightsOn = lights.filter((a) => a.readings.on === true).length;
  const open = room.accessories.filter((a) => a.readings.open === true);
  if (open.length) {
    return tile({ title: room.name, tone: 'notice', right: temp != null ? round(temp, 1) + '°' : '', body: [words(open[0].name + ' open'), line(lightsOn ? lightsOn + (lightsOn === 1 ? ' light on' : ' lights on') : 'Lights off')] });
  }

  const stat = (value, label) => html`<div style="display: flex; flex-direction: column; gap: 0.8em"><span class="hc-cell-value" style="font-size: 10.5em; letter-spacing: -0.03em">${value}</span><span class="hc-cell-label">${label}</span></div>`;
  const stats = html`<div style="display: flex; justify-content: space-between; align-items: flex-end">${[
    temp != null ? stat(round(temp, 1) + '°', 'Temperature') : '',
    humidity != null ? stat(round(humidity) + '%', 'Humidity') : '',
    lights.length ? stat(lightsOn ? lightsOn + ' on' : 'Off', lights.length === 1 ? 'Light' : 'Lights') : '',
  ]}</div>`;
  // The day as two dozen columns, measured from just under its coolest hour:
  // a room moves a degree or two, and from zero every column would be full.
  const day = history.day.points;
  const hours = Array.from({ length: 24 }, (_, i) => day[Math.round(i * (day.length - 1) / 23)]?.v).filter((v) => v != null);
  const low = Math.min(...hours), reach = Math.max(...hours) - low || 1;
  const drawn = hours.length === 24 ? columns(hours.map((v) => v - low + reach * 0.35), { now: 23 }) : '';
  return tile({
    title: room.name,
    right: drawn ? '24 hours' : '',
    tone: lightsOn ? 'active' : 'calm',
    body: [stats, drawn],
  });
}
