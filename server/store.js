import {GameError,initialRoom,playing,prepareRoom,promoteEntrants,reconcilePlayerSettings} from './room.js';
import {deleteExpired,historyMs,snapshot,resetHistory} from './history.js';

import {HINT_GAME,WEREWOLF} from '../web/games.js';
import {applyWolfPoints} from './werewolf.js';

export async function update(db, change, now) {
  const session = typeof db.withSession === 'function' ? db.withSession('first-primary') : db;
  for (let attempt = 0; attempt < 20; attempt++) {
    const row = await session.prepare('SELECT revision, state FROM room WHERE id = 1').first();
    const revision = row?.revision ?? 0;
    const state = row ? JSON.parse(row.state) : initialRoom();
    prepareRoom(state);
    const previousRound = state.round;
    const wasPlaying = playing(state);
    const wolfInProgress = state.game===WEREWOLF && wasPlaying;
    // The index timestamp and totals use the same guarded write as the history.
    // Dropping the timestamp during a match must preserve that match's totals.
    let pruneMinutes = null;
    function expireWolfHistory(preserveTotals) {
      if (state.wolfLatestEndedAt!==undefined &&
          state.wolfLatestEndedAt<=now-historyMs(state.common.historyMinutes)) {
        delete state.wolfLatestEndedAt;
        pruneMinutes = Math.min(pruneMinutes ?? Infinity,state.common.historyMinutes);
      }
      if (!preserveTotals && state.wolfLatestEndedAt===undefined) delete state.wolfTotals;
    }
    expireWolfHistory(wolfInProgress);
    const result = change(state);
    if (wasPlaying && !playing(state)) {
      promoteEntrants(state);
      reconcilePlayerSettings(state);
    }
    const finished = state.round && state.round === previousRound &&
      wasPlaying && !playing(state);
    if (finished) {
      state.historyVersion = state.round.id;
      if (state.game === HINT_GAME) {
        state.hintSession.total++;
        if (state.round.outcome.correct) state.hintSession.correct++;
      }
      if (state.game===WEREWOLF) {
        state.wolfTotals ??= {};
        applyWolfPoints(state.round,state.wolfTotals);
        state.wolfLatestEndedAt = Math.max(state.wolfLatestEndedAt ?? now,now);
      }
    }
    if (!finished || state.game!==WEREWOLF) expireWolfHistory(state.game===WEREWOLF && playing(state));
    const retention = Math.min(pruneMinutes ?? Infinity,state.common.historyMinutes);
    const serialized = JSON.stringify(state);
    if (row?.state === serialized || (!row && serialized === JSON.stringify(initialRoom()))) {
      if (result?.pruneHistory || pruneMinutes!==null) await deleteExpired(session,now,retention,revision).run();
      return {state,result,revision};
    }
    const statement = row
      ? session.prepare('UPDATE room SET state = ?, revision = ? WHERE id = 1 AND revision = ?')
          .bind(serialized,revision+1,revision)
      : session.prepare('INSERT OR IGNORE INTO room (id, revision, state) VALUES (1, 1, ?)').bind(serialized);
    let written;
    const historyWrites = [];
    if (finished) {
      const record = snapshot(state,now);
      historyWrites.push(session.prepare(
        'INSERT INTO round_history (id, ended_at, summary, snapshot) SELECT ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM room WHERE id = 1 AND revision = ?)')
        .bind(record.summary.id,now,JSON.stringify(record.summary),JSON.stringify(record.detail),revision));
    }
    if (result?.resetHistory) historyWrites.push(resetHistory(session,revision,state.game));
    if (finished || pruneMinutes!==null || result?.retentionChanged || result?.pruneHistory) {
      historyWrites.push(deleteExpired(session,now,retention,revision));
    }
    if (historyWrites.length) {
      const results = await session.batch([...historyWrites,statement]);
      written = results.at(-1);
    } else {
      written = await statement.run();
    }
    if (written.meta.changes === 1) return {state,result,revision:revision+1};
  }
  throw new GameError('操作が集中しています。もう一度お試しください。',503,'busy');
}
