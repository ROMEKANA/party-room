import {TIER,GAMES} from '../../../web/games.js';
import {TIERS,hasParent,rightNeighbor,startProblem} from '../../../web/games/tier/config.js';
import {DEFAULTS,TIER_SETTING_BY_KEY,TIER_SETTINGS} from '../../../shared/games/tier/settings.js';
import {consensus,consensusProgress,consensusView} from './consensus.js';
import {mode1} from './mode1.js';
import {mode23,judgeId} from './mode23.js';
import {currentCardId} from './placement.js';
import {gameMembers,moveRolesFirst,members,requireGame} from '../../room.js';
import {currentInput,lifeStatus,orderedCards,start,topicAction} from './round.js';
import {restoreDeclaredSettings,validSetting} from '../../../shared/core/settings.js';
import {tierHistorySnapshot} from './tier-history.js';
import {randomTopic} from './topics.js';

const idsFor = s=>gameMembers(s).map(p=>p.id);

function validNominees(ids, {setter, parent, nonParentSetter}) {
  setter = ids.includes(setter) ? setter : null;
  return {
    setter,
    parent: setter === null ? null : ids.includes(parent) && parent !== setter
      ? parent : rightNeighbor(ids,setter),
    nonParentSetter: ids.includes(nonParentSetter) ? nonParentSetter : null,
  };
}
const currentNominees = settings => ({
  parent:settings.nominatedParent, setter:settings.nominatedSetter,
  nonParentSetter:settings.nominatedMode1Setter,
});
function setNominees(settings, {parent,setter,nonParentSetter}) {
  settings.nominatedParent = parent;
  settings.nominatedSetter = setter;
  settings.nominatedMode1Setter = nonParentSetter;
}

function reconcileNominees(s) {
  const ids = idsFor(s);
  setNominees(s.settings,validNominees(ids,currentNominees(s.settings)));
  for (const [mode,entry] of Object.entries(s.nominees ?? {})) {
    s.nominees[mode] = validNominees(ids,entry ?? {});
  }
}

function settingsFor(s, patch) {
  requireGame(patch && typeof patch === 'object' && !Array.isArray(patch), '設定が無効です。', 400);
  const next = {...s.settings};
  const ids = idsFor(s);
  for (const [key,value] of Object.entries(patch)) {
    const field = TIER_SETTING_BY_KEY[key];
    requireGame(Object.hasOwn(TIER_SETTING_BY_KEY,key) && validSetting(field,value,{ids}),'設定値が範囲外です。',400);
    next[key] = value;
  }
  if (next.mode !== s.settings.mode) {
    s.nominees ??= {};
    s.nominees[s.settings.mode] = currentNominees(s.settings);
    setNominees(next,validNominees(ids,s.nominees[next.mode] ?? {}));
    for (const key of ['nominatedMode1Setter','nominatedSetter','nominatedParent']) {
      if (Object.hasOwn(patch,key)) next[key] = patch[key];
    }
  }
  if (patch.nominatedSetter != null) {
    requireGame(hasParent(next.mode),'このモードに親はありません。');
  }
  if (patch.nominatedParent != null) {
    requireGame(hasParent(next.mode) && next.nominatedSetter && next.nominatedSetter !== patch.nominatedParent,
      'お題担当を指名してから、お題担当以外の人を親に選んでください。');
  }
  if (Object.hasOwn(patch,'nominatedSetter') && !Object.hasOwn(patch,'nominatedParent')) {
    next.nominatedParent = rightNeighbor(ids,next.nominatedSetter);
  }
  setNominees(next,validNominees(ids,currentNominees(next)));
  return next;
}

function align(s,changed) {
  const {mode,nominatedSetter:setter,nominatedParent:parent} = s.settings;
  if (hasParent(mode) && setter !== null && parent !== null && parent !== rightNeighbor(idsFor(s),setter)) {
    s.players = moveRolesFirst(s.players,setter,parent);
    changed();
  }
}

