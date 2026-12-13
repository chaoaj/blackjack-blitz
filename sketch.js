// Blackjack Blitz - p5.js 2.4.0
// CS101. A port of the MakeCode Arcade version: same rules, same four lanes.
//
// A card is one number. 1 to 52 is an ordinary card and the same number plus 52
// is the gold version of it, so rank, suit and gold all come back out of a
// single number with remainder and integer division.
//
//   rank 1 = Ace, 11 = Jack, 12 = Queen, 13 = King
//   suit 1 = Spades, 2 = Hearts, 3 = Diamonds, 4 = Clubs

// Skip p5's friendly-error checks; this sketch does not need them.
// This does NOT stop p5 2.4.0 fetching its translation strings. That happens
// while p5 itself loads, before any sketch code runs, and is not gated by this
// flag: p5 tries ./<navigator.language>.json beside the page first and only
// then a CDN, so offline it fails once, harmlessly. Dropping an en-US.json next
// to index.html would silence it for most browsers.
p5.disableFriendlyErrors = true;

// ---------------------------------------------------------------- palette
// A dark felt table. Every text pair below clears 4.5:1 and every boundary
// clears 3:1 against the surface it sits on, so the responsive text sizes
// further down are free to change without re-checking anything.
// tests/contrast.js proves it.

const FIELD = "#14402C";   // the green field
const TEXT = "#F4F2EA";    // on the field
const MUTED = "#B9C9BF";
const ACCENT = "#9DB9F2";  // the chosen lane
const WARN = "#F2916B";    // a lane about to settle, and the broken-lane marks
const GOOD = "#7FD0A6";    // multipliers and the meter
const SLOT = "#7FA891";    // empty slot outlines
const DECKBACK = "#3E62B0";
const TRACK = "#0E2B1E";   // the meter trough
const WHITE = "#FFFFFF";   // a card face
const INK = "#1C1C22";     // on a card face
const RED = "#B3261E";     // hearts and diamonds, 6.5:1 on white
const GOLD = "#E8B52B";    // the gold banner, with ink on it

const LANES = 4;
const SLOTS = 5;           // five cards in a lane always settles it

