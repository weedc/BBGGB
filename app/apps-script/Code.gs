/**
 * 우리집 가계부 공유 서버 v3 (Google Apps Script, 가계부 구글 시트에 바인딩)
 *
 *  - 휴대폰 자동화(동욱 MacroDroid·윤정 단축어)가 보낸 카드 알림을 받아 '확인할 거래'로 저장
 *  - React 앱(동욱·윤정 휴대폰)이 같은 기록을 읽고 쓰는 API
 *  - 확정된 '우리돈' 거래를 기존 월별 탭(26.12 등)의 동욱 J~O열 / 윤정 R~W열에 자동 기록
 *
 * 탭: '앱원장'(앱 기록 원본, 자동 생성), '수신실패'(읽지 못한 알림, 자동 생성)
 * 비밀키: setup() 실행 시 APP_TOKEN(앱용), HOOK_TOKEN(휴대폰 자동화용) 발급 → 실행 로그 확인
 */

// ▼▼▼ 여기만 고치세요: 가계부 구글 시트 주소의 /d/ 와 /edit 사이 글자를 작은따옴표 안에 붙여넣기 ▼▼▼
const SHEET_ID = '여기에_시트ID';
// ▲▲▲ (시트에서 '확장 프로그램 → Apps Script'로 만든 경우엔 그대로 둬도 됩니다) ▲▲▲

/** 시트 연결: SHEET_ID가 있으면 그 시트, 없으면 이 스크립트가 붙은 시트 */
function book_() {
  if (SHEET_ID && SHEET_ID !== '여기에_시트ID') return SpreadsheetApp.openById(SHEET_ID.trim());
  const ss = SpreadsheetApp.getActive();
  if (!ss) throw new Error('맨 위 SHEET_ID에 가계부 시트 ID를 넣어주세요.');
  return ss;
}

const CFG = {
  TZ: 'Asia/Seoul',
  LEDGER: '앱원장',
  FAILED: '수신실패',
  FIRST_ROW: 6,                      // 월별 탭: 5행 합계, 6행부터 내역
  MAX_ROWS: 400,
  COLS: { '동욱': 10, '윤정': 18 },  // 날짜 열(J, R). 날짜·내용·분류·수입·지출·비고 6칸
  CARDS: { '1949': '동욱', '5814': '윤정' },
  CATEGORIES: ['생활비', '육아', '외식비', '교통', '공과금', '의료', '여가', '경조비', '기타', '금융'],
  MAX_FAILED: 50,
};

