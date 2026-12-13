import {historyParticipants} from './history-display.js';
import {button,el} from './board.js';
import {ADVANCED_MEMORY_BATTLE,GAMES} from './games.js';
import {MEMORY_BONUSES,MEMORY_CARDS,MEMORY_CHOICES,MEMORY_TRAP} from './memory-battle-rules.js';
import {setting} from './settings.js';
import {timedTurnUI} from './timed-turn.js';
import {playSound,prepareSound} from './sound.js';

export const MEMORY_RULES = [
  ['勝利条件','2〜10人で遊びます。全員が同じHPから始まり、最後まで生き残った1人が勝ちです。'],
  ['カードをめくる','手番では裏向きのカードを1枚ずつ、最大2枚めくれます。1回のタップで枠が光り、同じカードをもう一度タップすると確定します。別のカードをタップすると選び直せます。めくった内容は全員に公開されます。'],
  ['ペアと補充','同じ数字2枚でペアが成立し、自分以外の生存者全員が数字と同じダメージを受けます。ペアや発動したトラップの跡には、同じ位置に新しい裏向きカードを補充します。不一致なら2枚を裏に戻して交代します。'],
  ['連続めくり','ONではペア成立のたびに制限時間がリセットされ、同じ人が続けます。不一致、トラップ、時間切れで交代します。OFFではペア成立後も交代します。'],
  ['脱落とトラップ','HPが0で脱落します。トラップがONなら、脱落後の手番に任意のカード1枚をトラップに上書きできます。以前めくった位置やトラップの位置も選べます。選択・確定の方法はめくるときと同じで、設置位置は非公開です。'],
  ['トラップをめくったら','めくった本人がトラップダメージを受け、0ダメージでも交代します。2枚目で引いた場合、1枚目は同じ内容のまま裏に戻ります。'],
  ['制限時間','1枚目と2枚目は同じ制限時間を使います。トラップの設置にも同じ時間が適用されます。時間切れでは自動選択せず、公開中の1枚があれば裏に戻します。'],
  ['設定','盤面は小（4×4）・中（5×5）・大（6×6）。初期HPは50〜500、トラップダメージは0〜100。基本設定で制限時間・連続めくり・トラップ、詳細設定で出現率と演出時間を変更できます。'],
];

const BASIC = {size:'盤面サイズ',hp:'初期HP',seconds:'制限時間',chain:'連続めくり',traps:'トラップ',trapDamage:'トラップダメージ'};
const DETAIL = {distribution:'カードの出現率',dealMs:'最初の配布',flipMs:'めくる・裏に戻す',revealMs:'2枚目・トラップの結果表示'};
const SIZE_LABELS = {4:'小',5:'中',6:'大'};
const FRESH_DEADLINE_MS = 200;
const CARD_COLORS = Object.fromEntries(MEMORY_CARDS.map(({value,color})=>[value,color]));

function format(key,value) {
  if (key === 'size') return SIZE_LABELS[value]+'（'+value+'×'+value+'）';
  if (key === 'seconds') return value === null ? '制限なし' : value+'秒';
  if (key === 'chain' || key === 'traps') return value ? 'ON' : 'OFF';
  if (key === 'distribution') return value === 'weighted' ? '低ダメージ多め' : '均等';
  if (key === 'hp' || key === 'trapDamage') return String(value);
  return value+'ms';
}

export function memorySettings(root,s,send,tab = null) {
  const settings = s.playing ? s.round.settings : s.memorySettings;
  const form = tab === null ? el('section','setup-fields memory-settings') : root;
  if (tab === null) form.append(el('h2','setup-heading','基本設定'));
  for (const [key,title] of Object.entries(tab === 1 ? DETAIL : BASIC)) {
    if (key === 'trapDamage' && !settings.traps && s.game !== ADVANCED_MEMORY_BATTLE) continue;
    form.append(setting(title,key,MEMORY_CHOICES[key].map(value=>[value,format(key,value)]),settings[key],
      s.host === s.me && !s.playing,send));
  }
  if (tab === null) {
    root.append(form);
    }
}

