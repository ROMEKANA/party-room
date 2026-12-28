import {TIERS} from '../../../web/games/tier/config.js';
const WEIGHTS = {easy:[3,4,3],normal:[3,4,5,4,3],hard:[3,4,5,6,5,4,3]};
import {shuffle} from '../../core/shuffle.js';
export function draw(settings, count, random = Math.random) {
  const tiers = TIERS[settings.difficulty];
  if (count < tiers.length) throw new RangeError('Insufficient cards');
  const cards = [...tiers];
  if (settings.randomMode === 'balanced') {
    while (cards.length + tiers.length <= count) cards.push(...tiers);
    cards.push(...shuffle(tiers, random).slice(0, count - cards.length));
  } else {
    const weights = settings.randomMode === 'random' ? tiers.map(() => 1) : WEIGHTS[settings.difficulty];
    const sum = weights.reduce((a,b) => a+b, 0);
    while (cards.length < count) {
      let roll = random() * sum;
      cards.push(tiers[weights.findIndex(weight => (roll -= weight) < 0)]);
    }
  }
  const mixed = shuffle(cards, random);
  if (settings.mode !== 1 || settings.difficulty !== 'hard' || !settings.edgePrerequisites) return mixed;
  const seen = new Set();
  const ordered = [];
  while (mixed.length) {
    const i = mixed.findIndex(tier => tier === 'SS' ? seen.has('S') : tier === 'E' ? seen.has('D') : true);
    const [tier] = mixed.splice(i, 1);
    ordered.push(tier);
    seen.add(tier);
  }
  return ordered;
}