const SUIT_GLYPH = ["\u2660", "\u2665", "\u2666", "\u2663"];
const SUIT_NAME = ["Spades", "Hearts", "Diamonds", "Clubs"];
const RANK_NAME = ["Ace", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Jack", "Queen", "King"];

// ---------------------------------------------------------------- state

let lanes, laneSize, laneBroken, laneMult;
let deck, current, hold, cursor;
let score, streak, meter, cardsPlayed, undosLeft, playing;
let undo;              // one snapshot, or null
let message;           // the last thing that happened, drawn on the board
let stats;             // the score breakdown, rolled back by undo with everything else
let undosUsed;         // not rolled back: it counts what the player spent
let ui = null;         // the page controls, found once in setup
let lastHoldTap = 0;   // when HOLD was last tapped, for the double tap
const DOUBLE_TAP_MS = 400;

// ---------------------------------------------------------------- layout
// Everything the sketch draws is measured from the width it is given, so the
// same board works on a phone, a tablet and a desktop. compact drops the
// wordy right-hand column that will not fit on a narrow screen.

let CW, CH, compact, roomy;
let cardW, cardH, gap, gutter, pad, slotX0, totalX, multX, wordX, numberX, caretX;
let deckX, handX, holdX;
let headerH, rowH, rowTop, trayY, meterY, statY, caretH;
let sRank, sSuit, sTotal, sLabel, sHead, sWord;

const CARD_MAX = 96;          // past this the cards just look silly

function computeLayout(availableWidth) {
  CW = Math.max(300, Math.min(900, Math.floor(availableWidth)));
  compact = CW < 640;         // phone: the readout column shrinks to the total
  roomy = CW >= 820;          // only here is there room for LOCKED and "one to go"

  const basePad = compact ? 8 : 12;
  gutter = compact ? 26 : 46;                       // lane number, and the caret
  const readout = compact ? 52 : roomy ? 280 : 120;
  gap = compact ? 5 : 10;

  cardW = Math.min(CARD_MAX,
    Math.floor((CW - gutter - readout - (SLOTS - 1) * gap - basePad * 2) / SLOTS));
  cardH = Math.round(cardW * 1.3);

  // whatever the cap leaves over is split either side, so the board stays centred
  const contentW = gutter + SLOTS * cardW + (SLOTS - 1) * gap + readout;
  pad = Math.max(basePad, Math.floor((CW - contentW) / 2));

  numberX = pad + (compact ? 1 : 12);
  slotX0 = pad + gutter;
  caretX = slotX0 - (compact ? 14 : 18);            // clear of the first card
  totalX = slotX0 + SLOTS * cardW + (SLOTS - 1) * gap + (compact ? 46 : 74);
  multX = totalX + 22;
  wordX = totalX + 104;

  headerH = compact ? 38 : 52;
  rowH = cardH + (compact ? 9 : 14);
  rowTop = [];
  for (let i = 0; i < LANES; i++) rowTop.push(headerH + i * rowH);

  deckX = pad;                      // the tray: deck, the card in hand, HOLD
  handX = deckX + cardW + gap;
  holdX = deckX + 2 * (cardW + gap);

  trayY = headerH + LANES * rowH + (compact ? 16 : 20);
  if (compact) {
    meterY = trayY + cardH + 22;
    statY = meterY + 34;
    CH = statY + 28;
  } else {
    meterY = trayY + 26;
    statY = meterY + 32;
    CH = trayY + cardH + 24;
  }

  caretH = Math.max(6, Math.min(10, cardH * 0.10));

  sRank = Math.max(13, Math.round(cardW * 0.30));
  sSuit = Math.max(15, Math.round(cardW * 0.38));
  sTotal = Math.max(17, Math.round(cardW * 0.40));
  sLabel = Math.max(10, Math.round(cardW * 0.17));
  sHead = Math.max(16, Math.round(cardW * 0.30));
  sWord = Math.max(11, Math.round(cardW * 0.21));
}

function boardWidth() {
  const el = document.getElementById("board");
  // less the canvas's own 2px border on each side, so it never overflows
  return el && el.clientWidth ? el.clientWidth - 4 : 880;
}

// ---------------------------------------------------------------- the deck

function rankOf(card) {
  return ((card - 1) % 13) + 1;
}

function suitOf(card) {
  return Math.floor(((card - 1) % 52) / 13) + 1;
}

function isGold(card) {
  return card > 52;
}

function cardName(card) {
  const name = RANK_NAME[rankOf(card) - 1] + " of " + SUIT_NAME[suitOf(card) - 1];
  return isGold(card) ? "gold " + name : name;
}

// Adds a fresh 52 to the deck: four of them gold, then shuffled among themselves
// with Fisher-Yates.
function addDeck() {
  const startAt = deck.length;
  for (let i = 0; i < 52; i++) deck.push(i + 1);
  for (let i = 0; i < 4; i++) deck[startAt + i] += 52;
  for (let i = 0; i < 51; i++) {
    const j = startAt + Math.floor(Math.random() * (52 - i)) + i;
    const held = deck[startAt + i];
    deck[startAt + i] = deck[j];
    deck[j] = held;
  }
}

function drawNext() {
  if (deck.length > 0) current = deck.pop();
  else if (hold > 0) { current = hold; hold = 0; }
  else current = 0;
}

// ---------------------------------------------------------------- lanes

// Lane L owns slots L*5 .. L*5+4 of one flat list, the same shape as the
// Arcade version so the two can be read side by side.
function slotFor(lane, position) {
  return lane * SLOTS + position;
}

// An Ace counts 11 until that would bust, then it counts 1.
function laneTotal(lane) {
  let total = 0;
  let aces = 0;
  for (let i = 0; i < laneSize[lane]; i++) {
    const r = rankOf(lanes[slotFor(lane, i)]);
    if (r === 1) { aces++; total += 11; }
    else total += Math.min(r, 10);
  }
  while (total > 21 && aces > 0) { total -= 10; aces--; }
  return total;
}

function clearLane(lane) {
  for (let i = 0; i < SLOTS; i++) lanes[slotFor(lane, i)] = 0;
  laneSize[lane] = 0;
}

function openLaneCount() {
  let open = LANES;
  for (let i = 0; i < LANES; i++) if (laneBroken[i]) open--;
  return open;
}

function repairAllLanes() {
  for (let i = 0; i < LANES; i++) laneBroken[i] = false;
}

// ---------------------------------------------------------------- scoring

function scoreLane(lane, lastCard) {
  const total = laneTotal(lane);
  const size = laneSize[lane];
  let base = 150;
  let headline = "Little Charlie";
  let kind = "littleCharlie";
  if (total === 21 && size === 2) { base = 300; headline = "Blackjack"; kind = "blackjack"; }
  else if (total === 21 && size === 5) { base = 200; headline = "Charlie"; kind = "charlie"; }
  else if (total === 21) { base = 250; headline = "21"; kind = "twentyOne"; }

  let gained = base * laneMult[lane] * streak;
  stats.bestLaneMult = Math.max(stats.bestLaneMult, laneMult[lane]);
  stats.bestStreak = Math.max(stats.bestStreak, streak);
  if (isGold(lastCard)) {
    stats.goldClears++;
    stats.goldBonus += gained;      // the doubling is worth the same again
    gained *= 2;
    headline += " on gold";
  }
  stats.clears[kind]++;
  stats.points[kind] += gained;

  score += gained;
  laneMult[lane] = Math.min(9, laneMult[lane] + 1);
  streak = Math.min(9, streak + 1);
  meter++;
  repairAllLanes();
  clearLane(lane);

  let note = headline + ", plus " + gained + ". Lane " + (lane + 1) +
             " clears and every lane is repaired.";
  if (meter >= 10) {
    meter = 0;
    addDeck();
    undosLeft++;
    stats.bonusDecks++;
    undo = null;          // the bonus locks the move in, so it cannot be claimed twice
    note += " The 21 meter is full: a bonus deck of 52 cards and one more undo.";
  }
  return note;
}

function breakLane(lane) {
  stats.lanesBroken++;
  laneBroken[lane] = true;
  laneMult[lane] = 1;
  streak = 1;
  clearLane(lane);
  return "Lane " + (lane + 1) + " went over 21 and is locked. Score 21 anywhere to repair it.";
}

function saveUndo() {
  undo = {
    lanes: lanes.slice(),
    laneSize: laneSize.slice(),
    laneBroken: laneBroken.slice(),
    laneMult: laneMult.slice(),
    score, streak, meter, cardsPlayed,
    stats: copyStats(stats),
    card: current
  };
}

function takeBackMove() {
  if (undosLeft < 1 || !undo) return "There is no move to take back.";
  lanes = undo.lanes.slice();
  laneSize = undo.laneSize.slice();
  laneBroken = undo.laneBroken.slice();
  laneMult = undo.laneMult.slice();
  score = undo.score;
  streak = undo.streak;
  meter = undo.meter;
  cardsPlayed = undo.cardsPlayed;
  stats = copyStats(undo.stats);
  undosUsed++;
  if (current > 0) deck.push(current);   // the card drawn after the move goes back
  current = undo.card;                   // and the played card returns to your hand
  undosLeft--;
  undo = null;                           // HOLD is deliberately left alone
  return "Took back the last move. " + undosLeft + " undo left.";
}

// Plays the card in hand into a lane and returns what happened, in words.
function placeCard(lane, card) {
  saveUndo();
  lanes[slotFor(lane, laneSize[lane])] = card;
  laneSize[lane]++;
  cardsPlayed++;
  const total = laneTotal(lane);
  if (total > 21) return breakLane(lane);
  if (total === 21 || laneSize[lane] === SLOTS) return scoreLane(lane, card);
  return cardName(card) + " into lane " + (lane + 1) + ", now " + total + ".";
}

// ---------------------------------------------------------------- a new game

function newGame() {
  lanes = new Array(LANES * SLOTS).fill(0);
  laneSize = new Array(LANES).fill(0);
  laneBroken = new Array(LANES).fill(false);
  laneMult = new Array(LANES).fill(1);
  deck = [];
  hold = 0;
  cursor = 0;
  score = 0;
  streak = 1;
  meter = 0;
  cardsPlayed = 0;
  undosLeft = 1;
  undosUsed = 0;
  stats = freshStats();
  playing = true;
  undo = null;
  message = "Choose a lane and play your card.";
  addDeck();
  drawNext();
}

function gameOverCheck() {
  if (openLaneCount() === 0) return endGame("lanes", "All four lanes broke.");
  if (current < 1) return endGame("cards", "Out of cards.");
  return "";
}

// Everything worth keeping about the game just finished.
function finishedSummary(reason) {
  return {
    score, cardsPlayed, reason,
    decks: 1 + stats.bonusDecks,
    bonusDecks: stats.bonusDecks,
    lanesBroken: stats.lanesBroken,
    bestStreak: stats.bestStreak,
    bestLaneMult: stats.bestLaneMult,
    goldClears: stats.goldClears,
    goldBonus: stats.goldBonus,
    undosUsed,
    clears: stats.clears,
    points: stats.points
  };
}

function endGame(reason, lead) {
  playing = false;
  const result = recordGame(finishedSummary(reason));
  let said = lead + " Final score " + score + " from " + cardsPlayed + " cards.";
  if (result.saved) {
    said += result.firstGame ? " Saved as your first game."
      : result.personalBest ? " A new personal best, beating " + result.previousBest + ". Saved."
      : " Saved to the scoreboard.";
  }
  renderScoreboard();
  return said;
}

// ---------------------------------------------------------------- moves

// Every move goes through here so the board, the message and the screen
// reader all stay in step.
function doMove(what) {
  if (!playing) return;
  let said = "";
  if (what === "play") {
    if (laneBroken[cursor]) said = "Lane " + (cursor + 1) + " is locked. Score 21 anywhere to repair it.";
    else if (current < 1) said = "There is no card in your hand.";
    else {
      said = placeCard(cursor, current);
      drawNext();
      const over = gameOverCheck();
      if (over) said += " " + over;
    }
  } else if (what === "hold") {
    if (current < 1) said = "There is no card to swap.";
    else if (hold < 1 && deck.length < 1) said = "Nothing to swap with and no cards left to draw.";
    else {
      const keep = hold;
      hold = current;
      if (keep > 0) current = keep; else drawNext();
      said = "Stashed the " + cardName(hold) + ". Now holding the " + cardName(current) + ".";
    }
  } else if (what === "undo") {
    said = takeBackMove();
  }
  message = said;
  announce(said);
  redraw();
}

function moveCursor(by) {
  if (!playing) return;
  cursor = Math.max(0, Math.min(LANES - 1, cursor + by));
  const t = laneBroken[cursor] ? "locked" : laneTotal(cursor) + ", " + laneSize[cursor] + " cards";
  announce("Lane " + (cursor + 1) + ", " + t + ".");
  redraw();
}

// ---------------------------------------------------------------- announcing

// Canvas text is invisible to a screen reader, so every change is mirrored
// into two live regions: what just happened, and the state of the board.
function announce(said) {
  const status = document.getElementById("status");
  if (status) status.textContent = said;
  const board = document.getElementById("board-text");
  if (board) board.textContent = boardSummary();
}

function boardSummary() {
  const parts = [];
  for (let lane = 0; lane < LANES; lane++) {
    if (laneBroken[lane]) { parts.push("Lane " + (lane + 1) + " locked"); continue; }
    const cards = [];
    for (let i = 0; i < laneSize[lane]; i++) cards.push(cardName(lanes[slotFor(lane, i)]));
    const mult = laneMult[lane] > 1 ? ", multiplier " + laneMult[lane] : "";
    parts.push("Lane " + (lane + 1) + ": " + (cards.length ? cards.join(", ") + ", total " + laneTotal(lane) : "empty") + mult);
  }
  parts.push("In hand " + (current > 0 ? cardName(current) : "nothing"));
  parts.push("HOLD " + (hold > 0 ? cardName(hold) : "empty"));
  parts.push("Score " + score + ", streak " + streak + ", meter " + meter + " of 10, undos " + undosLeft +
             ", " + deck.length + " cards left");
  return parts.join(". ") + ".";
}

// A new game asks who is playing first. Focus lands in the name field, and
// Enter there hands the keyboard back to the board.
function startNewGame() {
  newGame();
  renderScoreboard();
  announce("New game. Type a player name, or press Enter to start playing.");
  redraw();
  if (ui && ui.playerName) {
    ui.playerName.focus({ preventScroll: true });
    ui.playerName.select();
  }
}

// ---------------------------------------------------------------- scoreboard

function openScores() {
  disarmClear();
  setFileStatus("", true);
  renderScoreboard();
  ui.scoresDialog.showModal();
}

function setFileStatus(msg, ok) {
  ui.fileStatus.textContent = msg;
  ui.fileStatus.className = "file-status " + (msg ? (ok ? "ok" : "bad") : "");
}

let clearArmed = false;
function askToClear() {
  if (!clearArmed) {
    clearArmed = true;
    ui.clearScores.textContent = "Tap again to delete every score";
    setFileStatus("Press \u201cClear saved scores\u201d again to confirm. This cannot be undone.", false);
    return;
  }
  clearAllScores();
  disarmClear();
  renderScoreboard();
  setFileStatus("All saved scores were deleted.", true);
  document.getElementById("scores-close").focus();   // Save is disabled now, do not strand focus
}
function disarmClear() {
  clearArmed = false;
  if (ui && ui.clearScores) ui.clearScores.textContent = "Clear saved scores";
}

function renderScoreboard() {
  if (!ui || !ui.playerSummary) return;
  ui.playerSummary.textContent = playerSummaryText();
  ui.exportScores.disabled = !savedGames.length;
  ui.clearScores.hidden = !savedGames.length;
  if (!savedGames.length) {
    ui.scoreTable.innerHTML = "<p class=\"small-note\">No games saved yet.</p>";
    return;
  }
  const top = topScores();
  let html = `<table class="scores"><caption>Top ${top.length} on this device</caption><thead><tr>
    <th scope="col">#</th><th scope="col">Player</th><th scope="col">Score</th>
    <th scope="col">Cards</th><th scope="col">Decks</th><th scope="col">Lanes cleared</th>
    <th scope="col">Gold</th><th scope="col">Best &times;</th><th scope="col">Date</th>
    </tr></thead><tbody>`;
  top.forEach((g, i) => {
    const mine = sameName(g.player, playerName);
    const cls = [mine ? "mine" : "", g.id === latestGameId ? "latest" : ""].join(" ").trim();
    html += `<tr${cls ? ` class="${cls}"` : ""}>
      <td class="num">${i + 1}${g.id === latestGameId ? '<span class="sr-only"> (this game)</span>' : ""}</td>
      <td>${escapeHTML(g.player)}${mine ? ' <span class="small-note">(you)</span>' : ""}</td>
      <td class="num"><strong>${g.score}</strong></td>
      <td class="num">${g.cardsPlayed}</td>
      <td class="num">${g.decks}${g.bonusDecks ? ' <span class="small-note">(+' + g.bonusDecks + ")</span>" : ""}</td>
      <td>${escapeHTML(breakdownText(g))}</td>
      <td class="num">${g.goldClears ? g.goldClears + " (+" + g.goldBonus + ")" : "\u2013"}</td>
      <td class="num">${g.bestStreak}/${g.bestLaneMult}</td>
      <td>${formatDate(g.date)}</td></tr>`;
  });
  ui.scoreTable.innerHTML = html + "</tbody></table>";
}

// ---------------------------------------------------------------- p5 setup

async function setup() {
  computeLayout(boardWidth());
  createCanvas(CW, CH).parent("board");

  // p5 2.x allows an async setup, so the first frame can wait for the web font.
  // textFont takes ONE family, never a CSS stack, and falls back silently, so
  // the font is checked rather than assumed.
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
  textFont(document.fonts && document.fonts.check("16px Raleway") ? "Raleway" : "Verdana");

  describe("Blackjack Blitz. Four lanes of up to five cards each on a green " +
           "field, with the deck, the card in your hand and the HOLD slot along " +
           "the bottom. Fill a lane to exactly 21 to score it. The full state of " +
           "the board is also written out in text below the canvas.");

  const el = (id) => document.getElementById(id);
  ui = {
    rulesDialog: el("rules"), rulesBtn: el("btn-rules"),
    scoresBtn: el("btn-scores"), scoresDialog: el("scores-dialog"),
    playerName: el("player-name"), playerSummary: el("player-summary"),
    scoreTable: el("score-table"), exportScores: el("export-scores"),
    importScores: el("import-scores"), importFile: el("import-file"),
    clearScores: el("clear-scores"), fileStatus: el("file-status")
  };

  el("btn-hold").addEventListener("click", () => doMove("hold"));
  el("btn-undo").addEventListener("click", () => doMove("undo"));
  el("btn-new").addEventListener("click", startNewGame);
  ui.rulesBtn.addEventListener("click", () => ui.rulesDialog.showModal());
  el("btn-close").addEventListener("click", () => { ui.rulesDialog.close(); ui.rulesBtn.focus(); });

  // the scoreboard, its player name and its two file buttons
  savedGames = loadSavedGames();
  playerName = storageGet(NAME_KEY) || "Player 1";
  ui.playerName.value = playerName;
  // Enter accepts the name and hands the keyboard back to the board, so a game
  // can be started and played without touching the mouse.
  ui.playerName.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      ui.playerName.blur();
      document.getElementById("board").focus({ preventScroll: true });
    }
  });
  ui.playerName.addEventListener("change", () => {
    playerName = ui.playerName.value.trim().slice(0, 24) || "Player 1";
    ui.playerName.value = playerName;
    storageSet(NAME_KEY, playerName);
    renderScoreboard();
  });
  ui.scoresBtn.addEventListener("click", openScores);
  el("scores-close").addEventListener("click", () => { ui.scoresDialog.close(); ui.scoresBtn.focus(); });
  ui.exportScores.addEventListener("click", () => {
    const r = downloadScores();
    setFileStatus(r.msg, r.ok);
  });
  ui.importScores.addEventListener("click", () => ui.importFile.click());
  ui.importFile.addEventListener("change", async () => {
    const file = ui.importFile.files && ui.importFile.files[0];
    if (!file) return;
    const r = await loadScoresFile(file);
    ui.importFile.value = "";          // so the same file can be picked again
    setFileStatus(r.msg, r.ok);
    renderScoreboard();
  });
  ui.clearScores.addEventListener("click", askToClear);

  // A seam for tests: the geometry they must click, straight from the layout,
  // so a test never re-derives it and drifts from what is drawn.
  window.blitzLayout = () => ({
    CW, CH, compact, roomy, pad, cardW, cardH, gap,
    deckX, handX, holdX, trayY, rowTop, rowH
  });

  newGame();
  renderScoreboard();
  announce("New game. Lane 1 selected.");
  noLoop();          // the board only changes on a move, so it is drawn on demand
}

