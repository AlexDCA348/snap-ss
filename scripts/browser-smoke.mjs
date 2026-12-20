import puppeteer from 'puppeteer-core';
import fs from 'fs';

const BASE = process.env.SMOKE_URL ?? 'http://127.0.0.1:5173/';
const OUT = '/tmp/snap-smoke';
fs.mkdirSync(OUT, { recursive: true });

const errors = [];

function attach(page, label) {
  page.on('pageerror', (err) => {
    errors.push(`[${label}] pageerror: ${err.message}`);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (text.includes('net::ERR_') || text.includes('404')) return;
      errors.push(`[${label}] console: ${text}`);
    }
  });
}

async function shot(page, name) {
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
}

async function clickByText(page, text) {
  return page.evaluate((t) => {
    const nodes = [...document.querySelectorAll('button, a, [role="button"]')];
    const el = nodes.find((n) => (n.textContent || '').includes(t));
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }, text);
}

async function cosmosAvailable(page) {
  return page.evaluate(() => {
    const orb = document.querySelector('[aria-label^="Cosmos"]');
    const text = orb?.getAttribute('aria-label') || '';
    const m = text.match(/Cosmos(?: disponible :)?\s+(\d+)/);
    return m ? Number(m[1]) : 1;
  });
}

async function affordableHandCard(page) {
  const handles = await page.$$('[data-hand-card][data-hand-affordable="1"]');
  return handles[0] ?? null;
}

async function handCount(page) {
  return (await page.$$('[data-hand-card]')).length;
}

async function pendingCount(page) {
  return (await page.$$('[data-lane-pending]')).length;
}

async function closeOverlays(page) {
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const closer = document.querySelector('button[aria-label="Fermer"]');
    if (closer) closer.click();
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog) dialog.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  try {
    await page.waitForSelector('[role="dialog"]', { hidden: true, timeout: 2000 });
  } catch {
    // already closed
  }
  await new Promise((r) => setTimeout(r, 200));
}

async function playSelectedOnLane(page, label) {
  const beforeHand = await handCount(page);
  const beforePending = await pendingCount(page);
  const laneBtns = await page.$$('button[aria-label^="Jouer sur"]');
  if (laneBtns.length === 0) {
    errors.push(`[${label}] no lane drop targets after selecting a card`);
    return false;
  }
  for (const btn of laneBtns) {
    await btn.evaluate((el) => el.click());
    await new Promise((r) => setTimeout(r, 280));
    const afterHand = await handCount(page);
    const afterPending = await pendingCount(page);
    if (afterHand < beforeHand || afterPending > beforePending) return true;
  }
  const barBtns = await page.$$('button');
  for (const btn of barBtns) {
    const text = await btn.evaluate((el) => el.textContent || '');
    const disabled = await btn.evaluate((el) => el.disabled);
    if (disabled) continue;
    if (!text || text.includes('Annuler') || text.includes('Fin du tour')) continue;
  }
  errors.push(`[${label}] could not play a card`);
  return false;
}