function tierRound(s,id,{active,roster,now},hideAuthors,participant) {
  const r = s.round;
  if (!r) return null;
  if (r.mode === 4) {
    const result = consensusView(r,id,currentInput(r,id));
    if (!active) result.players = roster.map(({id,color,avatarId})=>({id,color,avatarId}));
    return result;
  }
  const result = r.phase === 'result';
  const current = r.mode === 1 ? r.cards[r.turn] : r.cards.find(c => c.id === currentCardId(r));
  const input = participant ? currentInput(r,id) : null;
  const showTopic = r.mode !== 3 || result || (participant && id !== r.parent);
  const showWords = r.mode !== 2 || !['topic','input'].includes(r.phase);
  const peekMode2 = r.mode === 2 && r.phase === 'input' && participant && id !== r.parent &&
    (r.settings.peekBoardWhileTyping ?? DEFAULTS.peekBoardWhileTyping);
  const cardView = c => ({
    id:c.id, word:c.word, placed:peekMode2 ? c.answer : c.placed, fixed:c.fixed,
    ...(!hideAuthors ? {owner:c.owner} : {}),
    ...(r.mode === 2 && r.phase === 'attemptResult' && r.settings.mode2Rule === 'accuracy'
      ? {correct:c.placed === c.answer} : {}),
    ...(result || (r.mode === 1 && c.fixed && c.placed !== c.answer) ? {answer:c.answer} : {}),
  });
  const cards = [];
  if (showWords || peekMode2) {
    cards.push(...orderedCards(r,peekMode2).map(cardView));
    if (!peekMode2) {
      const unplaced = r.cards.filter(c => c.word && !c.placed);
      // The original deal cycles through the writers. Keep that order private.
      if (hideAuthors) unplaced.sort((a,b) => a.id.localeCompare(b.id));
      cards.push(...unplaced.map(cardView));
    }
  }
  if (r.mode === 1 && r.proposal) {
    const proposed = cards.find(c => c.id === current.id);
    proposed.placed = r.proposal.tier;
    proposed.provisional = true;
  }
  return {
    id:r.id, version:r.version, mode:r.mode, phase:r.phase, parent:r.parent, setter:r.setter,
    topic:showTopic ? r.topic : null,
    ...(r.phase === 'topic' && id === r.setter ? {candidate:r.candidate} : {}),
    turn:r.mode === 1 ? current.owner : null,
    total:r.cards.length, submitted:r.cards.filter(c => c.word).length,
    fixed:r.cards.filter(c => c.fixed).length,
    ...lifeStatus(r),
    misses:r.misses, attempts:r.attempts,
    ...(r.mode === 1 && input && r.settings.mode1ConfirmTurn ? {confirmTurn:true} : {}),
    ...(r.mode === 2 && r.settings.mode2Rule === 'accuracy' ? {target:r.settings.mode2Target} : {}),
    input:input ? {id:input.id,tier:input.answer} : null,
    current:showWords && current?.word ? cardView(current) : null,
    cards, excluded:r.excluded, feedback:r.feedback, result:r.result,
    ...(result && r.mode === 1 ? {history:r.history ?? [], ...(r.scores ? {scores:r.scores} : {})} : {}),
    proposal:r.proposal, vote:participant && id !== current?.owner && r.phase === 'vote' &&
      !Object.hasOwn(r.votes,id), canPlace:participant && r.phase === 'placement' &&
      (r.mode === 1 ? id !== current.owner : id === r.parent),
    canJudge:r.phase === 'oral' && id === judgeId(s,r,now),
    canSubmit:r.mode === 2 && r.phase === 'placement' && id === r.parent && !r.queue.length,
  };
}


