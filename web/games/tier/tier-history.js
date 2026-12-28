import {MODES} from '../../../shared/games/tier/settings.js';
import {cardDescription,drawRows,fit,progress,resultSummary,showLife,showProgress} from './board.js';
import {el} from '../../core/dom.js';
import {consensusBoard,consensusCount,consensusOutcome} from './consensus.js';
import {historyParticipants} from '../../history-display.js';

const DIFFICULTIES = {easy:'簡単',normal:'普通',hard:'難しい'};
export const metadata = record => [
  MODES[record.mode], DIFFICULTIES[record.difficulty], record.count+'人',
  '1人'+record.cardsPerPlayer+'枚・全'+record.total+'枚',
  record.parent ? '親 '+record.parent : '',
].filter(Boolean).join(' ／ ');

export const tierHistoryHandler = {
  list:record=>({
    icon:'▤ ',topic:record.topic,
    meta:[metadata(record),record.win==null?'':record.win?'クリア':'失敗'].filter(Boolean).join(' ／ '),
  }),
  detail:tierHistoryDetail,
};

function tierHistoryDetail(body,record,{me,card,selectCard,selectedPlayer,selectPlayer}) {
  const {result,players,cards,tiers} = record;
  const r = {...record,...result,phase:'result',
    scores:Object.fromEntries(players.filter(p=>p.score != null).map(p=>[p.id,p.score]))};
  const consensus = r.mode===4;
  const player = selectedPlayer ?? players[0].id;
  historyParticipants(body,players.map(p=>({...p,roles:p.id === r.parent ? ['親'] : []})),{
    me,selected:player,select:consensus ? selectPlayer : null,selectionLabel:id=>id+'のTier表',
  });
  const intro = el('section','intro');
  const title = el('div','title-line');
  const life = el('span','pill');
  title.append(el('h1','history-topic',record.topic),life);
  showLife(r,life);
  const subline = el('div','subline');
  const count = el('span','history-progress');
  subline.append(el('span','',metadata(record)),count);
  const track = el('div','progress-track'), bar = el('div','history-bar');
  track.append(bar);
  intro.append(title,subline);
  if (consensus) count.textContent = consensusCount(r);
  else {
    showProgress(progress(r),r.total,count,bar);
    intro.append(track);
  }
  const board = el('section','board history-board');
  board.setAttribute('aria-label','ラウンドのTier表');
  drawRows(board,tiers,consensus?consensusBoard(r,player):cards,selectCard);
  const resultBox = el('div','deck');
  resultBox.append(el('strong','deck-top',consensus?consensusOutcome(result):r.win?'クリア！':'ラウンド終了 · 失敗'));
  if (!consensus) resultBox.append(el('p','deck-message',resultSummary(r)));
  body.append(intro,board,resultBox);
  if (card) {
    [...board.querySelectorAll('.tile')].find(tile=>tile.title===card.word)?.setAttribute('aria-pressed','true');
    const detail = el('section','history-card');
    detail.append(el('p','dialog-word',card.word),el('p','dialog-copy',cardDescription(card)));
    body.append(detail);
  }
  requestAnimationFrame(()=>{if (board.isConnected) fit(board);});
}