function windowResized() {
  computeLayout(boardWidth());
  resizeCanvas(CW, CH);
  redraw();
}

function keyPressed() {
  if (document.querySelector("dialog[open]")) return;
  // A button with focus handles its own Enter and Space. Without this, Enter on
  // the Undo button would undo AND play a card.
  const focused = document.activeElement;
  if (focused && (focused.tagName === "BUTTON" || focused.tagName === "INPUT")) return true;

  // p5 2.x: UP_ARROW, DOWN_ARROW and ENTER are STRINGS matching KeyboardEvent.key
  // ("ArrowUp", "ArrowDown", "Enter"), so they are compared against key.
  // keyCode is still the old number, so keyCode === UP_ARROW is never true.
  if (key === UP_ARROW || key === "w" || key === "W") { moveCursor(-1); return false; }
  if (key === DOWN_ARROW || key === "s" || key === "S") { moveCursor(1); return false; }
  if (key === ENTER || key === " ") { doMove("play"); return false; }
  // 1 to 4 play straight into that lane, no need to walk the cursor there
  if (key >= "1" && key <= "4") {
    if (playing) cursor = Number(key) - 1;
    doMove("play");
    return false;
  }
  if (key === "b" || key === "B") { doMove("hold"); return false; }
  if (key === "u" || key === "U") { doMove("undo"); return false; }
  if (key === "n" || key === "N") { startNewGame(); return false; }
  if (key === "r" || key === "R") { ui.rulesDialog.showModal(); return false; }
  if (key === "c" || key === "C") { openScores(); return false; }
  return true;
}

