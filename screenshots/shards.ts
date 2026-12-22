/**
 * Splits the browser specs across CI machines by how long they take.
 *
 * Playwright's own --shard deals out equal numbers of tests, and the slow ones
 * sit together: one machine took 15 minutes while another took 8. Here each
 * file goes, longest first, to the machine with the least to do.
 *
 * spec-seconds.json only has to be roughly right. A spec missing from it still
 * runs, counted as an average one. To refresh it, from screenshots/:
 *
 *   PLAYWRIGHT_JSON_OUTPUT_NAME=run.json npx playwright test --config playwright.ci.config.ts --reporter=json
 *   node spec-seconds.mjs run.json > spec-seconds.json
 */
export function shardFiles(files: string[], seconds: Record<string, number>, shard: number, total: number): string[] {
  if (!(Number.isInteger(shard) && Number.isInteger(total) && shard >= 1 && shard <= total)) {
    throw new Error(`No such shard: ${shard}/${total}`);
  }
  const known = files.map(file => seconds[file]).filter(value => value !== undefined);
  const average = known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : 1;
  const cost = (file: string) => seconds[file] ?? average;
  const machines = Array.from({ length: total }, () => ({ load: 0, files: [] as string[] }));
  // Ties by name, so every machine works out the same split.
  for (const file of [...files].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : 1))) {
    const next = machines.reduce((least, machine) => (machine.load < least.load ? machine : least));
    next.load += cost(file);
    next.files.push(file);
  }
  return machines[shard - 1].files;
}
