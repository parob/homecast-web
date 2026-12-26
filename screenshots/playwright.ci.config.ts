import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import base from './playwright.config';
import { shardFiles } from './shards';

const port = Number(process.env.PLAYWRIGHT_PORT ?? 8098);

// Only picture-only files are excluded.
const PICTURES_ONLY = [
  'capture.spec.ts',
  // Writes the blog posts' images (its own config and port, run by hand).
  'blog.spec.ts',
  'header-control-chrome.spec.ts',
  'issue-181-status.spec.ts',
  'report-sheet.spec.ts',
];

// SPEC_SHARD=2/4 runs the second of four parts. Unset, everything runs.
const here = path.dirname(fileURLToPath(import.meta.url));
const [shard, shards] = (process.env.SPEC_SHARD ?? '1/1').split('/').map(Number);
const specs = shardFiles(
  readdirSync(here).filter(file => file.endsWith('.spec.ts') && !PICTURES_ONLY.includes(file)),
  JSON.parse(readFileSync(path.join(here, 'spec-seconds.json'), 'utf8')),
  shard, shards,
);

// Functional and rendered-geometry regressions. Marketing captures remain in
// the full screenshot suite and do not need regenerating on every commit.
export default defineConfig({
  ...base,
  // New functional specs run automatically; a whitelist let existing guards
  // silently fall out of CI (#146).
  testMatch: specs.map(file => `**/${file}`),
  projects: base.projects?.filter(project => project.name !== 'ipad-screenshots'),
  // Picture-only cases in otherwise functional files remain hand-run.
  grepInvert: /\bcapture$/,
  workers: 2,
  use: {
    ...base.use,
    baseURL: `http://localhost:${port}`,
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    ...base.webServer,
    command: `npm run dev -- --host 127.0.0.1 --port ${port} --strictPort`,
    port,
    reuseExistingServer: false,
  },
});
