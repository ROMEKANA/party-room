import {consensusCards} from './consensus.js';
import {MODES} from '../../../shared/games/tier/settings.js';
import {lifeStatus,orderedCards} from './round.js';

export function tierHistorySnapshot(r,roster) {
  const scores = r.scores;
  const players = roster.map(player => ({...player,...(scores ? {score:scores[player.id]} : {})}));
  const overview = { topic:r.topic, mode:r.mode, win:r.result.win,
    difficulty:r.settings.difficulty, cardsPerPlayer:r.settings.cardsPerPlayer,
    total:r.cards.length, parent:r.parent,
  };
  if (r.mode === 4) {
    const cards = consensusCards(r).map(({id,word,owner,answer}) => ({id,word,owner,answer}));
    return {overview,details:{modeName:MODES[r.mode],settings:r.settings,players,tiers:r.tiers,cards,result:r.result}};
  }
  const cards = orderedCards(r).map(({id,word,owner,placed,answer}) => ({id,word,owner,placed,answer}));
  const result = {
    win:r.result.win, ...lifeStatus(r),
    fixed:r.cards.filter(c => c.fixed).length, submitted:r.cards.filter(c => c.word).length,
    misses:r.misses, attempts:r.attempts,
    ...(r.mode === 2 ? {correctCount:r.feedback.score,
      target:r.settings.mode2Rule === 'accuracy' ? r.settings.mode2Target : null} : {}),
  };
  return {overview,details:{players,tiers:r.tiers,cards,result}};
}
