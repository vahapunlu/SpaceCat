#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const index = read('web/index.html');
const worker = read('web/_worker.js');
const robots = read('web/robots.txt');
const sitemap = read('web/sitemap.xml');
const privacy = read('web/privacy.html');
const support = read('web/support.html');
const notFound = read('web/404.html');
const llms = read('web/llms.txt');
const manifest = JSON.parse(read('web/manifest.webmanifest'));

let checks = 0;
function ok(condition, label) {
  checks += 1;
  if (!condition) throw new Error(label);
}

ok(/User-agent:\s*\*/.test(robots), 'robots covers all crawlers');
ok(/Allow:\s*\/\s*$/m.test(robots), 'robots allows the site');
ok(robots.includes('https://spacecat.watch/sitemap.xml'), 'robots advertises canonical sitemap');
[
  '/root', '/etc', '/missions', '/classified', '/library',
  '/observatory', '/usr', '/var', '/dev', '/proc', '/director'
].forEach((path) => ok(robots.includes(`Disallow: ${path}`), `${path} virtual mount is excluded from crawling`));
ok(!robots.includes('Disallow: /home'), 'legacy /home redirect remains crawlable');
ok(worker.includes('cleanPath === "/home"'), 'legacy /home route is recognized at the edge');
ok(worker.includes('Response.redirect(destination.toString(), 301)'), 'legacy route uses a permanent redirect');
ok(!/noindex/i.test(index), 'home is indexable');
ok(privacy.includes('content="index,follow"'), 'privacy is indexable');
ok(support.includes('content="index,follow"'), 'support is indexable');
ok(notFound.includes('content="noindex"'), '404 is noindex');

