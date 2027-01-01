#!/usr/bin/env python3
"""Build the Measurement Knowledge Centre. Standard library only.

    python3 TOOLING/guides_library/build_guides.py            # write pages
    python3 TOOLING/guides_library/build_guides.py --check    # fail if pages are stale

Sources: articles/content/*.guide, authors.json, figures/*.svg.
Outputs: root guide pages, guides.html, authors/, sitemaps/sitemap-guides.xml.
The build fails on a wrong worked-example check, a short article, fewer than three
worked examples, or an internal link that does not resolve to a file.

Add a named contributor or reviewer in authors.json (type "Person"), then set
"author": "<id>" or "reviewer": {"id": "<id>", "date": "YYYY-MM-DD"} in a guide's
front matter. Record a reviewer only when that review really happened, and give the
evidence for it in the reviewer record ("evidence": a note, URL or document reference that
stays in this source and is never printed).

Public-content rule: published pages never display internal editorial or review workflow
statuses (for example "review pending", "awaiting verification"). A reviewer line appears
only when a documented, evidenced review exists. Review status for guides that have not been
reviewed belongs in the private editorial workflow, not in guide sources, templates or pages.
The build fails if a generated page contains such a status or a guide front matter carries a
review-status key. See CONTENT-RULES.md.
"""
import datetime as dt, html, json, math, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
ARTICLE_CONTENT = ROOT / "articles" / "content"
BASE = "https://theuniversalconverter.com"   # matches the site's existing canonical host
MIN_WORDS, MIN_EXAMPLES = 1000, 3
GUIDE_SITEMAP = "sitemaps/sitemap-guides.xml"   # child sitemap listed in the root sitemap.xml
# Dates are recorded facts, never defaults. Nothing here uses the current date or the build date.
# "published": add to a guide's front matter only with verifiable evidence of public availability.
#              A repository commit date alone is not such evidence. Absent means no date is shown or emitted.
# "modified":  per-guide front matter; update by hand when that page changes significantly.
#              --check cannot detect a modification date that has gone out of date.
# PAGE_MODIFIED holds the same record for the generated pages that have no .guide file.
PAGE_MODIFIED = {
    "/guides.html": "2026-11-28",
    "/authors/": "2026-11-28",
    "/authors/editorial-team.html": "2026-11-28",
}


def valid_date(value):
    try:
        return dt.date.fromisoformat(value).isoformat() == value
    except (TypeError, ValueError):
        return False
AUTHORS = json.loads((HERE / "authors.json").read_text(encoding="utf-8"))
SOURCES = json.loads((HERE / "sources.json").read_text(encoding="utf-8"))

CATEGORIES = [
    ("general", "General Conversion Knowledge"), ("length-area", "Length and Area"),
    ("agriculture", "Agriculture"), ("cooking", "Cooking"), ("construction", "Construction"),
    ("engineering", "Engineering"), ("pressure-flow", "Pressure and Flow"),
    ("energy", "Electricity, Energy and Transport"), ("science", "Science and Technology"),
    ("chemistry", "Chemistry")]
CAT = dict(CATEGORIES)
errors = []
esc = lambda s: html.escape(str(s), quote=True)

# Internal workflow statuses must never reach readers. This pattern is checked against every
# generated page and against guide front matter. It targets status wording (review or
# verification described as pending, awaiting, outstanding, in progress or not yet done); it does
# not match honest statements about what a page is, such as "these checks are not an independent
# technical review".
INTERNAL_STATUS = re.compile(
    r"(?:review|verification|fact[- ]?check(?:ing)?)(?:\s+status)?\s*(?:is|are|:|-|\u2013|\u2014)?\s*"
    r"(?:pending|awaiting|outstanding|in progress|not yet (?:done|complete[d]?|started|reviewed|verified)|tbc|to be (?:done|confirmed))"
    r"|(?:pending|awaiting|outstanding)\s+(?:independent\s+|technical\s+|expert\s+|editorial\s+|peer\s+)*(?:review|verification|fact[- ]?check)"
    r"|not\s+yet\s+(?:independently\s+|technically\s+)?(?:reviewed|verified|fact[- ]?checked)",
    re.I)
FORBIDDEN_FRONT_MATTER = re.compile(r"review|verif|fact_?check", re.I)
ALLOWED_FRONT_MATTER_REVIEW_KEYS = {"reviewer"}   # evidence-backed reviewer record only

def internal_status_errors(pages):
    out = []
    for name, doc in pages.items():
        if not name.endswith(".html"): continue
        text = re.sub(r"<[^>]+>", " ", doc)
        for m in INTERNAL_STATUS.finditer(text):
            out.append(f"{name}: internal editorial status must not be published: {m.group(0)!r}")
    return out
