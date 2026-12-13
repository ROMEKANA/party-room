import {historyCount,historyParticipants} from './history-display.js';
import {renderPlayers} from './player-display.js';
import {button,el} from './board.js';
import {setting} from './settings.js';
import {timedTurnUI} from './timed-turn.js';
import {WOLF_ACTION_LABELS,WOLF_ACTION_TEXT,WOLF_CHOICES,WOLF_ROLES,WOLF_SWITCHES,WOLF_TEAMS,WOLF_TIME_LABELS,wolfDay,wolfNight,wolfRoleCount} from './werewolf-rules.js';

const phaseTitle = {
  night:r=>wolfNight(r.night),discussion:r=>wolfDay(r.day)+'の議論',
  vote:r=>wolfDay(r.day)+(r.revote?'の再投票':'の投票'),voteResult:r=>wolfDay(r.day)+'の投票結果',
};
const seconds = value=>value===null?'制限時間なし':value+'秒';
const pair = (value,label) => [value,label];

export function wolfTabs(labels,current,select) {
  const nav = el('div','action-row rule-tabs wolf-tabs');
  for (const [index,label] of labels.entries()) {
    const tab = button(label,()=>select(index),index===current?'selected control':'control');
    tab.setAttribute('aria-pressed',String(index===current));
    nav.append(tab);
  }
  return nav;
}

export function wolfSettingsPanel(body,s,send,tab) {
  const editable = s.host===s.me && !s.playing;
  const values = s.wolfSettings;
  if (tab===0) {
    const switches = el('div','wolf-switches');
    for (const [key,label] of Object.entries(WOLF_SWITCHES)) {
      switches.append(setting(label,key,[pair(true,'ON'),pair(false,'OFF')],values[key],
        editable && (key!=='firstWhite' || values.firstDivine),send));
    }
    body.append(switches);
  } else if (tab===1) {
    const grid = el('div','wolf-role-settings');
    const count = s.playing ? s.round.order.length : s.players.filter(p=>!p.spectator).length;
    const used = wolfRoleCount(values.roles);
    for (const [id,{name}] of Object.entries(WOLF_ROLES)) {
      const amount = id==='citizen'?Math.max(0,count-used):values.roles[id] ?? 0;
      const entry = el('div','wolf-role-stepper');
      entry.append(el('strong','',name));
      const step = delta=>{
        const control = button(delta<0?'◀':'▶',async()=>{
          const controls = [...grid.querySelectorAll('button:not(:disabled)')];
          controls.forEach(item=>item.disabled=true);
          await send('settings',{settings:{roles:{[id]:amount+delta}}});
          controls.forEach(item=>item.disabled=false);
        },'control');
        control.setAttribute('aria-label',name+'を'+(delta<0?'減らす':'増やす'));
        control.disabled = !editable || (delta<0?amount===0:used>=count);
        return control;
      };
      if (id==='citizen') entry.append(el('span','wolf-count',String(amount)));
      else entry.append(step(-1),el('span','wolf-count',String(amount)),step(1));
      grid.append(entry);
    }
    body.append(grid);
  } else {
    for (const [key,label] of Object.entries(WOLF_TIME_LABELS)) {
      body.append(setting(label,key,WOLF_CHOICES[key].map(value=>pair(value,seconds(value))),values[key],editable,send));
    }
  }
}

export function wolfDetails(body,s,send,open) {
  const editable = s.me===s.host && !s.playing;
  for (const [key,title] of [
    ['resultSeconds','投票結果表示時間'],['citizenPoints','市民陣営の勝利得点'],
    ['wolfPoints','人狼陣営の勝利得点'],['teruteruPoints','てるてる陣営の勝利得点'],
  ]) {
    body.append(setting(title,key,WOLF_CHOICES[key].map(value=>pair(value,
      key==='resultSeconds'?seconds(value):value+'点')),s.wolfSettings[key],editable,send));
  }
  if (s.me===s.host) {
    const actions = el('div','action-row');
    const clearHistory = button('人狼の履歴をすべて消去',()=>open('resetWolfHistory'),'control danger');
    const clearPoints = button('人狼の累積得点を消去',()=>open('resetWolfPoints'),'control danger');
    clearHistory.disabled = clearPoints.disabled = !editable;
    actions.append(clearHistory,clearPoints);
    body.append(actions);
  }
}

export function wolfPlayer(player,r) {
  if (r.phase==='result') {
    const {earned,total} = r.scores[player.id];
    return {...player,dead:r.dead?.includes(player.id),roles:[WOLF_ROLES[r.roles[player.id]].name],score:'+'+earned+' / '+total,
      scoreLabel:'今回 '+earned+'点、累積 '+total+'点'};
  }
  const dead = r.dead.includes(player.id);
  return {...player,dead,roles:dead?['死亡']:player.roles};
}

