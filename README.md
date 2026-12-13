# Blackjack Blitz

Four lanes, one deck, and every 21 you can find. No betting — just points.
A p5.js port of the MakeCode Arcade version built for CS101.

**Play it:** https://chaoaj.github.io/blackjack-blitz/

## This build

| | |
|---|---|
| p5.js | **2.4.0**, in `libraries/` — the game needs no network (see the p5 note below) |
| Theme | dark, on a green felt field |
| Layout | responsive: one canvas, three tiers, phone through desktop |
| Input | keyboard, mouse and touch |
| Scores | kept in the browser, saved to and loaded from JSON files |
| Accessibility | WCAG 2.2 AA: every text pair ≥ 4.5:1, every boundary ≥ 3:1, full board mirrored into live regions |
| Tests | rules, contrast and a real-browser drive, all green |

The canvas is sized in pixels to exactly the width it is given and is never
scaled by CSS, so it stays crisp at any size. The layout is recomputed on every
resize from that one number:

| tier | width | what changes |
|---|---|---|
| compact | under 640 | the readout column shrinks to the lane total; the multiplier tucks under it; the meter and stats move to their own row |
| medium | 640 – 819 | full readouts, no wordy column |
| roomy | 820 and up | LOCKED and "one to go" spelled out beside each lane |

Cards are capped at 96px and whatever is left over is split either side, so the
board stays centred on a wide screen instead of stretching.

## How to play

A lane totals like blackjack: an Ace counts 11 or 1, and J, Q and K count 10.
Hit exactly 21 and the lane scores and clears. Go over 21 and the lane breaks
and locks. **Any 21 repairs every broken lane at once.** If all four break, the
game is over. A fifth card always clears a lane: 21 is a Charlie, under 21 is a
Little Charlie.

Blackjack 300, any other 21 is 250, Charlie 200, Little Charlie 150 — times the
lane's own multiplier, times the streak, doubled if a gold card finished it.
Ten scores fill the 21 meter and earn a bonus deck plus another undo.

| | |
|---|---|
| Up / Down, or W / S | choose a lane |
| Enter or Space | play the card in your hand into it |
| 1 – 4 | play straight into that lane |
| B | swap that card with the HOLD slot |
| U | take back your last move |
| C | scoreboard |
| R / N | rules / new game |
| Mouse or touch | tap a lane to play into it, **double-tap HOLD** to swap |

## The files

| file | what it is |
|---|---|
| `index.html` | heading, canvas container, control buttons, live regions, rules dialog |
| `style.css` | the dark page around the canvas |
| `sketch.js` | the game: rules, layout, drawing, input, and the scoreboard view |
| `scores.js` | saved games: the browser store, the JSON file format, the summary |
| `libraries/p5.js` | p5.js 2.4.0 |
| `tests/` | see below |

## Scoreboard and saved games

Finishing a game saves it. Scores live in this browser (`localStorage`, with an
in-memory fallback for private mode), and **Save scores to file** writes them all
to JSON so they can be kept or carried to another machine. **Load scores from
file** merges a file back in: new games are added, games already saved are
skipped by id, and unreadable entries are counted and dropped. That means the
same file can be loaded, added to and re-saved over and over.

Each finished game records:

| | |
|---|---|
| `score`, `date`, `player` | who, when, how much |
| `cardsPlayed` | cards used |
| `decks`, `bonusDecks` | decks used in all, and how many were earned from the 21 meter |
| `clears`, `points` | the breakdown: how many of each of blackjack, 21, Charlie and Little Charlie, and the points each was worth |
| `goldClears`, `goldBonus` | lanes finished on a gold card, and what the doubling added |
| `lanesBroken`, `bestStreak`, `bestLaneMult`, `undosUsed` | how the game went |
| `reason` | `lanes` if all four broke, `cards` if the deck ran out |

The breakdown is live while you play and is **rolled back by undo** along with
everything else, so it always adds up to the score on screen. `undosUsed` is the
exception: it counts what you spent, so undo does not rewind it.

Anything read back from a file goes through `normalizeGame`, which drops entries
it cannot trust and clamps the rest, so a hand-edited or corrupt file cannot put
nonsense on the board.

## A card is one number