export const tier = {
  resultParticipants:true,
  id:TIER,meta:GAMES[TIER],
  initialize:s=>Object.assign(s,{settings:{...DEFAULTS},rotation:{parent:null,setter:null},previousParent:null}),
  settings:{storageKey:'settings',always:true,
    read:s=>restoreDeclaredSettings(TIER_SETTINGS,s.settings,{ids:idsFor(s)}),apply:settingsFor,
    onReset(s) {s.nominees = {};},
  },
  prepareRoom(s) {s.rotation ??= {parent:null,setter:null};},
  onEmpty(s,previous) {
    s.settings = {...previous.settings,nominatedParent:null,nominatedMode1Setter:null,nominatedSetter:null};
    s.nominees = {};
  },
  onRosterChanged(s,{adjustParent = false} = {}) {
    reconcileNominees(s);
    if (!adjustParent) return;
    const ids = idsFor(s);
    const settings = s.settings;
    if (hasParent(settings.mode)) settings.nominatedParent = rightNeighbor(ids,settings.nominatedSetter);
    for (const [mode,nominees] of Object.entries(s.nominees ?? {})) {
      if (hasParent(Number(mode))) nominees.parent = rightNeighbor(ids,nominees.setter);
    }
  },
  onSettingsChanged:align,onScreenEnter:align,
  shufflePlayers(s,shuffle) {
    const {mode,nominatedSetter:setter,nominatedParent:parent} = s.settings;
    return hasParent(mode) && setter !== null && parent !== null
      ? shuffle(moveRolesFirst(s.players,setter,parent),0,1) : shuffle(s.players);
  },
  onReconcile(s) {if (s.round?.phase === 'topic' && !s.round.candidate) s.round.candidate = randomTopic();},
  reuseSession:(s,p,active)=>s.round?.mode === 4 && active && s.round.ids.includes(p.id),
  onLeave(s,p,active) {
    if (s.round?.mode === 4 && active && s.round.ids.includes(p.id) &&
        !s.round.drafts?.[s.round.ids.indexOf(p.id)]?.final) {
      s.round = null;
      s.scope = crypto.randomUUID();
      s.players = members(s);
    }
  },
  startConstraints:s=>({problem:startProblem(s.settings,idsFor(s).length),max:GAMES[TIER].modeMax?.[s.settings.mode]}),
  start(s,ids,now,players) {
    start(s,ids);
    return {roundAfterStart:true,players};
  },
  isFinished:r=>r.phase === 'result',
  dispatch(s,p,a,now,host) {
    const r = s.round;
    requireGame(r && (r.ids.includes(p.id) || (host && a.type === 'next')), '次のラウンドをお待ちください。');
    if (a.type === 'reroll' || a.type === 'topic') topicAction(r,p.id,a);
    else if (r.mode === 1) mode1(r,p.id,a,host);
    else if (r.mode === 4) consensus(r,p.id,a);
    else mode23(s,r,p.id,a,host,now);
  },
  roomProjection(s,active) {
    const r = s.game === TIER ? s.round : null;
    return {settings:s.settings,tiers:TIERS[(r?.settings ?? s.settings).difficulty],
      ...(r && active ? {tierRoundSettings:r.settings} : {})};
  },
  project(s,id,ctx) {
    const r = s.round;
    const participant = Boolean(r?.ids.includes(id));
    const showAuthors = r?.mode === 2 ? r.settings.mode2ShowAuthors : r?.settings.mode3ShowAuthors;
    const hideAuthors = r && r.mode !== 1 && ctx.active && (!participant || (id === r.parent && !showAuthors));
    return {round:tierRound(s,id,ctx,hideAuthors,participant),markForPlayer(p) {
      if (ctx.active && r?.mode === 4) return consensusProgress(r,p.id);
      if (ctx.active && r?.mode === 1) {
        if (Object.hasOwn(r.votes,p.id)) return r.votes[p.id];
        if (r.cards[r.turn].owner === p.id && r.cards[r.turn].word) return 'done';
      } else if (r?.phase === 'input' && r.ids.includes(p.id) && p.id !== r.parent && !(r.mode === 3 && hideAuthors)) {
        return r.cards.filter(c=>c.owner === p.id && !c.word).length || 'done';
      }
      return null;
    }};
  },
  history:{snapshot:tierHistorySnapshot,canRead:r=>Array.isArray(r.tiers) && Array.isArray(r.cards) &&
    Array.isArray(r.players) && r.players.length > 0 && r.result},
};
