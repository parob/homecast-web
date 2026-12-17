// Up to three rooms' temperature over a week, one line each.
export const history = {
  week: { reading: 'temperature', of: 'home', span: '7 days', as: 'each' },
};

export function draw({ history }) {
  const rooms = history.week.each.filter((room) => room.points.length).slice(0, 3);
  if (!rooms.length) return tile({ title: 'Rooms compared', body: noHistory(history.week) });

  return tile({
    title: 'Rooms compared',
    right: '7 days',
    body: graph(rooms, { from: history.week.from, to: history.week.to, unit: '°', places: 1, height: 18 }),
  });
}
