// Loads the built package the way a CommonJS consumer does, through the
// `exports` map, and checks it against the golden fixtures.
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const plineVerdict = require('@pline/pline-verdict');
const { exports: expectedExports } = require('./expected-exports.json');
// Shared with the Python package: the repository's golden fixtures and their verdicts.
const { cases } = require('../../../fixtures/expected.json');

assert.deepEqual(Object.keys(plineVerdict).sort(), expectedExports);

for (const { fixture, status, expected } of cases) {
  const html = readFileSync(
    path.join(__dirname, '..', '..', '..', 'fixtures', 'html', `${fixture}.html`),
    'utf8',
  );
  const result = plineVerdict.checkScrapeValidity({ status, html });
  for (const [field, value] of Object.entries(expected)) {
    assert.equal(result[field], value, `${fixture}: ${field}`);
  }
}

console.log(`CJS smoke test passed on Node ${process.versions.node} (${cases.length} fixtures)`);
