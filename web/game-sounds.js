import {clientGames} from './core/game-registration.js';

export function actionSound(game,type) {
  const registration = clientGames.get(game);
  if (registration) return registration.operations?.[type]?.sound;
}

export function publicSound(state,previous) {
  const r = state.round, old = previous?.round;
  if (!r || !previous || previous.me !== state.me || previous.game !== state.game) return;
  if (r.id !== old?.id) return state.playing ? 'start' : undefined;

  const game = state.game;
  const registration = clientGames.get(game);
  const early = registration?.earlyResultSound?.(r,old);
  if (early) return early;
  if (previous.playing && !state.playing) {
    return registration?.resultSound ? registration.resultSound(r,old) : r.outcome?.draw ? 'draw' : 'finish';
  }
  if (registration) return registration.publicSound?.(r,old,state);
}

export function isCurrentAction(game,type,fields,base,state) {
  const round = state?.round;
  if (state?.game !== game || !round || round.id !== base?.id) return false;
  const registration = clientGames.get(game);
  if (registration) return registration.operations?.[type]?.isCurrent?.(fields,base,round) ?? true;
  return true;
}