// p5 maps a tap to mousePressed, so this covers mouse and touch alike.
function mousePressed() {
  if (mouseX < 0 || mouseY < 0 || mouseX > CW || mouseY > CH) return;
  for (let lane = 0; lane < LANES; lane++) {
    if (mouseY >= rowTop[lane] && mouseY < rowTop[lane] + rowH) {
      cursor = lane;
      doMove("play");
      return false;
    }
  }
  // HOLD takes a double click or double tap, not a single one, so brushing it
  // on the way to the deck cannot cost you the card in your hand. Timed here
  // rather than through doubleClicked(), which is unreliable under touch.
  if (mouseY >= trayY && mouseY <= trayY + cardH && mouseX >= holdX && mouseX <= holdX + cardW) {
    const now = Date.now();
    if (now - lastHoldTap < DOUBLE_TAP_MS) {
      doMove("hold");
      lastHoldTap = 0;            // a third tap starts a fresh pair
    } else {
      lastHoldTap = now;
    }
    return false;
  }
  return true;
}

// ---------------------------------------------------------------- drawing

function draw() {
  background(FIELD);
  drawHeader();
  for (let lane = 0; lane < LANES; lane++) drawLane(lane);
  drawTray();
  if (!playing) drawGameOver();
}

function drawHeader() {
  noStroke();
  fill(TEXT);
  textAlign(LEFT, CENTER);
  textSize(sHead);
  text("Score " + score, compact ? 8 : 16, headerH / 2);

  textAlign(RIGHT, CENTER);
  textSize(sLabel + 2);
  fill(MUTED);
  const note = compact ? cardsPlayed + " played \u00B7 " + deck.length
                       : cardsPlayed + " cards played   \u00B7   deck " + deck.length;
  text(note, CW - (compact ? 8 : 16), headerH / 2);
}

