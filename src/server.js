const express = require('express');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const {
  createDeck,
  drawCards,
  isPlayable,
  hasPlayable,
  getNext,
  skipNext,
  botChooseColor,
  botSelectCard,
} = require('./gameLogic');

const app = express();
const PORT = process.env.PORT || 3001;

// ─── MIDDLEWARE ────────────────────────────────────
app.use(cors({
  origin: 'https://tubular-gelato-16c200.netlify.app/', // For Netlify: replace * with your Netlify URL e.g. 'https://your-app.netlify.app'
  methods: ['GET', 'POST'],
}));
app.use(express.json());

// ─── IN-MEMORY GAME STORE ──────────────────────────
// { [gameId]: GameState }
const games = {};

// ─── HELPERS ──────────────────────────────────────

function createGame(numPlayers) {
  const deck = createDeck();
  const discardPile = [];
  const players = [];

  // Build players
  players.push({ name: 'Sen', hand: [], isHuman: true });
  for (let i = 1; i < numPlayers; i++) {
    players.push({ name: `Bot ${i}`, hand: [], isHuman: false });
  }

  // Deal 7 cards each
  players.forEach(p => {
    p.hand = drawCards(deck, discardPile, 7);
  });

  // First discard card (not wild)
  let first;
  do { first = deck.pop(); } while (!first || first.color === 'wild');
  discardPile.push(first);

  const game = {
    id: uuidv4(),
    deck,
    discardPile,
    players,
    currentPlayer: 0,
    direction: 1,
    currentColor: first.color,
    pendingWild: null,
    numPlayers,
    unoCalled: false,
    status: 'playing', // 'playing' | 'waiting_color' | 'finished'
    winner: null,
    lastEvent: null, // info message about last action
    createdAt: Date.now(),
  };

  // Handle special first card
  if (first.value === 'reverse' && numPlayers === 2) {
    game.direction = -1;
    game.currentPlayer = getNext(0, game.direction, numPlayers);
  } else if (first.value === 'skip') {
    game.currentPlayer = getNext(0, game.direction, numPlayers);
  } else if (first.value === 'draw2') {
    const drawn = drawCards(game.deck, game.discardPile, 2);
    game.players[1].hand.push(...drawn);
    game.currentPlayer = getNext(0, game.direction, numPlayers);
  }

  return game;
}

function sanitizeGame(game) {
  // Return game state safe for client consumption
  // Hide other players' actual cards (only count)
  return {
    id: game.id,
    status: game.status,
    winner: game.winner,
    currentPlayer: game.currentPlayer,
    direction: game.direction,
    currentColor: game.currentColor,
    topCard: game.discardPile[game.discardPile.length - 1],
    deckCount: game.deck.length,
    pendingWild: game.pendingWild ? true : false,
    lastEvent: game.lastEvent,
    players: game.players.map((p, i) => ({
      name: p.name,
      isHuman: p.isHuman,
      cardCount: p.hand.length,
      // Only expose human player's actual hand
      hand: p.isHuman ? p.hand : undefined,
    })),
  };
}

function checkWin(game, playerIdx) {
  if (game.players[playerIdx].hand.length === 0) {
    game.status = 'finished';
    game.winner = playerIdx;
    return true;
  }
  return false;
}

function applySpecial(game, card, pi) {
  const { players, direction, numPlayers } = game;
  if (card.value === 'skip') {
    const sk = getNext(pi, direction, numPlayers);
    game.lastEvent = `🚫 ${players[sk].name} atlandı!`;
    game.currentPlayer = skipNext(pi, direction, numPlayers);
  } else if (card.value === 'reverse') {
    game.direction *= -1;
    game.lastEvent = '↺ Yön değişti!';
    if (numPlayers === 2) {
      game.currentPlayer = skipNext(pi, game.direction, numPlayers);
    } else {
      game.currentPlayer = getNext(pi, game.direction, numPlayers);
    }
  } else if (card.value === 'draw2') {
    const nx = getNext(pi, direction, numPlayers);
    const drawn = drawCards(game.deck, game.discardPile, 2);
    players[nx].hand.push(...drawn);
    game.lastEvent = `😬 ${players[nx].name} +2 çekti!`;
    game.currentPlayer = skipNext(pi, direction, numPlayers);
  } else {
    game.currentPlayer = getNext(pi, direction, numPlayers);
  }
}

