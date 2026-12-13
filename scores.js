// Blackjack Blitz - saved games and the scoreboard.
// Games are kept in this browser, and can be written to and read back from a
// JSON file so they survive a new machine. Same shape as the Worder scoreboard.

const SCORES_KEY = "blitz.scores.v1";
const NAME_KEY = "blitz.player.v1";
const MAX_SAVED_GAMES = 2000;        // most recent games kept in the browser
const SAVE_FILE_FORMAT = "blackjack-blitz-scores";
const SAVE_FILE_VERSION = 1;
const SCOREBOARD_ROWS = 10;

// the four ways a lane can clear, in the order they are worth
const CLEAR_KINDS = ["blackjack", "twentyOne", "charlie", "littleCharlie"];
const CLEAR_LABEL = { blackjack: "Blackjack", twentyOne: "21", charlie: "Charlie", littleCharlie: "Little Charlie" };
const CLEAR_SHORT = { blackjack: "BJ", twentyOne: "21", charlie: "C", littleCharlie: "LC" };

let savedGames = [];
let playerName = "Player 1";
let latestGameId = null;

// A fresh breakdown. Everything here is rolled back by undo, because it is all
// a consequence of cards that were played.
function freshStats() {
  const clears = {}, points = {};
  for (const k of CLEAR_KINDS) { clears[k] = 0; points[k] = 0; }
  return {
    clears, points,
    goldClears: 0, goldBonus: 0,
    lanesBroken: 0, bestStreak: 1, bestLaneMult: 1, bonusDecks: 0
  };
}
function copyStats(s) {
  return {
    clears: Object.assign({}, s.clears),
    points: Object.assign({}, s.points),
    goldClears: s.goldClears, goldBonus: s.goldBonus,
    lanesBroken: s.lanesBroken, bestStreak: s.bestStreak,
    bestLaneMult: s.bestLaneMult, bonusDecks: s.bonusDecks
  };
}

// ---------------------------------------------------------------- storage
// localStorage can be missing or blocked (private mode, some embeds)
const memoryStore = {};
function storageGet(k) {
  try { return window.localStorage.getItem(k); } catch (err) { return memoryStore[k] ?? null; }
}
function storageSet(k, v) {
  try { window.localStorage.setItem(k, v); } catch (err) { memoryStore[k] = v; }
}