function drawLane(lane) {
  const top = rowTop[lane];
  const mid = top + rowH / 2;
  const chosen = lane === cursor && playing;

  noStroke();
  fill(chosen ? ACCENT : MUTED);
  textAlign(CENTER, CENTER);
  textSize(sWord + 3);
  text(lane + 1, numberX, mid);
  if (chosen) {
    fill(ACCENT);
    triangle(caretX, mid - caretH, caretX, mid + caretH, caretX + caretH + 2, mid);
  }

  if (laneBroken[lane]) {
    for (let i = 0; i < SLOTS; i++) {
      const x = slotX0 + i * (cardW + gap);
      noFill();
      stroke(WARN);
      strokeWeight(2);
      rect(x, top + 4, cardW, cardH, 7);
      line(x + 8, top + 12, x + cardW - 8, top + cardH - 4);
      line(x + cardW - 8, top + 12, x + 8, top + cardH - 4);
    }
    if (roomy) {
      noStroke();
      fill(TEXT);
      textAlign(LEFT, CENTER);
      textSize(sWord);
      text("LOCKED", wordX, mid);
    }
    return;
  }

  for (let i = 0; i < SLOTS; i++) {
    const x = slotX0 + i * (cardW + gap);
    if (i < laneSize[lane]) drawCard(lanes[slotFor(lane, i)], x, top + 4);
    else {
      noFill();
      stroke(SLOT);
      strokeWeight(2);
      rect(x, top + 4, cardW, cardH, 7);
    }
  }

  noStroke();
  if (laneSize[lane] > 0) {
    const settling = laneSize[lane] === SLOTS - 1;
    textAlign(RIGHT, CENTER);
    fill(settling ? WARN : TEXT);
    textSize(sTotal);
    // a mark as well as the colour, so "about to settle" is not colour alone
    text((settling ? "! " : "") + laneTotal(lane), totalX, compact && laneMult[lane] > 1 ? mid - sTotal * 0.45 : mid);
    if (settling && roomy) {
      fill(TEXT);
      textAlign(LEFT, CENTER);
      textSize(sWord);
      text("one to go", wordX, mid);
    }
  }
  if (laneMult[lane] > 1) {
    fill(GOOD);
    textSize(sWord);
    if (compact) {
      textAlign(RIGHT, CENTER);
      text("\u00D7" + laneMult[lane], totalX, mid + sTotal * 0.55);
    } else {
      textAlign(LEFT, CENTER);
      text("\u00D7" + laneMult[lane], multX, mid);
    }
  }
}

