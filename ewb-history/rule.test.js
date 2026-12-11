'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { decide, alreadyWithdrawn } = require('./rule.js');
const savedSnapshot = require('./2026-10-15T0845.json');

const snapshot = {
  stamp: '2026-10-13T07:08',
  testers: [{
    tester: 'DOT400003',
    status: 'Active',
    lots: [
      { lot: 'OLD-SRT', location: 'SRT', comments: '', actRem: 0, remUtil: 0 },
      { lot: 'RUNNING', location: 'SRT', comments: '', actRem: 4, remUtil: 4 },
      { lot: 'CURRENT-SORT', location: 'SORT', comments: '', actRem: 2, remUtil: 2 },
      { lot: 'ALREADY-WITHDRAWN', location: 'KANBAN', comments: 'NO COMMENTS', actRem: null, remUtil: 3 },
      { lot: 'NEXT', location: 'RACK', comments: '', actRem: null, remUtil: 5 },
      { lot: 'NEXT-2', location: 'RACK', comments: '', actRem: null, remUtil: 5 }
    ]
  }, {
    tester: 'KTS051',
    status: 'Active',
    lots: [
      { lot: 'OUT-OF-SCOPE-RUN', location: 'SRT', actRem: 1, remUtil: 1 },
      { lot: 'OUT-OF-SCOPE-NEXT', location: 'RACK', actRem: null, remUtil: 1 }
    ]
  }]
};

const result = decide(snapshot, { now: snapshot.stamp, graceHrs: 2, multiHrs: 0 });
assert.deepEqual(
  result.withdraw.map(row => row.lot.lot),
  ['NEXT'],
  'KANBAN location means already withdrawn: exclude that lot from the new list, but count its remaining time'
);
assert.equal(result.withdraw.some(row => row.tester === 'KTS051'), false, 'exclude tester families outside MH withdrawal scope');
assert.equal(result.withdraw[0].needInHrs, 5, 'use SORT as current lot and add KANBAN REM');
assert.deepEqual(
  result.withdraw[0].aheadLots,
  ['CURRENT-SORT', 'ALREADY-WITHDRAWN'],
  'the bottom-most SRT/SORT lot is running and KANBAN REM counts toward the next lot'
);
assert.equal(result.running.has(snapshot.testers[0].lots[2]), true, 'SORT row is marked as running');
assert.equal(
  alreadyWithdrawn({ location: 'KANBAN', comments: 'NO COMMENTS' }),
  true,
  'KANBAN location marks the lot as already withdrawn'
);
assert.equal(
  alreadyWithdrawn({ location: 'RACK', comments: 'Moved to KANBAN' }),
  false,
  'comment text alone does not mark a lot as withdrawn'
);

const eagle67 = savedSnapshot.testers.find(t => t.tester === 'EAGLE88067');
const queueFixture = {
  ...eagle67,
  lots: eagle67.lots.map(lot => ({ ...lot }))
};
queueFixture.lots.filter(lot => /^(SRT|SORT|STAGING)$/i.test(lot.location)).at(-1).remUtil = 5;
const queueResult = decide({
  stamp: savedSnapshot.stamp,
  testers: [queueFixture]
}, { now: savedSnapshot.stamp, graceHrs: 6, multiHrs: 0 });
assert.deepEqual(
  queueResult.withdraw.map(row => row.lot.lot),
  ['JCFA3A661G'],
  'when the bottom lot is running on EAGLE88067, choose the topmost waiting lot above it'
);
const dot3Result = decide({
  stamp: savedSnapshot.stamp,
  testers: [savedSnapshot.testers.find(t => t.tester === 'DOT400003')]
}, { now: savedSnapshot.stamp, graceHrs: 6, multiHrs: 0 });
assert.deepEqual(
  dot3Result.withdraw.map(row => row.lot.lot),
  ['VBRO3A968A'],
  'only storage-location rows above the running lot count as waiting; unrelated location text does not'
);

