// ═══════════════════════════════════════
// UNO GAME LOGIC
// ═══════════════════════════════════════

const COLORS = ['red', 'blue', 'green', 'yellow'];
const SPECIALS = ['skip', 'reverse', 'draw2'];
const VALUES = ['0','1','2','3','4','5','6','7','8','9','skip','reverse','draw2'];

function createDeck() {
  const deck = [];
  COLORS.forEach(color => {
    VALUES.forEach(val => {
      deck.push({ color, value: val });
      if (val !== '0') deck.push({ color, value: val }); // two of each except 0
    });
    deck.push({ color: 'wild', value: 'wild' });
    deck.push({ color: 'wild', value: 'wild' });
    deck.push({ color: 'wild', value: 'wild-draw4' });
    deck.push({ color: 'wild', value: 'wild-draw4' });
  });
  // shuffle
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function drawCards(deck, discardPile, n) {
  const drawn = [];
  for (let i = 0; i < n; i++) {
    if (deck.length === 0) {
      // reshuffle discard pile
      if (discardPile.length <= 1) break;
      const top = discardPile.pop();
      const reshuffled = [...discardPile];
      discardPile.length = 0;
      discardPile.push(top);
      for (let j = reshuffled.length - 1; j > 0; j--) {
        const k = Math.floor(Math.random() * (j + 1));
        [reshuffled[j], reshuffled[k]] = [reshuffled[k], reshuffled[j]];
      }
      deck.push(...reshuffled);
    }
    if (deck.length > 0) drawn.push(deck.pop());
  }
  return drawn;
}

function isPlayable(card, topCard, currentColor) {
  return card.color === 'wild' || card.color === currentColor || card.value === topCard.value;
}

function hasPlayable(hand, topCard, currentColor) {
  return hand.some(c => isPlayable(c, topCard, currentColor));
}

function getNext(currentPlayer, direction, numPlayers) {
  return (currentPlayer + direction + numPlayers) % numPlayers;
}

function skipNext(currentPlayer, direction, numPlayers) {
  return (currentPlayer + direction * 2 + numPlayers) % numPlayers;
}

function botChooseColor(hand) {
  const freq = { red: 0, blue: 0, green: 0, yellow: 0 };
  hand.forEach(c => { if (freq[c.color] !== undefined) freq[c.color]++; });
  return Object.entries(freq).sort((a, b) => b[1] - a[1])[0][0];
}

function botSelectCard(hand, topCard, currentColor) {
  const playable = hand.map((c, i) => ({ c, i })).filter(({ c }) => isPlayable(c, topCard, currentColor));
  if (playable.length === 0) return null;

  const chosen =
    playable.find(({ c }) => SPECIALS.includes(c.value) && c.color === currentColor) ||
    playable.find(({ c }) => c.color === currentColor && c.value !== 'wild') ||
    playable.find(({ c }) => SPECIALS.includes(c.value)) ||
    playable.find(({ c }) => c.color === 'wild') ||
    playable[0];

  return chosen;
}

module.exports = {
  createDeck,
  drawCards,
  isPlayable,
  hasPlayable,
  getNext,
  skipNext,
  botChooseColor,
  botSelectCard,
  COLORS,
  SPECIALS,
};