function drawCard(card, x, y) {
  const gold = isGold(card);
  const suit = suitOf(card);
  const red = suit === 2 || suit === 3;
  const r = rankOf(card);
  const label = r === 1 ? "A" : r === 11 ? "J" : r === 12 ? "Q" : r === 13 ? "K" : String(r);
  const band = Math.round(cardH * 0.19);

  stroke(INK);
  strokeWeight(1.5);
  fill(WHITE);
  rect(x, y, cardW, cardH, 7);

  // A gold card keeps a white face: a red pip on a gold face is only 2.25:1.
  // The star and the word mean gold is not carried by colour alone.
  if (gold) {
    noStroke();
    fill(GOLD);
    rect(x + 2, y + 2, cardW - 4, band, 5, 5, 0, 0);
    fill(INK);
    textAlign(CENTER, CENTER);
    textSize(Math.max(8, Math.round(cardW * 0.17)));
    text(compact ? "\u2605" : "\u2605 GOLD", x + cardW / 2, y + 2 + band / 2);
  }

  noStroke();
  fill(red ? RED : INK);
  textAlign(LEFT, TOP);
  textSize(sRank);
  text(label, x + Math.max(4, cardW * 0.09), y + (gold ? band + 5 : Math.max(4, cardH * 0.08)));
  textAlign(CENTER, CENTER);
  textSize(sSuit);
  text(SUIT_GLYPH[suit - 1], x + cardW / 2, y + cardH - sSuit * 0.75);
}

