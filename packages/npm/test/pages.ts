// Page builders shared by the tests.

/**
 * Page builders shared by the tests. Each reproduces the structure of a page
 * the checks once misjudged, with site names and identifiers replaced.
 */

export const CLASSIC_EMPTY_SHELL = `<html><head><script src=a></script></head><body><div id="root"></div><script></script><script></script></body></html>`;

/** A server-rendered skeleton: `visibleChars` of text over `stateBytes` of hydration state. */
export function hydrationPage(visibleChars: number, stateBytes: number, marker: string): string {
  const text = 'lorem ipsum dolor sit amet '
    .repeat(Math.floor(visibleChars / 27) + 1)
    .slice(0, visibleChars);
  const state = 'x'.repeat(stateBytes);
  return (
    `<html><head><script src="/app.js"></script></head><body><div id="app"><p>${text}</p>` +
    `<div class="skeleton"></div></div><script>window.${marker} = {"blob":"${state}"};` +
    `</script><script>console.log(1)</script></body></html>`
  );
}

/**
 * An app's entry document: an empty `#root` buried in kilobytes of inline CSS,
 * translation JSON, SVG and boot scripts, plus a hidden legal footer.
 */
export function appShellWithHeavyInlineMarkup(): string {
  const inlineCss = '#static-composer:not([hidden]){top:calc(18vh + 8.25rem);display:flex}'.repeat(
    150,
  );
  const translations =
    `{"de-DE":{"greeting":"Da bist du ja!","placeholder":"Wie kann ich dir heute helfen?"}}`.repeat(
      60,
    );
  const wordmarkPath = 'M39.504 21.2643C37.688 21.2643 36.06 20.9003 34.62 20.1723'.repeat(100);
  const bootScript = '(()=>{try{performance.mark("app:head_scripts_start")}catch{}})();'.repeat(
    100,
  );
  return `<!doctype html><html lang="en" class="cds-root"><head><title>Assistant</title>
<script type="module" crossorigin src="https://assets.example.com/app/v2/assets/v1/index-dwDgcpDW.js"></script></head>
<body class="bg-surface-1"><script type="application/json" id="static-composer-translations">${translations}</script>
<style id="static-composer-style">${inlineCss}</style>
<div id="static-composer" hidden><textarea id="static-composer-input" disabled placeholder="How can I help you today?"></textarea>
<div id="static-composer-korea-strip" lang="ko" aria-hidden="true"><span>Example</span> <span>Inc</span> <span>사업자등록번호</span> <span>00-0000000</span></div>
<div lang="ko" id="static-composer-korea-disclosure" hidden aria-hidden="true">Example Inc | 사업자등록번호 00-0000000 (미국 델라웨어) | 홍길동<br>통신판매업 신고: 2025-공정-0000호 | <a href="https://www.example.org/">사업자정보확인</a> | 호스팅제공자: Example Cloud Services<br>주소: 1 Example Street, Springfield, U.S. | 대표전화: 0-000-000-0000</div></div>
<div id="static-sidebar-skeleton" aria-hidden="true"><svg viewBox="30 0 82 24"><path d="${wordmarkPath}"/></svg></div>
<script>${bootScript}</script><div id="root"></div><div id="portal-root"></div><div id="js-cannot-start" hidden></div>
<script>(function(){var a=document.createElement('script');a.src='/cdn-cgi/challenge-platform/scripts/jsd/main.js';})();</script></body></html>`;
}

/**
 * A file browser as a static fetch: a login title, 18 scripts and kilobytes of
 * loader markup around a `#react-page` mount, no readable text.
 */
export function heavyMarkupShell(): string {
  const loader =
    `<div class="progress-bar"><div class="progress-bar-fill" style="width:0%"></div></div>`.repeat(
      80,
    );
  const scripts = `<script src="/esbuild-artifacts/chunk.js" defer></script>`.repeat(18);
  return `<!DOCTYPE html><html><head><title>Login | Designer</title></head><body><div id="react-page"><div id="filebrowser-loading-progress-bar"></div>${loader}</div>${scripts}</body></html>`;
}

/**
 * A quotes page as a static fetch: a header, two scripts, and the quotes
 * themselves in a `var data = [...]` literal that a loop writes out.
 */
export function pageWithInlineData(script: string, visible: string): string {
  return `<html><head><title>Quotes to Scrape</title></head><body><div class="container"><h1><a href="/">Quotes to Scrape</a></h1><p><a href="/login">Login</a></p>${visible}<script src="/static/jquery.js"></script>${script}</div></body></html>`;
}

export function quotesLiteral(): string {
  const quote = `{"tags": ["life", "miracle"], "author": {"name": "Albert Einstein", "slug": "Albert-Einstein"}, "text": "There are only two ways to live your life."},`;
  return `<script>var data = [${quote.repeat(30)}]; for (var i in data) { document.write(data[i].text); }</script>`;
}

/**
 * A page as the browser rendered it: two headings, a button and a footer
 * (about 140 visible characters) under 7 scripts.
 */
export function shortServerRenderedPage(): string {
  const headScripts =
    `<script src="/js/vendor/jquery-1.11.3.min.js"></script><script src="/js/foundation/foundation.js"></script>`.repeat(
      3,
    );
  return `<!DOCTYPE html><html class="no-js" lang="en"><head><title>The Sandbox</title>${headScripts}</head><body><div class="row"><div id="content" class="large-12 columns"><script>$(function(){ $('#start button').click(function(){ $('#finish').show(); }); });</script>
<div class="example"><h3>Dynamically Loaded Page Elements</h3><h4>Example 1: Element on page that is hidden</h4><br><div id="start"><button>Start</button></div><div id="finish" style="display:none"><h4>Hello World!</h4></div></div></div></div>
<div id="page-footer" class="row"><div style="text-align: center;">Powered by <a href="http://tools.example.com/">Elemental Testing</a> and <a href="https://labs.example.com/">Sample Labs</a></div></div></body></html>`;
}