const eagle170 = savedSnapshot.testers.find(t => t.tester === 'EAGLE88170');
const delinquentResult = decide({
  stamp: savedSnapshot.stamp,
  testers: [eagle170]
}, { now: savedSnapshot.stamp, graceHrs: 6, multiHrs: 0 });
const vcrf = eagle170.lots.find(l => l.lot === 'VCRF6A109');
const running = eagle170.lots.filter(l => /^(SRT|SORT|STAGING)$/i.test(l.location)).at(-1);
assert.equal(vcrf.expedite, 'DELINQUENT-AUTO', 'the saved candidate is marked DELINQUENT-AUTO');
assert.equal(running.remUtil, 23.2, 'the current running lot has 23.2 h REM @UTIL');
assert.equal(delinquentResult.windowHrs, 16.25, 'the 08:45 snapshot has a 16.25 h +6 h window');
assert.ok(running.remUtil > delinquentResult.windowHrs, 'the running workload exceeds the withdrawal window');
assert.equal(
  delinquentResult.withdraw.some(row => row.lot.lot === 'VCRF6A109'),
  false,
  'the baseline excludes VCRF6A109 because running REM exceeds the window; expedite is not an override'
);
console.log('VCRF6A109: excluded because 23.2 h running REM > 16.25 h window; DELINQUENT-AUTO is not evaluated as an override.');

// Variant options (list.js --horizon 24). Defaults stay off so the +6 h blind baseline above is unchanged.
const one = name => ({ stamp: savedSnapshot.stamp, testers: [savedSnapshot.testers.find(t => t.tester === name)] });

test('horizonHrs counts the window from the snapshot: EAGLE88170 VCRF6A109 is withdrawn at 24 h', () => {
  const r = decide(one('EAGLE88170'), { horizonHrs: 24 });
  assert.equal(r.windowHrs, 24);
  assert.deepEqual(r.withdraw.map(row => row.lot.lot), ['VCRF6A109']);
});

test('skipDone ignores a finished storage lot above the running lot', () => {
  const r = decide({ stamp: savedSnapshot.stamp, testers: [{ tester: 'DOT400031', status: 'Active', lots: [
    { lot: 'FINISHED', location: 'C2-01-01', comments: 'NO COMMENTS', actRem: 0, total: 23, remUtil: 0 },
    { lot: 'WAITING', location: 'D1-01-01', comments: '', actRem: null, total: 5, remUtil: 10 },
    { lot: 'RUNNING', location: 'SRT', comments: '', actRem: 1, total: 24, remUtil: 2 }
  ] }] }, { graceHrs: 6, skipDone: true });
  assert.deepEqual(r.withdraw.map(row => row.lot.lot), ['WAITING']);
});

test('below first: DOT400044 20 Oct takes RF1A below running RF0A, not ADGT lot QH7A above (user 20 Oct)', () => {
  const s20 = require('./2026-10-20T0756.json');
  const r = decide({ stamp: s20.stamp, testers: [s20.testers.find(t => t.tester === 'DOT400044')] }, { graceHrs: 6 });
  assert.deepEqual(r.withdraw.map(row => row.lot.lot), ['QBUP9ARF1A']);
});

test('below first: go above only when every lot below is already withdrawn (KANBAN)', () => {
  const r = decide({ stamp: savedSnapshot.stamp, testers: [{ tester: 'DOT400031', status: 'Active', lots: [
    { lot: 'ABOVE', location: 'D1-01-01', comments: '', actRem: null, total: 5, remUtil: 10 },
    { lot: 'RUNNING', location: 'SRT', comments: '', actRem: 1, total: 24, remUtil: 2 },
    { lot: 'TAKEN', location: 'KANBAN', comments: '', actRem: null, total: 5, remUtil: 3 }
  ] }] }, { graceHrs: 6 });
  assert.deepEqual(r.withdraw.map(row => [row.lot.lot, row.needInHrs]), [['ABOVE', 5]]);
});