nice = lambda d: f"{dt.date.fromisoformat(d).day} {dt.date.fromisoformat(d):%B %Y}"

def inline(s):
    s = esc(s)
    s = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", r'<a href="\2">\1</a>', s)
    s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", s)
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", s)

def plain(s):
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    return s.replace("**", "").replace("`", "")

SAFE = {k: getattr(math, k) for k in ("pi", "sqrt", "ceil", "floor", "log10", "tan", "radians")}
SAFE.update(round=round, abs=abs, min=min, max=max)
def ev(expr, **kw):
    return eval(expr, {"__builtins__": {}}, {**SAFE, **kw})

def fmt(v, dp):
    s = f"{v:,.{dp}f}"
    return s

def table(head, rows, caption):
    out = ['<div class="gl-table" role="region" tabindex="0" aria-label="%s"><table>' % esc(plain(caption or "Reference table"))]
    if caption: out.append(f"<caption>{inline(caption)}</caption>")
    out.append("<thead><tr>" + "".join(f'<th scope="col">{inline(c)}</th>' for c in head) + "</tr></thead><tbody>")
    for r in rows:
        if len(r) != len(head): errors.append(f"table '{caption}': row {r} does not match header")
        out.append("<tr>" + "".join(f"<td>{inline(c)}</td>" for c in r) + "</tr>")
    out.append("</tbody></table></div>")
    return "".join(out)

def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")

def render(name, body):
    lines = body.split("\n")
    out, prose, allwords, toc, checks = [], [], [], [], []
    examples, i, caption, box = 0, 0, None, None
    while i < len(lines):
        ln = lines[i].rstrip()
        if not ln: i += 1; continue
        if ln.startswith("## "):
            t = ln[3:]; a = slugify(t); toc.append((a, t))
            out.append(f'<h2 id="{a}">{inline(t)}</h2>')
        elif ln.startswith("### "):
            out.append(f"<h3>{inline(ln[4:])}</h3>")
        elif ln.startswith("::: "):
            kind, _, title = ln[4:].partition(" ")
            box = kind
            if kind == "example":
                examples += 1
                out.append(f'<section class="gl-example"><h3>Worked example {examples}: {inline(title)}</h3>')
            else:
                out.append('<aside class="gl-note">')
        elif ln == ":::":
            out.append("</section>" if box == "example" else "</aside>"); box = None
        elif ln.startswith("$ "):
            rows = []
            while i < len(lines) and lines[i].startswith("$ "):
                rows.append(lines[i][2:]); i += 1
            out.append('<div class="gl-formula">' + "".join(f"<p>{inline(r)}</p>" for r in rows) + "</div>")
            allwords += rows; continue
        elif ln.startswith("= "):
            expr, shown = (p.strip() for p in ln[2:].split("=>"))
            checks.append((expr, shown))
        elif ln.startswith("Table: "):
            caption = ln[7:]
        elif ln.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")]); i += 1
            out.append(table(rows[0], rows[1:], caption)); caption = None
            allwords += [" ".join(r) for r in rows]; continue
        elif ln.startswith("@calc "):
            cap, head, cols, vals = (p.strip() for p in ln[6:].split("||"))
            head = [h.strip() for h in head.split(";")]
            cols = [c.strip().rsplit(":", 1) for c in cols.split(";")]
            rows = []
            for v in vals.split(","):
                v = v.strip(); x = float(v)
                first = f"{int(x):,}" if x == int(x) and "." not in v else v
                rows.append([first] + [fmt(ev(e, x=x), int(d)) for e, d in cols])
            out.append(table(head, rows, cap)); allwords += [" ".join(r) for r in rows]
        elif ln.startswith("@figure "):
            fn, cap = (p.strip() for p in ln[8:].split("|", 1))
            svg = (HERE / "figures" / f"{fn}.svg").read_text(encoding="utf-8")
            out.append(f'<figure class="gl-figure">{svg}<figcaption>{inline(cap)}</figcaption></figure>')
        elif ln.startswith("- ") or re.match(r"\d+\. ", ln):
            ordered = not ln.startswith("- ")
            pat = r"\d+\. " if ordered else r"- "
            items = []
            while i < len(lines) and re.match(pat, lines[i]):
                items.append(re.sub("^" + pat, "", lines[i].rstrip())); i += 1
            tag = "ol" if ordered else "ul"
            out.append(f"<{tag}>" + "".join(f"<li>{inline(x)}</li>" for x in items) + f"</{tag}>")
            prose += items; continue
        else:
            out.append(f"<p>{inline(ln)}</p>"); prose.append(ln)
        i += 1
    htmlbody = "\n".join(out)
    # intro = everything before the first h2
    first = htmlbody.find("<h2")
    intro, rest = htmlbody[:first], htmlbody[first:]
    visible = html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r"<svg[\s\S]*?</svg>", " ", htmlbody))).replace("\u2212", "-")
    for expr, shown in checks:
        try:
            got = ev(expr)
            num = shown.replace(",", "")
            dp = len(num.split(".")[1]) if "." in num else 0
            if abs(got - float(num)) > 0.5 * 10 ** -dp + 1e-9:
                errors.append(f"{name}: check failed: {expr} = {got!r}, article says {shown}")
        except Exception as e:
            errors.append(f"{name}: check error {expr}: {e}")
        if not re.search(r"(?<![\d.,])" + re.escape(shown) + r"(?![\d]|[.,]\d)", visible):
            errors.append(f"{name}: checked value {shown} does not appear in the text")
    wc = lambda parts: len(re.findall(r"[A-Za-z0-9][\w'’.,/\-²³°%]*", " ".join(plain(p) for p in parts)))
    words = wc(prose)
    return dict(intro=intro, body=rest, toc=toc, words=words, total=words + wc(allwords),
                examples=examples, checks=len(checks))

