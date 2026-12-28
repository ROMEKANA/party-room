import {BATTLE,JOB_BATTLE} from '../../games.js';
import {BATTLE_RULES,JOB_BATTLE_RULES,battleHistoryHandler,battlePlayerMark,battleSettings,battleUI,jobDetails} from './battle.js';
import {el} from '../../core/dom.js';

function battleCue(r,old) {
  if (r.phase === 'select' && (old.phase !== r.phase || old.turn !== r.turn)) return 'ready';
  if (old.phase === 'jobs' && r.phase !== 'jobs') return 'ready';
  if (r.phase !== 'review' || !r.previous || old.previous?.turn === r.previous.turn) return;
  const actions = Object.values(r.previous.actions);
  const effects = actions.flatMap(action=>action.effects).concat(r.previous.familiars ?? []);
  if (effects.some(e=>['hit','counter'].includes(e.result) && e.amount > 0)) return 'hit';
  if (effects.some(e=>e.result === 'heal' && e.amount > 0)) return 'heal';
  if (effects.some(e=>['block','cancel','countered'].includes(e.result)) || actions.some(a=>a.kind==='guard')) return 'guard';
  if (effects.some(e=>['summoned','curse','steal'].includes(e.result))) return 'power';
  if (actions.some(a=>a.kind==='charge')) return 'charge';
  return 'reveal';
}

function registerBattle(id,withJobs) {
  return {
    id,create:battleUI,setup:battleSettings,
    screen:{playClass:'battle-screen',resultClass:'battle-screen',frameDuringPlay:true,keepRoundView:true,
      showResultTitle:s=>s.players.some(p=>p.id === s.me && p.spectator)},
    settingsView:{render:battleSettings,tabs:['基本','詳細'],key:s=>[s.battle,s.players]},
    rules:withJobs ? JOB_BATTLE_RULES : BATTLE_RULES,
    history:battleHistoryHandler,
    player(entry,s) {
      const fighter = s.round.players.find(p=>p.id===entry.id);
      if (fighter) entry.mark = battlePlayerMark(s.round,fighter);
      return entry;
    },
    artwork(root) {
      root.classList.add('battle-art');
      if (withJobs) root.classList.add('job-battle-art');
      root.append(el('b','','⚡'),el('b','','🛡'),el('b','','💥'));
    },
    panels:{battleJobDetail:{title:'職業と行動の詳細',stable:true,key:r=>r?.familiars,
      render({body,r,active}) {
        const {player,action,familiarResult} = active.data;
        jobDetails(body,player,action,r?.familiars?.find(entry=>entry.owner === player.id),familiarResult);
      }}},
    operations:{
      battleMove:{independent:true,closedCode:'battleClosed',sound:'confirm',
        isCurrent:(fields,base,r)=>r.ownMove?.sequence === fields.sequence && r.turn === base.turn},
      battleJob:{sound:'confirm'},
    },
    publicSound:battleCue,
  };
}

export const battle = registerBattle(BATTLE,false);
export const jobBattle = registerBattle(JOB_BATTLE,true);
