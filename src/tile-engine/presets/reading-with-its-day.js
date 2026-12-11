// One accessory's reading, large, with its last day drawn faintly behind it.
export const settings = { accessory: { kind: 'accessory', label: 'Accessory' } };

// Until an accessory is chosen, the stretch is of the first one that has the reading.
export const history = {
  temperature: { reading: 'temperature', of: { accessory: 'accessory' }, span: '24 h', as: 'average' },
  humidity: { reading: 'humidity', of: { accessory: 'accessory' }, span: '24 h', as: 'average' },
};

const UNITS = { temperature: '°', humidity: '%' };

export function draw({ home, settings, history }) {
  const chosen = home.accessory(settings.accessory);
  const readings = Object.keys(UNITS);
  const reading = readings.find((name) => (chosen ? chosen.reading(name) != null : history[name].points.length > 0))
    ?? readings.find((name) => home.accessories.some((a) => a.reading(name) != null))
    ?? readings[0];
  const day = history[reading];
  const accessory = chosen ?? home.accessory(day.id) ?? home.accessories.find((a) => a.reading(reading) != null);
  const value = accessory?.reading(reading) ?? (chosen ? null : day.last);
  if (!accessory || value == null) {
    return tile({ title: accessory?.name ?? 'A reading', body: line(accessory ? 'Nothing to read here' : 'No accessory has a reading', { quiet: true }) });
  }

  const unit = UNITS[reading];
  const values = day.points.map((point) => point.v);
  const under = values.length
    ? line('Low ' + round(Math.min(...values), 1) + unit + ' · High ' + round(Math.max(...values), 1) + unit, { quiet: true })
    : noHistory(day);
  return tile({
    title: accessory.name,
    right: accessory.room ?? '',
    body: behind(graph(day, { faint: true }), figure(round(value, 1), unit), under),
  });
}
