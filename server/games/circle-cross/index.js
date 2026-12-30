import {CIRCLE,GAMES} from '../../../web/games.js';
import {act,circleHistorySnapshot,startCircle,view} from './circle.js';
import {requireGame} from '../../room.js';

export const circle = {
  resultParticipants:true,
  id:CIRCLE,meta:GAMES[CIRCLE],
  start:(s,ids)=>startCircle(ids,s.host),
  isFinished:r=>r.phase === 'finished',
  dispatch(s,p,a,now,host) {
    const r = s.round;
    requireGame(r && r.phase !== 'finished','次の対戦をお待ちください。');
    requireGame(r.ids.includes(p.id) || (host && a.type === 'next'),'観戦中はこの操作ができません。');
    r.host = s.host;
    requireGame(['place','bid','pass','reveal','lose','next'].includes(a.type),'不明な操作です。',400);
    if (a.type === 'reveal') {
      requireGame(Number.isInteger(a.target) && r.players[a.target],'プレイヤーを選んでください。',400);
      a = {...a,target:r.players[a.target].id};
    }
    act(r,p.id,a);
    r.version++;
  },
  project(s,id,{active}) {
    return {round:s.round ? view({...s.round,host:s.host},id) : null,
      markForPlayer:p=>active && s.round?.turn === p.id ? 'turn' : null};
  },
  history:{snapshot:circleHistorySnapshot,canRead:r=>Array.isArray(r.board?.players)},
};