function loadSavedGames() {
  try {
    const parsed = JSON.parse(storageGet(SCORES_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.map(normalizeGame).filter(Boolean) : [];
  } catch (err) {
    return [];
  }
}

// Sort oldest -> newest, keep the newest MAX_SAVED_GAMES, write to the browser
function persistGames() {
  savedGames.sort((a, b) => a.date.localeCompare(b.date));
  let trimmed = 0;
  if (savedGames.length > MAX_SAVED_GAMES) {
    trimmed = savedGames.length - MAX_SAVED_GAMES;
    savedGames = savedGames.slice(-MAX_SAVED_GAMES);
  }
  storageSet(SCORES_KEY, JSON.stringify(savedGames));
  return trimmed;
}

// ---------------------------------------------------------------- one game

// Check and clean one saved game, whether it came from the browser or a file.
// Anything that cannot be trusted is dropped rather than half-read.
function normalizeGame(g) {
  if (!g || typeof g !== "object") return null;
  const score = Number(g.score);
  const date = new Date(g.date);
  if (!Number.isFinite(score) || score < 0 || isNaN(date.getTime())) return null;

  const int = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
  const player = String(g.player ?? "").trim().slice(0, 24) || "Player";
  const clears = {}, points = {};
  for (const k of CLEAR_KINDS) {
    clears[k] = int(g.clears && g.clears[k], 0, 99999);
    points[k] = int(g.points && g.points[k], 0, 99999999);
  }
  return {
    id: String(g.id || `${date.getTime()}-${player}-${Math.round(score)}`).slice(0, 80),
    player,
    score: Math.round(score),
    date: date.toISOString(),
    cardsPlayed: int(g.cardsPlayed, 0, 999999),
    decks: int(g.decks, 1, 9999),
    bonusDecks: int(g.bonusDecks, 0, 9998),
    lanesBroken: int(g.lanesBroken, 0, 999999),
    bestStreak: int(g.bestStreak, 1, 9),
    bestLaneMult: int(g.bestLaneMult, 1, 9),
    goldClears: int(g.goldClears, 0, 99999),
    goldBonus: int(g.goldBonus, 0, 99999999),
    undosUsed: int(g.undosUsed, 0, 99999),
    reason: g.reason === "lanes" || g.reason === "cards" ? g.reason : "lanes",
    clears, points
  };
}

// Save a finished game. Returns how it compares with this player's past games.
function recordGame(summary) {
  const mine = savedGames.filter(g => sameName(g.player, playerName));
  const previousBest = mine.length ? Math.max(...mine.map(g => g.score)) : null;
  const record = normalizeGame(Object.assign({}, summary, {
    id: `${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
    player: playerName,
    date: new Date().toISOString()
  }));
  if (!record) return { saved: false };
  savedGames.push(record);
  persistGames();
  latestGameId = record.id;
  return {
    saved: true,
    firstGame: previousBest === null,
    personalBest: previousBest !== null && record.score > previousBest,
    previousBest
  };
}

// ---------------------------------------------------------------- the board

function topScores(n = SCOREBOARD_ROWS) {
  return savedGames.slice()
    .sort((a, b) => b.score - a.score || a.date.localeCompare(b.date))
    .slice(0, n);
}

function playerSummaryText() {
  const mine = savedGames.filter(g => sameName(g.player, playerName));
  if (!mine.length) return `${playerName} has no saved games yet. Finish a game to get on the board.`;
  const scores = mine.map(g => g.score);
  const best = Math.max(...scores);
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const last = mine[mine.length - 1].score;
  const cards = mine.reduce((a, g) => a + g.cardsPlayed, 0);
  const decks = mine.reduce((a, g) => a + g.bonusDecks, 0);
  return `${playerName}: ${mine.length} game${mine.length === 1 ? "" : "s"} played, ` +
         `best ${best}, average ${avg.toFixed(1)}, last ${last}. ` +
         `${cards} cards played in all, ${decks} bonus deck${decks === 1 ? "" : "s"} earned.`;
}

// "2 BJ, 3 21, 1 LC" - only the kinds that happened
function breakdownText(g, short = true) {
  const bits = [];
  for (const k of CLEAR_KINDS) {
    if (g.clears[k]) bits.push(g.clears[k] + " " + (short ? CLEAR_SHORT[k] : CLEAR_LABEL[k]));
  }
  return bits.length ? bits.join(", ") : "none";
}

// What one finished game reads like, in a sentence. Used by the live region.
function gameSummaryText(g) {
  const parts = [
    `Score ${g.score}`,
    `${g.cardsPlayed} cards`,
    `${g.decks} deck${g.decks === 1 ? "" : "s"}`,
    `lanes cleared: ${breakdownText(g, false)}`
  ];
  if (g.goldClears) parts.push(`${g.goldClears} finished on a gold card, worth ${g.goldBonus} extra`);
  if (g.lanesBroken) parts.push(`${g.lanesBroken} lane${g.lanesBroken === 1 ? "" : "s"} broken`);
  parts.push(`best streak ${g.bestStreak}, best lane multiplier ${g.bestLaneMult}`);
  parts.push(g.reason === "cards" ? "ended by running out of cards" : "ended with all four lanes broken");
  return parts.join(". ") + ".";
}

// ---------------------------------------------------------------- files

// Write every saved game to a JSON file. Returns { ok, msg } for the caller.
function downloadScores() {
  if (!savedGames.length) return { ok: false, msg: "There are no saved scores to save yet." };
  const data = {
    format: SAVE_FILE_FORMAT,
    version: SAVE_FILE_VERSION,
    exported: new Date().toISOString(),
    gameCount: savedGames.length,
    games: savedGames
  };
  const stamp = new Date().toISOString().slice(0, 10);
  const name = `blackjack-blitz-scores-${stamp}.json`;
  saveJSON(data, name);          // p5.js downloads the file
  return { ok: true, msg: `Saved ${savedGames.length} game${savedGames.length === 1 ? "" : "s"} to ${name} (check your Downloads folder).` };
}

// Merge a scores file into the saved games. Returns { ok, msg }.
async function loadScoresFile(file) {
  let parsed;
  try {
    parsed = JSON.parse(await file.text());
  } catch (err) {
    return { ok: false, msg: `${file.name} isn't a valid JSON file.` };
  }
  // this game's own format, or a bare array of games
  const incoming = Array.isArray(parsed) ? parsed
    : parsed && Array.isArray(parsed.games) ? parsed.games : null;
  if (!incoming || (!Array.isArray(parsed) && parsed.format && parsed.format !== SAVE_FILE_FORMAT)) {
    return { ok: false, msg: `${file.name} doesn't look like a Blackjack Blitz scores file.` };
  }
  const have = new Set(savedGames.map(g => g.id));
  let added = 0, duplicates = 0, invalid = 0;
  for (const raw of incoming) {
    const g = normalizeGame(raw);
    if (!g) { invalid++; continue; }
    if (have.has(g.id)) { duplicates++; continue; }
    have.add(g.id);
    savedGames.push(g);
    added++;
  }
  const trimmed = persistGames();
  const parts = [`Loaded ${added} new game${added === 1 ? "" : "s"} from ${file.name}`];
  if (duplicates) parts.push(`${duplicates} already saved`);
  if (invalid) parts.push(`${invalid} unreadable entr${invalid === 1 ? "y" : "ies"} skipped`);
  let msg = parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(", ")}).` : `${parts[0]}.`;
  if (trimmed) msg += ` The oldest ${trimmed} game${trimmed === 1 ? " was" : "s were"} dropped to stay under ${MAX_SAVED_GAMES}.`;
  return { ok: added > 0 || duplicates > 0, msg };
}

function clearAllScores() {
  savedGames = [];
  latestGameId = null;
  persistGames();
}

// ---------------------------------------------------------------- helpers

function sameName(a, b) { return String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); }

function formatDate(iso) {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function escapeHTML(t) {
  return String(t).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
