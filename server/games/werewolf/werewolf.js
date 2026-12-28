import {restoreDeclaredSettings,validSetting} from '../../../shared/core/settings.js';
import {requireGame} from '../../room.js';
import {shuffle} from '../../core/shuffle.js';
import {restoreSettings} from '../../settings.js';
import {acceptsTimedMove,advanceTimedSelection,beginTimedTurn,turnGrace} from '../../timed-turn.js';
import {WOLF_FIELDS,WOLF_FIELD_BY_KEY,WOLF_DEFAULTS,WOLF_MAX,WOLF_MIN,WOLF_ROLES,WOLF_TEAMS,wolfDay,wolfNight,wolfRoleCount} from '../../../shared/games/werewolf/werewolf-rules.js';

const has = (obj,key) => Object.hasOwn(obj,key);
const pick = (list,random) => list[Math.floor(random()*list.length)] ?? null;
const alive = r => r.ids.filter(id=>!r.dead.includes(id));
const roleOf = (r,id) => id!=null && has(r.roles,id)?WOLF_ROLES[r.roles[id]]:null;
const black = (r,id) => Boolean(roleOf(r,id)?.black);
const validRole = (role,count)=>role !== 'citizen' && has(WOLF_ROLES,role) &&
  Number.isInteger(count) && count >= 0 && count <= WOLF_MAX;

export function wolfSettings(stored) {
  const settings = restoreDeclaredSettings(WOLF_FIELDS,stored);
  settings.roles = restoreSettings(stored?.roles,WOLF_DEFAULTS.roles,validRole);
  return settings;
}

export function updateWolfSettings(stored,patch,participantCount) {
  requireGame(patch && typeof patch === 'object' && !Array.isArray(patch),'設定が無効です。',400);
  const next = wolfSettings(stored);
  for (const [key,value] of Object.entries(patch)) {
    if (key === 'roles') {
      requireGame(value && typeof value === 'object' && !Array.isArray(value),'配役が無効です。',400);
      const roles = {...next.roles};
      for (const [role,count] of Object.entries(value)) {
        requireGame(validRole(role,count),'役職の人数が範囲外です。',400);
        roles[role] = count;
      }
      // A roster that shrank can be corrected a player at a time.
      requireGame(wolfRoleCount(roles) <= participantCount || wolfRoleCount(roles) < wolfRoleCount(next.roles),
        '役職人数が参加人数を超えています。');
      next.roles = roles;
    } else {
      requireGame(has(WOLF_FIELD_BY_KEY,key) && validSetting(WOLF_FIELD_BY_KEY[key],value),'設定値が範囲外です。',400);
      next[key] = value;
    }
  }
  requireGame(!has(patch,'firstWhite') || next.firstDivine,'初夜占いを有効にしてください。');
  return next;
}

export function wolfStartProblem(settings,count) {
  if (count < WOLF_MIN || count > WOLF_MAX) return '開始にはプレイヤーが4〜10人必要です。';
  const wolves = settings.roles.wolf;
  if (wolves < 1 || wolves > Math.floor(count/2)) return '人狼を1人以上、参加人数の半数以下にしてください。';
  if (wolfRoleCount(settings.roles) > count) return '役職人数が参加人数を超えています。';
  return '';
}

function log(r,text,owner = null,sensitive = true) {
  r.logs.push({id:r.logs.length,when:r.phase==='night'?wolfNight(r.night):wolfDay(r.day),text,owner,sensitive});
}

function begin(r,phase,now,seconds) {
  r.phase = phase;
  r.clock.settings.seconds = seconds;
  beginTimedTurn(r.clock,now);
  r.version++;
}

function startNight(r,now) {
  r.actions = {};
  r.done = [];
  r.ballots = {};
  r.voteResult = null;
  begin(r,'night',now,r.settings.nightSeconds);
  log(r,wolfNight(r.night)+'が始まりました');
}

export function startWerewolf(ids,settings,now,common,deal = shuffle) {
  const composition = {...settings.roles,citizen:ids.length-wolfRoleCount(settings.roles)};
  const deck = deal(Object.keys(WOLF_ROLES).flatMap(role=>Array(composition[role] ?? 0).fill(role)));
  const roles = Object.fromEntries(ids.map((id,i)=>[id,deck[i]]));
  const decoys = Object.fromEntries(ids.filter(id=>roles[id]==='falseWolf').map(id=>[
    id,shuffle(ids.filter(peer=>peer!==id && roles[peer]!=='wolf')).slice(0,Math.max(0,composition.wolf-1)),
  ]));
  const r = {
    id:crypto.randomUUID(),version:0,ids,settings,composition,roles,decoys,dead:[],confirmed:[],
    phase:'night',night:0,day:0,revote:0,logs:[],publicNight:[],lastExecution:null,winner:null,
    clock:{turn:0,version:0,timing:turnGrace(common),settings:{seconds:settings.nightSeconds}},
  };
  startNight(r,now);
  return r;
}

