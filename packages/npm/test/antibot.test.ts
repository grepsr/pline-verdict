// Anti-bot detection.

import { describe, expect, it } from 'vitest';

import { EXPLICIT_BLOCK, isAntibotResponse, isChallengeRedirect } from '../src/antibot.js';
import { utf8ByteLength } from '../src/support/text.js';

import { DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES } from '../src/support/options.js';

/** The same value as `REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS` in src/antibot.ts, which is private. */
const REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS = 100_000;

/** An interstitial whose head holds only the challenge loader, over an obfuscated body. */
function loaderOnlyInterstitial(bodyBytes: number): string {
  return `
    <!DOCTYPE html>
    <html>
        <head>
            <script type="text/javascript" src="https://www.example.com/.humbucker/clients/browser.js?client=hb-challenge&amp;v=1"></script>
        </head>
        <body><script type="text/javascript">(function(){var a="${'x'.repeat(bodyBytes)}";})()</script></body>
    </html>`;
}

function imageCaptchaPage(audioBase64Bytes: number): string {
  return `<!DOCTYPE html><html><head><script type="text/javascript">window["bobcmn"] = "...";</script><script type="text/javascript" src="/TSPD/080512577aab2000?type=5"></script></head><body>
This question is for testing whether you are a human visitor and to prevent automated spam submission.
<br><img src="data:image/png;base64,R0lGODdh" alt="Red dot" /> <audio id="captcha_audio"> <source src="data:audio/mpeg;base64,${'A'.repeat(audioBase64Bytes)}"></audio>
<b>What code is in the image?</b><input type = "text" id="ans" name = "answer" value = "" /><button id="jar" type="button">submit</button>
Your support ID is: 10364057429326197528.</body></html>`;
}