def load():
    guides = []
    for p in sorted(ARTICLE_CONTENT.glob("*.guide")):
        raw = p.read_text(encoding="utf-8")
        _, meta, body = raw.split("---\n", 2)
        g = json.loads(meta)
        g.update(render(p.name, body))
        g["sources"] = [[SOURCES[k][0], SOURCES[k][1], note] for k, note in g["sources"]]
        g["file"] = g["slug"] + ".html"
        g["number"] = int(p.name.split("-")[0])
        if not isinstance(g.get("author"), str) or g["author"] not in AUTHORS:
            errors.append(f"{p.name}: an explicit author ID from authors.json is required")
        for key in g:
            if FORBIDDEN_FRONT_MATTER.search(key) and key not in ALLOWED_FRONT_MATTER_REVIEW_KEYS and key not in ("sources",):
                errors.append(f"{p.name}: front matter key {key!r} is not allowed; keep review status in the private editorial workflow")
        rv = g.get("reviewer")
        if rv is not None:
            ra = AUTHORS.get(rv.get("id")) if isinstance(rv, dict) else None
            if not ra or ra.get("type") != "Person":
                errors.append(f"{p.name}: reviewer must be a named Person in authors.json")
            if not isinstance(rv, dict) or not valid_date(rv.get("date")):
                errors.append(f"{p.name}: reviewer needs a real YYYY-MM-DD review date")
            if not isinstance(rv, dict) or not str(rv.get("evidence", "")).strip():
                errors.append(f"{p.name}: reviewer needs an evidence note; a review is never displayed without one")
        for key in ("published", "modified"):   # a modification date says nothing about review
            if key in g and not valid_date(g[key]):
                errors.append(f"{p.name}: {key} is not a YYYY-MM-DD date")
        if "published" in g and "modified" in g and g["modified"] < g["published"]:
            errors.append(f"{p.name}: modified is earlier than published")
        g["minutes"] = max(1, round(g["total"] / 220))
        if g["words"] < MIN_WORDS: errors.append(f"{p.name}: only {g['words']} prose words")
        if g["examples"] < MIN_EXAMPLES: errors.append(f"{p.name}: only {g['examples']} worked examples")
        if len(g["sources"]) < 2: errors.append(f"{p.name}: fewer than two sources")
        guides.append(g)
    return guides

