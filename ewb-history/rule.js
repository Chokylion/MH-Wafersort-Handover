// Withdraw rule shared by next-lot-demo.html and Node checks.
// Walk each Active tester's lots in board order: next lot = first lot below the running row
// (above only when nothing below is left to withdraw). A lot is withdrawn when
// snapshot time + REM HRS@UTIL of the running and already-withdrawn lots (+ bias)
// <= shift end + grace (baseline), or <= snapshot time + horizonHrs (list.js --horizon variant).
(function (root) {
  'use strict';
  const AT_SORT = /^(SRT|SORT|STAGING)$/i;
  const STORAGE = /^([A-Z]\d-\d\d-\d\d.*|KANBAN|DB|RETURN TO DB|ADGT|ADBN|STATS SG|)$/;
  const RETURNING = /^RETURN TO DB$/i;
  const BLOCKED = /probe ?card|\bHOLD\s*:/i;
  const HOLD = /\bHOLD\s*:/i;

  function inScope(tester) {
    return /^(DOT|EAGLE|LTX|MICROFLEX|TERUFLEX|UFLEX)/i.test(tester || '');
  }
  function inStorage(lot) { return STORAGE.test(lot.location) && !AT_SORT.test(lot.location) && !RETURNING.test(lot.location || ''); }
  // KANBAN or STAGING = MH already withdrew the lot (STAGING: user 3 Nov): never list it, add its REM to the queue
  function alreadyWithdrawn(lot) {
    return /^(KANBAN|STAGING)$/i.test(lot.location || '');
  }
  // lot.edit = remaining wafers typed by the user; REM HRS then = wafers x HPW@UTIL
  function remWafers(lot) { return lot.edit != null ? lot.edit : lot.actRem != null ? lot.actRem : lot.total; }
  function done(lot) { return remWafers(lot) === 0; }
  function hours(lot) {
    if (lot.edit == null) return lot.remUtil;
    const hpw = parseFloat((lot.hpw || '').split(' / ')[1]);
    return Number.isFinite(hpw) ? lot.edit * hpw : lot.remUtil;
  }

  // shifts: 07:00-19:00 / 19:00-07:00. Hours are counted from the snapshot time (stamp).
  function deadline(stamp, nowValue, graceHrs) {
    const snapAt = new Date(stamp), now = new Date(nowValue || stamp), end = new Date(now);
    const h = now.getHours();
    if (h < 7) end.setHours(7, 0, 0, 0);
    else if (h < 19) end.setHours(19, 0, 0, 0);
    else { end.setDate(end.getDate() + 1); end.setHours(7, 0, 0, 0); }
    const start = new Date(end - 12 * 36e5);
    // lots due before this shift start + grace belonged to the previous shift
    const fromHrs = start > snapAt ? (start - snapAt) / 36e5 + graceHrs : -Infinity;
    return { now, shiftStart: start, shiftEnd: end, fromHrs, windowHrs: (end - snapAt) / 36e5 + graceHrs };
  }

  function headOf(lot) { const m = /#\s*\d+([AB])\b/i.exec(lot.comments || ''); return m ? m[1].toUpperCase() : ''; }
  // Variant options (all off = baseline): skipDone / skipBlocked drop finished or blocked (probe card wait, HOLD :)
  // storage lots; skipHold drops only HOLD : lots (probe-card lots stay);
  // splitHeads queues lots tagged #NNA / #NNB in comments as separate test heads.
  function lanes(t, o) {
    const lots = t.lots.filter(l => !(inStorage(l) && !alreadyWithdrawn(l) &&
      ((o.skipDone && done(l)) || (o.skipBlocked && BLOCKED.test(l.comments || '')) ||
        (o.skipHold && HOLD.test(l.comments || '')))));
    const tags = o.splitHeads ? [...new Set(lots.map(headOf).filter(Boolean))] : [];
    if (tags.length < 2) return [{ tester: t.tester, lots }];
    const byHead = new Map();
    let head = tags[0];
    lots.forEach(l => {
      head = headOf(l) || head;
      if (!byHead.has(head)) byHead.set(head, []);
      byHead.get(head).push(l);
    });
    return [...byHead].map(([h, ls]) => ({ tester: t.tester, head: h, lots: ls }));
  }

  function decide(snap, opts) {
    // multiHrs: also withdraw the lot after a withdrawn lot when that lot runs < multiHrs (0 = one lot only)
    // horizonHrs: window = this many hours from the snapshot, replacing shift end + grace
    const o = Object.assign({ graceHrs: 2, bias: 0, multiHrs: 0 }, opts);
    const d = deadline(snap.stamp, o.now, o.graceHrs);
    if (o.horizonHrs != null) d.windowHrs = o.horizonHrs;
    const rows = [], emptyTesters = [], running = new Map(), queues = [];
    snap.testers.forEach(t => {
      if (t.status === 'Active' && inScope(t.tester)) queues.push(...lanes(t, o));
    });
    // noRunWaiting (shadow test only, user 10 Nov): tester with no running lot but a lot waiting in storage
    // and nothing already withdrawn -> list the first waiting lot now.
    const empty = t => {
      emptyTesters.push(t.tester);
      if (!o.noRunWaiting || t.lots.some(alreadyWithdrawn)) return;
      const w = t.lots.find(l => l.location && inStorage(l) && !(o.skipHold && HOLD.test(l.comments || '')));
      if (w) rows.push({ tester: t.tester, head: t.head, lot: w, rank: 1, needInHrs: 0, runLot: null, aheadLots: [] });
    };
    queues.forEach(t => {
      // currentRunning: bottom-most SRT/SORT with an explicit positive remaining-wafer count.
      // Legacy variants retain the old location-only selection and allRunning sum.
      // allRunning: skip rows with 0 wafers or 0 h left, and count the REM of every such row still running.
      const live = l => AT_SORT.test(l.location || '') && (!o.allRunning || (remWafers(l) !== 0 && hours(l) !== 0));
      let idx = -1, last = -1;
      t.lots.forEach((l, i) => { if (AT_SORT.test(l.location || '')) { last = i; if (live(l)) idx = i; } });
      if (last < 0) { empty(t); return; }
      if (o.currentRunning) {
        idx = -1;
        let finished = -1;
        t.lots.forEach((l, i) => {
          if (/^(SRT|SORT)$/i.test(l.location || '') && Number.isFinite(l.actRem)) {
            if (l.actRem > 0) idx = i;
            else if (l.actRem === 0) finished = i;
          }
        });
        if (idx < 0) idx = finished;
        if (idx < 0) { empty(t); return; }
      } else if (idx < 0) idx = last;
      const run = t.lots[idx];
      running.set(run, t.tester);
      const runRows = o.currentRunning && run.actRem === 0 ? [] :
        o.allRunning && !o.currentRunning ? t.lots.filter(live) : [run];
      let ahead = 0;
      const blank = runRows.find(l => hours(l) === null);
      if (blank) { rows.push({ tester: t.tester, head: t.head, lot: blank, unknown: true }); return; }
      runRows.forEach(l => { ahead += hours(l); });
      const aheadLots = (runRows.length ? runRows : [run]).map(l => l.lot);
      let rank = 0;
      // countQueued (shadow test only, user 9 Nov): an SRT/SORT row below the running row with no
      // wafer count yet is a lot already waiting at the tester; add its REM like KANBAN/STAGING.
      const queued = new Set(o.countQueued ? t.lots.slice(idx + 1).filter(l =>
        /^(SRT|SORT)$/i.test(l.location || '') && l.actRem == null) : []);
      const covered = l => alreadyWithdrawn(l) || queued.has(l);
      const laterLots = t.lots.slice(idx + 1).filter(l =>
        (queued.has(l) || !/^(SRT|SORT)$/i.test(l.location || '')) && !RETURNING.test(l.location || '')
      );
      // Below first (user 20 Oct): take the next lot below the running row; go above only when
      // nothing is below or every lot below is already withdrawn (KANBAN/STAGING).
      const waitingBelow = laterLots.some(l => !covered(l));
      const waitingAbove = waitingBelow ? null : t.lots.slice(0, idx).find(l =>
        l.location && inStorage(l) && !alreadyWithdrawn(l)
      );
      const queue = waitingAbove ? [...laterLots, waitingAbove] : laterLots;
      // countAllWithdrawn (user 11 Nov): KANBAN/STAGING lots are already at the tester; true = all of them,
      // add their REM first, then skip them in the queue. skipNoLoc: lot with no location and no REM = not on floor, skip.
      // 'above' = only withdrawn lots above every running row (row order in EWB slipped)
      const firstLive = t.lots.findIndex(l => /^(SRT|SORT)$/i.test(l.location || '') && l.actRem > 0);
      const pre = o.countAllWithdrawn ? t.lots.filter((l, i) => l !== run && alreadyWithdrawn(l) && (o.countAllWithdrawn !== 'above' || i < firstLive)) : [];
      if (pre.some(l => hours(l) === null)) { rows.push({ tester: t.tester, head: t.head, lot: pre.find(l => hours(l) === null), unknown: true }); return; }
      pre.forEach(l => { ahead += hours(l); aheadLots.push(l.lot); });
      for (const lot of queue) {
        if (pre.includes(lot)) continue;
        if (o.skipNoLoc && !lot.location && hours(lot) === null) continue;
        if (covered(lot)) {
          const h = hours(lot);
          if (h === null) {
            rows.push({ tester: t.tester, head: t.head, lot, unknown: true });
            break;
          }
          ahead += h;
          aheadLots.push(lot.lot);
          continue;
        }
        const need = ahead + o.bias;
        if (need > d.windowHrs) break;
        rank++;
        rows.push({ tester: t.tester, head: t.head, lot, rank, needInHrs: need, runLot: run, aheadLots: aheadLots.slice() });
        const h = hours(lot);
        if (h === null) break;
        if (!(h < o.multiHrs)) break;
        ahead += h;
        aheadLots.push(lot.lot);
      }
    });
    return Object.assign(d, {
      withdraw: rows.filter(r => !r.unknown),
      unknown: rows.filter(r => r.unknown),
      emptyTesters, running
    });
  }

  const api = { decide, inScope, inStorage, done, deadline, hours, remWafers, alreadyWithdrawn };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.EWBRule = api;
})(this);
