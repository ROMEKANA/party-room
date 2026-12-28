import {isOnline,members,playing,roundPlayers} from './room.js';
import {currentStartProblem} from './game.js';
import {resolveAvatarId} from '../shared/core/player-profile.js';

export function visible(s,id,now,games) {
  const active = playing(s,games);
  const registration = games?.get(s.game);
  const roster = s.round ? roundPlayers(s,now,games) : [];
  const projection = registration?.project(s,id,{active,roster,now});
  const state = {
    me:id,host:s.host,hostEpoch:s.hostEpoch ?? null,historyVersion:s.historyVersion ?? null,
    game:s.game,selectedGame:s.selectedGame,scope:s.scope,common:s.common,playing:active,
    ...(s.round && !active ? {roundPlayers:roster} : {}),
    startProblem:currentStartProblem(s,now,games),
    players:members(s).map(p=>({id:p.id,color:p.color,avatarId:resolveAvatarId(p.avatarId,p.color),
      online:isOnline(p,now),left:p.left,mark:projection?.markForPlayer?.(p) ?? null,
      participation:p.participation,spectator:p.participation !== 'player'})),
    round:projection?.round ?? null,
  };
  const add = fields=>{
    for (const [key,value] of Object.entries(fields ?? {})) {
      if (Object.hasOwn(state,key)) throw new Error('Game projection overlaps room field: '+key);
      state[key] = value;
    }
  };
  for (const game of games?.values() ?? []) add(game.roomProjection?.(s,active));
  add(projection?.fields);
  if (projection?.roundPlayers !== undefined) state.roundPlayers = projection.roundPlayers;
  return state;
}