function nightAction(r,id) {
  const role = roleOf(r,id);
  const first = r.night===0;
  let kind = role.action ?? 'suspect';
  if (first && (kind==='attack' && !r.settings.firstAttack || kind==='divine' && !r.settings.firstDivine)) {
    kind = 'suspect';
  }
  const randomWhite = first && kind==='divine' && r.settings.firstWhite;
  const targets = alive(r).filter(target=>target!==id);
  return {kind,randomWhite,targets};
}

function recordNightAction(r,id,target,automatic,random) {
  const {kind,randomWhite,targets} = nightAction(r,id);
  const falseSeer = r.roles[id]==='falseSeer';
  if (randomWhite) target = pick(falseSeer?targets:targets.filter(peer=>!black(r,peer)),random);
  else if (automatic) target = pick(targets,random);
  else requireGame(targets.includes(target) || (!targets.length && target==null),'選べる生存者を指定してください。');
  const isBlack = target!==null && kind==='divine' ?
    randomWhite ? false : falseSeer ? random()<0.5 : black(r,target) : null;
  const responses = {
    suspect:name=>name+'さんを怪しみました',attack:name=>name+'さんを襲撃します',
    divine:name=>name+'さんは'+(isBlack?'人狼です':'人狼ではありません'),
    guard:name=>name+'さんを守ります',work:name=>name+'さんの家で仕事をします',escape:name=>name+'さんの家に逃げます',
  };
  const text = target ? responses[kind](target) : '有効な対象がいませんでした';
  Object.defineProperty(r.actions,id,{value:{kind,target,text},enumerable:true,configurable:true});
  if (kind!=='suspect' || automatic) {
    log(r,kind==='suspect'?'時間切れ・退出により行動が自動確定しました':(automatic?'自動確定 ／ ':'')+text,id);
  }
}

function tally(ids,targets) {
  const counts = Object.fromEntries(ids.map(id=>[id,0]));
  for (const target of targets) if (target!==null && has(counts,target)) counts[target]++;
  const max = Math.max(0,...Object.values(counts));
  return {counts,top:max===0?[]:ids.filter(id=>counts[id]===max)};
}

export function wolfWinner(r,executed = null) {
  if (executed!==null && r.roles[executed]==='teruteru') return 'teruteru';
  const remaining = alive(r);
  const wolves = remaining.filter(id=>roleOf(r,id).wolf).length;
  return wolves===0?'citizen':wolves>=remaining.length-wolves?'wolf':null;
}

function finish(r,winner) {
  r.phase = 'result';
  r.winner = winner;
  r.version++;
  log(r,WOLF_TEAMS[winner]+'が勝利しました');
}

function nightDeaths(r,random) {
  if (r.night===0 && !r.settings.firstAttack) return [];
  const living = alive(r);
  const {top} = tally(living,living.filter(id=>roleOf(r,id).wolf).map(id=>r.actions[id]?.target ?? null));
  const target = pick(top,random);
  const deaths = new Set(living.filter(id=>r.roles[id]==='fugitive' && roleOf(r,r.actions[id]?.target)?.wolf));
  const guarded = living.some(id=>roleOf(r,id).action==='guard' && r.actions[id]?.target===target);
  if (target!==null && !guarded) {
    const mobile = id=>['worker','fugitive'].includes(r.roles[id]);
    if (!mobile(target)) deaths.add(target);
    for (const id of living) if (mobile(id) && r.actions[id]?.target===target) deaths.add(id);
  }
  return r.ids.filter(id=>deaths.has(id));
}

function resolveNight(r,now,random) {
  for (const id of alive(r)) if (!has(r.actions,id)) recordNightAction(r,id,null,true,random);
  const deaths = nightDeaths(r,random);
  r.dead.push(...deaths);
  r.day++;
  r.publicNight = deaths.length ? deaths.map(id=>id+'さんが死亡しました') : ['死亡者はいませんでした'];
  if (alive(r).some(id=>r.roles[id]==='streamer')) r.publicNight.push('動画がアップされました');
  begin(r,'discussion',now,r.settings.discussionSeconds);
  log(r,wolfDay(r.day)+'が始まりました');
  for (const text of r.publicNight) log(r,text);
  if (r.lastExecution!==null) {
    for (const id of alive(r).filter(id=>r.roles[id]==='medium')) {
      log(r,'霊媒結果 ／ '+r.lastExecution+'さんは'+(black(r,r.lastExecution)?'人狼です':'人狼ではありません'),id);
    }
  }
  r.lastExecution = null;
  const winner = wolfWinner(r);
  if (winner) finish(r,winner);
}