function roleRoster(r) {
  const roster = el('dl','wolf-composition');
  for (const [role,{name}] of Object.entries(WOLF_ROLES)) {
    if (!r.composition[role]) continue;
    const members = r.roles?(r.order ?? r.roster.map(player=>player.id)).filter(id=>r.roles[id]===role):null;
    const row = el('div');
    row.append(el('dt','',name),el('dd','',members?members.join('、'):r.composition[role]+'人'));
    roster.append(row);
  }
  return roster;
}

const winnerTitle = r=>el('h2','wolf-winner',WOLF_TEAMS[r.winner]+'の勝利');

export function wolfHistory(body,r) {
  const content = el('section','wolf-history');
  const paint = tab=>{
    content.replaceChildren(wolfTabs(['基本','役職'],tab,paint));
    if (tab===1) content.append(roleRoster(r));
    else content.append(winnerTitle(r),el('p','wolf-note',r.day+'日間 ／ +今回の得点 / 累積得点'));
  };
  paint(0);
  body.append(content);
}

function rolePanel(body,r,reveal) {
  if (r.participant && r.phase!=='result') {
    if (r.apparent) body.append(el('strong','wolf-own-role','あなたの役職 ／ '+WOLF_ROLES[r.apparent].name));
    else if (!r.roles) body.append(reveal());
  }
  if (r.knownWolves?.length && r.phase!=='result') body.append(el('p','wolf-note','人狼 ／ '+r.knownWolves.join('、')));
  body.append(roleRoster(r));
}

function voteResult(body,r) {
  const {counts,ballots,executed,retry} = r.voteResult;
  body.append(el('strong','wolf-phase-result',retry?'同数のため再投票':executed===null?
    '処刑はありません':executed+'さんを処刑'));
  const rows = el('ul','wolf-vote-grid');
  for (const id of r.order.filter(id=>Object.hasOwn(counts,id))) {
    const count = counts[id];
    const row = el('li');
    row.append(el('strong','',id),el('span','',count+'票'));
    if (ballots) {
      const target = ballots.find(vote=>vote.id===id)?.target;
      row.append(el('small','',target===null?'棄権':'投票先 '+target));
    }
    rows.append(row);
  }
  body.append(rows);
}

function countdown(ms) {
  const total = Math.max(0,Math.ceil(ms/1000));
  return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
}

