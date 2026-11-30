import {consensusCards} from './consensus.js';
import {resolveAvatarId} from '../web/player-profile.js';
import {MODES} from '../web/config.js';
import {lifeStatus, orderedCards} from './round.js';

import {isBattle,CIRCLE,FOUR,NUMBER_CLASH,TIER,WEREWOLF,isMemoryBattle} from '../web/games.js';
import {view as circleView} from './circle.js';

import {battleView} from './battle.js';
import {memoryRanking} from './memory-battle.js';
import {numberRankings} from './number-clash.js';
import {numberSettingsSummary} from '../web/number-clash-rules.js';

const scope = "COALESCE(json_extract(summary, '$.gameId'), 'tier')";
export const historyMs = minutes => minutes * 60 * 1000;

export function resetHistory(db,revision,game) {
  const guard = 'EXISTS (SELECT 1 FROM room WHERE id = 1 AND revision = ?)';
  return game ? db.prepare('DELETE FROM round_history WHERE '+guard+' AND '+scope+' = ?').bind(revision,game) :
    db.prepare('DELETE FROM round_history WHERE '+guard).bind(revision);
}

export function snapshot(s, now) {
  const r = s.round;
  const header = {id:r.id, gameId:s.game, endedAt:now, count:r.ids.length};
  const roster = r.ids.map((id,index) => ({
    id,color:r.colors[index],avatarId:resolveAvatarId(r.avatarIds?.[index],r.colors[index]),
  }));
  if (s.game === WEREWOLF) {
    const summary = {...header,winner:r.winner,day:r.day};
    return {summary,detail:{...summary,roster,settings:r.settings,composition:r.composition,roles:r.roles,dead:r.dead,scores:r.scores}};
  }
  if (s.game === CIRCLE) {
    const board = circleView(r,null);
    const winner = board.players[board.winner].name;
    const summary = {...header, winner, rounds:board.round};
    return {summary,detail:{...summary,board,roster}};
  }
  if (isBattle(s.game)) {
    const summary = {...header,mode:r.settings.mode,turn:r.turn,outcome:r.outcome,
      ...(r.jobRulesVersion ? {jobRulesVersion:r.jobRulesVersion} : {})};
    const {settings,players,boss,previous} = battleView(r,null);
    return {summary,detail:{...summary,settings,players,boss,previous,roster}};
  }
  if (isMemoryBattle(s.game)) {
    const summary = {...header,winner:r.winner,...(r.specialWin ? {specialWin:true} : {})};
    return {summary,detail:{...summary,roster,settings:r.settings,ranking:memoryRanking(r)}};
  }
  if (s.game === FOUR) {
    const summary = {...header,winner:r.outcome.winner};
    const detail = {...summary,settings:r.settings,roster,pieces:r.pieces,board:r.board,line:r.outcome.line};
    return {summary,detail};
  }
  if (s.game === NUMBER_CLASH) {
    return {summary:header,detail:{...header,settings:numberSettingsSummary(r.settings),ranking:numberRankings(r),roster}};
  }
  const scores = r.scores;
  const players = roster.map(player => ({...player,...(scores ? {score:scores[player.id]} : {})}));
  const summary = {
    ...header, topic:r.topic, mode:r.mode, win:r.result.win,
    difficulty:r.settings.difficulty, cardsPerPlayer:r.settings.cardsPerPlayer,
    total:r.cards.length, parent:r.parent,
  };
  if (r.mode === 4) {
    const cards = consensusCards(r).map(({id,word,owner,answer}) => ({id,word,owner,answer}));
    return {summary,detail:{...summary,modeName:MODES[r.mode],settings:r.settings,players,tiers:r.tiers,cards,result:r.result}};
  }
  const cards = orderedCards(r).map(({id,word,owner,placed,answer}) => ({id,word,owner,placed,answer}));
  const result = {
    win:r.result.win, ...lifeStatus(r),
    fixed:r.cards.filter(c => c.fixed).length, submitted:r.cards.filter(c => c.word).length,
    misses:r.misses, attempts:r.attempts,
    ...(r.mode === 2 ? {correctCount:r.feedback.score,
      target:r.settings.mode2Rule === 'accuracy' ? r.settings.mode2Target : null} : {}),
  };
  return {summary,detail:{...summary,players,tiers:r.tiers,cards,result}};
}

export function deleteExpired(db, now, minutes, revision = null) {
  const cutoff = now - historyMs(minutes);
  return revision === null
    ? db.prepare('DELETE FROM round_history WHERE ended_at <= ?').bind(cutoff)
    : db.prepare('DELETE FROM round_history WHERE ended_at <= ? AND EXISTS (SELECT 1 FROM room WHERE id = 1 AND revision = ?)').bind(cutoff,revision);
}

export async function readHistory(db, now, id, minutes, game) {
  const age = now - historyMs(minutes);
  const filter = game ? ' AND '+scope+' = ?' : '';
  const values = game ? [game] : [];
  const record = json => {
    const item = JSON.parse(json);
    return {...item,gameId:item.gameId ?? TIER,expiresAt:item.endedAt + historyMs(minutes)};
  };
  if (id !== null) {
    const row = await db.prepare('SELECT snapshot FROM round_history WHERE id = ? AND ended_at > ?'+filter)
      .bind(id,age,...values).first();
    return row ? record(row.snapshot) : null;
  }
  const {results} = await db.prepare('SELECT summary FROM round_history WHERE ended_at > ?'+filter+' ORDER BY ended_at DESC, id DESC')
    .bind(age,...values).all();
  return results.map(row => record(row.summary));
}