test('splitHeads queues EAGLE88067 head A (#67A) apart from head B (#67B)', () => {
  assert.deepEqual(decide(one('EAGLE88067'), { graceHrs: 6 }).withdraw, [], 'merged: bottom SRT is head B, 124.2 h REM');
  const rows = decide(one('EAGLE88067'), { graceHrs: 6, splitHeads: true }).withdraw;
  assert.deepEqual(rows.map(row => [row.head, row.lot.lot]), [['A', 'JCFA3A661G']]);
});

test('skipBlocked skips a storage lot waiting for a new probe card (LTXMX093)', () => {
  assert.deepEqual(decide(one('LTXMX093'), { graceHrs: 6 }).withdraw.map(row => row.lot.lot), ['DBNZ6BFA'], 'baseline lists it');
  assert.deepEqual(decide(one('LTXMX093'), { graceHrs: 6, skipBlocked: true }).withdraw, []);
});

test('skipBlocked skips a storage lot on HOLD', () => {
  const r = decide({ stamp: savedSnapshot.stamp, testers: [{ tester: 'DOT400121', status: 'Active', lots: [
    { lot: 'ON-HOLD', location: 'C2-05-06', comments: 'HOLD : SYL HOLD (JANDA_U)', actRem: null, total: 9, remUtil: 9 },
    { lot: 'WAITING', location: 'D1-01-01', comments: '', actRem: null, total: 5, remUtil: 10 },
    { lot: 'RUNNING', location: 'SRT', comments: '', actRem: 1, total: 24, remUtil: 2 }
  ] }] }, { graceHrs: 6, skipBlocked: true });
  assert.deepEqual(r.withdraw.map(row => row.lot.lot), ['WAITING']);
});

// v2 options (list.js --horizon 24 --v2), from the 13-16 Oct misses: a finished SRT row (0 wafers / 0 REM) was
// taken as the running lot (false 0 h), a second running SRT row was ignored, and probe-card lots were still withdrawn.
const lane = lots => ({ stamp: savedSnapshot.stamp, testers: [{ tester: 'TERUFLEX117', status: 'Active', lots }] });
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

const currentOptions = { horizonHrs: 24, skipDone: true, skipHold: true,
  splitHeads: true, allRunning: true, currentRunning: true };

test('currentRunning selects the bottom-most SRT/SORT with explicit positive remaining wafers', () => {
  const r = decide(lane([
    { lot: 'UPPER', location: 'SRT', actRem: 3, total: 25, remUtil: 90 },
    { lot: 'CURRENT', location: 'SORT', actRem: 8, total: 25, remUtil: 8 },
    { lot: 'PLANNED-SORT', location: 'SORT', actRem: null, total: 25, remUtil: 80 },
    { lot: 'TAKEN', location: 'KANBAN', actRem: null, total: 25, remUtil: 3 },
    { lot: 'NEXT', location: 'D1-01-01', actRem: null, total: 25, remUtil: 40 },
    { lot: 'DONE', location: 'SRT', actRem: 0, total: 25, remUtil: 0 }
  ]), currentOptions);
  assert.deepEqual(r.withdraw.map(row => [row.lot.lot, row.runLot.lot, row.needInHrs]),
    [['NEXT', 'CURRENT', 11]]);
  assert.deepEqual(r.withdraw[0].aheadLots, ['CURRENT', 'TAKEN']);
});

test('currentRunning does not infer a current lot from plain totals or STAGING', () => {
  const r = decide(lane([
    { lot: 'PLANNED', location: 'SORT', actRem: null, total: 25, remUtil: 8 },
    { lot: 'STAGED', location: 'STAGING', actRem: 5, total: 25, remUtil: 8 },
    { lot: 'NEXT', location: 'D1-01-01', actRem: null, total: 25, remUtil: 16 }
  ]), currentOptions);
  assert.deepEqual(r.withdraw, []);
  assert.deepEqual(r.emptyTesters, ['TERUFLEX117']);
});

