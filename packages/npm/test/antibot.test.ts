// Anti-bot detection.

import { describe, expect, it } from 'vitest';

import {
  EXPLICIT_BLOCK,
  getAntibotReason,
  getAntibotReasonForResponse,
  isAntibotResponse,
} from '../src/antibot.js';
import { utf8ByteLength } from '../src/support/text.js';

import { DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES } from '../src/support/options.js';

/** The same value as `REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS` in src/antibot.ts, which is private. */
const REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS = 100_000;

/** An interstitial whose head holds only the challenge loader, over an obfuscated body. */
function humbuckerInterstitial(bodyBytes: number): string {
  return `
    <!DOCTYPE html>
    <html>
        <head>
            <script type="text/javascript" src="https://www.example.com/.humbucker/clients/browser.js?client=hb-challenge&amp;v=1"></script>
        </head>
        <body><script type="text/javascript">(function(){var a="${'x'.repeat(bodyBytes)}";})()</script></body>
    </html>`;
}

function f5ImageCaptchaPage(audioBase64Bytes: number): string {
  return `<!DOCTYPE html><html><head><script type="text/javascript">window["bobcmn"] = "...";</script><script type="text/javascript" src="/TSPD/080512577aab2000?type=5"></script></head><body>
This question is for testing whether you are a human visitor and to prevent automated spam submission.
<br><img src="data:image/png;base64,R0lGODdh" alt="Red dot" /> <audio id="captcha_audio"> <source src="data:audio/mpeg;base64,${'A'.repeat(audioBase64Bytes)}"></audio>
<b>What code is in the image?</b><input type = "text" id="ans" name = "answer" value = "" /><button id="jar" type="button">submit</button>
Your support ID is: 10364057429326197528.</body></html>`;
}