def head(title, desc, path, schemas, og="website"):
    url = BASE + path
    def serialize_schema(schema):
        if isinstance(schema, dict) and schema.get("@type") == "BreadcrumbList":
            serialized = json.dumps(schema, ensure_ascii=False)
        else:
            serialized = json.dumps(
                schema,
                ensure_ascii=False,
                separators=(",", ":")
            )
        return serialized.replace("</", "<\\/")

    ld = "\n".join(
        '  <script type="application/ld+json">%s</script>' % serialize_schema(schema)
        for schema in schemas
    )
    return f'''<!doctype html>
<html lang="en" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(desc)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="{url}">
  <meta property="og:title" content="{esc(title)}">
  <meta property="og:description" content="{esc(desc)}">
  <meta property="og:type" content="{og}">
  <meta property="og:url" content="{url}">
  <meta property="og:image" content="{BASE}/og-image.png?v=2">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="{esc(title)}">
  <meta name="twitter:description" content="{esc(desc)}">
  <meta name="twitter:image" content="{BASE}/og-image.png?v=2">
  <link rel="icon" href="/favicon.svg?v=2" type="image/svg+xml">
  <link rel="icon" href="/favicon.ico?v=2" sizes="any">
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=2">
  <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png?v=2">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=2">
  <meta name="theme-color" content="#0f9f9a">
  <link rel="manifest" href="/site.webmanifest?v=2">
  <link rel="preconnect" href="https://pagead2.googlesyndication.com" crossorigin>
  <link rel="dns-prefetch" href="https://pagead2.googlesyndication.com">
  <link rel="preconnect" href="https://fundingchoicesmessages.google.com" crossorigin>
  <link rel="stylesheet" href="/styles.css">
  <link rel="stylesheet" href="/guides-library.css?v=1">
{ld}
  <script src="/adsense-config.js" defer></script>
  <script src="/adsense.js" defer></script>
  <meta name="google-adsense-account" content="ca-pub-2057098005458261">
  <script type="text/plain" data-cookie-category="advertising" data-src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-2057098005458261" async crossorigin="anonymous"></script>
</head>
'''

CHROME = '''  <header class="site-header" id="siteHeader"></header>
<div class="mobile-drawer-overlay" id="mobileDrawerOverlay" hidden></div><nav class="mobile-drawer" id="mobileDrawer" aria-hidden="true" aria-label="Mobile navigation"></nav>
<section class="ad-band header-ad" data-ad-placement="header" aria-label="Header advertisement placeholder"><span>Advertisement</span><strong>Header ad slot</strong><p>Reserved responsive banner space.</p></section>
'''
AD = '<section class="in-content-ad" data-ad-placement="content" aria-label="In-content advertisement placeholder"><span>Advertisement</span><strong>In-content ad slot</strong><p>Reserved placement between helpful content sections.</p></section>'
def foot(extra=""):
    return f'''  <footer class="site-footer">
    <div><a class="brand footer-brand" href="/"><img src="/logo.svg" alt="" width="32" height="32"><span>Universal Converter</span></a><p>Fast conversions for everyday, scientific, engineering, and business units.</p></div>
    <nav aria-label="Footer navigation"><a href="/about.html">About</a><a href="/contact.html">Contact</a><a href="/privacy.html">Privacy Policy</a><a href="/terms.html">Terms</a><a href="/guides.html">Guides</a><a href="/sitemap.html">Sitemap</a></nav>
  </footer>
  <script src="/analytics-config.js" defer></script>
  <script src="/google-analytics.js" defer></script>
  <script src="/app.js" defer></script>{extra}
</body>
</html>
'''

def crumbs(items):
    vis = "".join(f'<li><a href="{p}">{esc(n)}</a></li>' if i < len(items) - 1 else f'<li aria-current="page">{esc(n)}</li>' for i, (n, p) in enumerate(items))
    ld = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i + 1, "name": n, "item": BASE + p} for i, (n, p) in enumerate(items)]}
    return f'<nav class="gl-crumbs" aria-label="Breadcrumb"><ol>{vis}</ol></nav>', ld

def author_ref(aid):
    a = AUTHORS[aid]
    ref = {"@type": a["type"], "name": a["name"], "url": f"{BASE}/authors/{aid}.html"}
    if a["type"] == "Person":
        ref["jobTitle"] = a.get("job_title", a["role"])
        if a.get("address_locality") and a.get("address_country"):
            ref["address"] = {"@type": "PostalAddress", "addressLocality": a["address_locality"], "addressCountry": a["address_country"]}
        ref["worksFor"] = {"@type": "Organization", "name": "Universal Converter", "url": BASE + "/", "@id": BASE + "/#organization"}
    return ref