describe('isAntibotResponse', () => {
  it('blocks a bare blocking status', () => {
    expect(isAntibotResponse(403, '<html>blocked</html>')).toBe(true);
    expect(isAntibotResponse(200, '<html>ok</html>')).toBe(false);
  });

  it('blocks an empty 2xx body', () => {
    expect(isAntibotResponse(200, '   \n  ')).toBe(true);
  });

  it('detects a challenge form', () => {
    const html = `<html><body><form id="challenge-form" action="/cdn-cgi/challenge-platform/"></form></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(true);
  });

  it('detects a small 403 wait page', () => {
    const html = `<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title><meta name="robots" content="noindex,nofollow"></head><body><div class="main-content">Enable JavaScript and cookies to continue</div></body></html>`;
    expect(isAntibotResponse(403, html)).toBe(true);
  });

  it('does not treat a challenge-platform script on a real 200 page as a challenge', () => {
    const html = `<html><body><main><h1>Products</h1>${'<article>Real product content</article>'.repeat(6_000)}</main><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(false);
  });

  it('detects a challenge iframe on a 403', () => {
    const html = `<html><body><iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=abc"></iframe></body></html>`;
    expect(isAntibotResponse(403, html)).toBe(true);
  });

  it('ignores a passive challenge iframe on a rendered 200 page', () => {
    const html = `<html><body><main><h1>Directory</h1><p>Loaded content.</p><iframe src="https://geo.captcha-delivery.com/interstitial/?initialCid=abc"></iframe></main></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(false);
  });

  it('detects a device-check interstitial served as 200', () => {
    const html = `<html lang="de"><head><title>example</title></head><body><script data-cfasync="false">var dd={'rt':'i','cid':'AHrlqAA','host':'geo.captcha-delivery.com'}</script><script data-cfasync="false" src="https://ct.captcha-delivery.com/i.js"></script><iframe src="https://geo.captcha-delivery.com/interstitial/?initialCid=AHrlqAA&hash=F366" title="DataDome Device Check" width="100%" height="100%"></iframe></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(true);
  });

  it('lets a large real page through despite a blocking status', () => {
    const big = `<html><body>${'x'.repeat(150_000)}</body></html>`;
    expect(isAntibotResponse(403, big)).toBe(false);
  });

  it('lets a medium public page without markers through despite a blocking status', () => {
    const items = Array.from(
      { length: 650 },
      (_, i) => `<li><a href="/guide/${i}">Chemicals and Bioassays ${i}</a></li>`,
    ).join('');
    const html = `<html><body><h1>Reference Guide</h1><ul>${items}</ul></body></html>`;

    expect(utf8ByteLength(html)).toBeGreaterThanOrEqual(DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES);
    expect(utf8ByteLength(html)).toBeLessThan(REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS);
    expect(isAntibotResponse(403, html)).toBe(false);
  });

  it('still detects an access-denied page of medium size', () => {
    const body = 'Access Denied. The requested URL was rejected. Reference #18.abc123';
    const html = `<html><head><title>Access Denied</title></head><body>${'x'.repeat(DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES)}${body}</body></html>`;
    expect(isAntibotResponse(403, html)).toBe(true);
  });

  it('detects an access-denied page served as 200', () => {
    const html =
      '<html><head><title>Access Denied</title></head><body>The requested URL was rejected. Reference #18.abc123</body></html>';
    expect(isAntibotResponse(200, html)).toBe(true);
  });

  it('detects bare challenge markers', () => {
    expect(isAntibotResponse(200, '<div class=px-captcha></div>')).toBe(true);
    expect(isAntibotResponse(200, 'Incapsula incident ID 1234')).toBe(true);
  });

  it('detects a loader-only interstitial on a 200 even when it is large', () => {
    // The real interstitial is ~590 KB of obfuscated script, well past the passive-marker bypass size.
    for (const bodyBytes of [1_000, 600_000]) {
      expect(isAntibotResponse(200, loaderOnlyInterstitial(bodyBytes))).toBe(true);
    }
  });

  it('does not detect the interstitial loader on a real page', () => {
    const html = `<html><head><title>Sale Transactions</title><script src="/.humbucker/clients/browser.js?client=hb-challenge"></script></head><body><table><tr><td>Harbour District</td></tr></table></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(false);
  });

  it('detects an image CAPTCHA on a 200 even when it is large', () => {
    // The inline base64 audio pushes the real page past the passive-marker bypass size, where
    // the bare /TSPD/ loader alone is skipped.
    for (const audioBytes of [1_000, 150_000]) {
      expect(isAntibotResponse(200, imageCaptchaPage(audioBytes))).toBe(true);
    }
  });

  it('does not detect CAPTCHA help text on an ordinary form', () => {
    // A site's own contact form can carry the same help text and audio id, but without the
    // CAPTCHA loader it is the page the caller asked for, not an interstitial.
    const html = `<html><head><title>Contact us</title></head><body><form><label>Name</label><input name="name"><p>This question is for testing whether you are a human visitor and to prevent automated spam submission.</p><audio id="captcha_audio"></audio><button>Send</button></form></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(false);
  });

  it('does not detect a passive loader on a large real page', () => {
    const html = `<html><head><script src="/TSPD/080512577aab2000?type=5"></script></head><body><main>${'<p>Product listing</p>'.repeat(6_000)}</main></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(false);
  });

  it('detects a challenge script path on a blocking status', () => {
    const html = `<html><head><script src="/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?x-kpsdk-im=abc"></script></head></html>`;
    expect(isAntibotResponse(429, html)).toBe(true);
  });

  it('detects a client-challenge interstitial served as 200', () => {
    const html = `<!DOCTYPE html><html lang="en"><head><link href="/_fs-ch-1T1wmsGaOgGaSxcX/assets/styles.css" rel="stylesheet" /><title>Client Challenge</title></head><body><noscript><span>JavaScript is disabled in your browser.</span><p>Please enable JavaScript to proceed.</p></noscript><div id="loading-error" role="alert">A required part of this site couldn't load. This may be due to a browser extension, network issues, or browser settings. Please check your connection, disable any ad blockers, or try using a different browser.</div><script>loadScript('/_fs-ch-1T1wmsGaOgGaSxcX/errors.js');</script></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(true);
  });

  it('detects a site-owner block page served as 200', () => {
    const html =
      '<html><head><title>example.com</title></head><body><h1>Your access to this site has been limited by the site owner</h1><p>If you think you have been blocked in error, contact the owner of this site for assistance.</p><p>This response was generated by Wordfence.</p></body></html>';
    expect(isAntibotResponse(200, html)).toBe(true);
  });

  it('detects a firewall-rule block page served as 200', () => {
    const html = `<!DOCTYPE html><html><head><title>Access denied | example.com used Cloudflare to restrict access</title></head><body><div id="cf-error-details"><h1>Access denied</h1><span>Error code 1020</span><p>You do not have access to example.com.</p></div></body></html>`;
    expect(isAntibotResponse(200, html)).toBe(true);
  });

  it('detects CAPTCHA walls served as 200', () => {
    const recaptcha = `<html><head><script src="https://www.google.com/recaptcha/api.js" async defer></script></head><body><h1>Please verify you are a human</h1><form method="post"><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Continue</button></form></body></html>`;
    expect(isAntibotResponse(200, recaptcha)).toBe(true);
    const hcaptcha = `<html><head><script src="https://js.hcaptcha.com/1/api.js" async defer></script></head><body><h1>One more step</h1><p>Please complete the security check to access example.com</p><div class="h-captcha" data-sitekey="10000000"></div></body></html>`;
    expect(isAntibotResponse(200, hcaptcha)).toBe(true);
  });

  it('does not treat a CAPTCHA widget on a site form as a wall', () => {
    // A short contact form: the widget, but no prompt to prove you are human.
    const contact = `<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body><h1>Contact us</h1><form><label>Name</label><input><label>Message</label><textarea></textarea><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Send</button></form></body></html>`;
    expect(isAntibotResponse(200, contact)).toBe(false);

    // A content page whose form carries the widget and the same prompt.
    const article =
      '<p>The county assessor publishes parcel values every spring and the appeal window stays open for thirty days.</p>'.repeat(
        10,
      );
    const page = `<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body><h1>Appeals</h1>${article}<form><p>Please verify you are a human.</p><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Submit appeal</button></form></body></html>`;
    expect(isAntibotResponse(200, page)).toBe(false);
  });

  it('does not detect passive loaders on real pages', () => {
    const content =
      '<p>The county assessor publishes parcel values every spring and the appeal window stays open for thirty days.</p>'.repeat(
        6,
      );
    for (const loader of [
      `<script src="/TSPD/08e1b5?type=7"></script>`,
      `<script src="https://abc.edge.sdk.awswaf.com/abc/def/challenge.js" defer></script><script>AwsWafIntegration.saveReferrer();</script>`,
      `<script>window.KPSDK={};</script>`,
    ]) {
      const html = `<html><head>${loader}</head><body><h1>Property search</h1>${content}</body></html>`;
      expect(utf8ByteLength(html)).toBeLessThan(REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS);
      expect(isAntibotResponse(200, html), loader).toBe(false);
    }
  });

  it('still detects challenge pages built on a passive loader', () => {
    const f5 = `<html><head><script type="text/javascript">window["bobcmn"]="1111";</script><script type="text/javascript" src="/TSPD/08e1b5?type=7"></script><noscript>Please enable JavaScript to view the page content.<br/>Your support ID is: 1036405742.</noscript></head><body></body></html>`;
    expect(isAntibotResponse(200, f5)).toBe(true);
    const aws = `<html><head><script src="https://token.awswaf.com/abc/challenge.js"></script><script>AwsWafIntegration.checkForceRefresh().then(() => window.location.reload(true));</script></head><body><div id="challenge-container"></div></body></html>`;
    expect(isAntibotResponse(200, aws)).toBe(true);
  });

  it('does not read "Access Denied" or a reference number on a real page as a block', () => {
    const content =
      '<p>Routers refuse a connection when the password stored on the device is out of date.</p>'.repeat(
        6,
      );
    const article = `<html><head><title>Access Denied: fixing Wi-Fi errors</title></head><body><h1>Access Denied: fixing Wi-Fi errors</h1>${content}</body></html>`;
    expect(isAntibotResponse(200, article)).toBe(false);
    const ticket = `<html><head><title>Your ticket</title></head><body><h1>Your ticket</h1><p>Reference # 12345 was opened on 4 December.</p>${content}</body></html>`;
    expect(isAntibotResponse(200, ticket)).toBe(false);

    const edgeReference =
      "<html><body><h1>Access Denied</h1>You don't have permission to access this server.<p>Reference #18.9c2f1402.1733300000.1a2b3c</p></body></html>";
    expect(isAntibotResponse(200, edgeReference)).toBe(true);
  });

  it('detects an enable-JavaScript retry page', () => {
    const html = `<title>Google Search</title><a href="/httpservice/retry/enablejs">click</a><script>var x='SG_REL'</script>`;
    expect(isAntibotResponse(200, html)).toBe(true);
  });
});

