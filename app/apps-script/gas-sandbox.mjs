// Apps Script(Code.gs)를 모의 시트 위에서 실행하는 샌드박스. 서버 검증과 앱 연동 검증에서 함께 쓴다.
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

function makeSheet(name) {
  const cells = [];
  const fmt = {};
  const sheet = {
    name, cells,
    getLastRow: () => { for (let r = cells.length; r > 0; r--) if ((cells[r - 1] || []).some(v => v !== '' && v !== undefined)) return r; return 0; },
    appendRow: vals => { cells[sheet.getLastRow()] = [...vals]; },
    deleteRow: r => { cells.splice(r - 1, 1); },
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (cells[r - 1 + i] || [])[c - 1 + j] ?? '')),
      getValue: () => (cells[r - 1] || [])[c - 1] ?? '',
      setValues: v => v.forEach((row, i) => row.forEach((x, j) => { cells[r - 1 + i] ||= []; cells[r - 1 + i][c - 1 + j] = x; })),
      setValue: x => { cells[r - 1] ||= []; cells[r - 1][c - 1] = x; },
      clearContent: () => { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (cells[r - 1 + i]) cells[r - 1 + i][c - 1 + j] = ''; },
      setNumberFormat: f => { fmt[`${r},${c}`] = f; },
    }),
  };
  return sheet;
}
export function createServer() {
const sheets = { '26.12': makeSheet('26.12'), '26.11': makeSheet('26.11') };
// 월별 탭에 기존 손입력 한 줄 (동욱 6행)
const props = {};
const clock = { now: new Date('2026-12-03T02:00:00Z') }; // KST 11:00
const RealDate = Date;
class FakeDate extends RealDate { constructor(...a) { if (a.length) super(...a); else super(clock.now.getTime()); } static now() { return clock.now.getTime(); } }
const ctx = {
  Date: FakeDate, JSON, Math, Number, String, Array, Object, RegExp, Error,
  SpreadsheetApp: { getActive: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => (sheets[n] = makeSheet(n)) }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
  LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
  Utilities: {
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, tz, f) => {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map(x => [x.type, x.value]));
      return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
    },
  },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType: () => ({ body: s }) }) },
  Logger: { log: () => {} },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(new URL('./Code.gs', import.meta.url), 'utf8'), ctx);

ctx.setup();
const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).body);
const postForm = params => JSON.parse(ctx.doPost({ parameter: params, postData: { contents: new URLSearchParams(params).toString() } }).body);
return { sheets, props, clock, post, postForm, APP: props.APP_TOKEN, HOOK: props.HOOK_TOKEN };
}
