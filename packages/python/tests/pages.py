# Page builders shared by the tests.
# ruff: noqa: E501  (HTML page literals are kept on one line, as in the TypeScript tests)
"""Page builders shared by the tests. Each reproduces the structure of a page
the checks once misjudged, with site names and identifiers replaced.
"""

from __future__ import annotations

from pathlib import Path

#: The repository's golden pages, shared with the npm package.
FIXTURES = Path(__file__).resolve().parents[3] / "fixtures" / "html"


def fixture(name: str) -> str:
    """The golden page ``fixtures/html/<name>.html``."""
    return (FIXTURES / f"{name}.html").read_text(encoding="utf-8")


CLASSIC_EMPTY_SHELL = '<html><head><script src=a></script></head><body><div id="root"></div><script></script><script></script></body></html>'


def hydration_page(visible_chars: int, state_bytes: int, marker: str) -> str:
    """A server-rendered skeleton: ``visible_chars`` of text over ``state_bytes`` of hydration state."""
    text = ("lorem ipsum dolor sit amet " * (visible_chars // 27 + 1))[:visible_chars]
    state = "x" * state_bytes
    return (
        f'<html><head><script src="/app.js"></script></head><body><div id="app"><p>{text}</p>'
        f'<div class="skeleton"></div></div><script>window.{marker} = {{"blob":"{state}"}};'
        "</script><script>console.log(1)</script></body></html>"
    )


def app_shell_with_heavy_inline_markup() -> str:
    """An app's entry document: an empty ``#root`` buried in kilobytes of inline CSS,
    translation JSON, SVG and boot scripts, plus a hidden legal footer."""
    inline_css = "#static-composer:not([hidden]){top:calc(18vh + 8.25rem);display:flex}" * 150
    translations = (
        '{"de-DE":{"greeting":"Da bist du ja!","placeholder":"Wie kann ich dir heute helfen?"}}'
        * 60
    )
    wordmark_path = "M39.504 21.2643C37.688 21.2643 36.06 20.9003 34.62 20.1723" * 100
    boot_script = '(()=>{try{performance.mark("app:head_scripts_start")}catch{}})();' * 100
    return f"""<!doctype html><html lang="en" class="cds-root"><head><title>Assistant</title>
<script type="module" crossorigin src="https://assets.example.com/app/v2/assets/v1/index-dwDgcpDW.js"></script></head>
<body class="bg-surface-1"><script type="application/json" id="static-composer-translations">{translations}</script>
<style id="static-composer-style">{inline_css}</style>
<div id="static-composer" hidden><textarea id="static-composer-input" disabled placeholder="How can I help you today?"></textarea>
<div id="static-composer-korea-strip" lang="ko" aria-hidden="true"><span>Example</span> <span>Inc</span> <span>사업자등록번호</span> <span>00-0000000</span></div>
<div lang="ko" id="static-composer-korea-disclosure" hidden aria-hidden="true">Example Inc | 사업자등록번호 00-0000000 (미국 델라웨어) | 홍길동<br>통신판매업 신고: 2025-공정-0000호 | <a href="https://www.example.org/">사업자정보확인</a> | 호스팅제공자: Example Cloud Services<br>주소: 1 Example Street, Springfield, U.S. | 대표전화: 0-000-000-0000</div></div>
<div id="static-sidebar-skeleton" aria-hidden="true"><svg viewBox="30 0 82 24"><path d="{wordmark_path}"/></svg></div>
<script>{boot_script}</script><div id="root"></div><div id="portal-root"></div><div id="js-cannot-start" hidden></div>
<script>(function(){{var a=document.createElement('script');a.src='/cdn-cgi/challenge-platform/scripts/jsd/main.js';}})();</script></body></html>"""


def heavy_markup_shell() -> str:
    """A file browser as a static fetch: a login title, 18 scripts and kilobytes of
    loader markup around a ``#react-page`` mount, no readable text."""
    loader = (
        '<div class="progress-bar"><div class="progress-bar-fill" style="width:0%"></div></div>'
        * 80
    )
    scripts = '<script src="/esbuild-artifacts/chunk.js" defer></script>' * 18
    return f'<!DOCTYPE html><html><head><title>Login | Designer</title></head><body><div id="react-page"><div id="filebrowser-loading-progress-bar"></div>{loader}</div>{scripts}</body></html>'


def page_with_inline_data(script: str, visible: str) -> str:
    """A quotes page as a static fetch: a header, two scripts, and the quotes
    themselves in a ``var data = [...]`` literal that a loop writes out."""
    return f'<html><head><title>Quotes to Scrape</title></head><body><div class="container"><h1><a href="/">Quotes to Scrape</a></h1><p><a href="/login">Login</a></p>{visible}<script src="/static/jquery.js"></script>{script}</div></body></html>'


def quotes_literal() -> str:
    quote = '{"tags": ["life", "miracle"], "author": {"name": "Albert Einstein", "slug": "Albert-Einstein"}, "text": "There are only two ways to live your life."},'
    return f"<script>var data = [{quote * 30}]; for (var i in data) {{ document.write(data[i].text); }}</script>"


def short_server_rendered_page() -> str:
    """A page as the browser rendered it: two headings, a button and a footer
    (about 140 visible characters) under 7 scripts."""
    head_scripts = (
        '<script src="/js/vendor/jquery-1.11.3.min.js"></script><script src="/js/foundation/foundation.js"></script>'
        * 3
    )
    return f"""<!DOCTYPE html><html class="no-js" lang="en"><head><title>The Sandbox</title>{head_scripts}</head><body><div class="row"><div id="content" class="large-12 columns"><script>$(function(){{ $('#start button').click(function(){{ $('#finish').show(); }}); }});</script>
<div class="example"><h3>Dynamically Loaded Page Elements</h3><h4>Example 1: Element on page that is hidden</h4><br><div id="start"><button>Start</button></div><div id="finish" style="display:none"><h4>Hello World!</h4></div></div></div></div>
<div id="page-footer" class="row"><div style="text-align: center;">Powered by <a href="http://tools.example.com/">Elemental Testing</a> and <a href="https://labs.example.com/">Sample Labs</a></div></div></body></html>"""


def login_card_page(rendered_card: str) -> str:
    """A data portal's login page: a short login card under an inline config literal
    of a few KB and a handful of module scripts."""
    features = '"explore", "analyze", "map", "export", "api", "catalog", "signup", ' * 60
    config = f'<script type="text/javascript">var ods = {{"domain": "exampleportal", "features": [{features}]}};</script>'
    modules = '<script type="module" src="/static/assets/login.js"></script>' * 6
    return f'<!DOCTYPE html><html lang="en-GB"><head><title>Login — Data Portal</title>{modules}</head><body>{config}<div id="login-container">{rendered_card}</div></body></html>'


#: An error page reached after a lookup redirected to it: an "Error" heading over
#: one sentence (92 visible characters) under five scripts.
SHORT_ERROR_PAGE = """<!DOCTYPE html><html><head><title>Example County - Error</title>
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
</body></html>"""

#: A lookup for a missing record: a plain table page (about 880 visible
#: characters) whose only scripts beyond two in the head sit in a commented-out
#: analytics block.
COMMENTED_OUT_SCRIPTS_PAGE = """<html><head><base href="HTTPS://www.example.com/MS/MS02/"><title>Example County</title>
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
</table></body></html>"""

#: The Google Analytics snippet (two tags) and jQuery: what a typical short
#: server-rendered page loads, none of which renders it.
ANALYTICS_AND_JQUERY = """<script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script><script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}gtag('js',new Date());</script><script src="/js/jquery.min.js"></script><script src="https://static.hotjar.com/c/hotjar-1.js"></script>"""


def short_page(head: str, body: str) -> str:
    return f"<!DOCTYPE html><html><head><title>Site</title>{head}</head><body>{body}</body></html>"
