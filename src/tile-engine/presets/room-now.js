// One room at a glance: how warm it is, and what is on or open in it.
export const settings = { room: { kind: 'room', label: 'Room' } };

export function draw({ home, settings }) {
  const room = home.room(settings.room) ?? home.rooms.find((r) => r.reading('temperature') != null) ?? home.rooms[0];
  if (!room) return tile({ title: home.name, body: line('This home has no rooms yet', { quiet: true }) });

  const temp = room.reading('temperature');
  const humidity = room.reading('humidity');
  const open = room.accessories.filter((a) => a.readings.open === true);
  const lightsOn = room.accessories.filter((a) => a.kind === 'light' && a.readings.on === true).length;
  const facts = [
    lightsOn ? lightsOn + (lightsOn === 1 ? ' light on' : ' lights on') : 'Lights off',
    humidity != null ? round(humidity) + '% humidity' : null,
  ].filter(Boolean).join(' · ');

  if (open.length) {
    return tile({ title: room.name, tone: 'notice', right: temp != null ? round(temp, 1) + '°' : '', body: [words(open[0].name + ' open'), line(facts)] });
  }
  if (temp == null) return tile({ title: room.name, tone: lightsOn ? 'active' : 'calm', body: [words(lightsOn ? 'Lights on' : 'All off'), line(facts, { quiet: true })] });
  return tile({ title: room.name, tone: 'calm', body: [figure(round(temp, 1) + '°'), line(facts, { quiet: true })] });
}