describe('getAntibotReason', () => {
  it('reports a bare blocking status', () => {
    expect(getAntibotReason(403, '<html>blocked</html>')).toBe('http_status:403');
    expect(getAntibotReason(200, '<html>ok</html>')).toBeNull();
  });

  it('reports an empty 2xx body as a soft block', () => {
    expect(getAntibotReason(200, '   \n  ')).toBe('empty_body');
  });

  it('detects a Cloudflare challenge form', () => {
    const html = `<html><body><form id="challenge-form" action="/cdn-cgi/challenge-platform/"></form></body></html>`;
    expect(getAntibotReason(200, html)).toBe('challenge:cloudflare');
  });

  it('names Cloudflare on a small 403 wait page', () => {
    const html = `<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title><meta name="robots" content="noindex,nofollow"></head><body><div class="main-content">Enable JavaScript and cookies to continue</div></body></html>`;
    expect(getAntibotReason(403, html)).toBe('challenge:cloudflare');
  });

  it('does not treat the Cloudflare JSD script on a real 200 page as a challenge', () => {
    const html = `<html><body><main><h1>Products</h1>${'<article>Real product content</article>'.repeat(6_000)}</main><script src="/cdn-cgi/challenge-platform/scripts/jsd/main.js"></script></body></html>`;
    expect(getAntibotReason(200, html)).toBeNull();
  });

  it('detects a DataDome captcha-delivery iframe on a 403', () => {
    const html = `<html><body><iframe src="https://geo.captcha-delivery.com/captcha/?initialCid=abc"></iframe></body></html>`;
    expect(getAntibotReason(403, html)).toBe('challenge:datadome');
  });

  it('ignores a passive DataDome iframe on a rendered 200 page', () => {
    const html = `<html><body><main><h1>Directory</h1><p>Loaded content.</p><iframe src="https://geo.captcha-delivery.com/interstitial/?initialCid=abc"></iframe></main></body></html>`;
    expect(getAntibotReason(200, html)).toBeNull();
  });

  it('detects the DataDome device-check interstitial served as 200', () => {
    const html = `<html lang="de"><head><title>example</title></head><body><script data-cfasync="false">var dd={'rt':'i','cid':'AHrlqAA','host':'geo.captcha-delivery.com'}</script><script data-cfasync="false" src="https://ct.captcha-delivery.com/i.js"></script><iframe src="https://geo.captcha-delivery.com/interstitial/?initialCid=AHrlqAA&hash=F366" title="DataDome Device Check" width="100%" height="100%"></iframe></body></html>`;
    expect(getAntibotReason(200, html)).toBe('challenge:datadome');
  });

  it('lets a large real page through despite a blocking status', () => {
    const big = `<html><body>${'x'.repeat(150_000)}</body></html>`;
    expect(getAntibotReason(403, big)).toBeNull();
  });

  it('lets a medium public page without markers through despite a blocking status', () => {
    const items = Array.from(
      { length: 650 },
      (_, i) => `<li><a href="/guide/${i}">Chemicals and Bioassays ${i}</a></li>`,
    ).join('');
    const html = `<html><body><h1>Reference Guide</h1><ul>${items}</ul></body></html>`;

    expect(utf8ByteLength(html)).toBeGreaterThanOrEqual(DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES);
    expect(utf8ByteLength(html)).toBeLessThan(REAL_CONTENT_MIN_SIZE_FOR_STATUS_BYPASS);
    expect(getAntibotReason(403, html)).toBeNull();
  });

  it('still detects an access-denied page of medium size', () => {
    const body = 'Access Denied. The requested URL was rejected. Reference #18.abc123';
    const html = `<html><head><title>Access Denied</title></head><body>${'x'.repeat(DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES)}${body}</body></html>`;
    expect(getAntibotReason(403, html)).toBe('challenge:akamai');
  });

  it('detects an Akamai access-denied page served as 200', () => {
    const html =
      '<html><head><title>Access Denied</title></head><body>The requested URL was rejected. Reference #18.abc123</body></html>';
    expect(getAntibotReason(200, html)).toBe('challenge:akamai');
  });

  it('detects PerimeterX and Imperva markers', () => {
    expect(getAntibotReason(200, '<div class=px-captcha></div>')).toBe('challenge:perimeterx');
    expect(getAntibotReason(200, 'Incapsula incident ID 1234')).toBe('challenge:imperva');
  });

  it('detects the humbucker interstitial on a 200 even when it is large', () => {
    // The real interstitial is ~590 KB of obfuscated script, well past the passive-marker bypass size.
    for (const bodyBytes of [1_000, 600_000]) {
      expect(getAntibotReason(200, humbuckerInterstitial(bodyBytes))).toBe('challenge:humbucker');
    }
  });

  it('does not detect the humbucker loader on a real page', () => {
    const html = `<html><head><title>Sale Transactions</title><script src="/.humbucker/clients/browser.js?client=hb-challenge"></script></head><body><table><tr><td>Harbour District</td></tr></table></body></html>`;
    expect(getAntibotReason(200, html)).toBeNull();
  });

  it('detects the F5 image CAPTCHA on a 200 even when it is large', () => {
    // The inline base64 audio pushes the real page past the passive-marker bypass size, where
    // the bare /TSPD/ loader alone is skipped.
    for (const audioBytes of [1_000, 150_000]) {
      expect(getAntibotReason(200, f5ImageCaptchaPage(audioBytes))).toBe('challenge:f5_shape');
    }
  });

  it('does not detect CAPTCHA help text on an ordinary form', () => {
    // A site's own contact form can carry the same help text and audio id, but without the F5
    // loader it is the page the caller asked for, not an interstitial.
    const html = `<html><head><title>Contact us</title></head><body><form><label>Name</label><input name="name"><p>This question is for testing whether you are a human visitor and to prevent automated spam submission.</p><audio id="captcha_audio"></audio><button>Send</button></form></body></html>`;
    expect(getAntibotReason(200, html)).toBeNull();
  });

  it('does not detect the F5 loader on a large real page', () => {
    const html = `<html><head><script src="/TSPD/080512577aab2000?type=5"></script></head><body><main>${'<p>Product listing</p>'.repeat(6_000)}</main></body></html>`;
    expect(getAntibotReason(200, html)).toBeNull();
  });

  it('detects the Kasada ips.js path', () => {
    const html = `<html><head><script src="/149e9513-01fa-4fb0-aad4-566afd725d1b/2d206a39-8ed7-437e-a3be-862e0f06eea3/ips.js?x-kpsdk-im=abc"></script></head></html>`;
    expect(getAntibotReason(429, html)).toBe('challenge:kasada');
  });

  it('detects a client-challenge interstitial served as 200', () => {
    const html = `<!DOCTYPE html><html lang="en"><head><link href="/_fs-ch-1T1wmsGaOgGaSxcX/assets/styles.css" rel="stylesheet" /><title>Client Challenge</title></head><body><noscript><span>JavaScript is disabled in your browser.</span><p>Please enable JavaScript to proceed.</p></noscript><div id="loading-error" role="alert">A required part of this site couldn't load. This may be due to a browser extension, network issues, or browser settings. Please check your connection, disable any ad blockers, or try using a different browser.</div><script>loadScript('/_fs-ch-1T1wmsGaOgGaSxcX/errors.js');</script></body></html>`;
    expect(getAntibotReason(200, html)).toBe('challenge:client_challenge');
  });

  it('detects a Wordfence block page served as 200', () => {
    const html =
      '<html><head><title>example.com</title></head><body><h1>Your access to this site has been limited by the site owner</h1><p>If you think you have been blocked in error, contact the owner of this site for assistance.</p><p>This response was generated by Wordfence.</p></body></html>';
    expect(getAntibotReason(200, html)).toBe('challenge:wordfence');
  });

  it('detects a Cloudflare 1020 block page served as 200', () => {
    const html = `<!DOCTYPE html><html><head><title>Access denied | example.com used Cloudflare to restrict access</title></head><body><div id="cf-error-details"><h1>Access denied</h1><span>Error code 1020</span><p>You do not have access to example.com.</p></div></body></html>`;
    expect(getAntibotReason(200, html)).toBe('challenge:cloudflare');
  });

  it('detects CAPTCHA walls served as 200', () => {
    const recaptcha = `<html><head><script src="https://www.google.com/recaptcha/api.js" async defer></script></head><body><h1>Please verify you are a human</h1><form method="post"><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Continue</button></form></body></html>`;
    expect(getAntibotReason(200, recaptcha)).toBe('challenge:recaptcha');
    const hcaptcha = `<html><head><script src="https://js.hcaptcha.com/1/api.js" async defer></script></head><body><h1>One more step</h1><p>Please complete the security check to access example.com</p><div class="h-captcha" data-sitekey="10000000"></div></body></html>`;
    expect(getAntibotReason(200, hcaptcha)).toBe('challenge:hcaptcha');
  });

  it('does not treat a CAPTCHA widget on a site form as a wall', () => {
    // A short contact form: the widget, but no prompt to prove you are human.
    const contact = `<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body><h1>Contact us</h1><form><label>Name</label><input><label>Message</label><textarea></textarea><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Send</button></form></body></html>`;
    expect(getAntibotReason(200, contact)).toBeNull();

    // A content page whose form carries the widget and the same prompt.
    const article =
      '<p>The county assessor publishes parcel values every spring and the appeal window stays open for thirty days.</p>'.repeat(
        10,
      );
    const page = `<html><head><script src="https://www.google.com/recaptcha/api.js"></script></head><body><h1>Appeals</h1>${article}<form><p>Please verify you are a human.</p><div class="g-recaptcha" data-sitekey="6Lc"></div><button>Submit appeal</button></form></body></html>`;
    expect(getAntibotReason(200, page)).toBeNull();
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
      expect(getAntibotReason(200, html), loader).toBeNull();
    }
  });

  it('still detects the challenge pages of passive-loader providers', () => {
    const f5 = `<html><head><script type="text/javascript">window["bobcmn"]="1111";</script><script type="text/javascript" src="/TSPD/08e1b5?type=7"></script><noscript>Please enable JavaScript to view the page content.<br/>Your support ID is: 1036405742.</noscript></head><body></body></html>`;
    expect(getAntibotReason(200, f5)).toBe('challenge:f5_shape');
    const aws = `<html><head><script src="https://token.awswaf.com/abc/challenge.js"></script><script>AwsWafIntegration.checkForceRefresh().then(() => window.location.reload(true));</script></head><body><div id="challenge-container"></div></body></html>`;
    expect(getAntibotReason(200, aws)).toBe('challenge:aws_waf');
  });

  it('does not read "Access Denied" or a reference number on a real page as Akamai', () => {
    const content =
      '<p>Routers refuse a connection when the password stored on the device is out of date.</p>'.repeat(
        6,
      );
    const article = `<html><head><title>Access Denied: fixing Wi-Fi errors</title></head><body><h1>Access Denied: fixing Wi-Fi errors</h1>${content}</body></html>`;
    expect(getAntibotReason(200, article)).toBeNull();
    const ticket = `<html><head><title>Your ticket</title></head><body><h1>Your ticket</h1><p>Reference # 12345 was opened on 4 December.</p>${content}</body></html>`;
    expect(getAntibotReason(200, ticket)).toBeNull();

    const edgeReference =
      "<html><body><h1>Access Denied</h1>You don't have permission to access this server.<p>Reference #18.9c2f1402.1733300000.1a2b3c</p></body></html>";
    expect(getAntibotReason(200, edgeReference)).toBe('challenge:akamai');
  });

  it('flags the Google enable-JavaScript shell', () => {
    const html = `<title>Google Search</title><a href="/httpservice/retry/enablejs">click</a><script>var x='SG_REL'</script>`;
    expect(getAntibotReason(200, html)).toBe('challenge:google');
  });
});

