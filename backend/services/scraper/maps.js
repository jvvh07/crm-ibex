'use strict';
const fs = require('node:fs');
const path = require('node:path');

function aborted(signal) {
  if (signal?.aborted) throw Object.assign(new Error('Busca cancelada'), { name: 'AbortError' });
}

function placeCoordinates(value) {
  const match = String(value || '').match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (!match) return { latitude: null, longitude: null };
  const latitude = Number(match[1]);
  const longitude = Number(match[2]);
  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : { latitude: null, longitude: null };
}

function clean(value) { return String(value || '').replace(/[\uE000-\uF8FF]/g, '').replace(/\s+/g, ' ').trim(); }

async function defaultBrowserFactory() {
  const localBrowsers = path.resolve(__dirname, '../../.playwright-browsers');
  if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(localBrowsers)) process.env.PLAYWRIGHT_BROWSERS_PATH = localBrowsers;
  const { chromium } = require('playwright-extra');
  const StealthPlugin = require('puppeteer-extra-plugin-stealth');
  chromium.use(StealthPlugin());
  return chromium.launch({ headless: true, channel: 'chromium' });
}

async function scrapeMaps(query, maxResults, { signal, onProgress = () => {}, onPlace = () => {}, browserFactory = defaultBrowserFactory } = {}) {
  aborted(signal);
  const browser = await browserFactory();
  const stop = () => { void browser.close().catch(() => {}); };
  signal?.addEventListener('abort', stop, { once: true });
  try {
    aborted(signal);
    const page = await browser.newPage({ locale: 'pt-BR' });
    await page.goto(`https://www.google.com/maps/search/${encodeURIComponent(query)}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    aborted(signal);
    const feed = page.locator('div[role="feed"]');
    try { await feed.waitFor({ timeout: 15000 }); }
    catch (error) {
      aborted(signal);
      const body = await page.locator('body').innerText().catch(() => '');
      if (/captcha|unusual traffic|tráfego incomum|access denied|acesso negado/i.test(body)) throw new Error('Google Maps solicitou verificação ou negou acesso.');
      throw error;
    }
    const links = new Set();
    let unchanged = 0;
    for (let attempt = 0; attempt < 20 && links.size < maxResults && unchanged < 3; attempt++) {
      aborted(signal);
      const before = links.size;
      for (const link of await feed.locator('a[href*="/maps/place/"]').evaluateAll(items => items.map(item => item.href))) links.add(link);
      unchanged = links.size === before ? unchanged + 1 : 0;
      onProgress(Math.min(35, 5 + Math.round(links.size / maxResults * 30)), `Encontradas ${links.size} empresas`);
      if (links.size >= maxResults || unchanged >= 3) break;
      await feed.evaluate(el => el.scrollBy(0, el.clientHeight * 2));
      await page.waitForTimeout(1200);
    }
    const results = [];
    for (const link of [...links].slice(0, maxResults)) {
      aborted(signal);
      try {
        await page.goto(link, { waitUntil: 'domcontentloaded', timeout: 20000 });
        aborted(signal);
        // O shell do Maps chega antes do painel do estabelecimento. Extrair
        // logo no domcontentloaded descartava quase todos os perfis sem nome.
        await page.locator('h1').first().waitFor({ state: 'visible', timeout: 7000 });
        aborted(signal);
        const item = await page.evaluate(() => {
          const text = selector => document.querySelector(selector)?.textContent || '';
          const href = selector => document.querySelector(selector)?.href || '';
          return {
            name: text('h1'), phone: text('[data-item-id^="phone:"]'),
            address: text('[data-item-id="address"]'), website: href('a[data-item-id="authority"]'),
            category: text('[jsaction*="category"]'),
            mapsUrl: document.querySelector('link[rel="canonical"]')?.href || location.href
          };
        });
        if (!item.name) continue;
        const place = { ...item, name: clean(item.name), phone: clean(item.phone), address: clean(item.address), category: clean(item.category), ...placeCoordinates(item.mapsUrl) };
        results.push(place);
        await onPlace(place);
      } catch (error) {
        aborted(signal);
        if (/verificação|negou acesso/i.test(error.message)) throw error;
      }
      onProgress(35 + Math.round(results.length / Math.max(1, Math.min(links.size, maxResults)) * 20), `Lidos ${results.length} perfis`);
    }
    return results;
  } finally {
    signal?.removeEventListener('abort', stop);
    await browser.close().catch(() => {});
  }
}

module.exports = { scrapeMaps, placeCoordinates };