def article(g, by):
    a = AUTHORS[g["author"]]
    path = "/" + g["file"]
    vis, bc = crumbs([("Home", "/"), ("Guides", "/guides.html"), (g["title"], path)])
    ld = {"@context": "https://schema.org", "@type": g.get("schema", "Article"), "headline": g["title"],
          "description": g["description"], "mainEntityOfPage": BASE + path, "url": BASE + path,
          **{ldkey: g[key] for ldkey, key in (("datePublished", "published"), ("dateModified", "modified")) if key in g},
          "inLanguage": "en",
          "articleSection": CAT[g["category"]], "wordCount": g["total"],
          "image": BASE + "/og-image.png?v=2", "author": author_ref(g["author"]),
          "publisher": {"@type": "Organization", "name": "Universal Converter", "url": BASE + "/", "@id": BASE + "/#organization", "logo": BASE + "/android-chrome-512x512.png?v=2"},
          "citation": [u for u, _, _ in g["sources"]]}
    review = ""   # shown only for a documented, evidenced review (validated in load())
    rv = g.get("reviewer")
    if rv:
        r = AUTHORS[rv["id"]]
        review = f'Independent technical review: <a href="/authors/{rv["id"]}.html">{esc(r["name"])}</a>, {nice(rv["date"])}'
    legacy = bool(g.get("legacy"))      # pages that were converter landing pages keep a visible converter entry point
    open_tools = "".join(f'<li><a href="{u}">{esc(t)}</a></li>' for u, t in g["tools"][:2])
    open_block = (f'<h2 id="open-converter">Open the converter</h2>\n<p>To convert a value now, use one of these tools; the rest of this guide explains how the result is produced and how far to trust it.</p>\n<ul class="gl-tools">{open_tools}</ul>' if legacy else "")
    toc = "".join(f'<li><a href="#{a_}">{inline(t)}</a></li>' for a_, t in
                  ([("open-converter", "Open the converter")] if legacy else []) + g["toc"] + [("converter-tools", "Universal Converter tools"), ("related-guides", "Related guides"), ("references", "References")])
    tools = "".join(f'<li><a href="{u}">{esc(t)}</a></li>' for u, t in g["tools"])
    rel = "".join(f'<li><a href="/{by[s]["file"]}">{esc(by[s]["title"])}</a><span>{esc(by[s]["summary"])}</span></li>' for s in g["related"])
    refs = "".join(f'<li><a href="{esc(u)}" rel="noopener">{esc(t)}</a><span>Used for: {esc(n)}</span></li>' for u, t, n in g["sources"])
    first_pub = f'First published: <time datetime="{g["published"]}">{nice(g["published"])}</time>' if "published" in g else ""
    meta_parts = " · ".join(x for x in (first_pub, review) if x)
    meta_line = f'\n      <p class="gl-meta">{meta_parts}</p>' if meta_parts else ""
    return (head(g["seo_title"], g["description"], path, [ld, bc], "article") + '<body class="guide-article">\n' + CHROME +
f'''  <main class="page-shell gl-shell">
    {vis}
    <article>
    <header class="page-hero gl-hero">
      <p class="eyebrow">{esc(CAT[g["category"]])}</p>
      <h1>{esc(g["title"])}</h1>
      <p class="gl-meta">By <a href="/authors/{g["author"]}.html" rel="author">{esc(a["name"])}</a> · {g["minutes"]} min read</p>{meta_line}
    </header>
    <div class="gl-content">
{g["intro"]}
<nav class="gl-toc" aria-labelledby="tocTitle"><p id="tocTitle"><strong>In this guide</strong></p><ol>{toc}</ol></nav>
{open_block if legacy else AD}
{g["body"]}
<h2 id="converter-tools">Universal Converter tools</h2>
<ul class="gl-tools">{tools}</ul>
<h2 id="related-guides">Related guides</h2>
<ul class="gl-list">{rel}</ul>
<section class="gl-author" aria-label="About the author"><p><strong><a href="/authors/{g["author"]}.html">{esc(a["name"])}</a></strong></p><p>{esc(a["role"])}.</p><p>{esc(a["bio"])}</p><p>Published by <a href="/authors/editorial-team.html">Universal Converter</a>.</p></section>
<h2 id="references">References</h2>
<ol class="gl-list">{refs}</ol>
<p class="gl-disclaimer">Calculated tables and examples are arithmetic from the factors and assumptions stated on this page. Example project figures are illustrative. For legal, safety-critical or contractual work, confirm values against the governing standard, authority or specification.</p>
    </div>
    </article>
  </main>
''' + foot())

