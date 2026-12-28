import {BATTLE,JOB_BATTLE,GAMES} from '../../../web/games.js';
import {BATTLE_CHOICES,BATTLE_DEFAULTS} from '../../../shared/games/battle-series/battle-rules.js';
import {JOB_BATTLE_FIXED} from '../../../shared/games/battle-series/battle-jobs.js';
import {advanceBattle,battleHistorySnapshot,battleSettings,battleStartProblem,battleView,selectBattleJob,startBattle,submitBattleMove} from './battle.js';
import {gameMembers,requireGame} from '../../room.js';
import {shuffle} from '../../core/shuffle.js';
import {restoreSettings,settingChoice} from '../../settings.js';

function balanceTeams(ids,previous = {}) {
  const pink = (previous.pink ?? []).filter(id=>ids.includes(id)).slice(0,Math.ceil(ids.length/2));
  const blue = (previous.blue ?? []).filter(id=>ids.includes(id)).slice(0,Math.floor(ids.length/2));
  for (const id of ids) {
    if (!pink.includes(id) && !blue.includes(id)) {
      (pink.length < Math.ceil(ids.length/2) ? pink : blue).push(id);
    }
  }
  return {pink,blue};
}

function registerBattle(id,withJobs,storageKey,teamsKey) {
  const memberIds = s=>gameMembers(s).map(p=>p.id);
  const roster = s=>{
    const ids = memberIds(s);
    const settings = {...BATTLE_DEFAULTS,...s[storageKey]};
    if (withJobs) {
      Object.assign(settings,JOB_BATTLE_FIXED,{bossId:null});
      if (settings.mode === 'boss') settings.mode = BATTLE_DEFAULTS.mode;
    }
    if (!ids.includes(settings.bossId)) settings.bossId = null;
    return {settings,teams:balanceTeams(ids,s[teamsKey])};
  };
  function editTeams(s,actor,a,now,host) {
    const {settings,teams} = roster(s);
    requireGame(host && settings.mode === 'teams' && !s.round,'開始前にホストがチームを変更できます。');
    if (a.type === 'battleRandom') {
      s[teamsKey] = balanceTeams(shuffle(memberIds(s)));
      return;
    }
    const pink = teams.pink.indexOf(a.pink);
    const blue = teams.blue.indexOf(a.blue);
    requireGame(pink >= 0 && blue >= 0,'異なるチームから1人ずつ選んでください。');
    teams.pink[pink] = a.blue;
    teams.blue[blue] = a.pink;
    s[teamsKey] = teams;
  }
  return {
    id,meta:GAMES[id],
    settings:{
      storageKey,
      read:s=>{
        const ids = memberIds(s);
        return restoreSettings(s[storageKey],BATTLE_DEFAULTS,(key,value)=>settingChoice(BATTLE_CHOICES,key,value) ||
          key === 'bossId' && ids.includes(value));
      },
      apply:(s,patch)=>battleSettings(roster(s).settings,patch,memberIds(s),withJobs),
      onReset(s) {delete s[teamsKey];},
    },
    startConstraints(s,players) {
      const {settings} = roster(s);
      return {max:settings.mode === 'boss' ? 4 : GAMES[id].max,
        limitLabel:settings.mode === 'boss' ? 'ボス戦は4人専用です。' : undefined,
        problem:battleStartProblem(settings,players)};
    },
    start(s,ids,now) {
      const {settings,teams} = roster(s);
      return startBattle(ids,settings,balanceTeams(ids,teams),now,withJobs,s.common);
    },
    isFinished:r=>r.phase==='result',
    operations:{
      battleMove:{concurrency:'turn',closedCode:'battleClosed',advanceOnError:true,checkAuthority:false,handle:submitBattleMove},
      ...(withJobs ? {battleJob:{concurrency:'turn',closedCode:'battleClosed',checkAuthority:false,
        handle:(r,id,a,now)=>selectBattleJob(r,id,a.job,now)}} : {}),
      battleSwap:{concurrency:'setup',handle:editTeams},
      battleRandom:{concurrency:'setup',handle:editTeams},
    },
    advance:advanceBattle,
    onRosterChanged(s) {
      if (!s[storageKey] && !s[teamsKey]) return;
      const {settings,teams} = roster(s);
      if (s[storageKey]) s[storageKey] = settings;
      if (s[teamsKey]) s[teamsKey] = teams;
    },
    onEmpty(s) {
      if (!withJobs && s[storageKey]) s[storageKey].bossId = null;
      delete s[teamsKey];
    },
    project(s,id,context) {
      return {fields:{battle:roster(s)},round:s.round ? battleView(s.round,id,context.roster) : null};
    },
    history:{snapshot:battleHistorySnapshot,canRead:r=>Array.isArray(r.players) && r.outcome && r.previous?.actions && r.settings},
  };
}

export const battle = registerBattle(BATTLE,false,'battleSettings','battleTeams');
export const jobBattle = registerBattle(JOB_BATTLE,true,'jobBattleSettings','jobBattleTeams');
