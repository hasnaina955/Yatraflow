import { chromium } from 'file:///E:/worktrees/Yatraflow-T3/map-v2-int/node_modules/playwright-core/index.mjs';
const browser = await chromium.launch({ executablePath: 'C:/Users/hasna/AppData/Local/ms-playwright/chromium-1243/chrome-win64/chrome.exe', headless: true });
const page = await browser.newPage({ viewport: { width: 1480, height: 1000 }, deviceScaleFactor: 2 });
await page.goto('file:///E:/yatraflow-wt/scratch-832/map-v2-boards/plan/plan.html', { waitUntil: 'load', timeout: 60000 });
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(900);
const data = await page.evaluate(() => {
  const stage = document.querySelector('.stage');
  const topbar = document.querySelector('.topbar');
  const share = document.querySelector('.share');
  const avatars = document.querySelector('.avatars');
  const topnav = document.querySelector('.topnav');
  const railTitle = document.querySelector('.rail .dayhead b');
  const railB = document.querySelector('.rail .dayhead');
  const rect = e => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return { x:r.x, y:r.y, w:r.width, h:r.height, right:r.right, bottom:r.bottom, whiteSpace:s.whiteSpace, fontSize:s.fontSize, fontFamily:s.fontFamily, lineHeight:s.lineHeight, display:s.display, padding:s.padding, gap:s.gap }; };
  return { stage: rect(stage), topbar: rect(topbar), share: rect(share), avatars: rect(avatars), topnav: rect(topnav), railTitle: rect(railTitle), railB: rect(railB), railTitleText: railTitle.textContent, railTitleScrollW: railTitle.scrollWidth, railTitleClientW: railTitle.clientWidth, topbarScrollW: topbar.scrollWidth, topbarClientW: topbar.clientWidth, shareHTML: share.outerHTML, bodyScrollW: document.body.scrollWidth, fullScrollW: document.documentElement.scrollWidth };
});
console.log(JSON.stringify(data, null, 2));
await browser.close();