// ─── 진입점 ─────────────────────────────────────────────
/** 이 /exec 주소를 열면 가계부 앱 화면을 보여준다 (구글 로그인 없이 열림) */
function doGet() {
  // 앱 화면은 GitHub Pages에서 엽니다. (index HTML 파일을 함께 넣었다면 여기서도 열림)
  try { HtmlService.createHtmlOutputFromFile('index'); } catch (err) { return json_({ ok: true, service: 'our-household', note: 'POST로 호출하세요' }); }
  return HtmlService.createHtmlOutputFromFile('index')
    .setTitle('우리집 가계부')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doPost(e) {
  let body;
  // MacroDroid는 폼 형식(op=…&text=…)으로, 단축어·앱은 JSON으로 보낸다. 둘 다 받는다.
  if (e && e.parameter && e.parameter.op) body = e.parameter;
  else {
    try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}'); }
    catch (err) { return json_({ ok: false, error: '요청 형식 오류' }); }
  }
  const props = PropertiesService.getScriptProperties();
  const isHook = body.op === 'ingest';
  const expected = props.getProperty(isHook ? 'HOOK_TOKEN' : 'APP_TOKEN');
  if (!expected || body.token !== expected) return json_({ ok: false, error: '인증 실패' });

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return json_({ ok: false, error: '잠시 후 다시 시도해주세요' });
  try {
    switch (body.op) {
      case 'list': return json_(snapshot_());
      case 'commit': return json_(commit_(body));
      case 'ingest': return json_(ingest_(body));
      case 'dismiss': return json_(dismiss_(body.key));
      default: return json_({ ok: false, error: '알 수 없는 요청' });
    }
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// ─── 앱 API ────────────────────────────────────────────
function snapshot_() {
  return { ok: true, rev: rev_(), entries: readEntries_().map(r => r.entry), unparsed: readFailed_() };
}

/** body: { baseRev, upserts: Entry[], deletes: string[] } — baseRev가 다르면 충돌로 거절 */
function commit_(body) {
  const current = rev_();
  if (Number(body.baseRev) !== current) return Object.assign(snapshot_(), { ok: false, conflict: true });
  const upserts = Array.isArray(body.upserts) ? body.upserts : [];
  const deletes = Array.isArray(body.deletes) ? body.deletes.map(String) : [];
  if (upserts.length + deletes.length > 500) throw new Error('한 번에 너무 많은 변경입니다');
  upserts.forEach(e => { if (!validEntry_(e)) throw new Error('기록 형식 오류: ' + (e && e.merchant || '')); });

  const sh = sheet_(CFG.LEDGER);
  const rows = readEntries_();
  const byId = {};
  rows.forEach(r => { byId[r.entry.id] = r; });

  deletes.forEach(id => {
    const r = byId[id];
    if (!r) return;
    clearMonthly_(r.tab, r.sheetRow, r.entry);
    sh.getRange(r.row, 1, 1, 5).clearContent();
    delete byId[id];
  });
  upserts.forEach(e => {
    const prev = byId[e.id];
    const place = syncMonthly_(e, prev);
    const values = [[e.id, JSON.stringify(e), new Date(), place.tab, place.row || '']];
    if (prev) sh.getRange(prev.row, 1, 1, 5).setValues(values);
    else { sh.appendRow(values[0]); }
    byId[e.id] = { row: prev ? prev.row : sh.getLastRow(), entry: e, tab: place.tab, sheetRow: place.row };
  });
  bump_();
  return snapshot_();
}

function dismiss_(key) {
  const sh = sheet_(CFG.FAILED);
  const vals = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues() : [];
  for (let i = vals.length - 1; i >= 0; i--) if (String(vals[i][0]) === String(key)) sh.deleteRow(i + 2);
  bump_();
  return snapshot_();
}

// ─── 알림 수신 ─────────────────────────────────────────
/** body: { user: '동욱'|'윤정', source: 'kakao'|'sms', text } */
function ingest_(body) {
  const text = String(body.text || '').slice(0, 4000);
  let entry;
  try { entry = parseNotification_(text, new Date()); }
  catch (err) {
    const sh = sheet_(CFG.FAILED);
    sh.appendRow([Utilities.getUuid(), koreaNow_(new Date()), String(body.user || ''), String(body.source || ''), text, String(err.message || err)]);
    if (sh.getLastRow() - 1 > CFG.MAX_FAILED) sh.deleteRow(2);
    bump_();
    return { ok: false, stored: 'failed', error: String(err.message || err) };
  }
  const exists = readEntries_().some(r => r.entry.fingerprint === entry.fingerprint);
  if (exists) return { ok: true, duplicate: true };
  sheet_(CFG.LEDGER).appendRow([entry.id, JSON.stringify(entry), new Date(), '', '']);
  bump_();
  return { ok: true, id: entry.id, person: entry.person, amount: entry.amount, merchant: entry.merchant };
}

/** 앱의 parseNotification과 같은 규칙 (삼성카드 1949·5814, 승인·취소, 누적액 구분) */
function parseNotification_(text, now) {
  const source = String(text).replace(/\r\n?/g, '\n').replace(/[​﻿]/g, '').trim();
  const h = source.match(/삼성(?:카드)?\s*(\d{4})\s*(승인취소|취소|승인)(?:\s|$)/);
  const a = source.match(/(?:^|\s)(\d{1,3}(?:,\d{3})+|\d+)\s*원\s*(일시불|\d+\s*개월|할부)(?:\s|$)/);
  const d = source.match(/(?:^|\s)(\d{1,2})[/.](\d{1,2})\s+(\d{1,2}):(\d{2})\s+([^\n]+)/);
  if (!h || !a || !d || /USD|US\$|달러|JPY|EUR/.test(source)) throw new Error('읽을 수 없는 형식');
  const person = CFG.CARDS[h[1]];
  if (!person) throw new Error('등록되지 않은 카드 ' + h[1]);
  const month = +d[1], day = +d[2], hh = +d[3], mm = +d[4];
  const year = +koreaNow_(now).slice(0, 4);
  const pad = n => String(n).padStart(2, '0');
  const candidates = [year - 1, year, year + 1]
    .map(y => y + '-' + pad(month) + '-' + pad(day) + 'T' + pad(hh) + ':' + pad(mm))
    .filter(validDate_)
    .sort((x, y) => Math.abs(kst_(x) - now.getTime()) - Math.abs(kst_(y) - now.getTime()));
  const at = candidates[0];
  if (!at || kst_(at) - now.getTime() > 600000 || now.getTime() - kst_(at) > 45 * 86400000) throw new Error('승인 날짜 확인 필요');
  const merchant = d[5].split(/\s+누적\s*[\d,]+\s*원/)[0].trim();
  const amount = Number(a[1].replace(/,/g, ''));
  if (!merchant || !Number.isSafeInteger(amount) || amount <= 0) throw new Error('가맹점·금액 확인 필요');
  const cm = source.match(/누적\s*([\d,]+)\s*원/);
  const cumulative = cm ? cm[1].replace(/,/g, '') : '';
  const kind = h[2] === '승인' ? 'expense' : 'refund';
  return {
    id: Utilities.getUuid(), person, merchant, amount, category: '', at, card: h[1],
    scope: 'shared', kind, status: 'pending', funding: '', subsidy: 0, originalId: '', memo: '', raw: source,
    fingerprint: [person, h[1], at, merchant, amount, cumulative, kind].join('|'),
  };
}

// ─── 월별 탭 동기화 ─────────────────────────────────────
/** 확정된 우리돈 거래만 월별 탭에 한 줄로 기록. 기존 위치가 있으면 그 줄을 고친다. */
function syncMonthly_(e, prev) {
  const want = e.status === 'recorded' && e.scope === 'shared';
  const tabName = e.at.slice(2, 4) + '.' + e.at.slice(5, 7);   // 2026-12 → 26.12
  if (prev && prev.tab && (!want || prev.tab !== tabName)) {
    clearMonthly_(prev.tab, prev.sheetRow, prev.entry);
    prev = null;
  }
  if (!want) return { tab: '', row: '' };
  const tab = book_().getSheetByName(tabName);
  if (!tab) return { tab: '', row: '' };                        // 탭이 없으면 앱원장에만 보관
  const col = CFG.COLS[e.person];
  let row = prev && prev.tab === tabName && ownsRow_(tab, prev.sheetRow, col, e.id) ? prev.sheetRow : nextEmptyRow_(tab, col);
  const sign = e.kind === 'refund' ? -1 : 1;
  const content = e.memo ? e.merchant + '(' + e.memo + ')' : e.merchant;
  const notes = [];
  if (e.kind === 'refund') notes.push('취소');
  if (e.subsidy) notes.push((e.funding === 'first' ? '첫만남' : '바우처') + ' ' + e.subsidy + '원');
  notes.push('#' + e.id.slice(0, 8));
  tab.getRange(row, col).setNumberFormat('@');
  tab.getRange(row, col, 1, 6).setValues([[
    Number(e.at.slice(5, 7)) + '.' + Number(e.at.slice(8, 10)),
    content, e.category, '', sign * (e.amount - e.subsidy), notes.join(' '),
  ]]);
  return { tab: tabName, row };
}

/** 비고 칸에 이 거래 표식(#id)이 남아 있을 때만 지운다. 손으로 고친 줄은 건드리지 않는다. */
function clearMonthly_(tabName, row, entry) {
  if (!tabName || !row || !entry) return;
  const tab = book_().getSheetByName(tabName);
  const col = CFG.COLS[entry.person];
  if (tab && ownsRow_(tab, row, col, entry.id)) tab.getRange(row, col, 1, 6).clearContent();
}

function ownsRow_(tab, row, col, id) {
  if (!row) return false;
  return String(tab.getRange(row, col + 5).getValue()).indexOf('#' + id.slice(0, 8)) >= 0;
}

function nextEmptyRow_(tab, col) {
  const vals = tab.getRange(CFG.FIRST_ROW, col, CFG.MAX_ROWS, 2).getValues();
  for (let i = 0; i < vals.length; i++) if (vals[i][0] === '' && vals[i][1] === '') return CFG.FIRST_ROW + i;
  throw new Error('월별 탭에 빈 줄이 없습니다');
}

// ─── 저장소 ────────────────────────────────────────────
function readEntries_() {
  const sh = sheet_(CFG.LEDGER);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues()
    .map((v, i) => {
      if (!v[0]) return null;
      try { return { row: i + 2, entry: JSON.parse(v[1]), tab: String(v[3] || ''), sheetRow: Number(v[4]) || 0 }; }
      catch (err) { return null; }
    })
    .filter(Boolean);
}

function readFailed_() {
  const sh = sheet_(CFG.FAILED);
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues()
    .filter(v => v[0])
    .map(v => ({ key: String(v[0]), at: String(v[1]), user: String(v[2]), source: String(v[3]), raw: String(v[4]), reason: String(v[5]) }));
}

function validEntry_(e) {
  return !!e && typeof e.id === 'string' && e.id.length <= 64
    && (e.person === '동욱' || e.person === '윤정')
    && typeof e.merchant === 'string' && e.merchant.trim().length > 0 && e.merchant.length <= 180
    && Number.isSafeInteger(e.amount) && e.amount > 0 && e.amount <= 1e9
    && Number.isSafeInteger(e.subsidy) && e.subsidy >= 0 && e.subsidy <= e.amount
    && (e.category === '' ? e.status === 'pending' : CFG.CATEGORIES.indexOf(e.category) >= 0)
    && validDate_(e.at)
    && (e.scope === 'shared' || e.scope === 'personal')
    && (e.kind === 'expense' || e.kind === 'refund')
    && (e.status === 'pending' || e.status === 'recorded')
    && ['', 'first', 'voucher'].indexOf(e.funding) >= 0
    && typeof e.memo === 'string' && e.memo.length <= 500
    && typeof e.raw === 'string' && e.raw.length <= 4000;
}

function rev_() { return Number(PropertiesService.getScriptProperties().getProperty('REV') || 0); }
function bump_() { PropertiesService.getScriptProperties().setProperty('REV', String(rev_() + 1)); }

// ─── 최초 1회 ───────────────────────────────────────────
function setup() {
  const ss = book_();
  if (!ss.getSheetByName(CFG.LEDGER)) ss.insertSheet(CFG.LEDGER).appendRow(['id', 'json', '수정시각', '월별탭', '월별행']);
  if (!ss.getSheetByName(CFG.FAILED)) ss.insertSheet(CFG.FAILED).appendRow(['key', '받은시각', '사용자', '출처', '원문', '이유']);
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('APP_TOKEN')) p.setProperty('APP_TOKEN', Utilities.getUuid().replace(/-/g, ''));
  if (!p.getProperty('HOOK_TOKEN')) p.setProperty('HOOK_TOKEN', Utilities.getUuid().replace(/-/g, ''));
  if (!p.getProperty('REV')) p.setProperty('REV', '1');
  Logger.log('APP_TOKEN (앱 설정에 입력) = ' + p.getProperty('APP_TOKEN'));
  Logger.log('HOOK_TOKEN (MacroDroid·단축어에 입력) = ' + p.getProperty('HOOK_TOKEN'));
}

/** 시험: 실제 형식 알림 두 건을 오늘 날짜로 바꿔 넣어본다 (앱 '확인할 거래'에 나타나면 성공) */
function testIngest() {
  const t = koreaNow_(new Date()), md = t.slice(5, 7) + '/' + t.slice(8, 10);
  Logger.log(JSON.stringify(ingest_({ user: '동욱', source: 'kakao', text: '삼성1949승인 최*욱\n100원 일시불\n' + md + ' ' + t.slice(11, 16) + ' 연결시험\n누적100원' })));
}

// ─── 유틸 ──────────────────────────────────────────────
function sheet_(name) {
  const sh = book_().getSheetByName(name);
  if (!sh) throw new Error(name + ' 탭이 없습니다. setup()을 먼저 실행하세요.');
  return sh;
}
function koreaNow_(d) { return Utilities.formatDate(d, CFG.TZ, "yyyy-MM-dd'T'HH:mm"); }
function kst_(at) { return new Date(at + ':00+09:00').getTime(); }
function validDate_(v) {
  const m = typeof v === 'string' && v.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return false;
  const y = +m[1], mo = +m[2], d = +m[3];
  return y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= new Date(Date.UTC(y, mo, 0)).getUTCDate() && +m[4] < 24 && +m[5] < 60;
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