test('currentRunning uses x/0 as a zero-hour anchor for the next lot below or above', () => {
  for (const above of [false, true]) {
    const done = { lot: 'DONE', location: 'SRT', actRem: 0, total: 25, remUtil: 9 };
    const next = { lot: 'NEXT', location: 'D1-01-01', actRem: null, total: 25, remUtil: 40 };
    const r = decide(lane(above ? [next, done] : [done, next]), currentOptions);
    assert.deepEqual(r.withdraw.map(row => [row.lot.lot, row.needInHrs]), [['NEXT', 0]]);
  }
});

test('currentRunning flags missing current REM, but ignores missing REM on other SRT rows', () => {
  const lots = [
    { lot: 'OLD', location: 'SRT', actRem: 2, total: 25, remUtil: null },
    { lot: 'CURRENT', location: 'SRT', actRem: 1, total: 25, remUtil: 2 },
    { lot: 'NEXT', location: 'D1-01-01', actRem: null, total: 25, remUtil: 16 }
  ];
  assert.equal(decide(lane(lots), currentOptions).withdraw[0].lot.lot, 'NEXT');
  lots[1].remUtil = null;
  assert.deepEqual(decide(lane(lots), currentOptions).unknown.map(r => r.lot.lot), ['CURRENT']);
});

test('currentRunning skips RETURN TO DB lots and recommends the next withdrawable storage lot', () => {
  const r = decide(lane([
    { lot: 'CURRENT', location: 'SRT', actRem: 2, total: 25, remUtil: 2 },
    { lot: 'RETURNING', location: 'RETURN TO DB', actRem: null, total: 25, remUtil: 10 },
    { lot: 'NEXT', location: 'D1-01-01', actRem: null, total: 25, remUtil: 20 }
  ]), currentOptions);
  assert.deepEqual(r.withdraw.map(row => [row.lot.lot, row.needInHrs]), [['NEXT', 2]]);
});

test('STAGING below the running lot is already withdrawn like KANBAN: add its REM, never list it (user 3 Nov)', () => {
  const r = decide(lane([
    { lot: 'CURRENT', location: 'SRT', actRem: 2, total: 25, remUtil: 3 },
    { lot: 'STAGED', location: 'STAGING', actRem: null, total: 25, remUtil: 10 },
    { lot: 'NEXT', location: 'D1-01-01', actRem: null, total: 25, remUtil: 20 }
  ]), currentOptions);
  assert.deepEqual(r.withdraw.map(row => [row.lot.lot, row.needInHrs, row.aheadLots]),
    [['NEXT', 13, ['CURRENT', 'STAGED']]]);
});

test('STAGING with blank REM ahead of the next lot means check by hand (DOT400334 3 Nov 07:34)', () => {
  const s = require('./2026-11-03T0734.json');
  const r = decide({ ...s, testers: s.testers.filter(t => t.tester === 'DOT400334') }, currentOptions);
  assert.deepEqual(r.withdraw, []);
  assert.deepEqual(r.unknown.map(row => row.lot.lot), ['7586020.1']);
});

test('currentRunning fixes 28 Oct DOT189 and DOT349 without changing their saved snapshots', () => {
  const s = require('./2026-10-28T0819.json');
  const snap = { ...s, testers: s.testers.filter(t => ['DOT400189', 'DOT400349'].includes(t.tester)) };
  assert.deepEqual(decide(snap, currentOptions).withdraw.map(r =>
    [r.tester, r.runLot.lot, r.lot.lot, r.needInHrs]), [
    ['DOT400189', 'JBVS2A849A', 'TAUM4A520B', 8.1],
    ['DOT400349', 'QBUP9ARA7A', 'QBUP9ARE7A', 8.3]
  ]);
});