function startVote(r,now) {
  r.ballots = {};
  r.voteResult = null;
  begin(r,'vote',now,r.settings.voteSeconds);
  log(r,r.revote?'再投票が始まりました':'投票が始まりました');
}

function resolveVote(r,now) {
  const voters = alive(r);
  const ballots = voters.map(id=>({id,target:has(r.ballots,id)?r.ballots[id]:null}));
  const {counts,top} = tally(voters,ballots.map(vote=>vote.target));
  const retry = top.length>1 && r.settings.revote && r.revote===0;
  const executed = top.length===1 ? top[0] : retry || r.settings.skipTie ? null : pick(top,Math.random);
  r.voteResult = {counts,executed,retry,...(r.settings.publicVotes?{ballots}:{})};
  r.lastExecution = executed;
  if (executed!==null) r.dead.push(executed);
  r.winner = retry ? null : wolfWinner(r,executed);
  r.voteResult.final = r.winner!==null;
  r.phase = 'voteResult';
  r.resultStartedAt = now;
  r.resultEndsAt = r.settings.resultSeconds===null ? null : now+r.settings.resultSeconds*1000;
  r.version++;
  log(r,Object.entries(counts).map(([id,n])=>id+' '+n+'票').join(' ／ '));
  for (const {id,target} of ballots) {
    const text = target===null ? id+'さんは棄権しました' : id+'さん → '+target+'さん';
    if (r.settings.publicVotes || target!==null) log(r,text,r.settings.publicVotes?null:id,false);
  }
  log(r,retry?'最多票が同数のため再投票します':executed===null?'処刑はありません':executed+'さんが処刑されました');
}

function nextNight(r,now,skipped = false) {
  r.night += skipped?2:1;
  r.revote = 0;
  startNight(r,now);
}

function endDiscussion(r,now) {
  if (r.day===1 && !r.settings.firstExecution) nextNight(r,now,true);
  else startVote(r,now);
}

function endVoteResult(r,now) {
  if (r.winner) finish(r,r.winner);
  else if (r.voteResult.retry) {
    r.revote++;
    startVote(r,now);
  } else nextNight(r,now);
}

export function advanceWerewolf(r,now,departed,random = Math.random) {
  if (r.phase==='result') return;
  if (r.phase==='voteResult') {
    if (r.resultEndsAt!==null && now>=r.resultEndsAt) endVoteResult(r,now);
    return;
  }
  if (r.phase==='night') {
    for (const id of alive(r)) {
      if (!departed.has(id) || r.done.includes(id)) continue;
      if (!has(r.actions,id)) recordNightAction(r,id,null,true,random);
      r.done.push(id);
      r.version++;
    }
  }
  const ready = ()=>r.phase==='night'?alive(r).every(id=>r.done.includes(id)) :
    r.phase==='vote'?alive(r).every(id=>has(r.ballots,id) || departed.has(id)):false;
  const clockRevision = r.clock.version;
  const closed = advanceTimedSelection(r.clock,now,ready,true);
  if (r.clock.version!==clockRevision) r.version++;
  if (!closed) return;
  if (r.phase==='night') resolveNight(r,now,random);
  else if (r.phase==='discussion') endDiscussion(r,now);
  else resolveVote(r,now);
}

export const WOLF_OPERATIONS = ['wolfReveal','wolfNightAction','wolfDone','wolfVote','wolfDiscussion','wolfNext'];

