import {button,el} from './board.js';
import {WAR_CARDS,WAR_CHOICES,warColor} from './black-white-war-rules.js';
import {historyParticipants} from './history-display.js';
import {setting} from './settings.js';
import {playSound} from './sound.js';
import {timedTurnUI} from './timed-turn.js';

export const WAR_RULES = [
  ['1対1・全8回','お互いに数字1〜8を1枚ずつ持ち、1回に1枚出します。1・3・5・7は黒、2・4・6・8は白です。大きい数字が勝ちますが、1は8に勝ちます。同じ数字は引き分けです。出した札は引き分けでも使い切りです。'],
  ['交互','最初の先攻は抽選で決まり、毎回交代します。先攻の札の色を見てから後攻が選びます。「後攻は反対色のみ」をONにすると、後攻は先攻と異なる色を出します。'],
  ['同時伏せ','双方が同時に選びます。2人とも確定してから、両方の色を一緒に公開します。'],
  ['選択と時間切れ','手札をタップし、「この札を出す」で確定します。確定後は変更できません。時間切れで未確定の場合は、出せる札からランダムに1枚が出ます。最後の1枚も同じ手順で確定します。'],
  ['数字の公開と決着','途中で公開するのは出した札の色と勝敗です。第8回の勝敗表示が終わると数字を一斉に公開します。勝ちが多い方が勝者です。同点の場合は、片方だけが1で8に勝っていればその人の勝利、それ以外は引き分けです。'],
];

const BASIC = {mode:'対戦モード',oppositeOnly:'後攻は反対色のみ',seconds:'選択制限時間'};
const DETAIL = {revealMs:'カード公開描画時間',judgmentMs:'勝敗結果表示時間'};
const colorLabel = {black:'黒',white:'白'};
const formatSetting = (key,value) => {
  if (key === 'mode') return value === 'alternate' ? '交互' : '同時伏せ';
  if (key === 'oppositeOnly') return value ? 'ON' : 'OFF';
  if (key === 'seconds') return value === null ? 'なし' : value+'秒';
  return value+'ms';
};

export function warSettings(root,s,send,tab = null) {
  const settings = s.playing ? s.round.settings : s.warSettings;
  const fields = tab === 1 ? DETAIL : BASIC;
  const container = tab === null ? el('section','setup-fields') : root;
  if (tab === null) container.append(el('h2','setup-heading','基本設定'));
  for (const [key,title] of Object.entries(fields)) {
    const inactive = key === 'oppositeOnly' && settings.mode === 'sealed';
    container.append(setting(title,key,WAR_CHOICES[key].map(value=>[value,formatSetting(key,value)]),
      inactive ? false : settings[key],s.host === s.me && !s.playing && !inactive,send));
  }
  if (tab === null) {
    root.append(container);
    if (s.startProblem) root.append(el('p','deck-message',s.startProblem));
  }
}

function paintCard(element,color,number,selected = false) {
  element.classList.toggle('war-black',color === 'black');
  element.classList.toggle('war-white',color === 'white');
  element.classList.toggle('war-selected',selected);
  const text = number == null ? '' : String(number);
  if (element.textContent !== text) element.textContent = text;
  element.setAttribute('aria-label',color ? colorLabel[color]+text : '未公開');
}

function remainingCards(root,label,counts) {
  const row = el('div','war-count');
  row.setAttribute('aria-label',label+' 黒'+counts.black+'枚 白'+counts.white+'枚');
  row.append(el('span','war-count-name',label));
  const chips = el('span','war-chips');
  chips.setAttribute('aria-hidden','true');
  for (const color of ['black','white']) {
    for (let i=0;i<counts[color];i++) chips.append(el('span','war-chip war-'+color));
  }
  if (!chips.childElementCount) chips.append(el('span','','0枚'));
  row.append(chips);
  root.append(row);
}

function warCardResult(winner,me) {
  if (winner === null) return '引き分け';
  if (me === null) return winner+'の勝ち';
  return winner === me ? '勝ち' : '負け';
}