def landing(guides):
    desc = f"The Universal Converter Measurement Knowledge Centre: {len(guides)} guides with formulas, reference tables and worked examples for farming, building, engineering, cooking, energy and science."
    title = "Measurement Knowledge Centre: Conversion Guides | Universal Converter"
    vis, bc = crumbs([("Home", "/"), ("Guides", "/guides.html")])
    items = {"@context": "https://schema.org", "@type": "ItemList", "name": "Measurement Knowledge Centre",
             "numberOfItems": len(guides), "itemListElement": [
                 {"@type": "ListItem", "position": i + 1, "url": f"{BASE}/{g['file']}", "name": g["title"]} for i, g in enumerate(guides)]}
    def card(g, featured=False):
        terms = " ".join([g["title"], g["summary"], CAT[g["category"]], g.get("keywords", "")] + [t for _, t in g["toc"]]).lower()
        data = "" if featured else f' data-category="{g["category"]}" data-search="{esc(plain(terms))}"'
        cls = "guide-card guide-card--featured" if featured else "guide-card"
        return (f'<article class="{cls}"{data}><a class="guide-card-link" href="{g["file"]}">'
                f'<div class="guide-card-top"><span class="guide-card-badge">{esc(CAT[g["category"]])}</span></div>'
                f'<h3>{esc(g["title"])}</h3><p>{esc(g["summary"])}</p>'
                f'<div class="guide-card-meta"><span>{g["minutes"]} min read</span><span aria-hidden="true">·</span><span>{esc(AUTHORS[g["author"]]["name"])}</span></div>'
                '<span class="guide-card-cta">Read guide <span aria-hidden="true">&rarr;</span></span></a></article>')
    chips = '<button type="button" class="guide-chip is-active" data-chip="all" aria-pressed="true">All</button>' + "".join(
        f'<button type="button" class="guide-chip" data-chip="{k}" aria-pressed="false">{esc(v)}</button>' for k, v in CATEGORIES)
    feat = "".join(card(g, True) for g in guides if g.get("featured"))
    groups = "".join(
        f'<section class="gl-group" id="{k}" data-group="{k}" aria-labelledby="{k}-title"><h2 id="{k}-title">{esc(v)}</h2><div class="guide-grid">'
        + "".join(card(g) for g in guides if g["category"] == k) + "</div></section>" for k, v in CATEGORIES)
    paths = [("Farming", ["acre-vs-hectare", "crop-spacing-plant-population-guide", "agricultural-application-rates-guide", "irrigation-calculations-guide"]),
             ("Building and fabrication", ["length-info", "construction-material-quantities-guide", "engineering-tolerances-measurement-precision-guide"]),
             ("Kitchen", ["cups-to-grams-ingredient-guide", "recipe-scaling-guide"]),
             ("Home and travel", ["energy-vs-power-guide", "fuel-economy-mpg-l-100km-guide", "what-is-a-kilometer"])]
    by = {g["slug"]: g for g in guides}
    pathhtml = "".join(f'<div class="gl-path"><h3>{esc(n)}</h3><ul>' + "".join(f'<li><a href="{by[s]["file"]}">{esc(by[s]["title"])}</a></li>' for s in ss if s in by) + "</ul></div>" for n, ss in paths)
    return (head(title, desc, "/guides.html", [bc, items]) + '<body class="guides-page">\n' + CHROME +
f'''  <main class="page-shell">
    {vis}
    <section class="page-hero guides-hero">
      <p class="eyebrow">Guides</p>
      <h1>Measurement Knowledge Centre</h1>
      <p>Understand the units behind the number. Each guide explains the formulas, works through practical problems, lists its sources and links to the matching converter.</p>
      <p class="gl-meta">{len(guides)} guides in {len(CATEGORIES)} subjects · Published by <a href="/authors/amiin-abdi.html">Amiin Abdi</a></p>
    </section>
    <section class="guides-toolbar gl-toolbar">
      <div class="guides-search"><span class="guides-search-icon" aria-hidden="true">&#128269;</span><input type="search" id="guidesSearch" placeholder="Search guides: acre, torque, cups, L/100 km" aria-label="Search guides"></div>
      <div class="guides-chips" id="guidesChips" role="group" aria-label="Filter guides by category">{chips}</div>
    </section>
    <p class="guides-result-count" id="guidesResultCount" role="status">{len(guides)} guides</p>
    <section class="guides-section" id="featuredGuides" aria-labelledby="featuredTitle"><h2 id="featuredTitle">Featured guides</h2><div class="guide-grid">{feat}</div></section>
    {AD}
    <div id="guidesLibrary">{groups}</div>
    <div class="guides-empty" id="guidesEmpty" hidden><strong>No guides matched your search.</strong><a href="#" id="guidesEmptyLink">Clear search and filters &rarr;</a></div>
    <section class="guides-section" id="readingPaths" aria-labelledby="pathsTitle"><h2 id="pathsTitle">Start with your task</h2><div class="gl-paths">{pathhtml}</div></section>
    <section class="guides-section guides-quicktools" aria-label="Quick tools"><a href="/#converter">Open the unit converter &rarr;</a><a href="/meter-to-feet/">Popular conversions &rarr;</a><a href="references.html">Unit source references &rarr;</a><a href="sitemap.html">All converter categories &rarr;</a></section>
  </main>
''' + foot('\n  <script src="/guides.js?v=3" defer></script>'))

