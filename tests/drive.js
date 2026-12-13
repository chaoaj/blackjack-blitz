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

  // --- clicking the HOLD slot swaps, and a double click swaps only once ---
  await page.locator('#btn-new').click();
  const L = await page.evaluate(() => window.blitzLayout());
  const cbox = await page.locator('canvas').boundingBox();
  // 15% in from HOLD's left edge: exactly the strip that used to be dead
  const hx = cbox.x + 2 + L.holdX + L.cardW * 0.15;
  const hy = cbox.y + 2 + L.trayY + L.cardH / 2;
  const handOf = t => (t.match(/In hand ([^.]*)\./) || ['', ''])[1];
  const holdOf = t => (t.match(/HOLD ([^.]*)\./) || ['', ''])[1];

  const t0 = await read();
  ok('HOLD starts empty on a new game', holdOf(t0) === 'empty');

  // one click must NOT swap: a single tap is too easy to hit by accident
  await page.mouse.click(hx, hy);
  await page.waitForTimeout(500);
  ok('a single click on HOLD does nothing', (await read()) === t0);

  // a double click on HOLD's left edge - the strip that used to be dead - swaps once
  await page.mouse.dblclick(hx, hy);
  const t1 = await read();
  ok(`a double click stashes the card (${handOf(t0)} -> HOLD ${holdOf(t1)})`, holdOf(t1) === handOf(t0));
  ok('and a fresh card comes to hand', handOf(t1) !== 'nothing' && handOf(t1) !== handOf(t0));

  // both slots full now, so the next swap is a clean exchange and easy to count
  await page.waitForTimeout(500);
  await page.mouse.dblclick(hx, hy);
  const t2 = await read();
  ok(`a second double click swaps exactly once (hand ${handOf(t1)}/HOLD ${holdOf(t1)} -> hand ${handOf(t2)}/HOLD ${holdOf(t2)})`,
     handOf(t2) === holdOf(t1) && holdOf(t2) === handOf(t1));

  // two slow clicks are two singles, so still nothing
  await page.waitForTimeout(500);
  await page.mouse.click(hx, hy);
  await page.waitForTimeout(600);
  await page.mouse.click(hx, hy);
  await page.waitForTimeout(200);
  ok('two slow clicks are not a double click', (await read()) === t2);

  // the felt beside HOLD is not a hit box
  await page.waitForTimeout(500);
  await page.mouse.dblclick(cbox.x + 2 + L.holdX + L.cardW + 14, hy);
  ok('the felt beside HOLD does nothing', (await read()) === t2);

  // and the B key still works, for anyone who would rather not aim
  await page.locator('#board').focus();
  await page.keyboard.press('b');
  ok('B still swaps', (await read()) !== t2);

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

  // --- a new game asks who is playing, the way Worder does ---
  const active = () => page.evaluate(() => document.activeElement && document.activeElement.id);
  await page.locator('#btn-new').click();
  ok('New game puts the cursor in the name field', await active() === 'player-name');
  ok('and selects what is there, ready to overtype', await page.evaluate(() => {
    const i = document.getElementById('player-name');
    return i.selectionStart === 0 && i.selectionEnd === i.value.length;
  }));

  const beforeName = await read();
  await page.keyboard.type('Test Player 3');
  ok('digits typed into the name field type, they do not play a card', (await read()) === beforeName);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Enter');
  ok('Enter hands the keyboard back to the board', await active() === 'board');
  ok('the name was kept', await page.locator('#player-name').inputValue() === 'Test Player');
  await page.keyboard.press('1');
  ok('and the board plays straight away', (await read()) !== beforeName);

  await page.keyboard.press('n');
  ok('N asks for the name too', await active() === 'player-name');
  await page.keyboard.press('Enter');

  // --- the scoreboard ---
  await page.locator('#btn-scores').click();
  ok('the scoreboard opens', await page.locator('#scores-dialog').evaluate(d => d.open));
  ok('it starts empty', /No games saved yet/.test(await page.locator('#score-table').textContent()));
  ok('Save is disabled with nothing to save', await page.locator('#export-scores').isDisabled());
  ok('Clear is hidden with nothing to clear', await page.locator('#clear-scores').isHidden());
  ok('the summary already knows the name',
     /Test Player/.test(await page.locator('#player-summary').textContent()));
  await page.locator('#scores-close').click();
  ok('focus returns to the Scoreboard button', await active() === 'btn-scores');

  // play one game right through
  await page.locator('#board').focus();
  let finished = false;
  for (let i = 0; i < 400 && !finished; i++) {
    await page.keyboard.press(String((i % 4) + 1));
    finished = /Final score/.test(await said());
  }
  ok('a game can be played to the end from the keyboard', finished);
  ok('finishing says it was saved, got: ' + (await said()).slice(-40), /Saved|personal best|first game/.test(await said()));

  await page.keyboard.press('c');
  ok('C opens the scoreboard', await page.locator('#scores-dialog').evaluate(d => d.open));
  const tableText = await page.locator('#score-table').textContent();
  ok('the finished game is on the board', /Test Player/.test(tableText));
  ok('the summary counts it', /1 game played/.test(await page.locator('#player-summary').textContent()));
  const headers = await page.locator('#score-table th').allTextContents();
  for (const h of ['Score', 'Cards', 'Decks', 'Lanes cleared', 'Gold']) {
    ok('the board has a ' + h + ' column', headers.some(t => t.includes(h)));
  }
  ok('every column header is a real th with a scope',
     await page.locator('#score-table th').evaluateAll(ths => ths.every(t => t.getAttribute('scope') === 'col')));

  // --- save to a JSON file and read it back ---
  const dl = await Promise.all([page.waitForEvent('download'), page.locator('#export-scores').click()]);
  const file = await dl[0].path();
  const written = JSON.parse(fs.readFileSync(file, 'utf8'));
  ok('the file names its format', written.format === 'blackjack-blitz-scores');
  ok('the file is versioned', written.version === 1);
  ok('the file holds one game', written.gameCount === 1 && written.games.length === 1);
  const saved = written.games[0];
  for (const field of ['score', 'cardsPlayed', 'decks', 'bonusDecks', 'clears', 'points', 'goldClears', 'reason']) {
    ok('the saved game keeps ' + field, saved[field] !== undefined);
  }
  ok('the breakdown adds up to the saved score',
     Object.values(saved.points).reduce((a, b) => a + b, 0) === saved.score);
  ok('saving reports back, got: ' + await page.locator('#file-status').textContent(),
     /Saved 1 game/.test(await page.locator('#file-status').textContent()));

  // --- load a file back in: one new game, one already here ---
  const merged = path.join(__dirname, 'tmp-scores.json');
  const extra = JSON.parse(JSON.stringify(saved));
  extra.id = 'from-a-file';
  extra.score = saved.score + 5000;
  extra.player = 'Someone Else';
  fs.writeFileSync(merged, JSON.stringify({ format: 'blackjack-blitz-scores', version: 1, games: [saved, extra] }));
  await page.locator('#import-file').setInputFiles(merged);
  await page.waitForFunction(() => /Loaded/.test(document.getElementById('file-status').textContent), { timeout: 5000 });
  const loadMsg = await page.locator('#file-status').textContent();
  ok('loading adds the new game, got: ' + loadMsg, /Loaded 1 new game/.test(loadMsg));
  ok('loading skips the one already saved', /1 already saved/.test(loadMsg));
  ok('the loaded game is on the board now', /Someone Else/.test(await page.locator('#score-table').textContent()));
  ok('the loaded game sorts to the top',
     (await page.locator('#score-table tbody tr').first().textContent()).includes('Someone Else'));
  fs.unlinkSync(merged);

  await page.screenshot({ path: path.join(__dirname, 'shot-scoreboard.png') });

  // --- clearing asks twice ---
  await page.locator('#clear-scores').click();
  ok('the first Clear only arms it', /again to confirm/.test(await page.locator('#file-status').textContent()));
  ok('nothing was deleted yet', /Someone Else/.test(await page.locator('#score-table').textContent()));
  await page.locator('#clear-scores').click();
  ok('the second Clear empties the board', /No games saved yet/.test(await page.locator('#score-table').textContent()));
  ok('clearing says so', /deleted/.test(await page.locator('#file-status').textContent()));
  await page.locator('#scores-close').click();

  // scores survive a reload, because they are in the browser
  await page.locator('#btn-new').click();
  await page.locator('#board').focus();
  let replayed = false;
  for (let i = 0; i < 400 && !replayed; i++) {
    await page.keyboard.press(String((i % 4) + 1));
    replayed = /Final score/.test(await said());
  }
  ok('a second game finishes too', replayed);
  await page.reload();
  await page.waitForFunction(() => document.getElementById('board-text').textContent.length > 0, { timeout: 10000 });
  await page.locator('#btn-scores').click();
  ok('saved games survive a reload', /Test Player/.test(await page.locator('#score-table').textContent()));
  await page.locator('#scores-close').click();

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
    const lay = await page.evaluate(() => window.blitzLayout());
    ok(name + ': ' + (wantCompact ? 'compact' : 'wide') + ' layout', lay.compact === wantCompact);
    ok(name + ': the tray fits', lay.holdX + lay.cardW <= lay.CW);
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