function drawTray() {
  noStroke();
  fill(MUTED);
  textAlign(LEFT, BOTTOM);
  textSize(sLabel);
  text("DECK", deckX, trayY - 4);
  text("IN HAND", handX, trayY - 4);
  text("HOLD", holdX, trayY - 4);

  // the deck, with how many cards are left written on it. The light border is
  // what separates it from the field; the blue alone would not.
  stroke(TEXT);
  strokeWeight(1.5);
  fill(DECKBACK);
  rect(deckX, trayY, cardW, cardH, 7);
  noStroke();
  fill(WHITE);
  textAlign(CENTER, CENTER);
  textSize(sTotal);
  text(deck.length, deckX + cardW / 2, trayY + cardH / 2);

  drawPlate(handX, WARN);
  if (current > 0) drawCard(current, handX, trayY);
  drawPlate(holdX, ACCENT);
  if (hold > 0) drawCard(hold, holdX, trayY);

  // the 21 meter
  const mx = compact ? deckX : holdX + cardW + 28;
  const mw = compact ? CW - deckX * 2 : CW - mx - 16;
  noStroke();
  fill(MUTED);
  textAlign(LEFT, BOTTOM);
  textSize(sLabel);
  text("21 METER  " + meter + " / 10", mx, meterY - 5);
  stroke(SLOT);
  strokeWeight(1.5);
  fill(TRACK);
  rect(mx, meterY, mw, 18, 5);
  noStroke();
  if (meter > 0) {
    fill(GOOD);
    rect(mx, meterY, (mw * meter) / 10, 18, 5);
  }
  fill(TEXT);
  textAlign(LEFT, TOP);
  textSize(sWord);
  text("Streak \u00D7" + streak + "     Undos " + undosLeft, mx, statY);

  if (!compact) {
    fill(ACCENT);
    textAlign(LEFT, TOP);
    textSize(sLabel + 1);
    text(message, mx, statY + 26, mw, cardH);
  }
}

function drawPlate(x, colour) {
  noFill();
  stroke(colour);
  strokeWeight(3);
  rect(x - 4, trayY - 4, cardW + 8, cardH + 8, 9);
}

function drawGameOver() {
  noStroke();
  fill(10, 14, 12, 225);
  rect(0, CH / 2 - cardH * 0.5, CW, cardH);
  fill(TEXT);
  textAlign(CENTER, CENTER);
  textSize(sHead + 6);
  text("Game over \u00B7 " + score, CW / 2, CH / 2 - cardH * 0.12);
  textSize(sWord);
  text("Press N, or tap New game", CW / 2, CH / 2 + cardH * 0.22);
}
