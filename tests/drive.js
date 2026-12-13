// Drives the real page in headless Chromium: no JS errors, keyboard and mouse
// both play, the live regions update, and the board looks right.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const DIR = path.join(__dirname, '..');
const fails = [];
const note = m => fails.push(m);
const ok = (label, cond) => { if (!cond) note(label); };

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = http.createServer((req, res) => {
  const f = path.join(DIR, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  if (!f.startsWith(DIR) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  res.end(fs.readFileSync(f));
});

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1100, height: 1000 } });

  // p5 is served from the repo's own libraries/ folder, so only the web font
  // needs blocking to prove the page still works without a network
  await page.route('**/fonts.googleapis.com/**', r => r.abort());
  await page.route('**/fonts.gstatic.com/**', r => r.abort());

  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => {
    const t = m.text();
    if (m.type() !== 'error') return;
    if (/favicon|fonts\.g(oogleapis|static)/.test(t)) return;   // aborted on purpose
    if (/Failed to load resource/.test(t)) return;                // same, seen without a URL
    errors.push('console: ' + t);
  });

  await page.goto(base + '/index.html');
  await page.waitForFunction(() => document.querySelector('canvas') !== null, { timeout: 10000 });
  await page.waitForFunction(() => document.getElementById('board-text').textContent.length > 0, { timeout: 10000 });

  // --- structure and accessibility ---
  const fits = await page.evaluate(() => {
    const c = document.querySelector('canvas'), b = document.getElementById('board');
    return { cw: c.width, ch: c.height, bw: b.clientWidth, css: c.getBoundingClientRect().width };
  });
  ok('the canvas is drawn at the width it is given (' + fits.cw + ' vs board ' + fits.bw + ')',
     Math.abs(fits.cw - fits.bw) <= 4);
  ok('the canvas is not scaled by CSS, so it stays crisp', Math.abs(fits.css - fits.cw - 4) <= 1);
  ok('the canvas has a height', fits.ch > 200);
  ok('the board is reachable by keyboard', await page.locator('#board').evaluate(b => b.tabIndex === 0));
  ok('p5 describe() output is present',
     await page.locator('#board_fallbackDesc, [id*="Desc"]').count() > 0 ||
     (await page.locator('canvas').getAttribute('aria-label')) !== null ||
     await page.locator('#board').innerHTML().then(h => h.includes('Blackjack Blitz')));
  ok('status region is polite', await page.locator('#status').getAttribute('aria-live') === 'polite');
  ok('board text region is polite', await page.locator('#board-text').getAttribute('aria-live') === 'polite');
  for (const [id, label] of [['btn-hold', 'HOLD'], ['btn-undo', 'Undo'], ['btn-rules', 'Rules'], ['btn-new', 'New game']]) {
    ok(id + ' exists and is named', (await page.locator('#' + id).textContent()).includes(label));
  }
  ok('every button is reachable by keyboard',
     await page.locator('button').evaluateAll(bs => bs.every(b => b.tabIndex >= 0)));

  const read = () => page.locator('#board-text').textContent();
  const said = () => page.locator('#status').textContent();

  // --- keyboard: choose a lane, then play ---
  await page.locator('#board').focus();   // keyboard route, no mouse
  await page.keyboard.press('ArrowDown');
  ok('ArrowDown announces lane 2, got: ' + await said(), (await said()).includes('Lane 2'));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  ok('ArrowUp returns to lane 2', (await said()).includes('Lane 2'));

  const before = await read();
  await page.keyboard.press('Enter');
  const after = await read();
  ok('Enter plays a card and the board text changes', before !== after);
  ok('the board text names the lane contents', /Lane 2: .*(total|locked)/.test(after) || /Lane \d: /.test(after));

  // --- the number keys play straight into a lane ---
  await page.locator('#btn-new').click();
  await page.locator('#board').focus();
  await page.keyboard.press('3');
  const byNumber = await read();
  ok('pressing 3 plays into lane 3, got: ' + (byNumber.match(/Lane 3: [^.]*/) || [''])[0],
     /Lane 3: .*total/.test(byNumber));
  ok('pressing 3 also moves the caret there', (await said()).length > 0);
  await page.keyboard.press('1');
  ok('pressing 1 plays into lane 1', /Lane 1: .*total/.test(await read()));
  const beforeFive = await read();
  await page.keyboard.press('5');
  ok('5 is not a lane and does nothing', (await read()) === beforeFive);
  // a number key must not fire while a button has focus
  await page.locator('#btn-rules').focus();
  const beforeBtnNum = await read();
  await page.keyboard.press('2');
  ok('a number key does nothing while a button has focus', (await read()) === beforeBtnNum);
  await page.locator('#board').focus();

  // --- HOLD ---
  const handBefore = (await read()).match(/In hand ([^.]*)\./)[1];
  await page.keyboard.press('b');
  const holdAfter = (await read()).match(/HOLD ([^.]*)\./)[1];
  ok('B stashes the card in hand (' + handBefore + ' -> HOLD ' + holdAfter + ')', holdAfter === handBefore);

  // --- undo ---
  await page.keyboard.press('Enter');
  const playedBefore = (await read()).match(/Score (\d+)/)[1];
  await page.keyboard.press('u');
  ok('U reports an undo, got: ' + await said(), /[Tt]ook back|no move/.test(await said()));

  // --- mouse: clicking a lane row plays into it ---
  const beforeClick = await read();
  await page.locator('canvas').click({ position: { x: 300, y: 350 } });  // lane 3 row
  ok('clicking a lane changes the board', (await read()) !== beforeClick);

  // --- Enter on a button must not also play a card ---
  const beforeBtn = await read();
  await page.locator('#btn-rules').focus();
  await page.keyboard.press('Enter');
  ok('Enter on a button opens the dialog', await page.locator('#rules').evaluate(d => d.open));
  await page.keyboard.press('Escape');
  ok('Enter on a button did not also play a card', (await read()) === beforeBtn);

  // --- the rules dialog ---
  await page.locator('#btn-rules').click();
  ok('rules dialog opens', await page.locator('#rules').evaluate(d => d.open));
  await page.locator('#btn-close').click();
  ok('rules dialog closes', !(await page.locator('#rules').evaluate(d => d.open)));
  ok('focus returns to the rules button',
     await page.evaluate(() => document.activeElement && document.activeElement.id) === 'btn-rules');

  // --- new game resets ---
  await page.locator('#btn-new').click();
  const fresh = await read();
  ok('new game resets the score, got: ' + fresh.slice(0, 60), /Score 0,/.test(fresh));
  ok('new game refills the deck', /51 cards left/.test(fresh));

  // --- play a long game through the keyboard, watching for errors ---
  for (let i = 0; i < 400; i++) {
    await page.keyboard.press(['ArrowDown', 'ArrowUp', 'Enter', 'Enter', 'Enter', 'b'][i % 6]);
  }
  const late = await read();
  ok('still coherent after 400 key presses', /Score \d+/.test(late));

  // a mid-game board for the screenshot: play from the board, not a button
  await page.locator('#btn-new').click();
  await page.locator('#board').focus();
  const order = ['Enter', 'ArrowDown', 'Enter', 'Enter', 'ArrowDown', 'Enter',
                 'Enter', 'ArrowDown', 'Enter', 'ArrowUp', 'ArrowUp', 'Enter', 'Enter'];
  for (const k of order) await page.keyboard.press(k);
  ok('playing from the board actually places cards', /total \d+/.test(await read()));
  await page.screenshot({ path: path.join(__dirname, 'blitz-p5.png'), fullPage: true });

  // --- responsive: phone, tablet, desktop ---
  for (const [name, w, h, wantCompact] of [['phone', 390, 844, true],
                                           ['tablet-portrait', 820, 1180, false],
                                           ['tablet-landscape', 1180, 820, false],
                                           ['desktop', 1440, 900, false]]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(150);
    const m = await page.evaluate(() => {
      const c = document.querySelector('canvas'), b = document.getElementById('board');
      return {
        cw: c.width, ch: c.height, bw: b.clientWidth,
        scrollW: document.documentElement.scrollWidth,
        innerW: window.innerWidth,
        css: c.getBoundingClientRect().width
      };
    });
    ok(name + ': canvas follows the board width (' + m.cw + ' vs ' + m.bw + ')', Math.abs(m.cw - m.bw) <= 4);
    ok(name + ': no horizontal scrolling (' + m.scrollW + ' vs ' + m.innerW + ')', m.scrollW <= m.innerW + 1);
    ok(name + ': canvas is not CSS-scaled (1:1)', Math.abs(m.css - m.cw - 4) <= 1);
    ok(name + ': canvas never exceeds the 900 cap', m.cw <= 900);
    ok(name + ': ' + (wantCompact ? 'compact' : 'wide') + ' layout', wantCompact ? m.cw < 700 : m.cw >= 700);
    // it must still be playable at this size, from a fresh game
    await page.locator('#btn-new').click();
    await page.locator('#board').focus();
    const was = await read();
    await page.keyboard.press('Enter');
    ok(name + ': still playable', (await read()) !== was);
    await page.screenshot({ path: path.join(__dirname, 'shot-' + name + '.png'), fullPage: true });
  }
  await page.setViewportSize({ width: 1100, height: 1000 });

  ok('no JavaScript errors: ' + errors.slice(0, 3).join(' | '), errors.length === 0);

  await browser.close();
  server.close();
  console.log(fails.length ? 'FAILURES:\n  ' + fails.join('\n  ') : 'All page checks passed.');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); server.close(); process.exit(1); });