/**
 * A data portal's login page: a short login card under an inline config literal
 * of a few KB and a handful of module scripts.
 */
export function loginCardPage(renderedCard: string): string {
  const features = `"explore", "analyze", "map", "export", "api", "catalog", "signup", `.repeat(60);
  const config = `<script type="text/javascript">var ods = {"domain": "exampleportal", "features": [${features}]};</script>`;
  const modules = `<script type="module" src="/static/assets/login.js"></script>`.repeat(6);
  return `<!DOCTYPE html><html lang="en-GB"><head><title>Login — Data Portal</title>${modules}</head><body>${config}<div id="login-container">${renderedCard}</div></body></html>`;
}

/**
 * An error page reached after a lookup redirected to it: an "Error" heading over
 * one sentence (92 visible characters) under five scripts.
 */
export const SHORT_ERROR_PAGE = `<!DOCTYPE html><html><head><title>Example County - Error</title>
<script type="text/javascript" async="" src="https://ssl.google-analytics.com/ga.js"></script><script type="text/javascript" src="/js/jquery-1.10.2.js"></script>
<script type="text/javascript" src="/js/pdfNewWindow.js"></script>
<script async="" src="https://docaccess.com/docbox.js"></script>
<!-- PASSIVE CHALLENGES
<script src="/c3650cdf-216a-4ba2" type="text/javascript"></script>
-->
<script type="text/javascript">var _gaq = _gaq || []; _gaq.push(['_setAccount', 'UA-0000000-0']);</script>
</head><body><div class="backgroundContainer"><img class="background" src="/images/river1400w.jpg" alt="river photo"></div>
<form name="aspnetForm" method="post" action="./default.aspx" id="aspnetForm"><input type="hidden" name="__VIEWSTATE" id="__VIEWSTATE" value="/wEPDwUKLTgyMDM4OTQ2NA9kFgJmD2QWAgIDD2QWAgIDD2QWAgIDDxYCHgRUZXh0BStUaGVy">
<div id="navigation"><div id="navigationWrapper"><a href="http://www.example.org/government">Government</a><a href="http://www.example.org/business">Business</a><a href="http://www.example.org/countyservices">Services</a><a href="http://www.example.org/howdoi">How Do I</a></div></div>
<div class="pageContent"><div id="logo"><img src="/Images/logo.png" alt="County logo"></div><div class="mainContent page webContent"><div class="customBreadCrumbTrail"><span class="link"><a href="/">Home</a></span></div>
<div class="webContent"><h2 id="ctl00_ContentPlaceHolder1__Header">Error</h2><p>There was no parcel found for Parcel Key: 0</p></div></div></div></form>
</body></html>`;

/**
 * A lookup for a missing record: a plain table page (about 880 visible
 * characters) whose only scripts beyond two in the head sit in a commented-out
 * analytics block.
 */
export const COMMENTED_OUT_SCRIPTS_PAGE = `<html><head><base href="HTTPS://www.example.com/MS/MS02/"><title>Example County</title>
<script language="JavaScript" src="SCRIPTS/Scripts.js"></script>
<script language="JavaScript" src="/Scripts/signon_new.js"></script>
</head><body bgcolor="#FFFFFF">
<table align="center"><tr><td><div align="center"><img src="IMAGES/MS02_header.png" width="900"></div></td></tr></table>
<table width="750" border="0" align="center"><tr><td><div align="center">
<!--// THIS IS FOR STATISTICS TRACKING   //-->
<!--// removing for now, messing up cookies
<script src="http://www.google-analytics.com/urchin.js" type="text/javascript"></script>
<script type="text/javascript">_uacct = "UA-000000-0"; urchinTracker();</script>
//-->
<table border="0" width="100%" cellspacing="0"><tr><td colspan="2" align="CENTER"><font size="6"><b>Property Appraisal</b> Link</font></td></tr>
<tr><td colspan="2" align="CENTER"><font size="4"><b>EXAMPLE COUNTY, MS</b></font></td></tr>
<tr><td align="left"><font size="2">Current Date <b>12/ 4/2026</b></font></td><td align="RIGHT"><font size="2">Tax Year <b>2018</b></font></td></tr></table>
<font size="4" color="#982828"><b>NO APPRAISAL RECORD FOUND</b></font>
</div></td></tr>
<tr><td><p align="center"><font size="1"><a href="index.html">Example County Home</a> | <a href="plinkquerym.html">Online Property Tax Payments</a> | <a href="ppinquirym.html">Online Personal Property Tax Payments</a> | <a href="pappraisalm.html">Real Property Appraisal</a> | <a href="http://sites.example.com/mv/ms/index.php?CTY=MS02&amp;AID=MV">Online Car Tag Payments</a> | <a href="drlinkquerym2.html">Deeds and Records</a> | <br><a href="/privacy_policy.html">Privacy Policy</a> | <a href="/terms_of_use.html">Terms of Use</a></font></p></td></tr>
</table></body></html>`;

/**
 * The Google Analytics snippet (two tags) and jQuery: what a typical short
 * server-rendered page loads, none of which renders it.
 */
export const ANALYTICS_AND_JQUERY = `<script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());</script><script src="/js/jquery.min.js"></script><script src="https://static.hotjar.com/c/hotjar-1.js"></script>`;

export function shortPage(head: string, body: string): string {
  return `<!DOCTYPE html><html><head><title>Site</title>${head}</head><body>${body}</body></html>`;
}
