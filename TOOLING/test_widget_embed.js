'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');
const loaderSource = read('widget/embed.v1.js');
const docsSource = read('widget/embed.html');
const widgetIndex = read('widget/index.html');
const widgetRuntime = read('widget/widget.js');
const htmlSitemapSource = read('scripts/generate_sitemap.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    process.stdout.write(`PASS ${name}\n`);
  } catch (error) {
    process.stderr.write(`FAIL ${name}\n${error.stack || error}\n`);
    process.exitCode = 1;
  }
}

class FakeElement {
  constructor(tagName) {
    this.tagName = String(tagName).toUpperCase();
    this.attributes = {};
    this.children = [];
    this.dataset = {};
    this.style = {};
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name.startsWith('data-')) {
      const key = name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      this.dataset[key] = String(value);
    }
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  appendChild(child) { this.children.push(child); return child; }
  querySelector(selector) {
    if (selector === 'iframe[data-uc-embed="v1"]') {
      return this.children.find((child) => child.tagName === 'IFRAME' && child.getAttribute('data-uc-embed') === 'v1') || null;
    }
    return null;
  }
}

function runLoader({ scriptSrc, targetId = 'mount', targetExists = true, existingFrame = false }) {
  const target = targetExists ? new FakeElement('div') : null;
  if (target && existingFrame) {
    const prior = new FakeElement('iframe');
    prior.setAttribute('data-uc-embed', 'v1');
    target.appendChild(prior);
  }
  const script = {
    src: scriptSrc,
    getAttribute(name) {
      if (name === 'data-target') return targetId;
      if (name === 'src') return scriptSrc;
      return null;
    }
  };
  const warnings = [];
  const document = {
    currentScript: script,
    baseURI: 'https://host.example/article',
    getElementById(id) { return id === targetId && targetExists ? target : null; },
    createElement(name) { return new FakeElement(name); }
  };
  vm.runInNewContext(loaderSource, {
    document,
    URL,
    console: { warn(message) { warnings.push(String(message)); } }
  }, { filename: 'embed.v1.js', timeout: 1000 });
  return { target, warnings };
}

test('loader mounts one accessible iframe into the data-target element', () => {
  const { target, warnings } = runLoader({ scriptSrc: 'https://cdn.example.test/widget/embed.v1.js?v=1.1.0' });
  assert.equal(warnings.length, 0);
  assert.equal(target.children.length, 1);
  const frame = target.children[0];
  assert.equal(frame.tagName, 'IFRAME');
  assert.equal(frame.title, 'Unit converter from The Universal Converter');
  assert.equal(frame.src, 'https://cdn.example.test/widget/?v=5.1.0');
  assert.equal(frame.width, '100%');
  assert.equal(frame.height, '900');
  assert.equal(frame.loading, 'lazy');
  assert.equal(frame.referrerPolicy, 'strict-origin-when-cross-origin');
  assert.equal(frame.style.border, '0');
  assert.equal(frame.getAttribute('data-uc-embed'), 'v1');
});

test('loader derives the widget host from its own script URL, including a local test origin', () => {
  const { target, warnings } = runLoader({ scriptSrc: 'http://127.0.0.1:8123/widget/embed.v1.js?v=1.1.0' });
  assert.equal(warnings.length, 0);
  assert.equal(target.children[0].src, 'http://127.0.0.1:8123/widget/?v=5.1.0');
});

test('loader warns and exits for a missing data-target attribute', () => {
  const { target, warnings } = runLoader({ scriptSrc: 'https://cdn.example.test/widget/embed.v1.js', targetId: '' });
  assert.equal(target.children.length, 0);
  assert.match(warnings.join('\n'), /Missing required data-target/);
});

test('loader warns and exits when the target element is missing', () => {
  const { warnings } = runLoader({ scriptSrc: 'https://cdn.example.test/widget/embed.v1.js', targetExists: false });
  assert.match(warnings.join('\n'), /No element found/);
});

test('loader prevents duplicate iframe insertion into one target', () => {
  const { target, warnings } = runLoader({ scriptSrc: 'https://cdn.example.test/widget/embed.v1.js', existingFrame: true });
  assert.equal(target.children.length, 1);
  assert.match(warnings.join('\n'), /already contains/);
});

test('loader rejects insecure non-local HTTP script origins', () => {
  const { target, warnings } = runLoader({ scriptSrc: 'http://cdn.example.test/widget/embed.v1.js' });
  assert.equal(target.children.length, 0);
  assert.match(warnings.join('\n'), /HTTPS/);
});

test('loader exposes only data-target as configuration and does not add host messaging', () => {
  assert.match(loaderSource, /getAttribute\('data-target'\)/);
  assert.doesNotMatch(loaderSource, /data-(?:category|amount|from|to|height|theme)/i);
  assert.doesNotMatch(loaderSource, /postMessage|message\s*=/i);
});