const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const lastmods = [...sitemap.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((match) => match[1]);
ok(urls.length === 15, 'sitemap exposes fifteen canonical pages');
ok(new Set(urls).size === urls.length, 'sitemap URLs are unique');
ok(urls.every((url) => /^https:\/\/spacecat\.watch\//.test(url)), 'sitemap uses canonical HTTPS host');
ok(lastmods.length === urls.length, 'every sitemap URL has lastmod');
ok(lastmods.every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)), 'lastmod values are ISO dates');
ok(sitemap.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'), 'sitemap enables localized alternate annotations');
['en', 'tr', 'es', 'fr', 'ja', 'de', 'ru', 'zh-Hans', 'x-default'].forEach((locale) => {
  const count = (sitemap.match(new RegExp(`hreflang="${locale}"`, 'g')) || []).length;
  ok(count === 8, `${locale} alternate is reciprocal across all localized canonical pages`);
});

ok(index.includes('<main class="out" id="output">'), 'terminal output is semantic main content');
ok(index.includes('<section class="static-terminal"'), 'raw HTML contains progressive terminal content');
ok(index.includes('<h1 id="staticTitle">SPACE&nbsp;CAT</h1>'), 'raw HTML contains the visible H1');
ok(index.includes('Explore real orbital launches'), 'raw HTML explains the free web experience');
ok(index.includes('The web terminal and native') && index.includes('Android/iPhone apps are free'),
  'visible content supports free WebApplication and phone app structured data');
ok(index.includes('href="/live"'), 'raw HTML exposes crawlable internal routes');
ok(index.includes('href="/privacy"'), 'raw HTML exposes crawlable privacy link');
ok(index.includes('href="/support"'), 'raw HTML exposes crawlable support link');
ok(support.includes('href="mailto:vahapunlu@gmail.com?subject=Space%20Cat%20Support"'), 'support page exposes a direct support channel');
ok(index.includes('rel="alternate" hreflang="tr" href="https://spacecat.watch/tr"'), 'home advertises Turkish alternate');
ok(index.includes('rel="alternate" hreflang="es" href="https://spacecat.watch/es"'), 'home advertises Spanish alternate');
ok(index.includes('rel="alternate" hreflang="fr" href="https://spacecat.watch/fr"'), 'home advertises French alternate');
ok(index.includes('rel="alternate" hreflang="ja" href="https://spacecat.watch/ja"'), 'home advertises Japanese alternate');
ok(index.includes('rel="alternate" hreflang="de" href="https://spacecat.watch/de"'), 'home advertises German alternate');
ok(index.includes('rel="alternate" hreflang="ru" href="https://spacecat.watch/ru"'), 'home advertises Russian alternate');
ok(index.includes('rel="alternate" hreflang="zh-Hans" href="https://spacecat.watch/zh"'), 'home advertises Simplified Chinese alternate');
ok(index.includes('rel="alternate" hreflang="x-default" href="https://spacecat.watch/"'), 'home advertises x-default');
ok(index.includes('out.innerHTML=\'\';\n  typeBoot(0);'), 'JavaScript upgrades the static terminal in place');
ok(!/<section class="static-terminal"[^>]*(hidden|display:\s*none)/i.test(index), 'static terminal is not hidden');

const jsonLdMatch = index.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
ok(!!jsonLdMatch, 'JSON-LD exists');
const jsonLd = JSON.parse(jsonLdMatch[1]);
const graph = jsonLd['@graph'];
ok(Array.isArray(graph), 'JSON-LD uses an entity graph');
ok(graph.some((item) => item['@type'] === 'WebPage'), 'graph identifies the WebPage');
ok(graph.some((item) => item['@type'] === 'WebSite'), 'graph identifies the WebSite');
ok(graph.some((item) => item['@type'] === 'Organization'), 'graph identifies the publisher');
ok(graph.some((item) => item['@type'] === 'ImageObject'), 'graph identifies the representative social image');
ok(graph.some((item) => item['@type'] === 'WebApplication'), 'graph identifies the free interactive terminal');
ok(graph.some((item) => Array.isArray(item['@type']) && item['@type'].includes('MobileApplication')), 'graph identifies the mobile app');
const phoneApp = graph.find((item) => item['@id'] === 'https://spacecat.watch/#phone-app');
ok(phoneApp && phoneApp.isAccessibleForFree === true && phoneApp.offers.price === '0',
  'phone app is identified separately as free');
ok(phoneApp.downloadUrl.some((url) => url.includes('watch.spacecat.space_cat_mobile')),
  'phone app graph points to the Android phone listing');
ok(phoneApp.downloadUrl.some((url) => url.includes('id6800684750')),
  'phone app graph points to the iPhone listing');
const webApp = graph.find((item) => item['@type'] === 'WebApplication');
ok(webApp && webApp.isAccessibleForFree === true && webApp.offers && webApp.offers.price === '0',
  'WebApplication truthfully declares free access');
ok(index.includes('https://x.com/spacecatwatch'), 'graph links official X account');
ok(index.includes('https://www.instagram.com/spacecatwatch/'), 'graph links official Instagram account');
ok(index.includes('https://www.patreon.com/cw/spacecatwatch'), 'graph links the official Patreon profile');
ok(index.includes('id=com.spacecat.terminal'), 'graph links the Google Play listing');
ok(index.includes('id6793911059'), 'graph links the live Apple App Store listing');
ok(index.includes('PHONE APPS · FREE · NO ADS') && index.includes('WATCH APPS · ONE-TIME PURCHASE'),
  'visible store choices distinguish free phone apps from paid watch apps');

ok((worker.match(/staticTitle:/g) || []).length === 12, 'all deep and locale routes have static titles');
ok((worker.match(/staticDescription:/g) || []).length === 12, 'all deep and locale routes have static descriptions');
ok(worker.includes('page["@id"] = `${canonical}#webpage`'), 'route worker rewrites WebPage identity');
ok(worker.includes('page.description = route.description'), 'route worker rewrites JSON-LD description');
ok(worker.includes('id="staticRouteDescription"'), 'route worker rewrites visible static description');
ok(worker.includes('withDocumentCache(response, ENTRY_ROUTES[cleanPath].locale || "en")'), 'localized documents receive cache and language headers');
ok(worker.includes('max-age=60, s-maxage=300, stale-while-revalidate=86400'), 'HTML has a short browser cache and resilient edge reuse');
ok(worker.includes('headers.set("Content-Language", language)'), 'HTML declares its content language');

ok(llms.includes('experimental machine-readable orientation'), 'llms file states its experimental role');
ok(llms.includes('https://spacecat.watch/live'), 'llms file points to canonical mission pages');
ok(manifest.start_url === '/', 'manifest starts at canonical root');
ok(manifest.name.includes('SPACE CAT'), 'manifest preserves product identity');

const script = index.match(/<script>([\s\S]*?)<\/script>/);
ok(!!script, 'main application script exists');
new Function(script[1]);
checks += 1;

console.log(`SEO discovery-gate checks OK (${checks})`);