function paintScore(root,scores) {
  root.replaceChildren(...scores.map(([label,count])=>{
    const row = el('div');
    row.append(el('dt','',label),el('dd','',count));
    return row;
  }));
}

export function warResult(root,result) {
  const {ids,wins,draws,rounds,outcome} = result;
  const section = el('section','game-fill war-result');
  const summary = el('div','war-result-summary');
  summary.append(el('strong','',warCardResult(outcome.winner,null)),
    el('span','',ids.map((id,index)=>id+' '+wins[index]+'勝').join(' ／ ')+' ／ 引き分け '+draws+'回'));
  if (outcome.reason === 'one-beats-eight') {
    summary.append(el('span','','同じ勝数のため、1で8に勝った'+outcome.winner+'の勝利'));
  }

  const table = el('table','war-result-table');
  table.setAttribute('aria-label','全8回の対戦結果');
  const headings = table.createTHead().insertRow();
  for (const text of ['回',...ids,'勝敗']) {
    const header = el('th','',text);
    header.scope = 'col';
    headings.append(header);
  }
  const body = table.createTBody();
  for (const [index,{cards,winner,special}] of rounds.entries()) {
    const row = body.insertRow();
    row.classList.toggle('war-special',special);
    row.insertCell().textContent = index+1;
    for (const number of cards) {
      const card = el('span','war-card');
      paintCard(card,warColor(number),number);
      row.insertCell().append(card);
    }
    const resultCell = row.insertCell();
    resultCell.textContent = warCardResult(winner,null);
    if (special) resultCell.append(el('span','war-special-label','（1が8に勝利）'));
  }
  section.append(summary,table);
  root.append(section);
}

export const warHistoryHandler = {
  list:record=>({topic:warCardResult(record.winner,null)}),
  detail(body,record,options) {
    historyParticipants(body,record.roster,options);
    warResult(body,record);
    const settings = el('dl','circle-settings');
    for (const [key,label] of Object.entries({...BASIC,...DETAIL})) {
      const value = key === 'oppositeOnly' && record.settings.mode === 'sealed' ? '対象外' : formatSetting(key,record.settings[key]);
      settings.append(el('dt','',label),el('dd','',value));
    }
    body.append(settings);
  },
};

export function blackWhiteWarUI() {
  let controller,board,update,match;
  function reset() {
    controller?.abort();
    controller = board = update = match = null;
  }

  function render(root,s,send,serverNow) {
    if (board?.parentElement !== root || match !== s.round.id) {
      reset();
      controller = new AbortController();
      match = s.round.id;
      board = el('section','game-layout game-fill war-board');
      root.append(board);
      update = mountWarBoard(board,controller.signal,send,serverNow);
    }
    update(s);
  }

  return {render,reset};
}