test('widget and embed documentation pages both declare noindex', () => {
  assert.match(widgetIndex, /<meta\s+name=["']robots["']\s+content=["']noindex["']/i);
  assert.match(docsSource, /<meta\s+name=["']robots["']\s+content=["']noindex["']/i);
});

test('widget CSS, runtime, and category JSON use a release cache key', () => {
  assert.match(widgetIndex, /widget\.css\?v=5\.1\.0/);
  assert.match(widgetIndex, /widget\.js\?v=5\.1\.0/);
  assert.match(widgetRuntime, /WIDGET_ASSET_VERSION\s*=\s*'5\.1\.0'/);
  assert.match(widgetRuntime, /url\.searchParams\.set\('v',\s*WIDGET_ASSET_VERSION\)/);
  assert.match(loaderSource, /widgetUrl\.searchParams\.set\('v',\s*'5\.1\.0'\)/);
});

test('embed documentation provides a trailing-slash iframe and loader snippets on the www host', () => {
  assert.match(docsSource, /https:\/\/www\.theuniversalconverter\.com\/widget\/embed\.v1\.js\?v=1\.1\.0/);
  assert.match(docsSource, /data-target="uc-converter"/);
  assert.match(docsSource, /https:\/\/www\.theuniversalconverter\.com\/widget\/\?v=5\.1\.0/);
  assert.match(docsSource, /height="900"/);
  assert.match(docsSource, /Same-origin warning/);
});

test('documentation demo defers the loader script until a user click', () => {
  assert.match(docsSource, /button\.addEventListener\('click'/);
  assert.match(docsSource, /document\.createElement\('script'\)/);
  assert.match(docsSource, /loader\.src\s*=\s*'embed\.v1\.js\?v=1\.1\.0'/);
  assert.doesNotMatch(docsSource, /<iframe\b/i);
});

test('widget and embed loader/docs assets contain no ad or analytics integrations', () => {
  for (const [name, source] of [['widget/index.html', widgetIndex], ['widget/embed.html', docsSource], ['widget/embed.v1.js', loaderSource]]) {
    assert.doesNotMatch(source, /adsbygoogle|adsense|googletagmanager|google-analytics|analytics-config|data-ad-client/i, `${name} contains an ad/analytics token`);
  }
});


test('widget page includes a collapsed embed panel below the converter with two usable snippets', () => {
  const panelAt = widgetIndex.indexOf('<details class="embed-panel" id="embedPanel">');
  const footerAt = widgetIndex.indexOf('<footer class="widget-footer">');
  assert.ok(panelAt > 0 && footerAt > panelAt, 'embed panel should appear immediately before the widget footer');
  assert.match(widgetIndex, /id="embedLoaderCode"[\s\S]*?embed\.v1\.js\?v=1\.1\.0/);
  assert.match(widgetIndex, /id="embedIframeCode"[\s\S]*?\/widget\/\?v=5\.1\.0/);
  assert.match(widgetIndex, /data-copy-target="embedLoaderCode"/);
  assert.match(widgetIndex, /data-copy-target="embedIframeCode"/);
  assert.match(widgetIndex, /href="\/widget\/embed\.html"/);
});

test('widget runtime supports clipboard API and a manual-copy fallback for restricted iframes', () => {
  assert.match(widgetRuntime, /navigator\.clipboard[\s\S]*?writeText\(value\)/);
  assert.match(widgetRuntime, /document\.execCommand\('copy'\)/);
  assert.match(widgetRuntime, /selection\.addRange\(range\)/);
  assert.match(widgetRuntime, /embedCopyStatus/);
});

test('HTML sitemap generator contains an explicit widget/index.html exclusion', () => {
  assert.match(htmlSitemapSource, /rel\s*===\s*['"]widget\/index\.html['"]/);
});

test('HTML sitemap generation omits the noindex widget page and retains ordinary category indexes', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'uc-phase5-sitemap-'));
  try {
    fs.mkdirSync(path.join(temp, 'scripts'), { recursive: true });
    fs.mkdirSync(path.join(temp, 'widget'), { recursive: true });
    fs.mkdirSync(path.join(temp, 'length'), { recursive: true });
    fs.writeFileSync(path.join(temp, 'scripts', 'generate_sitemap.js'), htmlSitemapSource);
    fs.writeFileSync(path.join(temp, 'index.html'), '<!doctype html><title>home</title>');
    fs.writeFileSync(path.join(temp, 'widget', 'index.html'), '<!doctype html><meta name="robots" content="noindex">');
    fs.writeFileSync(path.join(temp, 'length', 'index.html'), '<!doctype html><title>length</title>');
    execFileSync(process.execPath, ['scripts/generate_sitemap.js'], { cwd: temp, stdio: 'pipe' });
    const output = fs.readFileSync(path.join(temp, 'sitemap.html'), 'utf8');
    assert.doesNotMatch(output, /widget\/index\.html/);
    assert.match(output, /length\/index\.html/);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

process.stdout.write(`\nPhase 5 embed checks: ${passed} passed, ${process.exitCode ? 'failures present' : '0 failures'}.\n`);