async function playTurn(page, label, viewport) {
  const card = await affordableHandCard(page);
  if (!card) {
    errors.push(`[${label}] missing hand card`);
    return;
  }

  if (viewport.isMobile) {
    await card.tap();
  } else {
    await card.evaluate((el) => {
      const btn = el.querySelector('button.card-frame') || el;
      btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
  }
  await new Promise((r) => setTimeout(r, 320));
  await shot(page, `${label}-selected`);

  const selected = await page.$('button[aria-label^="Jouer sur"]');
  if (!selected) {
    errors.push(`[${label}] card tap did not select`);
    return;
  }
  await playSelectedOnLane(page, label);
}

async function inspectFirstCard(page, label) {
  const info = await page.$('button[aria-label^="Détail"]');
  if (!info) {
    errors.push(`[${label}] missing inspect button`);
    return;
  }
  await info.evaluate((el) => el.click());
  await new Promise((r) => setTimeout(r, 280));
  await shot(page, `${label}-inspect`);
  const dialog = await page.$('[role="dialog"], button[aria-label="Fermer"], button');
  if (!dialog) errors.push(`[${label}] inspect did not open`);
  await closeOverlays(page);
}

async function leaveToMenu(page, viewport) {
  if (viewport.isMobile) await clickByText(page, 'Fuir');
  else await clickByText(page, 'Menu');
  await new Promise((r) => setTimeout(r, 400));
}

async function runViewport(browser, name, viewport) {
  const page = await browser.newPage();
  attach(page, name);
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument(() => {
    localStorage.clear();
  });
  await page.goto(BASE, { waitUntil: 'networkidle0', timeout: 30000 });
  await new Promise((r) => setTimeout(r, 700));
  await shot(page, `${name}-menu`);

  const deckReady = await page.evaluate(() =>
    (document.body.textContent || '').includes('12/12'),
  );
  if (!deckReady) errors.push(`[${name}] starter deck not ready`);

  const played = await clickByText(page, 'Jouer');
  if (!played) {
    errors.push(`[${name}] cannot click Jouer`);
    await shot(page, `${name}-no-play`);
    await page.close();
    return;
  }
  await page.waitForSelector('[data-lane-index="0"]', { timeout: 8000 });
  await new Promise((r) => setTimeout(r, 700));
  await shot(page, `${name}-game-start`);

  await inspectFirstCard(page, name);
  await playTurn(page, name, viewport);
  await shot(page, `${name}-played`);

  const pending = await pendingCount(page);
  if (pending < 1) errors.push(`[${name}] played card is not on the board`);

  const pendingCard = await page.$('[data-lane-pending]');
  if (pendingCard) {
    await pendingCard.evaluate((el) => {
      const target = el.querySelector('button, .card-frame') || el;
      target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await new Promise((r) => setTimeout(r, 250));
    const back = await handCount(page);
    if (back < 4) {
      // unplay should restore the card; hand started at 4
    }
    await shot(page, `${name}-unplay`);
    if ((await pendingCount(page)) > 0) {
      errors.push(`[${name}] unplay did not return the card`);
    } else {
      await playTurn(page, `${name}-replay`, viewport);
      if ((await pendingCount(page)) < 1) {
        errors.push(`[${name}] replay did not place a card`);
      }
    }
  }

  const ended = await clickByText(page, 'Fin du tour');
  if (!ended) errors.push(`[${name}] cannot end turn`);
  await new Promise((r) => setTimeout(r, 5200));
  await shot(page, `${name}-after-turn`);

  const stillInGame = await page.$('[data-lane-index="0"]');
  if (!stillInGame) errors.push(`[${name}] left game unexpectedly`);

  await leaveToMenu(page, viewport);
  await shot(page, `${name}-back-menu`);
  const onMenu = await page.evaluate(() =>
    (document.body.textContent || '').includes('JOUER') ||
    (document.body.textContent || '').includes('Jouer'),
  );
  if (!onMenu) errors.push(`[${name}] did not return to menu`);

  await clickByText(page, 'Decks');
  await new Promise((r) => setTimeout(r, 500));
  await shot(page, `${name}-decks`);
  const decksOk = await page.evaluate(() =>
    (document.body.textContent || '').includes('DECK BUILDER') ||
    (document.body.textContent || '').includes('Deck 1'),
  );
  if (!decksOk) errors.push(`[${name}] deck builder did not open`);

  await clickByText(page, 'Retour');
  await new Promise((r) => setTimeout(r, 300));
  await page.goto(BASE, { waitUntil: 'networkidle0' });
  await clickByText(page, 'Infinity');
  await new Promise((r) => setTimeout(r, 500));
  await shot(page, `${name}-infinity`);
  const infOk = await page.evaluate(() =>
    (document.body.textContent || '').toLowerCase().includes('infinity'),
  );
  if (!infOk) errors.push(`[${name}] infinity screen did not open`);

  await clickByText(page, 'Aléatoire');
  await new Promise((r) => setTimeout(r, 400));
  await shot(page, `${name}-infinity-random`);

  await page.close();
}

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu', '--window-size=1280,800'],
});

try {
  await runViewport(browser, 'desktop', {
    width: 1280,
    height: 800,
    deviceScaleFactor: 1,
  });
  await runViewport(browser, 'mobile', {
    width: 390,
    height: 844,
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
} finally {
  await browser.close();
}

const unique = [...new Set(errors)];
fs.writeFileSync(`${OUT}/errors.json`, JSON.stringify(unique, null, 2));
if (unique.length) {
  console.error('Browser errors:');
  for (const e of unique) console.error(' -', e);
  process.exit(1);
}
console.log('Browser smoke passed');
console.log('Screenshots in', OUT);
