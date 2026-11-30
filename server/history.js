import {TIER} from '../web/games.js';
import {roundRoster} from './room.js';
import {historyHandlers} from './history-handlers.js';

const scope = "COALESCE(json_extract(summary, '$.gameId'), 'tier')";
export const historyMs = minutes => minutes * 60 * 1000;

export function resetHistory(db,revision,game) {
  const guard = 'EXISTS (SELECT 1 FROM room WHERE id = 1 AND revision = ?)';
  return game ? db.prepare('DELETE FROM round_history WHERE '+guard+' AND '+scope+' = ?').bind(revision,game) :
    db.prepare('DELETE FROM round_history WHERE '+guard).bind(revision);
}

export function snapshot({round,game},now) {
  const handler = historyHandlers.get(game);
  if (!handler) throw new Error('Missing history handler for '+game);
  const {overview,details} = handler(round,roundRoster(round));
  const summary = {id:round.id,gameId:game,endedAt:now,count:round.ids.length,...overview};
  return {summary,detail:{...summary,...details}};
}

export function deleteExpired(db, now, minutes, revision = null) {
  const cutoff = now - historyMs(minutes);
  return revision === null
    ? db.prepare('DELETE FROM round_history WHERE ended_at <= ?').bind(cutoff)
    : db.prepare('DELETE FROM round_history WHERE ended_at <= ? AND EXISTS (SELECT 1 FROM room WHERE id = 1 AND revision = ?)').bind(cutoff,revision);
}

export async function readHistory(db, now, id, minutes, game) {
  const age = now - historyMs(minutes);
  const filter = game ? ' AND '+scope+' = ?' : '';
  const values = game ? [game] : [];
  const record = json => {
    const item = JSON.parse(json);
    return {...item,gameId:item.gameId ?? TIER,expiresAt:item.endedAt + historyMs(minutes)};
  };
  if (id !== null) {
    const row = await db.prepare('SELECT snapshot FROM round_history WHERE id = ? AND ended_at > ?'+filter)
      .bind(id,age,...values).first();
    return row ? record(row.snapshot) : null;
  }
  const {results} = await db.prepare('SELECT summary FROM round_history WHERE ended_at > ?'+filter+' ORDER BY ended_at DESC, id DESC')
    .bind(age,...values).all();
  return results.map(row => record(row.summary));
}
