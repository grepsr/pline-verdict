// Loads the built package the way an ES-module consumer does, through the
// `exports` map, and checks it against the golden fixtures.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as plineVerdict from '@pline/pline-verdict';

const { exports: expectedExports } = JSON.parse(
  readFileSync(new URL('./expected-exports.json', import.meta.url), 'utf8'),
);
// Shared with the Python package: the repository's golden fixtures and their verdicts.
const { cases } = JSON.parse(
  readFileSync(new URL('../../../fixtures/expected.json', import.meta.url), 'utf8'),
);

assert.deepEqual(Object.keys(plineVerdict).sort(), expectedExports);

for (const { fixture, status, expected } of cases) {
  const html = readFileSync(
    new URL(`../../../fixtures/html/${fixture}.html`, import.meta.url),
    'utf8',
  );
  const result = plineVerdict.checkScrapeValidity({ status, html });
  for (const [field, value] of Object.entries(expected)) {
    assert.equal(result[field], value, `${fixture}: ${field}`);
  }
}

console.log(`ESM smoke test passed on Node ${process.versions.node} (${cases.length} fixtures)`);