function applyWild(game, card, pi) {
  const { players, direction, numPlayers } = game;
  if (card.value === 'wild-draw4') {
    const nx = getNext(pi, direction, numPlayers);
    const drawn = drawCards(game.deck, game.discardPile, 4);
    players[nx].hand.push(...drawn);
    game.lastEvent = `😱 ${players[nx].name} +4 çekti!`;
    game.currentPlayer = skipNext(pi, direction, numPlayers);
  } else {
    game.currentPlayer = getNext(pi, direction, numPlayers);
  }
}

function runBotTurns(game) {
  // Process all consecutive bot turns until it's human turn or game ends
  const MAX_BOT_TURNS = 50; // safety limit
  let turns = 0;
  while (game.currentPlayer !== 0 && game.status === 'playing' && turns < MAX_BOT_TURNS) {
    turns++;
    const p = game.players[game.currentPlayer];
    const pi = game.currentPlayer;
    const topCard = game.discardPile[game.discardPile.length - 1];
    const chosen = botSelectCard(p.hand, topCard, game.currentColor);

    if (!chosen) {
      // Bot draws
      const drawn = drawCards(game.deck, game.discardPile, 1);
      if (drawn.length) {
        p.hand.push(...drawn);
        game.lastEvent = `🤖 ${p.name} kart çekti`;
      }
      game.currentPlayer = getNext(pi, game.direction, game.numPlayers);
      continue;
    }

    if (p.hand.length === 2) {
      game.lastEvent = `🤖 ${p.name}: UNO!`;
    }

    const card = p.hand[chosen.i];
    p.hand.splice(chosen.i, 1);
    game.discardPile.push(card);

    if (checkWin(game, pi)) break;

    if (card.color === 'wild') {
      game.currentColor = botChooseColor(p.hand);
      game.lastEvent = (game.lastEvent ? game.lastEvent + ' | ' : '') + `🤖 ${p.name} → ${game.currentColor}`;
      applyWild(game, card, pi);
    } else {
      game.currentColor = card.color;
      applySpecial(game, card, pi);
    }
  }
}

// ─── ROUTES ───────────────────────────────────────

// Health check
app.get('/health', (req, res) => {
  res.json({ ok: true, games: Object.keys(games).length });
});

// POST /game/new — start a new game
// body: { numPlayers: 2..10 }
app.post('/game/new', (req, res) => {
  const numPlayers = Math.min(10, Math.max(2, parseInt(req.body.numPlayers) || 2));
  const game = createGame(numPlayers);
  games[game.id] = game;

  // If first turn is bot's, run bots immediately
  if (game.currentPlayer !== 0 && game.status === 'playing') {
    runBotTurns(game);
  }

  res.json({ gameId: game.id, game: sanitizeGame(game) });
});

// GET /game/:id — get current game state
app.get('/game/:id', (req, res) => {
  const game = games[req.params.id];
  if (!game) return res.status(404).json({ error: 'Oyun bulunamadı' });
  res.json({ game: sanitizeGame(game) });
});