def author_pages(guides):
    out = {}
    cards = ""
    for aid, a in AUTHORS.items():
        is_publisher = a["type"] == "Organization"
        mine = [g for g in guides if g["author"] == aid]
        listed = guides if is_publisher else mine
        path = f"/authors/{aid}.html"
        vis, bc = crumbs([("Home", "/"), ("Guides", "/guides.html"), ("Authors", "/authors/"), (a["name"], path)])
        ref = author_ref(aid)
        if is_publisher:
            profile_data = {"@context": "https://schema.org", **ref, "description": a["bio"]}
        else:
            person = {**ref, "@id": BASE + path + "#person"}
            profile_data = {"@context": "https://schema.org", "@type": "ProfilePage", "url": BASE + path, "mainEntity": person}
        note = ("Universal Converter is the publishing organization, not the individual author. Publication of these guides does not imply professional engineering, agronomy, nutrition or other accreditation. Individual authors are identified on their articles, and independent technical review is stated only when it has actually taken place."
                if is_publisher else
                "This profile identifies the person responsible for preparing and maintaining these guides. Automated checks verify selected arithmetic examples; they do not verify every statement or constitute an independent technical review or professional accreditation.")
        lis = "".join(f'<li><a href="/{g["file"]}">{esc(g["title"])}</a></li>' for g in listed)
        heading = "Published guides" if is_publisher else "Authored guides"
        profile_title = f'{a["name"]} | Organization Profile' if is_publisher else f'{a["name"]} | Author Profile'
        profile_desc = f'{"Publisher" if is_publisher else "Author"} profile and guides: {a["name"]}.'
        role_label = "Publisher profile" if is_publisher else "Author profile"
        schema = [profile_data, bc]
        out[f"authors/{aid}.html"] = (
            head(profile_title, profile_desc, path, schema) + '<body class="guide-article">\n' + CHROME +
            f'<main class="page-shell gl-shell">{vis}<header class="page-hero gl-hero"><p class="eyebrow">{role_label}</p><h1>{esc(a["name"])}</h1><p>{esc(a["role"])}.</p></header><div class="gl-content"><p>{esc(a["bio"])}</p><p>{esc(note)}</p>'
            '<h2>How guides are prepared</h2><p>Each guide lists the sources used and what each one supports. Reference tables are calculated from stated factors, and checked worked-example results are recalculated by the page build. Those automated checks cover selected arithmetic only. They do not verify every statement, formula or example, and they are not an independent technical review. To report an error, use the <a href="/contact.html">contact page</a>.</p>'
            f'<h2>{heading} ({len(listed)})</h2><ul>{lis}</ul></div></main>\n' + foot()
        )
        if is_publisher:
            card_role = f'Publisher of the Universal Converter guides · {len(listed)} published guides'
        else:
            card_role = f'{a["role"]} · {len(listed)} authored guides'
        cards += f'<li><a href="/authors/{aid}.html">{esc(a["name"])}</a><span>{esc(card_role)}</span></li>'
    vis, bc = crumbs([("Home", "/"), ("Guides", "/guides.html"), ("Authors", "/authors/")])
    out["authors/index.html"] = (head("Authors and Editorial Attribution | Universal Converter", "Who is responsible for the Universal Converter guides, and how authors and technical reviewers are attributed.", "/authors/", [bc]) + '<body class="guide-article">\n' + CHROME +
        f'<main class="page-shell gl-shell">{vis}<header class="page-hero gl-hero"><p class="eyebrow">Editorial</p><h1>Authors and editorial attribution</h1><p>Every guide carries a byline that links to a profile. Individual authors and technical reviewers are listed only when they are real, identified contributors.</p></header><div class="gl-content"><ul class="gl-list">{cards}</ul></div></main>\n' + foot())
    return out

def sitemap(guides):
    # unit-converter.html is already listed in the existing child sitemap.
    entries = [("/guides.html", PAGE_MODIFIED.get("/guides.html"))]
    entries += [("/" + g["file"], g.get("modified")) for g in guides if g["file"] != "unit-converter.html"]
    entries += [(p, PAGE_MODIFIED.get(p)) for p in ["/authors/"] + [f"/authors/{a}.html" for a in AUTHORS]]
    return ('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
            "".join(f"  <url>\n    <loc>{BASE}{p}</loc>\n" + (f"    <lastmod>{d}</lastmod>\n" if d else "") + "  </url>\n"
                    for p, d in entries) + "</urlset>\n")