const ADVANCED_RULE_TEXT = {
  '勝利条件':'2〜10人で遊びます。最後まで生き残るか、100の特殊勝利を決めた人が勝ちです。',
  'カードをめくる':'裏向きのカードを1枚ずつ選びます。1回のタップで枠が光り、同じカードを再度タップすると確定します。別のカードをタップすると選び直せます。',
  'ペアと補充':'同じ数字2枚がそろうと、他の生存者全員がその数字分のダメージを受けます。対戦が続く場合は特殊効果が発動し、その後でペアを補充します。',
  '連続めくり':'ONではペア成立後、特殊効果が終わると同じ人が続けます。OFFではペア成立後も交代します。不一致、トラップ、通常のめくりの時間切れでも交代します。',
  '制限時間':'通常のめくりは3枚目まで同じ制限時間です。追加の選択が必要な特殊効果には別のタイマーが始まります。時間切れではカードを自動で選びません。',
  '設定':'盤面は4×4・5×5・6×6。初期HPは150（50〜500に変更可）。トラップダメージは0〜100です。',
};

export function memoryRules(root,advanced = false) {
  const rules = el('dl','circle-settings');
  for (const [title,description] of MEMORY_RULES) {
    rules.append(el('dt','',title),el('dd','',advanced ? ADVANCED_RULE_TEXT[title] ?? description : description));
  }
  const table = el('table','memory-odds');
  const header = table.createTHead().insertRow();
  for (const label of ['数字','低ダメージ多め','均等']) {
    const th = el('th','',label);
    th.scope = 'col';
    header.append(th);
  }
  const body = table.createTBody();
  for (const {value,weight} of MEMORY_CARDS) {
    const row = body.insertRow();
    for (const cell of [value,weight+'%','10%']) row.append(el('td','',cell));
  }
  root.append(rules,el('h3','memory-odds-heading','カードの出現確率'),
    el('p','memory-odds-note','初期配置も補充も1枚ごとに抽選します。ペアがない盤面もそのまま続けます。'),table);
}

export function memoryBonusRules(root) {
  root.append(el('p','memory-odds-note','ペアがそろうと、数字分の全体攻撃に加えて特殊効果が発動します。'));
  const rules = el('dl','memory-bonus-rules');
  for (const {value,color} of MEMORY_CARDS) {
    const {name,description} = MEMORY_BONUSES[value];
    const number = el('span','memory-bonus-number',String(value));
    number.style.setProperty('--memory-color',color);
    if (value === 100) number.dataset.gold = 'true';
    const term = el('dt');
    term.append(number,el('strong','',name));
    rules.append(term,el('dd','',description));
  }
  root.append(rules);
}

export function memoryPlayer(player,round) {
  const hp = Object.hasOwn(round.hp,player.id) ? round.hp[player.id] : null;
  const dead = hp === 0;
  const barrier = round.barriers?.includes(player.id);
  const extra = round.extra?.includes(player.id);
  const score = hp === null ? null : 'HP '+hp;
  const scoreLabel = score === null ? undefined : [score,barrier && 'バリア',extra && '追加めくり'].filter(Boolean).join('・');
  return {...player,dead,score,scoreLabel,mark:!round.finalBoard && round.actor === player.id ? 'turn' : null,
    roles:[...(player.roles ?? []),...(dead ? ['脱落'] : []),...(barrier ? ['🛡'] : []),...(extra ? ['＋1枚'] : [])],
  };
}

export function memoryResult(root,{winner,ranking,specialWin}) {
  const list = el('ol','memory-ranks');
  for (const {id,hp,rank} of ranking) {
    const row = el('li','memory-rank');
    row.append(el('strong','',rank+'位'),el('span','',id),el('span','','HP '+hp));
    list.append(row);
  }
  const title = el('h2','memory-winner',winnerText({winner,specialWin}));
  if (specialWin) title.classList.add('memory-special-victory');
  root.append(title,list);
}

