// A few words, for everyone in the home to see.
export const settings = {
  words: { kind: 'text', label: 'Words', default: 'Bins go out tonight' },
  heading: { kind: 'text', label: 'Heading', default: 'Note' },
};

export function draw({ settings }) {
  return tile({ title: settings.heading, tone: 'notice', body: words(settings.words) });
}