def check_links(pages):
    for name, doc in pages.items():
        if not name.endswith(".html"): continue
        ids = set(re.findall(r'\sid="([^"]+)"', doc))
        for ref in re.findall(r'<(?:a|link|script)\b[^>]*?\s(?:href|src)="([^"]+)"', doc):
            if re.match(r"(https?:|mailto:)", ref): continue
            if ref.startswith("#"):
                if len(ref) > 1 and ref[1:] not in ids: errors.append(f"{name}: missing anchor {ref}")
                continue
            p = ref.split("#")[0].split("?")[0]
            rel = p.lstrip("/") if p.startswith("/") else str(Path(name).parent / p)
            if rel in ("", "."): rel = "index.html"
            if p.endswith("/") and p != "/": rel = rel.rstrip("/") + "/index.html"
            if rel not in pages and not (ROOT / rel).is_file():
                errors.append(f"{name}: broken internal link {ref}")

# Articles listed here keep their existing HTML and are only checked for presence. Every guide in
# content/ is now generated from its .guide source, so the set is empty.
PRESERVED_ARTICLE_FILES = frozenset()


def main():
    check = "--check" in sys.argv
    partial = "--partial" in sys.argv
    guides = load()
    by = {g["slug"]: g for g in guides}
    if not partial:
        if not guides: errors.append("no guide source files found in articles/content")
        for g in guides:
            for s in g["related"]:
                if s not in by: errors.append(f'{g["slug"]}: unknown related guide {s}')
        for key in ("title", "seo_title", "description", "slug"):
            vals = [g[key] for g in guides]
            if len(set(vals)) != len(vals): errors.append(f"duplicate {key}")
    if partial:
        for g in guides:
            print(f'{g["number"]:>2} {g["words"]:>5} prose {g["examples"]} ex {g["checks"]:>2} checks  {g["slug"]}')
        print("\n".join(errors) or "OK"); return 1 if errors else 0
    pages = {}
    if not errors:
        for g in guides:
            name = g["file"]
            if name in PRESERVED_ARTICLE_FILES:
                existing = ROOT / name
                if not existing.is_file():
                    errors.append(f"preserved article is missing: {name}")
                else:
                    pages[name] = existing.read_text(encoding="utf-8")
            else:
                pages[name] = article(g, by)
    if not errors:
        pages["guides.html"] = landing(guides)
        pages.update(author_pages(guides))
        check_links(pages)
        errors.extend(internal_status_errors(pages))
        pages[GUIDE_SITEMAP] = sitemap(guides)
    if not errors:
        sw = (ROOT / "service-worker.js").read_text(encoding="utf-8")
        block = re.search(r"const GUIDE_PAGES = new Set\(\[(.*?)\]\);", sw, re.S)
        listed = set(re.findall(r'"([^"]+)"', block.group(1))) if block else set()
        wanted = {"/guides.html"} | {"/" + g["file"] for g in guides}
        if listed != wanted:
            errors.append(f"service-worker.js GUIDE_PAGES is out of date: missing {sorted(wanted - listed)}, extra {sorted(listed - wanted)}")
        if (ROOT / "sitemap.xml").read_text(encoding="utf-8").count(f"<loc>{BASE}/{GUIDE_SITEMAP}</loc>") != 1:
            errors.append(f"sitemap.xml must reference {GUIDE_SITEMAP} exactly once")
    if errors:
        print("\n".join(errors)); return 1
    generated_pages = {
        name: doc for name, doc in pages.items()
        if name not in PRESERVED_ARTICLE_FILES
    }
    stale = [
        name for name, doc in generated_pages.items()
        if not (ROOT / name).is_file()
        or (ROOT / name).read_text(encoding="utf-8") != doc
    ]
    if check:
        print("stale: " + ", ".join(stale) if stale else "OK: guide pages are current"); return 1 if stale else 0
    for n, d in generated_pages.items():
        (ROOT / n).parent.mkdir(parents=True, exist_ok=True)
        (ROOT / n).write_text(d, encoding="utf-8", newline="\n")
    manifest = [{k: g[k] for k in ("number", "slug", "title", "file", "category", "words", "total", "examples", "checks", "minutes", "published", "author", "sources") if k in g} for g in guides]
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"built {len(guides)} guides, {len(generated_pages)} generated files; preserved {len(PRESERVED_ARTICLE_FILES)} existing articles; min prose words {min(g['words'] for g in guides)}; checks {sum(g['checks'] for g in guides)}")
    return 0

if __name__ == "__main__":
    sys.exit(main())
