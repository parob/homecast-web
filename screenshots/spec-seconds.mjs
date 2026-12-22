// The seconds each spec file took, from Playwright's JSON report. See shards.ts.
import { readFileSync } from 'node:fs';

const seconds = {};
const visit = (suite, file) => {
  for (const inner of suite.suites ?? []) visit(inner, file);
  for (const spec of suite.specs ?? []) {
    for (const result of spec.tests.flatMap(test => test.results)) seconds[file] = (seconds[file] ?? 0) + result.duration / 1000;
  }
};
for (const suite of JSON.parse(readFileSync(process.argv[2], 'utf8')).suites) visit(suite, suite.file);
console.log(JSON.stringify(Object.fromEntries(
  Object.entries(seconds).sort(([a], [b]) => (a < b ? -1 : 1)).map(([file, total]) => [file, Math.ceil(total)]),
), null, 2));