describe('isChallengeRedirect', () => {
  it('detects redirects that land on a challenge URL', () => {
    expect(
      isChallengeRedirect(307, 'https://geo.captcha-delivery.com/interstitial/?initialCid=abc'),
    ).toBe(true);
    expect(isChallengeRedirect(302, 'https://example.com/_sec/cp_challenge/foo')).toBe(true);
    expect(isChallengeRedirect(307, 'https://example.com/normal-redirect')).toBe(false);
  });

  it('only reads the final URL on a redirect status', () => {
    const challengeUrl = 'https://geo.captcha-delivery.com/interstitial/?initialCid=abc';
    expect(isChallengeRedirect(200, challengeUrl)).toBe(false);
    expect(isChallengeRedirect(307, null)).toBe(false);
    expect(isChallengeRedirect(307, undefined)).toBe(false);
  });
});

describe('explicit block wording', () => {
  it('covers every branch', () => {
    for (const marker of [
      'captcha',
      'challenge',
      'access denied',
      'request was rejected',
      'verify human',
      'incident id',
      'validatecaptcha',
      'cf_chl',
      'challenge-form',
      'sec-cpt',
      'sec-if-cpt',
      'bm-verify',
      '_incapsula_resource',
      'px-captcha',
      'dd-captcha-container',
      'awswaf',
    ]) {
      expect(EXPLICIT_BLOCK.test(marker), marker).toBe(true);
    }
  });
});