test('allRunning skips a finished SRT row below the running lot (TERUFLEX117 16 Oct)', () => {
  const snap = lane([
    { lot: 'RUNNING', location: 'SRT', comments: '', actRem: 3, total: 7, remUtil: 35.4 },
    { lot: 'FINISHED', location: 'SRT', comments: '', actRem: 0, total: 8, remUtil: 0 },
    { lot: 'NEXT', location: 'D1-02-02_S10', comments: '', actRem: null, total: 5, remUtil: 48 }
  ]);
  assert.equal(decide(snap, { horizonHrs: 24 }).withdraw[0].needInHrs, 0, 'without allRunning the finished row reads as 0 h left');
  assert.deepEqual(decide(snap, { horizonHrs: 24, allRunning: true }).withdraw, []);
  const row = decide(snap, { horizonHrs: 48, allRunning: true }).withdraw[0];
  assert.deepEqual([row.lot.lot, row.runLot.lot], ['NEXT', 'RUNNING']);
  near(row.needInHrs, 35.4);
});

test('allRunning adds the REM of every running SRT row (TERUFLEX092 16 Oct)', () => {
  const row = decide(lane([
    { lot: 'RUN-A', location: 'SRT', comments: '', actRem: 12, total: 25, remUtil: 25.9 },
    { lot: 'RUN-B', location: 'SRT', comments: '', actRem: 1, total: 25, remUtil: 2.2 },
    { lot: 'WITHDRAWN', location: 'KANBAN', comments: '', actRem: null, total: 25, remUtil: 3 },
    { lot: 'NEXT', location: 'D1-07-08', comments: '', actRem: null, total: 25, remUtil: 53.9 }
  ]), { horizonHrs: 48, allRunning: true }).withdraw[0];
  assert.deepEqual([row.lot.lot, row.aheadLots], ['NEXT', ['RUN-A', 'RUN-B', 'WITHDRAWN']]);
  near(row.needInHrs, 31.1);
});

test('allRunning still counts KANBAN after the running lot when a finished SRT row follows it (DOT400055 13 Oct)', () => {
  const row = decide(lane([
    { lot: 'RUNNING', location: 'SRT', comments: '', actRem: 1, total: 25, remUtil: 2 },
    { lot: 'WITHDRAWN', location: 'KANBAN', comments: '', actRem: null, total: 25, remUtil: 54.4 },
    { lot: 'FINISHED', location: 'SRT', comments: '', actRem: 0, total: 6, remUtil: 0 },
    { lot: 'NEXT', location: 'D1-02-01_S10', comments: '', actRem: null, total: 6, remUtil: 109.7 }
  ]), { horizonHrs: 100, allRunning: true }).withdraw[0];
  assert.equal(row.lot.lot, 'NEXT');
  near(row.needInHrs, 56.4);
});

test('allRunning: nothing left running means 0 h, so the next lot is due now (EAGLE88046 13 Oct)', () => {
  const row = decide(lane([
    { lot: 'DONE-1', location: 'SRT', comments: '', actRem: 0, total: 24, remUtil: 0 },
    { lot: 'DONE-2', location: 'SRT', comments: '', actRem: 0, total: 25, remUtil: 0 },
    { lot: 'NEXT', location: '', comments: '', actRem: null, total: 25, remUtil: 51 }
  ]), { horizonHrs: 24, allRunning: true }).withdraw[0];
  assert.deepEqual([row.lot.lot, row.needInHrs], ['NEXT', 0]);
});

test('allRunning: REM blank on any running row means the tester cannot be timed', () => {
  const r = decide(lane([
    { lot: 'RUN-A', location: 'SRT', comments: '', actRem: 5, total: 25, remUtil: null },
    { lot: 'RUN-B', location: 'SRT', comments: '', actRem: 1, total: 25, remUtil: 2.2 },
    { lot: 'NEXT', location: 'D1-07-08', comments: '', actRem: null, total: 25, remUtil: 53.9 }
  ]), { horizonHrs: 24, allRunning: true });
  assert.deepEqual([r.withdraw.length, r.unknown.length], [0, 1]);
});

