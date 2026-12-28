import {GameError,initialRoom,playing,prepareRoom,promoteEntrants,reconcilePlayerSettings} from './room.js';
import {deleteExpired,snapshot,resetHistory} from './history.js';


export async function update(db, change, now,games) {
  const session = typeof db.withSession === 'function' ? db.withSession('first-primary') : db;
  for (let attempt = 0; attempt < 20; attempt++) {
    const row = await session.prepare('SELECT revision, state FROM room WHERE id = 1').first();
    const revision = row?.revision ?? 0;
    const state = row ? JSON.parse(row.state) : initialRoom(games);
    prepareRoom(state,games);
    const previousRound = state.round;
    const wasPlaying = playing(state,games);
    let pruneMinutes = null;
    function prune(finished = false) {
      for (const game of games?.values() ?? []) {
        const activeGame = state.game === game.id;
        const minutes = game.pruneHistory?.(state,now,{active:activeGame && playing(state,games),finished:activeGame && finished});
        if (minutes != null) pruneMinutes = Math.min(pruneMinutes ?? Infinity,minutes);
      }
    }
    prune();
    const result = change(state);
    if (wasPlaying && !playing(state,games)) {
      promoteEntrants(state,games);
      reconcilePlayerSettings(state,{},games);
    }
    const finished = state.round && state.round === previousRound &&
      wasPlaying && !playing(state,games);
    if (finished) {
      state.historyVersion = state.round.id;
      games?.get(state.game)?.onFinished?.(state,now);
    }
    prune(finished);
    const retention = Math.min(pruneMinutes ?? Infinity,state.common.historyMinutes);
    const serialized = JSON.stringify(state);
    if (row?.state === serialized || (!row && serialized === JSON.stringify(initialRoom(games)))) {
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
      const record = snapshot(state,now,games);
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
