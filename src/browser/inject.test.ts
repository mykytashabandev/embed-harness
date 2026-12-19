import { describe, expect, test } from 'bun:test';
import { injectScript } from './inject.ts';

const SRC = 'https://js.stripe.com/v3/';

const html = [
  '<!doctype html>',
  '<html>',
  '  <head>',
  '    <link rel="stylesheet" href="/styles.css" />',
  '  </head>',
  '  <body>',
  '    <main>hi</main>',
  '  </body>',
  '</html>',
].join('\n');

describe('injectScript', () => {
  test('head-sync: plain script tag right before </head>', () => {
    const out = injectScript(html, { src: SRC, position: 'head-sync' });
    expect(out).toContain(`<script src="${SRC}"></script>`);
    expect(out.indexOf('<script')).toBeGreaterThan(out.indexOf('/styles.css'));
    expect(out.indexOf('<script')).toBeLessThan(out.indexOf('</head>'));
    expect(out).not.toContain('async');
  });

  test('head-async: async script tag right before </head>', () => {
    const out = injectScript(html, { src: SRC, position: 'head-async' });
    expect(out).toContain(`<script async src="${SRC}"></script>`);
    expect(out.indexOf('<script')).toBeLessThan(out.indexOf('</head>'));
  });

  test('body-end: plain script tag right before </body>', () => {
    const out = injectScript(html, { src: SRC, position: 'body-end' });
    expect(out).toContain(`<script src="${SRC}"></script>`);
    expect(out.indexOf('<script')).toBeGreaterThan(out.indexOf('<main>'));
    expect(out.indexOf('<script')).toBeLessThan(out.indexOf('</body>'));
    expect(out).not.toContain('async');
  });

  test('inserts exactly one tag and leaves the rest untouched', () => {
    const out = injectScript(html, { src: SRC, position: 'head-async' });
    expect(out.match(/<script/g)).toHaveLength(1);
    expect(out.replace(`<script async src="${SRC}"></script>`, '')).toBe(html);
  });

  test('marker match is case-insensitive', () => {
    const upper = html.replace('</head>', '</HEAD>').replace('</body>', '</BODY>');
    expect(injectScript(upper, { src: SRC, position: 'head-sync' })).toContain('<script');
    expect(injectScript(upper, { src: SRC, position: 'body-end' })).toContain('<script');
  });

  test('body-end uses the last </body>, not one inside an inline script', () => {
    const tricky = html.replace('<main>hi</main>', '<script>const s = "</body>";</script>');
    const out = injectScript(tricky, { src: SRC, position: 'body-end' });
    expect(out.lastIndexOf(`<script src="${SRC}">`)).toBe(tricky.lastIndexOf('</body>'));
  });

  test('escapes quotes in src', () => {
    const out = injectScript(html, { src: 'a"b', position: 'body-end' });
    expect(out).toContain('<script src="a&quot;b"></script>');
  });

  test('throws when the marker is missing', () => {
    expect(() => injectScript('<p>no head</p>', { src: SRC, position: 'head-sync' })).toThrow();
    expect(() => injectScript('<p>no body</p>', { src: SRC, position: 'body-end' })).toThrow();
  });

  test('a snippet is inserted verbatim at the position marker', () => {
    const snippet = '<script async src="https://x.test/a.js"></script><div id="w"></div>';
    const out = injectScript(html, {
      src: 'https://x.test/a.js',
      position: 'body-end',
      html: snippet,
    });
    expect(out).toContain(snippet);
    expect(out.indexOf(snippet)).toBeGreaterThan(out.indexOf('<main>'));
    expect(out.indexOf(snippet)).toBeLessThan(out.indexOf('</body>'));
    expect(out.match(/<script/g)).toHaveLength(1);
  });
});