describe('unknown status', () => {
  it('skips the rules that need a status', () => {
    // No status: an empty body is not provably a 2xx soft block.
    expect(isAntibotResponse(null, '   ')).toBe(false);
    expect(isAntibotResponse(null, '<div class=px-captcha></div>')).toBe(true);
    expect(isAntibotResponse(null, '<html>ok</html>')).toBe(false);
  });
});

describe('antibotStatusBypassMinBytes', () => {
  const mediumPage = `<html><body><h1>Guide</h1>${'<p>Public reference text.</p>'.repeat(400)}</body></html>`;

  it('moves the size at which a blocking status is judged by its body', () => {
    expect(utf8ByteLength(mediumPage)).toBeLessThan(DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES);
    expect(isAntibotResponse(403, mediumPage)).toBe(true);
    expect(isAntibotResponse(403, mediumPage, { antibotStatusBypassMinBytes: 5_000 })).toBe(false);
    expect(
      isAntibotResponse(403, `<html><body>${'x'.repeat(150_000)}</body></html>`, {
        antibotStatusBypassMinBytes: 1_000_000,
      }),
    ).toBe(true);
  });

  it('measures the body in UTF-8 bytes', () => {
    // 4,000 three-byte characters: 4,000 UTF-16 units but 12,000 bytes.
    const cjkPage = `<html><body><p>${'情'.repeat(4_000)}</p></body></html>`;
    expect(cjkPage.length).toBeLessThan(10_000);
    expect(isAntibotResponse(403, cjkPage, { antibotStatusBypassMinBytes: 10_000 })).toBe(false);
  });

  it('rejects a value that is not a non-negative integer', () => {
    for (const invalid of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => isAntibotResponse(200, 'ok', { antibotStatusBypassMinBytes: invalid })).toThrow(
        RangeError,
      );
    }
  });
});