// POST /game/:id/play — human plays a card
// body: { cardIndex: number }
app.post('/game/:id/play', (req, res) => {
  const game = games[req.params.id];
  if (!game) return res.status(404).json({ error: 'Oyun bulunamadı' });
  if (game.status !== 'playing') return res.status(400).json({ error: 'Oyun aktif değil' });
  if (game.currentPlayer !== 0) return res.status(400).json({ error: 'Senin sıran değil' });
  if (game.pendingWild) return res.status(400).json({ error: 'Önce renk seç' });

  const { cardIndex } = req.body;
  const human = game.players[0];
  const card = human.hand[cardIndex];

  if (!card) return res.status(400).json({ error: 'Geçersiz kart' });

  const topCard = game.discardPile[game.discardPile.length - 1];
  if (!isPlayable(card, topCard, game.currentColor)) {
    return res.status(400).json({ error: 'Bu kart oynanamaz' });
  }

  // Play the card
  human.hand.splice(cardIndex, 1);
  game.discardPile.push(card);
  game.lastEvent = null;

  if (checkWin(game, 0)) {
    return res.json({ game: sanitizeGame(game) });
  }

  if (card.color === 'wild') {
    game.status = 'waiting_color';
    game.pendingWild = { card, playerIdx: 0 };
  } else {
    game.currentColor = card.color;
    applySpecial(game, card, 0);
    if (game.status === 'playing' && game.currentPlayer !== 0) {
      runBotTurns(game);
    }
  }

  res.json({ game: sanitizeGame(game) });
});

// POST /game/:id/draw — human draws a card
app.post('/game/:id/draw', (req, res) => {
  const game = games[req.params.id];
  if (!game) return res.status(404).json({ error: 'Oyun bulunamadı' });
  if (game.status !== 'playing') return res.status(400).json({ error: 'Oyun aktif değil' });
  if (game.currentPlayer !== 0) return res.status(400).json({ error: 'Senin sıran değil' });

  const human = game.players[0];
  const topCard = game.discardPile[game.discardPile.length - 1];
  const [drawn] = drawCards(game.deck, game.discardPile, 1);

  if (!drawn) return res.status(400).json({ error: 'Deste boş!' });

  human.hand.push(drawn);
  game.lastEvent = null;

  const canPlay = isPlayable(drawn, topCard, game.currentColor);
  if (canPlay) {
    game.lastEvent = '✅ Kart çekildi — oynayabilirsin!';
    // Stay on human turn so they can play it
  } else {
    game.lastEvent = '🃏 Kart çekildi! Sıra geçiyor...';
    game.currentPlayer = getNext(0, game.direction, game.numPlayers);
    if (game.currentPlayer !== 0) runBotTurns(game);
  }

  res.json({ game: sanitizeGame(game), drawnCard: drawn, canPlay });
});

// POST /game/:id/choose-color — human picks color after wild
// body: { color: 'red'|'blue'|'green'|'yellow' }
app.post('/game/:id/choose-color', (req, res) => {
  const game = games[req.params.id];
  if (!game) return res.status(404).json({ error: 'Oyun bulunamadı' });
  if (game.status !== 'waiting_color') return res.status(400).json({ error: 'Renk seçimi bekleniyor değil' });

  const { color } = req.body;
  if (!['red', 'blue', 'green', 'yellow'].includes(color)) {
    return res.status(400).json({ error: 'Geçersiz renk' });
  }

  game.currentColor = color;
  game.status = 'playing';
  const { card, playerIdx } = game.pendingWild;
  game.pendingWild = null;
  game.lastEvent = `🎨 Renk seçildi: ${color}`;

  applyWild(game, card, playerIdx);

  if (game.status === 'playing' && game.currentPlayer !== 0) {
    runBotTurns(game);
  }

  res.json({ game: sanitizeGame(game) });
});

// POST /game/:id/uno — human calls UNO
app.post('/game/:id/uno', (req, res) => {
  const game = games[req.params.id];
  if (!game) return res.status(404).json({ error: 'Oyun bulunamadı' });
  const human = game.players[0];
  if (human.hand.length <= 2) {
    game.unoCalled = true;
    game.lastEvent = '🔥 UNO!';
  }
  res.json({ game: sanitizeGame(game) });
});

// DELETE /game/:id — clean up a game
app.delete('/game/:id', (req, res) => {
  delete games[req.params.id];
  res.json({ ok: true });
});

// ─── CLEANUP old games every hour ─────────────────
setInterval(() => {
  const now = Date.now();
  Object.keys(games).forEach(id => {
    if (now - games[id].createdAt > 3600_000) delete games[id];
  });
}, 3600_000);

// ─── START ────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`🎮 UNO Backend running on port ${PORT}`);
});