```js
rank   = ((card - 1) % 13) + 1              // 1 = Ace, 11 = J, 12 = Q, 13 = K
suit   = Math.floor(((card - 1) % 52) / 13) + 1
isGold = card > 52                          // the same card, plus 52
```

Because 52 is 4 × 13, `(card - 1) % 52 % 13` is just `(card - 1) % 13`, so gold
cards change the suit formula and leave the rank formula alone.

The four lanes are **one flat list of twenty slots**, lane L using slots
`L * 5` through `L * 5 + 4` — the same shape as the Arcade version, so the two
can be read side by side.

## Accessibility

The canvas shows a screen reader nothing, so everything on it is also written
out in text.

- `#status` is a live region carrying what just happened; `#board-text` carries
  the whole board — every lane's cards and total, hand, HOLD, score, streak,
  meter and deck.
- `describe()` gives p5's own canvas description.
- The board is `tabindex="0"`, so it can be reached and played without a mouse.
  A focused button keeps its own Enter and Space, so Enter on *Undo* does not
  also play a card.
- Nothing depends on colour alone: a broken lane is crossed out **and** says
  LOCKED, a lane one card from settling is marked `!`, a gold card carries a ★
  and the word GOLD.
- Buttons are at least 44px tall, and the canvas sets `touch-action:
  manipulation` so tapping a lane never triggers double-tap zoom.
- **Text is held to 4.5:1 at every size**, rather than leaning on WCAG's
  large-text allowance. That is what lets the type scale with the layout
  without any of it needing to be re-checked.

## Tests

```
npm install        # only for the page test
npm test           # rules + contrast, no dependencies
npm run test:page  # drives the real page in headless Chromium
```

- **`tests/rulecheck.js`** runs the game in Node with p5 and the DOM stubbed,
  against an independent implementation: all 104 cards decoded, 500 fresh decks
  each a permutation of 1..52 with exactly four gilded, ~2,500 cards played
  across 90 games with every lane, size, lock, multiplier, score, streak, meter
  and undo compared after **every move**, a targeted test per scoring rule, and
  **the layout checked at every width from 300 to 1200** — nothing off the
  canvas, no overlaps, no text under 10px.
  It also covers the scoreboard: the breakdown adding up at the end of whole
  random games, undo rolling it back, sorting and the player summary, the save
  file's shape and contents, merging a file with duplicates and junk in it,
  rejecting another game's file and malformed JSON, the trim at
  `MAX_SAVED_GAMES`, and the memory fallback when `localStorage` is blocked.
- **`tests/contrast.js`** checks every colour pair the sketch and the page draw.
- **`tests/drive.js`** loads the page in Chromium: no JS errors, keyboard and
  mouse both play, the live regions update, Enter on a button does not play a
  card, focus returns from the dialog, and then the whole thing again at phone,
  tablet portrait, tablet landscape and desktop — canvas follows the container,
  never CSS-scaled, no horizontal scrolling, still playable. It also plays a game
  right through, checks it lands on the scoreboard, downloads the JSON file and
  reads it back off disk, loads a file with a duplicate in it, confirms the
  two-step clear, and reloads the page to prove the scores survived. Screenshots
  land in `tests/`.

## Two notes worth keeping

**p5 2.x changed the key constants.** They are now **strings** matching
`KeyboardEvent.key`: `UP_ARROW === "ArrowUp"`. `keyCode` is still the old
number, so the 1.x habit of `keyCode === UP_ARROW` is never true and the
keyboard silently does nothing. Compare against `key`.

**p5 phones home, and you cannot stop it from the sketch.** p5 2.4.0 fetches its
translation strings while the library loads, before a line of sketch code runs,
so `p5.disableFriendlyErrors = true` does not prevent it. It tries
`./<navigator.language>.json` beside the page first and only then a CDN, so with
no network it fails once and the page carries on. Everything the game needs is
local; that one optional request is p5's, not ours. Shipping an `en-US.json`
next to `index.html` would silence it for most browsers.

**A dark theme needs a different palette, not a darker one.** The course's
stepped Hue stack colours are tuned for dark marks on a cream page; on a dark
field they are far too dark. The lighter accents the theme ships — the ones that
fail on cream — are exactly the ones that work here. A red suit on a gold card
face was 2.25:1, which is why gold cards keep a white face and wear a gold
banner instead.