const winnerText = ({winner,specialWin}) => winner+(specialWin ? 'の特殊勝利！' : 'の勝ち！');

function createBoard(size,makeCard) {
  const stage = el('div','game-stage memory-stage');
  const board = el('div','memory-board');
  board.setAttribute('role','group');
  board.setAttribute('aria-label',size+'×'+size+'の盤面');
  board.style.setProperty('--memory-size',size);
  const cards = Array.from({length:size**2},(_,index)=>makeCard(index));
  board.append(...cards);
  stage.append(board);
  return {stage,board,cards};
}

function paintCard(card,value,index,size,privatePeek = false) {
  const face = value === null ? 'back' : value === MEMORY_TRAP ? 'trap' : value === 100 ? 'gold' : 'number';
  card.dataset.face = face;
  if (face === 'number') card.style.setProperty('--memory-color',CARD_COLORS[value]);
  else card.style.removeProperty('--memory-color');
  const name = value === null ? '裏向き' : value === MEMORY_TRAP ? 'トラップ' : String(value);
  card.textContent = value === null ? '' : value === MEMORY_TRAP ? '罠' : String(value);
  card.setAttribute('aria-label',(Math.floor(index/size)+1)+'行'+(index%size+1)+'列・'+name+
    (privatePeek ? '・自分だけに公開' : ''));
}

function paintFinalBoard(cards,{size,board,highlight}) {
  for (const [index,card] of cards.entries()) {
    card.classList.remove('memory-private','memory-matched','memory-refill','memory-return','memory-swap-first');
    card.classList.toggle('memory-decisive',highlight.includes(index));
    paintCard(card,board[index],index,size);
    if (highlight.includes(index)) card.setAttribute('aria-label',card.getAttribute('aria-label')+'・決着カード');
  }
}

export function memoryHistory(root,record) {
  const settings = el('dl','circle-settings');
  for (const [key,title] of Object.entries({...BASIC,...DETAIL})) {
    if (key === 'trapDamage' && !record.settings.traps && record.gameId !== ADVANCED_MEMORY_BATTLE) continue;
    settings.append(el('dt','',title),el('dd','',format(key,record.settings[key])));
  }
  if (record.finalBoard) {
    const {finalBoard} = record;
    const {stage,cards} = createBoard(finalBoard.size,()=>{
      const card = el('div','memory-card');
      card.setAttribute('role','img');
      return card;
    });
    stage.classList.add('memory-history-stage');
    paintFinalBoard(cards,finalBoard);
    const title = el('h2','memory-winner',winnerText(finalBoard));
    if (finalBoard.specialWin) title.classList.add('memory-special-winner');
    root.append(title,stage);
  } else memoryResult(root,record);
  root.append(settings);
}

export function memoryBattleUI() {
  let area,match,controller,update;
  function reset() {
    controller?.abort();
    area?.remove();
    area = match = controller = update = null;
  }
  function render(root,s,send,serverNow,partyActions) {
    if (match !== s.round.id || area?.parentElement !== root) {
      reset();
      match = s.round.id;
      controller = new AbortController();
      area = el('section','game-layout memory-play');
      root.append(area);
      const game = s.game;
      update = mount(area,s.round.settings,GAMES[game].title,send,serverNow,controller.signal);
    }
    update(s,partyActions);
  }
  return {render,reset};
}