function mountWarBoard(root,signal,send,serverNow) {
  let round,me,index,spectating,selected = null,pending = null;
  const counts = el('div','war-counts');
  root.append(counts);
  const timer = timedTurnUI(root,{serverNow,onOpenChange:paintControls,reserveTrack:true,signal});
  const arena = el('div','game-stage war-arena');
  const faces = el('div','war-faces');
  const labels = [el('span','war-card-label'),el('span','war-card-label')];
  const facesCards = [el('div','war-card'),el('div','war-card')];
  const verdict = el('strong','war-verdict');
  verdict.setAttribute('aria-live','polite');
  faces.append(labels[0],facesCards[0],verdict,facesCards[1],labels[1]);
  const score = el('dl','war-score');
  arena.append(faces,score);
  root.append(arena);

  const footer = el('div','game-footer war-controls');
  const hand = el('div','war-hand');
  const handCards = WAR_CARDS.map(number=>{
    const card = button('',()=>{
      if (card.disabled || selected === number) return;
      selected = number;
      playSound('select');
      paintControls();
    },'war-card');
    paintCard(card,warColor(number),number);
    hand.append(card);
    return card;
  });
  const submit = button('この札を出す',confirm,'primary');
  footer.append(hand,submit);
  root.append(footer);

  function canChoose() {
    return !spectating && timer.isOpen() && round.choosing.includes(me) && !round.done.includes(me) && !pending;
  }

  function paintFaces() {
    const order = spectating ? [0,1] : [1-index,index];
    for (const [position,player] of order.entries()) {
      const card = facesCards[position];
      const own = player === index && !spectating;
      const preview = own && round.own === null ? selected : null;
      const number = own ? round.own ?? preview : null;
      const color = round.colors[player];
      const firstPaint = !Object.hasOwn(card.dataset,'publicColor');
      const publication = color ? round.number+':'+color : '';
      const wasPublic = card.dataset.publicColor === publication;
      paintCard(card,color ?? (number === null ? null : warColor(number)),number,preview !== null);
      card.dataset.publicColor = publication;
      if (color && !firstPaint && !wasPublic && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        card.animate([{opacity:.45,transform:'translateY(4px)'},{opacity:1,transform:'none'}],
          {duration:round.settings.revealMs,easing:'ease-out'});
      }
    }
  }

  function paintControls() {
    if (!round) return;
    const available = canChoose();
    if (!spectating) {
      for (const [i,number] of WAR_CARDS.entries()) {
        const card = handCards[i];
        const used = !round.unused.includes(number) || round.own === number;
        const blocked = !used && round.choosing.includes(me) && !round.done.includes(me) && !round.legal.includes(number);
        card.disabled = !available || used || blocked;
        card.classList.toggle('war-used',used);
        card.classList.toggle('war-blocked',blocked);
        card.classList.toggle('war-selected',number === selected);
        card.setAttribute('aria-pressed',String(number === selected));
        card.title = used ? '使用済み' : blocked ? '反対色の札を選んでください' : '';
      }
      submit.disabled = !available || selected === null;
      submit.textContent = pending ? '送信中…' : 'この札を出す';
    }
    paintFaces();
  }

  async function confirm() {
    if (!canChoose() || !round.legal.includes(selected)) return;
    const {turn,number,stage} = round;
    const card = selected;
    const operation = {};
    pending = operation;
    paintControls();
    await send('warCard',{turn,number,stage,card},round);
    if (pending === operation && !signal.aborted) {
      pending = null;
      paintControls();
    }
  }

  function message() {
    if (round.phase === 'judgment') return warCardResult(round.judgment,spectating ? null : me);
    if (round.phase === 'reveal') return '色を公開';
    if (round.phase === 'closing') return '確定中';
    if (spectating) return round.stage === 'both' ? '選択中' : round.choosing[0]+'の番';
    if (round.done.includes(me)) return '確定済み・相手待ち';
    if (!round.choosing.includes(me)) return '相手の番';
    return round.stage === 'both' ? '手札を選択' : 'あなたの番';
  }

  return s=>{
    const next = s.round;
    if (round?.turn !== next.turn) {
      pending = null;
      selected = null;
    }
    round = next;
    me = s.me;
    index = round.ids.indexOf(me);
    spectating = index < 0;
    if (selected !== null && (!round.legal?.includes(selected) || round.done.includes(me))) selected = null;
    footer.hidden = spectating;
    labels[0].textContent = spectating ? round.ids[0]+'の札' : '相手の札';
    labels[1].textContent = spectating ? round.ids[1]+'の札' : '自分の札';
    counts.replaceChildren();
    if (spectating) round.ids.forEach((id,i)=>remainingCards(counts,id+'の残り札',round.remaining[i]));
    else remainingCards(counts,'相手の残り札',round.remaining[1-index]);
    verdict.textContent = message();
    paintScore(score,spectating
      ? [[round.ids[0],round.wins[0]],[round.ids[1],round.wins[1]],['引き分け',round.draws]]
      : [['勝ち',round.wins[index]],['負け',round.wins[1-index]],['引き分け',round.draws]]);
    timer.update(round,{title:'第'+round.number+'回 / '+WAR_CARDS.length+(spectating ? ' ・ 観戦中' : ''),
      label:round.phase === 'reveal' ? 'カード公開' : round.phase === 'judgment' ? '勝敗表示' : null});
    paintControls();
  };
}
