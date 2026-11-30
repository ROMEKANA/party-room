import {GAMES,TIER} from './games.js';
import {button,el} from './board.js';
import {historyCount} from './history-display.js';
import {historyHandlers} from './history-handlers.js';

const time = new Intl.DateTimeFormat('ja-JP',{
  month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',
});

export function historyList(body,records,select,scrollTop) {
  const list = el('div','history-list');
  for (const record of records) {
    const row = button('',()=>select(record.id,list.scrollTop),'history-item control');
    const timestamp = el('time','history-time',time.format(record.endedAt));
    timestamp.dateTime = new Date(record.endedAt).toISOString();
    const id = record.gameId ?? TIER;
    const title = Object.hasOwn(GAMES,id) ? GAMES[id].title : '未対応のゲーム';
    const {icon = '',topic = title,meta = historyCount(record),showGame = true} =
      historyHandlers.get(id)?.list(record) ?? {showGame:false};
    row.append(timestamp);
    if (showGame) row.append(el('span','history-game',icon+title));
    row.append(el('strong','history-topic',topic),el('span','history-meta',meta));
    list.append(row);
  }
  body.append(list);
  list.scrollTop = scrollTop;
}

export function historyDetail(body,record,me,card,selectCard,selectedPlayer,selectPlayer) {
  const handler = historyHandlers.get(record.gameId ?? TIER);
  if (handler) handler.detail(body,record,{me,card,selectCard,selectedPlayer,selectPlayer});
  else body.append(el('p','dialog-copy','このゲームの対戦履歴の詳細には対応していません。'));
}
