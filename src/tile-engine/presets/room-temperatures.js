// Every room that reads a temperature, coloured from the coolest to the warmest.
export function draw({ home }) {
  const rooms = home.rooms
    .map((room) => ({ label: room.name, value: room.reading('temperature') }))
    .filter((room) => room.value != null)
    .map((room) => ({ ...room, text: round(room.value, 1) + '°' }));
  if (!rooms.length) return tile({ title: home.name, body: line('No room has a temperature reading', { quiet: true }) });

  const warmest = rooms.reduce((a, b) => (b.value > a.value ? b : a));
  return tile({ title: home.name, right: 'Warmest: ' + warmest.label, body: blocks(rooms) });
}
