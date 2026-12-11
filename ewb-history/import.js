// Usage: node import.js <pasted-ewb.txt> [--at 2026-10-12T08:15]
// Parses one EWhiteboard copy-paste into <date>T<time>.json, then rebuilds data.js for next-lot-demo.html.
'use strict';
const fs = require('fs'), path = require('path');
const COLS = ['lot','product','wafers','hpw','remHrs','start','finish','planStart','expedite','split','oper','srtPri','location','comments','category','slack'];

function splitRow(line) {
  // Fields are joined by 4 spaces; an empty field is 0-1 space, so a run of 4+4k..4+5k spaces holds k empty fields.
  const body = line.replace(/ +$/, '');
  const out = [];
  body.split(/( {4,})/).forEach((p, i) => {
    if (i % 2 === 0) out.push(p.trim());
    else for (let k = 0; k < Math.floor((p.length - 4) / 4); k++) out.push('');
  });
  while (out.length < COLS.length) out.push('');
  return out;
}

function parse(text) {
  const head = text.match(/EWHITEBOARD DATED \(LOCAL\): (\d{2})-(\w{3})-(\d{2}) (\d{2}):(\d{2})(?:, ([^\r\n]*))?/);
  if (!head) throw new Error('EWHITEBOARD DATED header not found');
  const mon = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].indexOf(head[2]) + 1;
  const stamp = `20${head[3]}-${String(mon).padStart(2,'0')}-${head[1]}T${head[4]}:${head[5]}`;
  const testers = [], bad = []; let t = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\u00a0/g, ' ');
    let m;
    if ((m = line.match(/^(\S+)(.*)\(aka ([^)]*)\), Expedite Cap :/))) {
      t = { tester: m[1], label: m[2].trim(), aka: m[3], statusLine: '', prober: '', line: '', status: '', lots: [] };
      testers.push(t);
    } else if (t && (m = line.match(/\(PROBER: (.*?) , PROD LINE: (.*?) , TESTER STATUS: (.*?) @ (\d+)%/))) {
      Object.assign(t, { statusLine: line.trim(), prober: m[1], line: m[2], status: m[3].trim(), util: +m[4] });
    } else if (t && /^\S+ {4}\S+ {4}[\d.]+/.test(line)) {
      const f = splitRow(line);
      const lot = {}; COLS.forEach((c, i) => lot[c] = f[i]);
      const [total, rem] = lot.wafers.split(' / ').map(Number);
      const [r100, rUtil] = lot.remHrs.split(' / ').map(Number);
      Object.assign(lot, { total, actRem: Number.isFinite(rem) ? rem : null, rem100: Number.isFinite(r100) ? r100 : null, remUtil: Number.isFinite(rUtil) ? rUtil : null });
      if (f.length !== COLS.length || !/^\d{4}$/.test(lot.oper)) bad.push(line);
      t.lots.push(lot);
    }
  }
  return { stamp, week: head[6] || '', testers, bad };
}

if (require.main === module) {
  const file = process.argv[2];
  if (!file) { console.error('Usage: node import.js <paste.txt>'); process.exit(1); }
  const snap = parse(fs.readFileSync(file, 'utf8'));
  if (snap.bad.length) { console.error('Unparsed rows:\n' + snap.bad.join('\n')); process.exit(1); }
  delete snap.bad;
  // "now" = PC clock when the paste was saved (= when MH checked), not the EWB header; --at YYYY-MM-DDTHH:MM overrides
  const i = process.argv.indexOf('--at');
  const at = i > 0 ? new Date(process.argv[i + 1]) : fs.statSync(file).mtime;
  const p = n => String(n).padStart(2, '0');
  snap.ewbStamp = snap.stamp;
  snap.stamp = `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}T${p(at.getHours())}:${p(at.getMinutes())}`;
  const dir = __dirname, name = snap.stamp.replace(':', '') + '.json';
  fs.writeFileSync(path.join(dir, name), JSON.stringify(snap));
  const all = fs.readdirSync(dir).filter(f => /^\d{4}-\d{2}-\d{2}T\d{4}\.json$/.test(f)).sort()
    .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  fs.writeFileSync(path.join(dir, 'data.js'), 'window.EWB_HISTORY=' + JSON.stringify(all) + ';\n');
  const lots = snap.testers.reduce((n, x) => n + x.lots.length, 0);
  console.log(`Check time (PC) ${snap.stamp} | EWB header ${snap.ewbStamp}`);
  console.log(`Saved ${name}: ${snap.testers.length} testers, ${lots} lots. History: ${all.length} snapshot(s).`);
}
module.exports = { parse, splitRow };