function mount(root,settings,title,send,serverNow,signal) {
  const timer = timedTurnUI(root,{serverNow,signal,reserveTrack:true,onOpenChange:onTimerOpenChange});
  const {stage,board,cards} = createBoard(settings.size,index=>{
    const card = button('',()=>choose(index),'memory-card');
    card.style.setProperty('--memory-deal-delay',Math.round(index/(settings.size**2)*settings.dealMs*.5)+'ms');
    return card;
  });
  board.style.setProperty('--memory-flip',settings.flipMs+'ms');
  board.style.setProperty('--memory-deal',settings.dealMs+'ms');
  const footer = el('div','game-footer memory-footer');
  const feedback = el('div','memory-feedback');
  const guide = el('p','memory-guide');
  guide.setAttribute('role','status');
  const damage = el('p','memory-damage');
  feedback.append(guide,damage);
  const finalScores = el('ul','memory-final-scores');
  finalScores.hidden = true;
  footer.append(feedback,finalScores);
  root.append(stage,footer);

  let round,me,selected = null,pending = null,soundOnDeadline = false,actionKey,actions;
  const canChoose = open=>open && !round?.finalBoard && round?.actor === me && pending === null;
  const available = index=>round?.board[index] === null && round.bonus?.first !== index;
  const cardFace = (state,index)=>state.peek?.index === index ? state.peek.card : state.board[index];

  const audibleChoice = () => !round.bonus && round.hp[me] > 0;
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) soundOnDeadline = false;
  },{signal});

  function onTimerOpenChange(open) {
    if (soundOnDeadline && audibleChoice() && !open && selected !== null && round.endsAt !== null) {
      const elapsed = serverNow() - round.endsAt;
      if (elapsed >= 0 && elapsed <= FRESH_DEADLINE_MS) playSound('deselect',false);
    }
    paintSelection(open);
  }

  function paintSelection(open) {
    const enabled = canChoose(open);
    if (!enabled) selected = null;
    for (const [i,card] of cards.entries()) {
      const fixed = round?.bonus?.first === i;
      card.disabled = !enabled || !available(i);
      card.classList.toggle('memory-swap-first',fixed);
      card.setAttribute('aria-pressed',String(i === selected || fixed));
    }
  }

  async function choose(index) {
    if (!canChoose(timer.isOpen()) || !available(index)) return;
    if (selected !== index) {
      selected = index;
      paintSelection(true);
      if (audibleChoice()) {
        soundOnDeadline = true;
        playSound('select');
      }
      return;
    }
    const base = round;
    const confirm = audibleChoice() ? prepareSound('confirm') : null;
    pending = base;
    paintSelection(false);
    try {
      if (await send('memoryCard',{index,turn:base.turn,step:base.step},base)) confirm?.();
    } finally {
      if (pending === base) {
        pending = null;
        paintSelection(timer.isOpen());
      }
    }
  }

  function paintBoard(next) {
    board.classList.toggle('memory-deal',next.phase === 'deal');
    if (next.finalBoard) {
      if (!round?.finalBoard) {
        if (!round) board.classList.add('memory-static');
        paintFinalBoard(cards,next.finalBoard);
      }
      return;
    }
    for (const [index,card] of cards.entries()) {
      const value = cardFace(next,index);
      const privatePeek = next.peek?.index === index;
      card.classList.toggle('memory-private',privatePeek);
      const matched = next.pair ? next.pair.includes(index) :
        next.phase === 'reveal' && next.effect.kind === 'pair' && value !== null;
      card.classList.toggle('memory-matched',matched);
      if (round && value === cardFace(round,index)) continue;
      const returning = round && value === null;
      const refilled = returning && (round.pair ? round.pair.includes(index) ||
        round.effect?.replaced?.includes(index) || (round.effect?.kind === 'trap' && round.board[index] === MEMORY_TRAP) :
        round.effect?.kind === 'pair' || round.board[index] === MEMORY_TRAP);
      card.classList.toggle('memory-refill',Boolean(refilled));
      card.classList.toggle('memory-return',Boolean(returning && !refilled));
      paintCard(card,value,index,settings.size,privatePeek);
    }
  }

  return (state,partyActions)=>{
    const {round:next,me:viewer,playing,host,startProblem} = state;
    const watching = !state.roundPlayers.some(player=>player.id === viewer);
    if (round?.turn !== next.turn || round?.step !== next.step || me !== viewer) selected = null;
    if (round?.turn !== next.turn || round?.step !== next.step) pending = null;
    paintBoard(next);
    round = next;
    me = viewer;
    const {effect,phase,actor,hp,bonus,finalBoard} = round;
    const finished = Boolean(finalBoard && !playing);
    root.classList.toggle('memory-has-winner',Boolean(finalBoard));
    root.classList.toggle('memory-special-winner',Boolean(finalBoard?.specialWin));
    feedback.hidden = finished;
    if (finished && finalScores.hidden) {
      for (const {id,hp} of finalBoard.players) finalScores.append(el('li','',id+' · HP '+hp));
    }
    finalScores.hidden = !finished;
    const nextActionKey = JSON.stringify([finished,host,viewer,startProblem]);
    if (actionKey !== nextActionKey) {
      actionKey = nextActionKey;
      actions?.remove();
      actions = finished ? partyActions(state,send) : null;
      if (actions) footer.append(actions);
    }
    const own = actor === me;
    const showing = phase === 'reveal';
    const bonusName = bonus && MEMORY_BONUSES[bonus.value].name;
    const ownGuide = hp[me] === 0 ? 'トラップを設置するカードを選んでください' :
      (next.step+1)+'枚目のカードを選んでください';
    const caption = phase === 'deal' ? 'カードを配っています' :
      phase === 'return' ? (['pair','trap'].includes(effect.kind) ? 'カードを補充しました' : 'カードを裏に戻します') :
      showing ? memoryEffectCaption(round,own) :
      bonus ? (own ? bonusName+' ／ '+(bonus.first !== undefined ? '交換先のカードを選んでください' : MEMORY_BONUSES[bonus.value].prompt) :
        actor+'が'+bonusName+'を使っています') :
      own ? ownGuide : actor+'のターン';
    guide.dataset.effect = showing && (effect.damage === 100 && effect.kind === 'pair' || effect.specialWin) ?
      'gold' : showing ? effect.kind : '';
    guide.classList.toggle('memory-special-victory',Boolean(showing && effect.specialWin));
    if (guide.textContent !== caption) guide.textContent = caption;
    const hit = showing && effect.targets;
    const hitText = hit ? [
      effect.kind === 'trap' ? (effect.blocked ? 'トラップで手番終了' : effect.targets[0]+'に '+effect.damage+' ダメージ') :
        '全体に '+effect.damage+' ダメージ',
      ...(effect.blocked ? [effect.blocked.join('・')+'のバリアが防いだ'] : []),
      ...(effect.eliminated.length ? [effect.eliminated.join('・')+'が脱落'] : []),
    ].join(' ／ ') : '';
    if (damage.textContent !== hitText) damage.textContent = hitText;
    const phaseLabel = ({deal:'配布中',reveal:'結果表示',return:'カードを戻しています'})[phase];
    timer.update(round,{
      title:finalBoard ? winnerText(finalBoard) : phase === 'deal' ? (watching ? '観戦中' : title) :
        ('手番 '+(next.hand ?? next.turn)+' · '+(own ? 'あなた' : actor)+(watching ? ' · 観戦中' : '')),
      label:finalBoard ? '' : phaseLabel,
    });
  };
}

function memoryEffectCaption({actor,effect,peek,finalBoard},own) {
  if (effect.kind !== 'bonus') {
    return ({pair:'ペア成立！',miss:'ペア不成立',trap:'トラップ発動！'})[effect.kind];
  }
  if (effect.specialWin) return (finalBoard?.winner ?? actor)+'の特殊勝利！';
  if (effect.value === 100) return '特殊勝利ならず';
  if (effect.value === 10 && own && peek) return '透視 ／ 自分だけに表示中';
  return MEMORY_BONUSES[effect.value].name;
}

export const memoryHistoryHandler = {
  list:record=>({topic:record.winner+(record.specialWin?'の特殊勝利':'の勝利')}),
  detail(body,record,{me}) {
    const roster = record.finalBoard?.players ?? record.roster;
    const hp = Object.fromEntries((record.finalBoard?.players ?? record.ranking).map(({id,hp})=>[id,hp]));
    historyParticipants(body,roster.map(player=>memoryPlayer(player,{hp})),{me});
    memoryHistory(body,record);
  },
};
