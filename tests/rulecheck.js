// Runs the sketch's rules in Node, with p5 and the DOM stubbed, against an
// independent implementation of Blackjack Blitz.
const fs = require('fs'), vm = require('vm'), path = require('path');
const SRC = path.join(__dirname, '..', 'sketch.js');
const SCORES = path.join(__dirname, '..', 'scores.js');

function load(opts = {}) {
  const captured = { saved: null, store: {} };
  const fake = { textContent: '', addEventListener() {}, showModal() {}, close() {}, focus() {}, open: false,
                 value: '', disabled: false, hidden: false, innerHTML: '', className: '', files: null };
  const sandbox = {
    console, Math,
    captured,
    p5: {},                      // the sketch turns p5's friendly errors off at load
    saveJSON: (data, name) => { captured.saved = { data, name }; },
    window: opts.noStorage ? undefined : {
      localStorage: {
        getItem: k => (k in captured.store ? captured.store[k] : null),
        setItem: (k, v) => { captured.store[k] = String(v); }
      }
    },
    document: { getElementById: () => fake, querySelector: () => null,
                fonts: { ready: Promise.resolve(), check: () => true } },
    redraw() {}, noLoop() {}, createCanvas: () => ({ parent() {} }), describe() {}, textFont() {},
    background() {}, fill() {}, noFill() {}, stroke() {}, noStroke() {}, strokeWeight() {},
    rect() {}, line() {}, triangle() {}, text() {}, textAlign() {}, textSize() {},
    LEFT: 0, RIGHT: 1, CENTER: 2, TOP: 3, BOTTOM: 4,
    UP_ARROW: 38, DOWN_ARROW: 40, ENTER: 13,
    mouseX: 0, mouseY: 0, key: '', keyCode: 0
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(SCORES, 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(SRC, 'utf8'), ctx);
  return { ev: (c) => vm.runInContext(c, ctx), ctx, captured };
}

// ---------- independent reference ----------
const refRank = c => ((c - 1) % 13) + 1;
const refSuit = c => Math.floor(((c - 1) % 52) / 13) + 1;
const refGold = c => c > 52;
function refTotal(st, lane) {
  let t = 0, a = 0;
  for (let i = 0; i < st.size[lane]; i++) {
    const r = refRank(st.lanes[lane * 5 + i]);
    if (r === 1) { a++; t += 11; } else t += Math.min(r, 10);
  }
  while (t > 21 && a > 0) { t -= 10; a--; }
  return t;
}
const freshRef = () => ({
  lanes: new Array(20).fill(0), size: [0, 0, 0, 0],
  broken: [false, false, false, false], mult: [1, 1, 1, 1],
  score: 0, streak: 1, meter: 0, played: 0, undos: 1, decks: 1, gotBonus: false
});
const copyRef = r => JSON.parse(JSON.stringify(r));
function refPlace(st, lane, card) {
  st.lanes[lane * 5 + st.size[lane]] = card;
  st.size[lane]++; st.played++;
  const total = refTotal(st, lane), size = st.size[lane];
  const wipe = () => { for (let i = 0; i < 5; i++) st.lanes[lane * 5 + i] = 0; st.size[lane] = 0; };
  if (total > 21) { st.broken[lane] = true; st.mult[lane] = 1; st.streak = 1; wipe(); return 'break'; }
  if (total === 21 || size === 5) {
    let base;
    if (total === 21 && size === 2) base = 300;
    else if (total === 21 && size === 5) base = 200;
    else if (total === 21) base = 250;
    else base = 150;
    let gained = base * st.mult[lane] * st.streak;
    if (refGold(card)) gained *= 2;
    st.score += gained;
    st.mult[lane] = Math.min(9, st.mult[lane] + 1);
    st.streak = Math.min(9, st.streak + 1);
    st.meter++;
    for (let i = 0; i < 4; i++) st.broken[i] = false;
    wipe();
    if (st.meter >= 10) { st.meter = 0; st.undos++; st.decks++; st.gotBonus = true; }
    return 'score';
  }
  return 'none';
}

const fails = [];
const note = m => { if (fails.length < 25) fails.push(m); };
const check = (label, got, want) => { if (got !== want) note(`${label}: got ${got}, expected ${want}`); };

// ---------- card decoding ----------
{
  const { ev } = load();
  ev('newGame()');
  for (let c = 1; c <= 104; c++) {
    if (ev(`rankOf(${c})`) !== refRank(c)) note(`rankOf(${c})`);
    if (ev(`suitOf(${c})`) !== refSuit(c)) note(`suitOf(${c})`);
    if (ev(`isGold(${c})`) !== refGold(c)) note(`isGold(${c})`);
  }
  const names = new Set();
  for (let c = 1; c <= 104; c++) names.add(ev(`cardName(${c})`));
  if (names.size !== 104) note('card names are not all distinct: ' + names.size);
  check('Ace of Spades', ev('cardName(1)'), 'Ace of Spades');
  check('gold King of Clubs', ev('cardName(52 + 52)'), 'gold King of Clubs');
  const slots = new Set();
  for (let l = 0; l < 4; l++) for (let p = 0; p < 5; p++) slots.add(ev(`slotFor(${l}, ${p})`));
  if (slots.size !== 20) note('slotFor does not cover 20 slots');
  // a fresh deck is a permutation of 1..52 with exactly four gilded
  for (let t = 0; t < 500; t++) {
    ev('newGame()');
    const d = ev('deck.slice()').concat([ev('current')]);
    if (d.length !== 52) { note('deck is ' + d.length); break; }
    const golds = d.filter(refGold).length;
    if (golds !== 4) { note('gold cards: ' + golds); break; }
    const base = d.map(c => ((c - 1) % 52) + 1).sort((a, b) => a - b);
    for (let k = 0; k < 52; k++) if (base[k] !== k + 1) { note('deck is not a permutation'); t = 1e9; break; }
  }
  const spots = new Set();
  for (let t = 0; t < 300; t++) { ev('newGame()'); spots.add(ev('deck.indexOf(1) + deck.indexOf(53)')); }
  if (spots.size < 30) note('shuffle looks weak: ' + spots.size);
}

// ---------- play a great many games ----------
let moves = 0, scores = 0, breaks = 0, bonuses = 0, undosUsed = 0, holds = 0, ends = 0, maxLane = 0;
function session(style) {
  const { ev } = load();
  ev('newGame()');
  let ref = freshRef(), snap = null, canUndo = false;

  for (let step = 0; step < 900; step++) {
    if (!ev('playing')) break;
    const current = ev('current');
    if (current < 1) break;

    if (Math.random() < 0.12) {
      const before = ev('hold'), legal = before > 0 || ev('deck.length') > 0;
      ev('doMove("hold")');
      if (legal) {
        holds++;
        if (ev('hold') !== current) note('hold did not stash the card in hand');
        if (before > 0 && ev('current') !== before) note('hold did not return the stashed card');
      }
      continue;
    }
    if (Math.random() < 0.10 && canUndo && ev('undosLeft') > 0) {
      const holdBefore = ev('hold');
      ev('doMove("undo")');
      undosUsed++;
      ref = copyRef(snap); ref.undos--; ref.gotBonus = false; canUndo = false; snap = null;
      if (ev('hold') !== holdBefore) note('undo changed the HOLD card');
      compare(ev, ref, 'after undo');
      continue;
    }

    const open = [0, 1, 2, 3].filter(l => !ev(`laneBroken[${l}]`));
    if (!open.length) break;
    let lane;
    if (style === 'wild') lane = Math.floor(Math.random() * 4);
    else {
      const v = Math.min(refRank(current) === 1 ? 11 : refRank(current), 10);
      let best = open[0], bestGap = 99;
      for (const l of open) {
        const gap = 21 - (ev(`laneTotal(${l})`) + v);
        if (gap >= 0 && (style === 'greedy' ? gap < bestGap : gap > 21 - bestGap)) { bestGap = gap; best = l; }
      }
      lane = best;
    }
    while (ev('cursor') > lane) ev('moveCursor(-1)');
    while (ev('cursor') < lane) ev('moveCursor(1)');
    if (ev('cursor') !== lane) note('cursor would not move to lane ' + lane);
    if (ev(`laneBroken[${lane}]`)) { ev('doMove("play")'); continue; }

    snap = copyRef(ref); ref.gotBonus = false;
    const outcome = refPlace(ref, lane, current);
    ev('doMove("play")');
    canUndo = !ref.gotBonus;
    moves++;
    if (outcome === 'score') scores++;
    if (outcome === 'break') breaks++;
    compare(ev, ref, 'playing ' + current + ' into lane ' + lane);

    for (let l = 0; l < 4; l++) {
      const sz = ev(`laneSize[${l}]`);
      maxLane = Math.max(maxLane, sz);
      if (sz > 5) note(`lane ${l} holds ${sz} cards`);
      if (ev(`laneBroken[${l}]`) && sz !== 0) note(`broken lane ${l} still holds cards`);
      if (sz > 0 && ev(`laneTotal(${l})`) >= 21) note(`lane ${l} left sitting on 21 or more`);
      for (let p = sz; p < 5; p++) if (ev(`lanes[${l * 5 + p}]`) !== 0) note(`lane ${l} slot ${p} not cleared`);
    }
    const tally = ev('deck.length') + ev('cardsPlayed') + (ev('current') > 0 ? 1 : 0) + (ev('hold') > 0 ? 1 : 0);
    if (tally !== 52 * ref.decks) note(`cards accounted ${tally}, expected ${52 * ref.decks}`);
  }
  if (!ev('playing')) ends++;
  bonuses += ref.decks - 1;
}
function compare(ev, ref, where) {
  for (let i = 0; i < 20; i++) if (ev(`lanes[${i}]`) !== ref.lanes[i]) { note(`${where}: slot ${i}`); return; }
  for (let l = 0; l < 4; l++) {
    if (ev(`laneSize[${l}]`) !== ref.size[l]) { note(`${where}: lane ${l} size`); return; }
    if (ev(`laneBroken[${l}]`) !== ref.broken[l]) { note(`${where}: lane ${l} broken`); return; }
    if (ev(`laneMult[${l}]`) !== ref.mult[l]) { note(`${where}: lane ${l} multiplier`); return; }
  }
  if (ev('score') !== ref.score) { note(`${where}: score ${ev('score')} vs ${ref.score}`); return; }
  if (ev('streak') !== ref.streak) { note(`${where}: streak`); return; }
  if (ev('meter') !== ref.meter) { note(`${where}: meter`); return; }
  if (ev('cardsPlayed') !== ref.played) { note(`${where}: cards played`); return; }
  if (ev('undosLeft') !== ref.undos) { note(`${where}: undos ${ev('undosLeft')} vs ${ref.undos}`); return; }
}
for (let s = 0; s < 90; s++) session(['wild', 'greedy', 'safe'][s % 3]);

// ---------- targeted tests, one per rule ----------
function scenario(setup) {
  const H = load();
  H.ev('newGame()');
  H.ev('deck = []; for (let i = 0; i < 52; i++) deck.push(i + 1);');
  H.ev('for (let i = 0; i < 4; i++) { laneBroken[i] = false; laneMult[i] = 1; laneSize[i] = 0; }');
  H.ev('for (let i = 0; i < 20; i++) lanes[i] = 0;');
  H.ev('score = 0; streak = 1; meter = 0; cardsPlayed = 0; hold = 0; undo = null; playing = true;');
  setup(H);
  return H;
}
const setLane = (H, lane, cards) => {
  H.ev(`laneSize[${lane}] = ${cards.length}`);
  cards.forEach((c, i) => H.ev(`lanes[${lane * 5 + i}] = ${c}`));
};
function play(H, lane, card) {
  H.ev(`cursor = ${lane}; current = ${card}`);
  const before = H.ev('score');
  H.ev('doMove("play")');
  return H.ev('score') - before;
}
check('blackjack, Ace plus King', play(scenario(h => setLane(h, 0, [1])), 0, 13), 300);
check('blackjack on a gold King', play(scenario(h => setLane(h, 0, [1])), 0, 13 + 52), 600);
check('21 in three cards', play(scenario(h => setLane(h, 0, [10, 6])), 0, 5), 250);
check('charlie, five cards to 21', play(scenario(h => setLane(h, 0, [2, 3, 2, 4])), 0, 10), 200);
check('little charlie, five under 21', play(scenario(h => setLane(h, 0, [2, 3, 2, 4])), 0, 2), 150);
check('a bust pays nothing', play(scenario(h => setLane(h, 0, [10, 10])), 0, 13), 0);
{
  const H = scenario(h => setLane(h, 0, [1]));
  const first = play(H, 0, 13);
  setLane(H, 0, [1]);
  const second = play(H, 0, 13);
  check('first score', first, 300);
  check('second score, lane x2 and streak x2', second, 1200);
  check('lane multiplier', H.ev('laneMult[0]'), 3);
  check('streak', H.ev('streak'), 3);
}
{
  const H = scenario(h => setLane(h, 0, [1]));
  play(H, 0, 13);
  H.ev('laneMult[1] = 4');
  setLane(H, 0, [10, 10]);
  play(H, 0, 13);
  check('broken lane multiplier resets', H.ev('laneMult[0]'), 1);
  check('streak resets on a break', H.ev('streak'), 1);
  check('other lane keeps its multiplier', H.ev('laneMult[1]'), 4);
  if (!H.ev('laneBroken[0]')) note('busted lane was not locked');
}
{
  const H = scenario(h => { setLane(h, 1, [1]); h.ev('laneBroken[0] = true; laneBroken[2] = true; laneBroken[3] = true'); });
  play(H, 1, 13);
  check('every lane repaired by a 21', H.ev('openLaneCount()'), 4);
}
{
  const H = scenario(h => h.ev('laneBroken[2] = true'));
  check('a locked lane scores nothing', play(H, 2, 5), 0);
  check('a locked lane takes no card', H.ev('laneSize[2]'), 0);
  check('nothing counted as played', H.ev('cardsPlayed'), 0);
  if (H.ev('message').indexOf('locked') < 0) note('no message when playing into a locked lane');
}
{
  const H = scenario(h => { setLane(h, 0, [1]); h.ev('meter = 9'); });
  const deckBefore = H.ev('deck.length');
  play(H, 0, 13);
  check('meter resets', H.ev('meter'), 0);
  check('bonus deck adds 52 less the one drawn', H.ev('deck.length') - deckBefore, 51);
  check('bonus deck adds an undo', H.ev('undosLeft'), 2);
  if (H.ev('undo') !== null) note('a bonus-deck move can still be undone, which would mint free cards');
  const after = H.ev('deck.length');
  H.ev('doMove("undo")');
  check('undo after a bonus changes nothing', H.ev('deck.length'), after);
}
{
  const H = scenario(h => { setLane(h, 0, [10, 10]); h.ev('laneBroken[1] = true; laneBroken[2] = true; laneBroken[3] = true'); });
  play(H, 0, 13);
  if (H.ev('playing')) note('game did not end with all four lanes broken');
}
{
  const H = scenario(h => { h.ev('deck = []; hold = 0'); setLane(h, 0, [5]); });
  play(H, 0, 3);
  if (H.ev('playing')) note('game did not end when the cards ran out');
}
{
  const H = scenario(h => { setLane(h, 0, [10, 6]); h.ev('hold = 7; laneMult[0] = 3; streak = 2; meter = 4'); });
  const snap = ['score', 'streak', 'meter', 'cardsPlayed', 'laneSize[0]', 'laneMult[0]', 'lanes[0]', 'lanes[1]']
    .map(k => [k, H.ev(k)]);
  play(H, 0, 5);
  H.ev('doMove("undo")');
  for (const [k, v] of snap) check('undo restored ' + k, H.ev(k), v);
  check('undo left HOLD alone', H.ev('hold'), 7);
  check('undo returned the played card', H.ev('current'), 5);
  check('undo was spent', H.ev('undosLeft'), 0);
  const s = H.ev('score');
  H.ev('doMove("undo")');
  check('a second undo changes nothing', H.ev('score'), s);
}
{
  const H = scenario(h => setLane(h, 0, [1, 1, 1]));
  check('three aces total 13', H.ev('laneTotal(0)'), 13);
  setLane(H, 0, [1, 10]);
  check('ace plus ten is 21', H.ev('laneTotal(0)'), 21);
  setLane(H, 0, []);
  check('an empty lane totals 0', H.ev('laneTotal(0)'), 0);
}
// the layout must fit at every width, from a small phone to the cap
{
  const H = load();
  H.ev('newGame()');
  let narrowest = null, widest = null;
  for (let w = 300; w <= 1200; w += 4) {
    H.ev(`computeLayout(${w})`);
    const L = H.ev('({CW,CH,compact,roomy,cardW,cardH,gap,gutter,pad,slotX0,totalX,multX,wordX,numberX,caretX,caretH,deckX,handX,holdX,headerH,rowH,rowTop,trayY,meterY,statY,sRank,sSuit,sTotal,sLabel,sHead,sWord})');
    if (!narrowest) narrowest = L;
    widest = L;
    const lastSlotRight = L.slotX0 + 5 * L.cardW + 4 * L.gap;
    if (L.CW > 900) note(`width ${w}: canvas ${L.CW} exceeds the 900 cap`);
    if (L.cardW < 34) note(`width ${w}: cards are only ${L.cardW} wide`);
    if (lastSlotRight > L.CW) note(`width ${w}: the five slots reach ${lastSlotRight} of ${L.CW}`);
    if (L.totalX > L.CW) note(`width ${w}: the total is drawn at ${L.totalX}, off a ${L.CW} canvas`);
    if (L.roomy && L.wordX + 70 > L.CW) note(`width ${w}: the word column overflows`);
    if (L.compact && L.roomy) note(`width ${w}: compact and roomy at once`);
    if (L.caretX + L.caretH + 2 > L.slotX0) note(`width ${w}: the caret runs under the first card`);
    const digitHalf = (L.sWord + 3) * 0.45;   // the lane number is centred on numberX
    if (L.numberX + digitHalf > L.caretX) note(`width ${w}: the lane number collides with the caret`);
    if (L.cardW > 96) note(`width ${w}: cards are ${L.cardW} wide, past the cap`);
    if (L.rowTop[3] + L.rowH > L.trayY) note(`width ${w}: the last lane overlaps the tray`);
    if (L.trayY + L.cardH > L.CH) note(`width ${w}: the tray reaches past the canvas`);
    if (L.compact && L.statY + 20 > L.CH) note(`width ${w}: the stat line is off the canvas`);
    // the three tray cards must fit side by side, and the HOLD hit box has to
    // BE the drawn HOLD card: these drifted apart once and the slot went dead
    if (L.deckX !== L.pad) note(`width ${w}: the deck is not at the padding`);
    if (L.handX !== L.deckX + L.cardW + L.gap) note(`width ${w}: the hand card is misplaced`);
    if (L.holdX !== L.deckX + 2 * (L.cardW + L.gap)) note(`width ${w}: HOLD is misplaced`);
    const trayRight = L.holdX + L.cardW;
    if (trayRight > L.CW) note(`width ${w}: deck, hand and HOLD reach ${trayRight} of ${L.CW}`);
    // text never shrinks below something readable
    for (const [k, v] of Object.entries(L)) {
      if (k[0] === 's' && k.length > 1 && typeof v === 'number' && v < 10) note(`width ${w}: ${k} is ${v}px`);
    }
  }
  if (!narrowest.compact) note('a 300px phone does not get the compact layout');
  if (widest.compact) note('a wide screen still gets the compact layout');
  if (!widest.roomy) note('a wide screen does not get the roomy layout');
  console.log(`layout at 300px    canvas ${narrowest.CW}x${narrowest.CH}, cards ${narrowest.cardW}x${narrowest.cardH}, compact`);
  console.log(`layout at 1200px   canvas ${widest.CW}x${widest.CH}, cards ${widest.cardW}x${widest.cardH}, wide`);
}


// ---------- the score breakdown ----------
{
  const H = scenario(h => setLane(h, 0, [1]));
  play(H, 0, 13);                       // Ace + King = blackjack, 300
  check('blackjack counted once', H.ev('stats.clears.blackjack'), 1);
  check('blackjack points recorded', H.ev('stats.points.blackjack'), 300);
  check('nothing else counted', H.ev('stats.clears.twentyOne + stats.clears.charlie + stats.clears.littleCharlie'), 0);
  check('breakdown adds up to the score', H.ev('Object.values(stats.points).reduce((a, b) => a + b, 0)'), H.ev('score'));
  H.ev('doMove("undo")');
  check('undo rolls the breakdown back', H.ev('stats.clears.blackjack'), 0);
  check('undo rolls the points back', H.ev('stats.points.blackjack'), 0);
  check('undo does not rewind the undo count', H.ev('undosUsed'), 1);
}
{
  const H = scenario(h => setLane(h, 0, [1]));
  play(H, 0, 13 + 52);                  // the same hand, finished on a gold card
  check('gold clear counted', H.ev('stats.goldClears'), 1);
  check('gold bonus is the half that doubling added', H.ev('stats.goldBonus'), 300);
  check('gold total', H.ev('score'), 600);
}
{
  const H = scenario(h => setLane(h, 0, [10, 10]));
  play(H, 0, 13);                       // 30, a bust
  check('a broken lane is counted', H.ev('stats.lanesBroken'), 1);
  check('a bust scores nothing anywhere', H.ev('Object.values(stats.points).reduce((a, b) => a + b, 0)'), 0);
}
// the breakdown must still add up at the end of a whole random game
for (let t = 0; t < 40; t++) {
  const H = load();
  H.ev('newGame()');
  for (let i = 0; i < 400 && H.ev('playing'); i++) {
    H.ev(`cursor = ${Math.floor(Math.random() * 4)}`);
    H.ev('doMove("play")');
  }
  const sum = H.ev('Object.values(stats.points).reduce((a, b) => a + b, 0)');
  if (sum !== H.ev('score')) { note(`game ${t}: breakdown sums to ${sum}, score is ${H.ev('score')}`); break; }
  if (H.ev('playing') === false) {
    const saved = H.ev('savedGames.length');
    if (saved !== 1) { note(`a finished game was not recorded (${saved} saved)`); break; }
    const g = H.ev('savedGames[0]');
    if (g.score !== H.ev('score')) note('the recorded score does not match the game');
    if (g.cardsPlayed !== H.ev('cardsPlayed')) note('the recorded card count does not match');
    if (g.decks !== 1 + H.ev('stats.bonusDecks')) note('the recorded deck count does not match');
    if (g.reason !== 'lanes' && g.reason !== 'cards') note('the recorded reason is not one of the two');
  }
}

// ---------- saved games, sorting and the summary ----------
{
  const H = load();
  H.ev('newGame()');
  const add = (player, score, cards) =>
    H.ev(`playerName = ${JSON.stringify(player)}; recordGame({score: ${score}, cardsPlayed: ${cards}, decks: 1, clears: {blackjack: 1}, points: {blackjack: ${score}}})`);
  add('Dude', 900, 30); add('Dude', 2400, 55); add('Other', 1500, 40); add('Dude', 300, 12);
  check('four games saved', H.ev('savedGames.length'), 4);
  const top = H.ev('topScores()');
  check('top score first', top[0].score, 2400);
  check('sorted downwards', top.map(g => g.score).join(','), '2400,1500,900,300');
  check('topScores respects its limit', H.ev('topScores(2).length'), 2);
  H.ev('playerName = "Dude"');
  const summary = H.ev('playerSummaryText()');
  if (!/3 games played/.test(summary)) note('summary game count: ' + summary);
  if (!/best 2400/.test(summary)) note('summary best: ' + summary);
  if (!/average 1200\.0/.test(summary)) note('summary average: ' + summary);
  if (!/97 cards played in all/.test(summary)) note('summary card total: ' + summary);
  H.ev('playerName = "Nobody"');
  if (!/no saved games yet/.test(H.ev('playerSummaryText()'))) note('a new player should get the empty summary');
  // the browser keeps them
  const stored = JSON.parse(H.captured.store['blitz.scores.v1'] || '[]');
  check('written to localStorage', stored.length, 4);
  check('read back from localStorage', H.ev('loadSavedGames().length'), 4);
}
// with no localStorage at all the game must still run
{
  const H = load({ noStorage: true });
  H.ev('newGame()');
  H.ev('recordGame({score: 100, cardsPlayed: 5, decks: 1})');
  check('memory fallback keeps the game', H.ev('savedGames.length'), 1);
  check('memory fallback reads back', H.ev('loadSavedGames().length'), 1);
}

// ---------- normalizeGame is the gate on anything untrusted ----------
{
  const H = load();
  const bad = ['null', 'undefined', '42', '"nope"', '{}', '{score: "x", date: "2026-01-01"}',
               '{score: 10, date: "not a date"}', '{score: -5, date: "2026-01-01"}'];
  for (const b of bad) if (H.ev(`normalizeGame(${b})`) !== null) note('normalizeGame accepted ' + b);
  const g = H.ev('normalizeGame({score: 1234.6, date: "2026-01-02T03:04:05Z", player: "   A Very Long Player Name That Goes On   ", cardsPlayed: -3, decks: 0, bestStreak: 99, bestLaneMult: -1, reason: "nonsense", clears: {blackjack: "2", bogus: 5}, points: {blackjack: 600}})');
  check('score rounded', g.score, 1235);
  check('player trimmed to 24', g.player.length, 24);
  check('negative card count clamped', g.cardsPlayed, 0);
  check('deck count is at least 1', g.decks, 1);
  check('streak clamped to 9', g.bestStreak, 9);
  check('lane multiplier clamped up to 1', g.bestLaneMult, 1);
  check('unknown reason falls back', g.reason, 'lanes');
  check('clear counts coerced', g.clears.blackjack, 2);
  check('missing kinds filled in', g.clears.littleCharlie, 0);
  if ('bogus' in g.clears) note('normalizeGame kept an unknown clear kind');
}
// the oldest games are dropped once the store is full
{
  const H = load();
  H.ev(`savedGames = []; for (let i = 0; i < MAX_SAVED_GAMES + 5; i++) savedGames.push(normalizeGame({score: i, date: new Date(2020, 0, 1, 0, i).toISOString()}));`);
  const trimmed = H.ev('persistGames()');
  check('trim count reported', trimmed, 5);
  check('kept at the cap', H.ev('savedGames.length'), H.ev('MAX_SAVED_GAMES'));
  check('the oldest went, not the newest', H.ev('savedGames[0].score'), 5);
}


// ---------- writing and reading the JSON file ----------
(async () => {
  {
    const H = load();
    const empty = H.ev('downloadScores()');
    if (empty.ok) note('downloadScores claimed success with nothing saved');
    H.ev('playerName = "Dude"; recordGame({score: 700, cardsPlayed: 22, decks: 2, bonusDecks: 1, goldClears: 1, goldBonus: 150, lanesBroken: 2, bestStreak: 3, bestLaneMult: 2, undosUsed: 1, reason: "cards", clears: {blackjack: 1, twentyOne: 2}, points: {blackjack: 300, twentyOne: 400}})');
    const res = H.ev('downloadScores()');
    if (!res.ok) note('downloadScores failed: ' + res.msg);
    const w = H.captured.saved;
    if (!w) { note('saveJSON was never called'); }
    else {
      check('file name', /^blackjack-blitz-scores-\d{4}-\d{2}-\d{2}\.json$/.test(w.name), true);
      check('format tag', w.data.format, 'blackjack-blitz-scores');
      check('version tag', w.data.version, 1);
      check('game count', w.data.gameCount, 1);
      const g = w.data.games[0];
      check('the file keeps the score', g.score, 700);
      check('the file keeps the cards used', g.cardsPlayed, 22);
      check('the file keeps the extra decks', g.bonusDecks, 1);
      check('the file keeps the breakdown', g.points.twentyOne, 400);
      check('the file keeps the gold bonus', g.goldBonus, 150);
      check('the file keeps how it ended', g.reason, 'cards');
    }
  }
  // loading merges, skips what it already has, and refuses nonsense
  {
    const H = load();
    H.ev('playerName = "Dude"; recordGame({score: 100, cardsPlayed: 4, decks: 1})');
    const mine = H.ev('savedGames[0]');
    const payload = {
      format: 'blackjack-blitz-scores', version: 1, games: [
        mine,                                                      // already here
        { id: 'x1', score: 555, cardsPlayed: 20, decks: 1, date: '2026-05-05T10:00:00Z', player: 'Other' },
        { score: 'rubbish' },                                      // unreadable
        null                                                       // unreadable
      ]
    };
    H.ev(`__file = { name: "in.json", text: async () => ${JSON.stringify(JSON.stringify(payload))} }`);
    const r = await H.ev('loadScoresFile(__file)');
    if (!r.ok) note('a good file was rejected: ' + r.msg);
    if (!/Loaded 1 new game/.test(r.msg)) note('wrong added count: ' + r.msg);
    if (!/1 already saved/.test(r.msg)) note('duplicate not reported: ' + r.msg);
    if (!/2 unreadable/.test(r.msg)) note('invalid entries not reported: ' + r.msg);
    check('one game added', H.ev('savedGames.length'), 2);

    // a bare array of games is accepted too
    H.ev(`__file2 = { name: "bare.json", text: async () => ${JSON.stringify(JSON.stringify([{ id: 'x2', score: 42, date: '2026-06-06T10:00:00Z' }]))} }`);
    const r2 = await H.ev('loadScoresFile(__file2)');
    if (!r2.ok) note('a bare array was rejected: ' + r2.msg);
    check('bare array added', H.ev('savedGames.length'), 3);

    // and the two ways a file can be wrong
    H.ev(`__bad = { name: "junk.json", text: async () => "{not json" }`);
    const r3 = await H.ev('loadScoresFile(__bad)');
    if (r3.ok || !/isn't a valid JSON file/.test(r3.msg)) note('bad JSON not caught: ' + r3.msg);
    H.ev(`__wrong = { name: "other.json", text: async () => ${JSON.stringify(JSON.stringify({ format: 'worder-scores', games: [] }))} }`);
    const r4 = await H.ev('loadScoresFile(__wrong)');
    if (r4.ok || !/doesn't look like a Blackjack Blitz scores file/.test(r4.msg)) note("another game's file not caught: " + r4.msg);
    check('nothing was added by the bad files', H.ev('savedGames.length'), 3);

    H.ev('clearAllScores()');
    check('clearing empties the board', H.ev('savedGames.length'), 0);
    check('clearing empties the browser too', H.ev('loadSavedGames().length'), 0);
  }

  console.log(`cards played       ${moves}`);

console.log(`lanes scored       ${scores}`);
console.log(`lanes broken       ${breaks}`);
console.log(`bonus decks        ${bonuses}`);
console.log(`undos used         ${undosUsed}`);
console.log(`hold swaps         ${holds}`);
console.log(`games ended        ${ends}`);
console.log(`most cards in lane ${maxLane}`);
  console.log(fails.length ? '\nFAILURES:\n' + fails.join('\n') : '\nAll checks passed.');
  process.exit(fails.length ? 1 : 0);
})();