describe('getAntibotReasonForResponse', () => {
  it('detects redirects that land on a provider challenge URL', () => {
    expect(
      getAntibotReasonForResponse(
        307,
        '',
        'https://geo.captcha-delivery.com/interstitial/?initialCid=abc',
      ),
    ).toBe('challenge:datadome');
    expect(getAntibotReasonForResponse(302, '', 'https://example.com/_sec/cp_challenge/foo')).toBe(
      'challenge:akamai',
    );
    expect(getAntibotReasonForResponse(307, '', 'https://example.com/normal-redirect')).toBeNull();
  });

  it('only reads the final URL on a redirect status', () => {
    const challengeUrl = 'https://geo.captcha-delivery.com/interstitial/?initialCid=abc';
    expect(getAntibotReasonForResponse(200, '<html>ok</html>', challengeUrl)).toBeNull();
    expect(getAntibotReasonForResponse(307, '', null)).toBeNull();
    expect(getAntibotReasonForResponse(307, '')).toBeNull();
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
    expect(getAntibotReason(null, '   ')).toBeNull();
    expect(getAntibotReason(null, '<div class=px-captcha></div>')).toBe('challenge:perimeterx');
    expect(isAntibotResponse(null, '<html>ok</html>')).toBe(false);
  });
});

describe('antibotStatusBypassMinBytes', () => {
  const mediumPage = `<html><body><h1>Guide</h1>${'<p>Public reference text.</p>'.repeat(400)}</body></html>`;

  it('moves the size at which a blocking status is judged by its body', () => {
    expect(utf8ByteLength(mediumPage)).toBeLessThan(DEFAULT_ANTIBOT_STATUS_BYPASS_MIN_BYTES);
    expect(getAntibotReason(403, mediumPage)).toBe('http_status:403');
    expect(getAntibotReason(403, mediumPage, { antibotStatusBypassMinBytes: 5_000 })).toBeNull();
    expect(
      getAntibotReason(403, `<html><body>${'x'.repeat(150_000)}</body></html>`, {
        antibotStatusBypassMinBytes: 1_000_000,
      }),
    ).toBe('http_status:403');
  });

  it('measures the body in UTF-8 bytes', () => {
    // 4,000 three-byte characters: 4,000 UTF-16 units but 12,000 bytes.
    const cjkPage = `<html><body><p>${'情'.repeat(4_000)}</p></body></html>`;
    expect(cjkPage.length).toBeLessThan(10_000);
    expect(getAntibotReason(403, cjkPage, { antibotStatusBypassMinBytes: 10_000 })).toBeNull();
  });

  it('rejects a value that is not a non-negative integer', () => {
    for (const invalid of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => getAntibotReason(200, 'ok', { antibotStatusBypassMinBytes: invalid })).toThrow(
        RangeError,
      );
    }
  });
});
