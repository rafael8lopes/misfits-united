// Run after the client build with node e2e/check-csp.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const dist = new URL('../apps/client/dist/', import.meta.url);
const html = readFileSync(new URL('index.html', dist), 'utf8');
const headers = readFileSync(new URL('_headers', dist), 'utf8');
const policy = headers.match(/^ {2}Content-Security-Policy: (.+)$/m)?.[1];
assert.ok(policy && html.includes(`content="${policy}"`));

const browser = await chromium.launch();
try {
  for (const header of [false, true]) {
    const page = await browser.newPage();
    // Exercise each policy independently without contacting a game server.
    await page.route('**/*', (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({
            contentType: 'text/html',
            headers: header ? { 'Content-Security-Policy': policy } : {},
            body: header ? '<html></html>' : html,
          })
        : route.abort(),
    );
    await page.goto('https://game.example/');
    const blocked = await page.evaluate(() => new Promise((resolve, reject) => {
      const violations = new Set();
      const timeout = setTimeout(() => reject(new Error('Expected both connections to be blocked')), 3000);
      document.addEventListener('securitypolicyviolation', (event) => {
        if (event.effectiveDirective !== 'connect-src') return;
        violations.add(new URL(event.blockedURI).protocol);
        if (violations.size === 2) {
          clearTimeout(timeout);
          resolve([...violations].sort());
        }
      });
      new WebSocket('wss://evil.invalid/room');
      void fetch('https://evil.invalid/test').catch(() => {});
    }));
    assert.deepEqual(blocked, ['https:', 'wss:']);
    console.log(`Verified connect-src via ${header ? 'response header' : 'HTML meta tag'}`);
    await page.close();
  }
} finally {
  await browser.close();
}