export function actWerewolf(r,id,a,now,host) {
  requireGame(r && r.id===a.round,'対戦が切り替わりました。',409,'stale');
  const participant = r.ids.includes(id);
  if (a.type==='wolfReveal') {
    requireGame(participant && r.phase!=='result','この役職は確認できません。');
    if (!r.confirmed.includes(id)) {
      r.confirmed.push(id);
      r.version++;
    }
    return;
  }
  requireGame(a.turn===r.clock.turn && a.phase===r.phase,'フェーズが切り替わりました。',409,'stale');
  if (a.type==='wolfDiscussion' || a.type==='wolfNext') {
    requireGame(host,'進行を操作できるのはホストです。',403,'forbidden');
    if (a.type==='wolfNext') {
      requireGame(r.phase==='voteResult' && r.resultEndsAt===null,'進行できません。');
      endVoteResult(r,now);
    } else {
      requireGame(r.phase==='discussion','議論は終了しました。',409,'stale');
      if (a.operation==='end') endDiscussion(r,now);
      else {
        requireGame(['shorten','extend'].includes(a.operation) && r.clock.endsAt!==null &&
          r.clock.phase!=='closing','時間を変更できません。');
        r.clock.endsAt += a.operation==='shorten'?-30_000:30_000;
        if (r.clock.endsAt<=now) endDiscussion(r,now);
        else r.version++;
      }
    }
    return;
  }
  requireGame(participant && !r.dead.includes(id),'生存している参加者のみ操作できます。',403,'forbidden');
  requireGame(acceptsTimedMove(r.clock,a.turn,now),'受付時間外です。',409,'stale');
  if (r.phase==='vote' && a.type==='wolfVote') {
    requireGame(!has(r.ballots,id) && a.target!==id && alive(r).includes(a.target),'投票済みか、選べない投票先です。');
    Object.defineProperty(r.ballots,id,{value:a.target,enumerable:true,configurable:true});
  } else {
    requireGame(r.phase==='night' && r.confirmed.includes(id),'役職を確認してください。');
    if (a.type==='wolfNightAction') {
      requireGame(!has(r.actions,id),'行動はすでに確定しています。');
      recordNightAction(r,id,a.target ?? null,false,Math.random);
    } else {
      requireGame(a.type==='wolfDone' && has(r.actions,id) && !r.done.includes(id),'行動を確定してください。');
      r.done.push(id);
    }
  }
  r.version++;
}

export function applyWolfPoints(r,totals) {
  r.scores = Object.fromEntries(r.ids.map(id=>{
    const won = roleOf(r,id).team===r.winner;
    const earned = won?r.settings[r.winner+'Points']:0;
    const total = (has(totals,id)?totals[id]:0)+earned;
    Object.defineProperty(totals,id,{value:total,enumerable:true,configurable:true});
    return [id,{won,earned,total}];
  }));
}

export function werewolfView(r,id) {
  const participant = r.ids.includes(id);
  const living = participant && !r.dead.includes(id);
  const revealed = participant && r.confirmed.includes(id);
  const finished = r.phase==='result';
  const ownRole = revealed?roleOf(r,id):null;
  const apparent = ownRole?.apparent ?? (ownRole?r.roles[id]:null);
  let knownWolves;
  if (ownRole && ['wolf','betrayer','falseWolf'].includes(r.roles[id])) {
    knownWolves = (r.roles[id]==='falseWolf' ? r.decoys[id] :
      r.ids.filter(peer=>peer!==id && roleOf(r,peer).wolf)).filter(peer=>
      r.roles[id]!=='betrayer' || !r.dead.includes(peer));
  }
  const night = r.phase==='night';
  const vote = r.phase==='vote';
  const {turn,phase,startsAt,endsAt,closesAt} = r.clock;
  return {
    id:r.id,version:r.version,phase:r.phase,night:r.night,day:r.day,revote:r.revote,
    clock:{turn,phase,startsAt,endsAt,closesAt},participant,living,apparent,knownWolves,
    composition:r.composition,order:r.ids,dead:r.dead,done:night?r.done:vote?Object.keys(r.ballots):[],
    ...(night && living && revealed ? {action:has(r.actions,id)?{text:r.actions[id].text}:null,
      ...(!has(r.actions,id)?{intent:nightAction(r,id)}:{})} : {}),
    ...(vote && living && !has(r.ballots,id)?{voteTargets:alive(r).filter(peer=>peer!==id)}:{}),
    ...(r.phase==='discussion'?{publicNight:r.publicNight}:{}),
    ...(r.phase==='voteResult'?{voteResult:r.voteResult,resultStartedAt:r.resultStartedAt,resultEndsAt:r.resultEndsAt}:{}),
    ...(finished || participant && !living && r.settings.revealDead?{roles:r.roles}:{}),
    ...(finished?{winner:r.winner,scores:r.scores}:{}),
    logs:r.logs.filter(entry=>entry.owner===null || participant && entry.owner===id && (!entry.sensitive || revealed || finished))
      .map(({id,when,text,owner})=>({id,when,text,private:owner!==null})),
  };
}

export function wolfHistorySnapshot({winner,day,settings,composition,roles,dead,scores},roster) {
  return {overview:{winner,day},details:{roster,settings,composition,roles,dead,scores}};
}
