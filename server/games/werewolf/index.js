import {GAMES,WEREWOLF} from '../../../web/games.js';
import {actWerewolf,advanceWerewolf,applyWolfPoints,startWerewolf,updateWolfSettings,werewolfView,wolfHistorySnapshot,wolfSettings,wolfStartProblem,WOLF_OPERATIONS} from './werewolf.js';
import {gameMembers,requireGame} from '../../room.js';
import {historyMs} from '../../history.js';

export const werewolf = {
  clearSeatRecovery:player=>delete player.wolfRecovery,
  seatRecovery:player=>({wolfRecovery:player.wolfRecovery}),
  id:WEREWOLF,meta:GAMES[WEREWOLF],rejectActionOnFinish:true,
  settings:{storageKey:'wolfSettings',restore:false,read:s=>wolfSettings(s.wolfSettings),
    apply:(s,patch)=>updateWolfSettings(s.wolfSettings,patch,gameMembers(s).length)},
  startConstraints:(s,players)=>({problem:wolfStartProblem(wolfSettings(s.wolfSettings),players.length)}),
  start(s,ids,now,players) {
    for (const player of s.players) delete player.wolfRecovery;
    for (const player of players) player.wolfRecovery = player.token;
    return startWerewolf(ids,wolfSettings(s.wolfSettings),now,s.common);
  },
  isFinished:r=>r.phase === 'result',
  advance:advanceWerewolf,
  operations:Object.fromEntries(WOLF_OPERATIONS.map(type=>[type,{concurrency:'game',advanceOnError:true,
    handle:(s,id,a,now,host)=>actWerewolf(s.round,id,a,now,host)}])),
  protectedSeat:(s,p)=>s.round?.ids.includes(p?.id) ? p.wolfRecovery : null,
  protectedSeatMessage:'この名前は人狼ゲームに参加中です。',
  keepDepartedToken:p=>Boolean(p.wolfRecovery),
  project(s,id,{roster}) {
    const round = s.round ? werewolfView(s.round,id) : null;
    return {fields:{wolfSettings:wolfSettings(s.wolfSettings)},round,
      roundPlayers:round ? roster.map(p=>({...p,mark:round.done.includes(p.id)?'done':null})) : undefined};
  },
  onFinished(s,now) {
    s.wolfTotals ??= {};
    applyWolfPoints(s.round,s.wolfTotals);
    s.wolfLatestEndedAt = Math.max(s.wolfLatestEndedAt ?? now,now);
  },
  pruneHistory(s,now,{active,finished}) {
    if (finished) return null;
    let prune = null;
    if (s.wolfLatestEndedAt!==undefined && s.wolfLatestEndedAt<=now-historyMs(s.common.historyMinutes)) {
      delete s.wolfLatestEndedAt;
      prune = s.common.historyMinutes;
    }
    if (!active && s.wolfLatestEndedAt===undefined) delete s.wolfTotals;
    return prune;
  },
  historyActions:{
    resetWolfHistory:{records:true},
    resetWolfPoints:{records:false},
  },
  resetHistory(s,a,{owner,active,records}) {
    if (!owner && s.game && s.game!==WEREWOLF) return;
    requireGame(!active,'人狼ゲームの対戦中は消去できません。');
    delete s.wolfTotals;
    if (records) delete s.wolfLatestEndedAt;
  },
  historyActionMessage:'人狼ゲームの設定を開いてください。',
  history:{snapshot:wolfHistorySnapshot,canRead:r=>Array.isArray(r.roster) && r.roles && r.scores},
};
