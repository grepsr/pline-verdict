// The content-extractor second opinion on sparse pages.

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { extractionFindsNoOwnText } from '../../src/strategy/extraction.js';
import { checkScrapeValidity } from '../../src/index.js';
import { htmlSuggestsJsShell } from '../../src/strategy/shell.js';

describe('extraction second opinion', () => {
  // Sparse shells the markup rules cannot place: a custom element mount, one or
  // two scripts, or only nav and footer chrome around an empty container.
  it('flags sparse shells with no text beyond their title', () => {
    const shells = [
      `<!DOCTYPE html><html><head><title>Dashboard | Acme</title><script type="module" src="/main.js"></script></head><body><acme-app></acme-app></body></html>`,
      `<!DOCTYPE html><html><head><title>Flights from London to Paris | FlyCo</title><meta name="description" content="Compare cheap flights from London to Paris."></head><body><div id="main-app"><div class="spinner"></div></div><script src="/vendor.js"></script><script src="/bundle.js"></script></body></html>`,
      `<!DOCTYPE html><html><head><title>Acme Portal</title><script src="/runtime.js"></script></head><body><nav><a href="/">Home</a> <a href="/about">About</a> <a href="/contact">Contact</a></nav><div class="page"></div><footer>© 2026 Acme Inc. All rights reserved. Privacy policy · Terms of use</footer></body></html>`,
    ];
    for (const shell of shells) {
      expect(htmlSuggestsJsShell(shell), shell).toBe(true);
      expect(extractionFindsNoOwnText(shell), shell).toBe(true);
    }
  });

  it('keeps tiny real pages that say something of their own', () => {
    const pages = [
      `<html><head><title>Status</title><script src="/s.js"></script></head><body><p>OK</p></body></html>`,
      `<!DOCTYPE html><html><head><title>Unsubscribed</title><script src="/s.js"></script></head><body><h1>You have been unsubscribed</h1><p>You will no longer receive these emails.</p></body></html>`,
      `<!DOCTYPE html><html><head><title>Acme Portal</title><script src="/runtime.js"></script></head><body><nav><a href="/">Home</a> <a href="/about">About</a></nav><main><p>Your order 1234 has shipped.</p></main><footer>© 2026 Acme Inc.</footer></body></html>`,
      `<!DOCTYPE html><html><head><title>Opening hours</title><script src="/s.js"></script></head><body><div class="cookie">We use cookies. Accept all | Privacy policy</div><main><h1>Opening hours</h1><p>Mon-Fri 9:00-17:00. Closed on weekends.</p></main><footer>© 2026 Shop</footer></body></html>`,
    ];
    for (const page of pages) {
      expect(htmlSuggestsJsShell(page), page).toBe(false);
      expect(extractionFindsNoOwnText(page), page).toBe(false);
    }
  });

  it('sees through a title repeated with no space between copies', () => {
    // With no body text the extractor returns the text of <html>, <head> and
    // <title> back to back: "Acme PortalAcme PortalAcme Portal".
    const shell = `<html><head><title>Acme Portal</title></head><body><div id="shell"></div><script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(shell)).toBe(true);
  });

  it('counts text outside paragraphs as the page’s own', () => {
    const page = `<html><head><title>Acme Portal</title></head><body><div>Maintenance tonight</div><script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(page)).toBe(false);
  });

  it('treats the meta description and site name as already known', () => {
    const shell = `<html><head><title>Fares</title><meta property="og:site_name" content="FlyCo"><meta name="description" content="Compare cheap flights."></head><body><div>FlyCo</div><div>Compare cheap flights.</div><script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(shell)).toBe(true);
  });

  it('treats a title cut down by the extractor as known in full', () => {
    // The extractor's title drops the part after the separator, so only the raw
    // <title> makes "Open roles" known.
    const html = `<html><head><title>Project Manager : Open roles</title></head><body><span>Open roles.</span><script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(html)).toBe(true);
  });

  it('skips a paragraph whose parent is boilerplate', () => {
    // Were the menu paragraph scraped, it alone would be the content and the
    // page would look empty; skipping it lets the <div> text be read instead.
    const page = `<html><head><title>Acme</title></head><body><ul><li class="menu-item"><p>Acme</p></li></ul><div>Maintenance tonight</div><script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(page)).toBe(false);
  });

  it('ignores boilerplate containers when scraping paragraphs', () => {
    const shell = `<html><head><title>Acme</title></head><body><div class="cookie-notice"><p>We value your privacy.</p></div><ul><li class="menu-item"><p>Pricing</p></li></ul><script src="/a.js"></script></body></html>`;
    // The cookie <div> is cleaned away. The menu paragraph is discarded with its
    // <li>, but its text still shows up once the whole document is read.
    expect(extractionFindsNoOwnText(shell)).toBe(false);
    const hiddenOnly = `<html><head><title>Acme</title></head><body><div class="cookie-notice"><p>We value your privacy.</p></div><script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(hiddenOnly)).toBe(true);
  });

  it('reads article text published as JSON-LD', () => {
    const articleBody =
      'The council approved the new budget on Tuesday after a long debate. '.repeat(3);
    const page = `<html><head><title>Budget</title><script type="application/ld+json">{"@type":"NewsArticle","headline":"Budget","articleBody":${JSON.stringify(articleBody)}}</script></head><body><div id="shell"></div></body></html>`;
    expect(extractionFindsNoOwnText(page)).toBe(false);
  });

  it('does not let text hidden in <noscript> or scripts count', () => {
    const shell = `<html><head><title>Acme</title></head><body><noscript>Please enable JavaScript to use this application.</noscript><script>var message = "Loading the dashboard";</script></body></html>`;
    expect(extractionFindsNoOwnText(shell)).toBe(true);
  });

  it('removes the text trailing a cleaned element along with it', () => {
    // "tail" text after </footer> goes with the footer; text before it stays.
    const tailOnly = `<html><head><title>Acme</title></head><body><footer>Legal</footer>trailing words<div></div><script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(tailOnly)).toBe(true);
    const leading = `<html><head><title>Acme</title></head><body>leading words<footer>Legal</footer><script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(leading)).toBe(false);
  });

  it('copes with markup nested far deeper than a call stack allows', () => {
    // rs-trafilatura is slow on very deep nesting (tens of seconds at 20,000
    // levels), so the test stays at a depth that runs quickly.
    const depth = 2_000;
    const nested = `<html><head><title>Deep</title></head><body>${'<div>'.repeat(depth)}${'</div>'.repeat(depth)}<script src="/a.js"></script></body></html>`;
    expect(extractionFindsNoOwnText(nested)).toBe(true);
  });
});

// Pages where text the extractor keeps decides the answer.
describe('text the extractor keeps', () => {
  const fixture = (name: string): string =>
    readFileSync(new URL(`../../../../fixtures/html/${name}.html`, import.meta.url), 'utf8');

  it('counts <noscript> and cookie-banner text the extractor keeps as the page’s own', () => {
    expect(
      extractionFindsNoOwnText('<noscript>Please enable JavaScript to use this application.'),
    ).toBe(false);
    expect(
      extractionFindsNoOwnText('<div class="cookie">We use cookies. Accept all | Privacy policy'),
    ).toBe(false);
  });

  it('accepts a real page whose links sit inside an unclosed <noscript>', () => {
    const result = checkScrapeValidity({ status: 200, html: fixture('unclosed-noscript-page') });
    expect(result.isJsShell).toBe(false);
    expect(result.isWin).toBe(true);
  });

  it('rejects a shell whose only text sits inside unclosed <noscript> notices', () => {
    const result = checkScrapeValidity({ status: 200, html: fixture('unclosed-noscript-shell') });
    expect(result.isJsShell).toBe(true);
    expect(result.isWin).toBe(false);
  });
});