test('countQueued adds SRT/SORT rows waiting below the running lot (shadow test, DOT400349 9 Nov)', () => {
  const lots = [
    { lot: 'RUNNING', location: 'SRT', actRem: 1, total: 25, remUtil: 0.3 },
    { lot: 'TAKEN', location: 'KANBAN', actRem: null, total: 25, remUtil: 8.3 },
    { lot: 'WAIT-SRT', location: 'SRT', actRem: null, total: 25, remUtil: 7.9 },
    { lot: 'WAIT-SORT', location: 'SORT', actRem: null, total: 25, remUtil: 8.3 },
    { lot: 'NEXT', location: 'D1-01-01', actRem: null, total: 25, remUtil: 16 }
  ];
  assert.deepEqual(decide(lane(lots), currentOptions).withdraw.map(row => row.lot.lot), ['NEXT']);
  const queuedOptions = Object.assign({}, currentOptions, { countQueued: true });
  assert.deepEqual(decide(lane(lots), queuedOptions).withdraw, []);
  lots[3].remUtil = null;
  assert.deepEqual(decide(lane(lots), queuedOptions).unknown.map(row => row.lot.lot), ['WAIT-SORT']);
});

test('skipHold keeps a lot waiting for a probe card (LTXMX093: withdrawn on 16 Oct) but still skips HOLD', () => {
  assert.deepEqual(decide(one('LTXMX093'), { graceHrs: 6, skipHold: true }).withdraw.map(row => row.lot.lot), ['DBNZ6BFA']);
  const r = decide({ stamp: savedSnapshot.stamp, testers: [{ tester: 'DOT400121', status: 'Active', lots: [
    { lot: 'ON-HOLD', location: 'C2-05-06', comments: 'HOLD : SYL HOLD (JANDA_U)', actRem: null, total: 9, remUtil: 9 },
    { lot: 'WAITING', location: 'D1-01-01', comments: '', actRem: null, total: 5, remUtil: 10 },
    { lot: 'RUNNING', location: 'SRT', comments: '', actRem: 1, total: 24, remUtil: 2 }
  ] }] }, { graceHrs: 6, skipHold: true });
  assert.deepEqual(r.withdraw.map(row => row.lot.lot), ['WAITING']);
});

test('q24.5 counts KANBAN/STAGING above every running row and skips a no-location, no-REM lot (MF089, EAGLE88033 11 Nov)', () => {
  const opts = Object.assign({}, currentOptions, { horizonHrs: 24.5, countQueued: true, countAllWithdrawn: 'above', skipNoLoc: true });
  const above = [
    { lot: 'TAKEN-ABOVE', location: 'KANBAN', actRem: 25, total: 25, remUtil: 117 },
    { lot: 'RUNNING', location: 'SRT', actRem: 25, total: 25, remUtil: 23.5 },
    { lot: 'NEXT', location: 'N1-04-03', actRem: null, total: 25, remUtil: 23.5 }
  ];
  assert.deepEqual(decide(lane(above), currentOptions).withdraw.map(row => row.lot.lot), ['NEXT']);
  assert.deepEqual(decide(lane(above), opts).withdraw, []);
  const noLoc = [
    { lot: 'RUNNING', location: 'SRT', actRem: 8, total: 25, remUtil: 20.3 },
    { lot: 'NOT-ON-FLOOR', location: '', actRem: null, total: 25, remUtil: null },
    { lot: 'TAKEN', location: 'KANBAN', actRem: null, total: 25, remUtil: 38.7 },
    { lot: 'NEXT', location: 'O1-07-01', actRem: null, total: 25, remUtil: 38.7 }
  ];
  assert.deepEqual(decide(lane(noLoc), opts).withdraw, []);
  // a KANBAN lot far below, after shelf lots, is withdrawn for later: it does not hide the next lot
  const later = [
    { lot: 'RUNNING', location: 'SRT', actRem: 5, total: 25, remUtil: 17.4 },
    { lot: 'NEXT', location: 'O1-11-02', actRem: null, total: 25, remUtil: 87 },
    { lot: 'TAKEN-LATER', location: 'KANBAN', actRem: null, total: 25, remUtil: 53.9 }
  ];
  assert.deepEqual(decide(lane(later), opts).withdraw.map(row => row.lot.lot), ['NEXT']);
});
