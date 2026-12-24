import {TIER,CIRCLE,FOUR,BLACK_WHITE_WAR,HINT_GAME,NUMBER_CLASH,WEREWOLF,isBattle,isMemoryBattle} from './games.js';

export function actionSound(game,type) {
  if (game === TIER) {
    if (['propose','place','select'].includes(type)) return 'place';
    if (['word','editWord','vote','submit','topic','reroll'].includes(type)) return 'confirm';
  }
  if (game === CIRCLE && ['place','lose','bid','pass'].includes(type)) return 'confirm';
  if (game === BLACK_WHITE_WAR && type === 'warCard') return 'place';
  if (type === 'fourColumn' || type === 'numberCard') return 'select';
  if (type === 'battleMove' || type === 'battleJob') return 'confirm';
}

function battleCue(r,old) {
  if (r.phase !== 'review' || !r.previous || old.previous?.turn === r.previous.turn) return;
  const actions = Object.values(r.previous.actions);
  const effects = actions.flatMap(action=>action.effects).concat(r.previous.familiars ?? []);
  if (effects.some(effect=>['hit','counter'].includes(effect.result) && effect.amount > 0)) return 'hit';
  if (effects.some(effect=>effect.result === 'heal' && effect.amount > 0)) return 'heal';
  if (effects.some(effect=>['block','cancel','countered'].includes(effect.result)) ||
      actions.some(action=>action.kind === 'guard')) return 'guard';
  if (effects.some(effect=>['summoned','curse','steal'].includes(effect.result))) return 'power';
  if (actions.some(action=>action.kind === 'charge')) return 'charge';
  return 'reveal';
}

function memoryCue(r,old) {
  if (r.phase === 'reveal' && (old.phase !== 'reveal' || r.effect.at !== old.effect?.at ||
      r.effect.kind !== old.effect?.kind)) {
    if (r.effect.kind === 'trap') return 'hit';
    if (r.effect.kind === 'pair') return 'score';
    if (r.effect.kind === 'bonus') {
      // Peek, swap and hidden trap choices need no audible confirmation.
      if ([20,30,40,60,80,90,100].includes(r.effect.value)) return 'power';
      return;
    }
    if (r.effect.kind === 'miss') return 'reveal';
  }
  if (r.phase === 'select' && !r.bonus && r.turn === old.turn &&
      r.board.some((card,index)=>card !== null && old.board[index] === null)) return 'reveal';
}

export function publicSound(state,previous) {
  const r = state.round, old = previous?.round;
  if (!r || !previous || previous.me !== state.me || previous.game !== state.game) return;
  if (r.id !== old?.id) return state.playing ? 'start' : undefined;

  const game = state.game;
  if (isMemoryBattle(game) && r.finalBoard && !old.finalBoard) return r.specialWin ? 'specialWin' : 'finish';
  if (previous.playing && !state.playing && !(isMemoryBattle(game) && old.finalBoard)) {
    return r.outcome?.draw || game === FOUR && r.outcome?.winner === null ? 'draw' : 'finish';
  }
  if ((isBattle(game) || game === FOUR || game === NUMBER_CLASH) &&
      r.phase === 'select' && (old.phase !== r.phase || old.turn !== r.turn)) return 'ready';
  if (game === TIER) {
    if (r.phase === old.phase) return;
    if (r.phase === 'turnResult') return r.feedback.correct ? 'score' : 'miss';
    if (r.phase === 'attemptResult') return 'miss';
    if (r.mode !== 4 && ['placement','oral'].includes(r.phase) && old.phase === 'input') return 'reveal';
  } else if (game === CIRCLE) {
    if (r.round !== old.round) return 'start';
    if (r.outcome && !old.outcome) return r.outcome === 'success' ? 'score' : 'miss';
    if (r.flipped > old.flipped || r.phase === 'reveal' && old.phase !== 'reveal') return 'reveal';
  } else if (isBattle(game)) {
    if (old.phase === 'jobs' && r.phase !== 'jobs') return 'ready';
    return battleCue(r,old);
  } else if (game === BLACK_WHITE_WAR) {
    if (r.phase === 'judgment' && (old.phase !== r.phase || old.number !== r.number)) {
      return r.judgment === null ? 'draw' : !r.ids.includes(state.me) || r.judgment === state.me ? 'score' : 'miss';
    }
    if (r.colors?.some((color,index)=>color !== null && (old.number !== r.number || old.colors?.[index] === null))) return 'reveal';
  } else if (game === HINT_GAME) {
    if (r.phase === 'answer' && old.phase === 'review') return 'reveal';
  } else if (game === NUMBER_CLASH) {
    if (r.phase === 'judgment' && (old.phase !== r.phase || old.turn !== r.turn)) {
      return r.judgment.duplicates.length ? 'miss' : r.judgment.winner ? 'score' : 'draw';
    }
    if (r.phase === 'reveal' && (old.phase !== r.phase || old.turn !== r.turn)) return 'reveal';
  } else if (game === FOUR) {
    if (r.animation?.drops.length && (old.phase !== r.phase || old.turn !== r.turn)) return 'drop';
  } else if (game === WEREWOLF) {
    if (r.phase === 'discussion' && old.phase !== r.phase) return 'day';
    if (r.phase === 'night' && (old.phase !== r.phase || old.night !== r.night)) return 'night';
    if (r.phase === 'voteResult' && old.phase !== r.phase) return r.voteResult?.executed ? 'hit' : 'reveal';
    if (r.phase === 'vote' && old.phase !== r.phase) return 'ready';
  } else if (isMemoryBattle(game)) return memoryCue(r,old);
}

export function isCurrentAction(game,type,fields,base,state) {
  const round = state?.round;
  if (state?.game !== game || !round || round.id !== base?.id) return false;
  switch (type) {
    case 'numberCard':
    case 'fourColumn': return round.own?.sequence === fields.sequence && round.turn === base.turn;
    case 'warCard': return round.turn === base.turn && round.own === fields.card;
    case 'battleMove': return round.ownMove?.sequence === fields.sequence && round.turn === base.turn;
    default: return true;
  }
}
