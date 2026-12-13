// Contrast check for every colour pair the sketch and the page actually draw.
// Thresholds are the strict ones: 4.5:1 for any text at any size, 3:1 for a
// boundary (WCAG 1.4.3 and 1.4.11). Holding text to 4.5 regardless of size is
// what lets the responsive layout scale the type without re-checking anything.
const C = {
  page: '#15171E', field: '#14402C', text: '#F4F2EA', muted: '#B9C9BF',
  pageMuted: '#A8AEB8', accent: '#9DB9F2', warn: '#F2916B', good: '#7FD0A6',
  slot: '#7FA891', deckback: '#3E62B0', track: '#0E2B1E',
  white: '#FFFFFF', ink: '#1C1C22', red: '#B3261E', gold: '#E8B52B',
  surface: '#23262F', mineRow: '#1C2430', rowLine: '#667A70'
};
const lin = v => (v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
const lum = h => { const n = parseInt(h.slice(1), 16);
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

const TEXT = 4.5, EDGE = 3.0;
const pairs = [
  // on the green field
  ['score, lane totals, LOCKED', 'text', 'field', TEXT],
  ['deck note and tray labels', 'muted', 'field', TEXT],
  ['chosen lane number and caret', 'accent', 'field', TEXT],
  ['lane number, not chosen', 'muted', 'field', TEXT],
  ['a lane about to settle', 'warn', 'field', TEXT],
  ['lane multiplier and streak', 'good', 'field', TEXT],
  ['empty slot outline', 'slot', 'field', EDGE],
  ['broken lane marks', 'warn', 'field', EDGE],
  ['a card against the field', 'white', 'field', EDGE],
  ['the deck, by its light border', 'text', 'field', EDGE],
  ['meter trough, by its outline', 'slot', 'field', EDGE],
  ['meter fill against the trough', 'good', 'track', EDGE],
  ['hand plate', 'warn', 'field', EDGE],
  ['HOLD plate', 'accent', 'field', EDGE],
  // on a card
  ['black rank and suit', 'ink', 'white', TEXT],
  ['red rank and suit', 'red', 'white', TEXT],
  ['GOLD on its banner', 'ink', 'gold', TEXT],
  ['cards left, on the deck', 'white', 'deckback', TEXT],
  // the page around the canvas
  ['heading and body text', 'text', 'page', TEXT],
  ['the lede', 'pageMuted', 'page', TEXT],
  ['the status line', 'accent', 'page', TEXT],
  ['button text', 'text', 'surface', TEXT],
  ['button and canvas borders', 'slot', 'page', EDGE],
  ['focus ring', 'warn', 'page', EDGE],
  ['dialog text', 'text', 'surface', TEXT],
  ['dialog headings', 'accent', 'surface', TEXT],
  // the scoreboard
  ['scoreboard table headers', 'accent', 'surface', TEXT],
  ['scoreboard cells', 'text', 'surface', TEXT],
  ['scoreboard caption and notes', 'pageMuted', 'surface', TEXT],
  ['cells in your own rows', 'text', 'mineRow', TEXT],
  ['notes in your own rows', 'pageMuted', 'mineRow', TEXT],
  ['row separators', 'rowLine', 'surface', EDGE],
  ['the latest game outline', 'warn', 'surface', EDGE],
  ['a good file message', 'good', 'surface', TEXT],
  ['a bad file message', 'warn', 'surface', TEXT],
  ['name field text', 'text', 'page', TEXT],
  ['name field border', 'slot', 'surface', EDGE]
];
let bad = 0;
for (const [what, fg, bg, need] of pairs) {
  const r = ratio(C[fg], C[bg]);
  if (r < need) bad++;
  console.log((r >= need ? '  ok  ' : ' FAIL ') + r.toFixed(2).padStart(5) + ':1  (needs ' +
              need.toFixed(1) + ')  ' + what + '  [' + fg + ' on ' + bg + ']');
}
// The gold banner's edge against the white card is decorative: the star and the
// word GOLD carry the meaning, and ink on gold is checked above.
console.log(bad ? '\n' + bad + ' pair(s) below the threshold.' : '\nEvery pair passes.');
process.exit(bad ? 1 : 0);
