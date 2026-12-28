export const COLORS = {
  SS: '#e7a9c3', S: '#f1a7a2', A: '#efc094', B: '#e9d78f',
  C: '#b9d3b2', D: '#b7cbdc', E: '#c9c0dc',
};
export const TIERS = {
  easy: ['A', 'B', 'C'], normal: ['S', 'A', 'B', 'C', 'D'],
  hard: ['SS', 'S', 'A', 'B', 'C', 'D', 'E'],
};
export const hasParent = mode => mode === 2 || mode === 3;
export function rightNeighbor(ids, id) {
  const index = ids.indexOf(id);
  return index < 0 || ids.length < 2 ? null : ids[(index + 1) % ids.length];
}
export const totalCards = (settings, count) =>
  Math.max(0, count - (hasParent(settings.mode) ? 1 : 0)) * settings.cardsPerPlayer;
export function startProblem(settings, count) {
  if (count < 2) return '開始にはプレイヤーが2人以上必要です。';
  const short = TIERS[settings.difficulty].length - totalCards(settings, count);
  return short > 0 ? `全Tierへの配布には、あと${short}枚必要です。` : '';
}