export function werewolfUI() {
  let scope, turn, state, layout, timer, timerRoot, nav, body, announce, timeout, footer;
  let tab = 0, key = '', choice = '', dismissWait = false, pending = false, acknowledged = '';
  let send, now, open;

  function reset() {
    timer?.dispose();
    scope = layout = state = undefined;
    key = '';
  }

  function submit(type,fields = {}) {
    const current = state.round;
    return send(type,{turn:current?.clock.turn,phase:current?.phase,...fields});
  }

  function operation(label,type,fields,klass = 'control') {
    const control = button(label,async()=>{
      if (pending) return;
      const requestedScope = scope;
      pending = true;
      refresh();
      await submit(type,typeof fields==='function'?fields():fields);
      if (scope!==requestedScope) return;
      pending = false;
      refresh();
    },klass);
    control.disabled = pending;
    return control;
  }

  function selectTab(index) {
    if (tab===index) return;
    if (index===0) dismissWait = false;
    tab = index;
    refresh(true);
  }

  function targetSelector(targets,action) {
    const select = el('select','wolf-target');
    select.setAttribute('aria-label','対象プレイヤー');
    const placeholder = el('option','',targets.length?'対象を選択':'対象なし');
    placeholder.value = '';
    select.append(placeholder);
    for (const id of targets) {
      const option = el('option','',id);
      option.value = id;
      select.append(option);
    }
    select.value = targets.includes(choice)?choice:'';
    const update = ()=>{
      choice = select.value;
      action.disabled = pending || !timer.isOpen() || Boolean(targets.length && !choice);
    };
    select.disabled = pending || !timer.isOpen() || targets.length===0;
    select.onchange = update;
    update();
    return select;
  }

  function wait(message,close) {
    const pane = el('div','wolf-wait');
    pane.append(el('strong','',message));
    if (close) pane.append(button('閉じる',close));
    body.append(pane);
  }

  function play() {
    const r = state.round;
    const host = state.me===state.host;
    const reveal = ()=>operation('役職を確認する','wolfReveal',{},'primary');
    if (tab===1) return rolePanel(body,r,reveal);
    if (tab===2) {
      const list = el('ol','wolf-log');
      for (const entry of r.logs.slice().reverse()) {
        const row = el('li');
        row.append(el('small','',entry.when+(entry.private?' ／ 本人のみ':'')),el('span','',entry.text));
        list.append(row);
      }
      body.append(list);
      return;
    }
    if (r.phase==='result') {
      body.append(winnerTitle(r),el('p','wolf-note','+今回の得点 / 累積得点'));
      const roster = el('div','players result-players');
      renderPlayers(roster,state.roundPlayers.map(player=>wolfPlayer({...player,online:undefined},r)),{me:state.me});
      body.append(roster);
      if (host) {
        const actions = el('div','party-actions');
        const start = operation('もう一度遊ぶ','start',{},'primary');
        start.disabled ||= Boolean(state.startProblem);
        actions.append(start,operation('設定に戻る','backSettings'),operation('ロビーに戻る','lobby'));
        if (state.startProblem) body.append(el('p','wolf-note wolf-start-problem',state.startProblem));
        body.append(actions);
      }
    } else if (r.phase==='night') {
      if (!r.living) return wait('必要な行動はありません');
      if (!r.apparent) {
        body.append(el('p','wolf-note','他のプレイヤーに画面が見えない場所で確認してください。'),reveal());
        return;
      }
      const done = r.done.includes(state.me);
      if (done && !dismissWait) return wait('他のプレイヤーの行動をお待ちください',()=>{
        dismissWait = true;
        refresh(true);
      });
      body.append(el('strong','wolf-own-role',WOLF_ROLES[r.apparent].name));
      if (r.intent) {
        const intent = r.intent;
        body.append(el('p','wolf-note',intent.randomWhite?'白判定の相手をランダムに占います':WOLF_ACTION_TEXT[intent.kind]));
        const actions = el('div','wolf-actions');
        const action = operation(WOLF_ACTION_LABELS[intent.kind],'wolfNightAction',
          ()=>({target:choice || null}),'primary');
        if (!intent.randomWhite) actions.append(targetSelector(intent.targets,action));
        else action.disabled ||= !timer.isOpen();
        actions.append(action);
        body.append(actions);
      }
      if (r.action) body.append(el('p','wolf-action-result',r.action.text));
      if (!done) {
        const end = operation('行動終了','wolfDone',{},'primary');
        end.disabled ||= !r.action || !timer.isOpen();
        body.append(end);
      }
    } else if (r.phase==='discussion') {
      body.append(el('div','wolf-public-night'));
      for (const text of r.publicNight) body.lastChild.append(el('p','',text));
      if (r.clock.endsAt!==null) {
        timeout = el('strong','wolf-countdown',countdown(r.clock.endsAt-Math.max(now(),r.clock.startsAt)));
        body.append(timeout);
      }
      if (host) {
        const options = el('div','action-row wolf-discussion-actions');
        if (r.clock.endsAt!==null) options.append(
          operation('30秒短縮','wolfDiscussion',{operation:'shorten'}),
          operation('30秒延長','wolfDiscussion',{operation:'extend'}));
        if (r.clock.phase==='closing') for (const control of options.children) control.disabled = true;
        options.append(button('議論終了',()=>open('wolfEndDiscussion',{turn:r.clock.turn}),'control'));
        body.append(options);
      }
    } else if (r.phase==='vote') {
      if (!r.living) return wait('必要な行動はありません');
      if (!r.voteTargets) return wait('他のプレイヤーの投票をお待ちください');
      const action = operation('投票する','wolfVote',()=>({target:choice}),'primary');
      const actions = el('div','wolf-actions');
      actions.append(targetSelector(r.voteTargets,action),action);
      body.append(el('p','wolf-note','処刑したい相手を選んでください'),actions);
    } else if (r.phase==='voteResult') {
      voteResult(body,r);
      if (host && r.resultEndsAt===null) body.append(operation(r.voteResult.retry?'再投票に進む':r.voteResult.final?'最終結果へ進む':'夜に進む','wolfNext',{},'primary'));
    }
  }

  function refresh(force = false) {
    if (!body?.isConnected) return;
    const r = state.round;
    const inputs = r && (tab===2?r.logs:tab===1?[r.apparent,r.roles,r.knownWolves]:
      [r.phase,r.apparent,r.action,r.intent,r.voteTargets,r.voteResult,r.done.includes(state.me),r.living,r.clock.endsAt,r.winner]);
    const next = JSON.stringify([tab,inputs,state.me===state.host,state.startProblem,r?null:state.wolfSettings,
      r?null:state.players.filter(p=>!p.spectator).length,timer?.isOpen(),dismissWait,pending]);
    if (!force && next===key) return;
    key = next;
    const scroll = tab===2 && !force?body.querySelector('.wolf-log')?.scrollTop ?? 0:0;
    const focused = body.querySelector('.wolf-target:focus');
    nav.replaceChildren(wolfTabs(r?['基本','役職','ログ']:['ゲーム設定','役職人数','時間設定'],tab,selectTab));
    body.replaceChildren();
    footer.replaceChildren();
    body.classList.toggle('wolf-log-panel',Boolean(r && tab===2));
    timeout = null;
    if (r) {
      play();
      if (tab===2) body.querySelector('.wolf-log').scrollTop = scroll;
      if (focused && !pending) body.querySelector('.wolf-target')?.focus({preventScroll:true});
    } else {
      wolfSettingsPanel(body,state,send,tab);
      if (state.startProblem) body.append(el('p','wolf-note wolf-start-problem',state.startProblem));
      if (state.host===state.me) {
        const actions = el('div','party-actions wolf-setup-actions');
        const start = operation('ゲーム開始','start',{},'primary');
        start.disabled ||= Boolean(state.startProblem);
        actions.append(start,operation('ロビーに戻る','lobby'));
        footer.append(actions);
      } else footer.append(el('p','wolf-note','ホストがゲームを開始します。'));
    }
  }

  function render(nextRoot,s,act,serverNow,showPanel) {
    const root = nextRoot;
    send = act;
    now = serverNow;
    open = showPanel;
    if (scope!==s.scope || !layout?.isConnected) {
      reset();
      scope = s.scope;
      layout = el('div','game-layout wolf-layout');
      nav = el('nav','wolf-nav');
      body = el('section','game-layout wolf-body');
      timerRoot = el('div','wolf-timer');
      announce = el('div','wolf-night-notice');
      announce.setAttribute('role','dialog');
      announce.setAttribute('aria-label','夜の開始');
      footer = el('div','game-footer wolf-footer');
      layout.append(timerRoot,nav,body,footer,announce);
      root.replaceChildren(layout);
      tab = 0;
      turn = null;
      acknowledged = '';
      pending = false;
      timer = timedTurnUI(timerRoot,{serverNow,onOpenChange:()=>refresh(),onFrame:time=>{
        if (timeout) {
          const {endsAt,startsAt} = state.round.clock;
          timeout.textContent = countdown(endsAt-Math.max(time,startsAt));
        }
        return false;
      }});
    }
    state = s;
    const r = s.round;
    const phase = r && r.clock.turn+'-'+r.phase;
    if (phase!==turn) {
      turn = phase;
      tab = 0;
      choice = '';
      dismissWait = false;
      key = '';
    }
    timerRoot.hidden = !r || r.phase==='result' || r.phase==='discussion' && r.clock.endsAt===null;
    if (r && r.phase!=='result') {
      const result = r.phase==='voteResult';
      const resultClock = result ? {phase:'select',startsAt:r.resultStartedAt,endsAt:r.resultEndsAt}:r.clock;
      timer.update(resultClock,{title:phaseTitle[r.phase](r)});
    }
    refresh();
    const nightKey = r?.id+'-'+r?.night;
    const showNotice = r?.phase==='night' && r.living && acknowledged!==nightKey;
    if (showNotice && (announce.hidden || !announce.firstChild)) {
      const panel = el('section','wolf-night-card');
      panel.append(el('h2','',wolfNight(r.night)+'が始まりました'),button('OK',()=>{
        acknowledged = nightKey;
        announce.hidden = true;
        layout.classList.remove('wolf-concealed');
        for (const node of [nav,body,timerRoot,footer]) node.inert = false;
        body.querySelector('button:not(:disabled)')?.focus();
      },'primary'));
      announce.replaceChildren(panel);
    }
    announce.hidden = !showNotice;
    layout.classList.toggle('wolf-concealed',Boolean(showNotice));
    for (const node of [nav,body,timerRoot,footer]) node.inert = Boolean(showNotice);
  }

  return {render,reset};
}

export const wolfHistoryHandler = {
  list:record=>({topic:WOLF_TEAMS[record.winner]+'の勝利',meta:`${historyCount(record)} ／ ${record.day}日間`}),
  detail(body,record,{me}) {
    historyParticipants(body,record.roster.map(player=>wolfPlayer(player,{...record,phase:'result'})),{me});
    wolfHistory(body,record);
  },
};
