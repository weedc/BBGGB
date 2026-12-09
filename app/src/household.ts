export const CATEGORIES = ['생활비', '육아', '외식비', '교통', '공과금', '의료', '여가', '경조비', '기타', '금융'] as const;
export type Category = typeof CATEGORIES[number];
export type Person = '동욱' | '윤정';
export type Funding = '' | 'first' | 'voucher';
export interface Entry {
  id: string;
  person: Person;
  merchant: string;
  amount: number;
  category: Category | '';
  at: string;
  card: string;
  scope: 'shared' | 'personal';
  kind: 'expense' | 'refund';
  status: 'pending' | 'recorded';
  funding: Funding;
  subsidy: number;
  originalId: string;
  memo: string;
  raw: string;
  fingerprint?: string;
}
export interface HouseholdState { version: 1; sample: boolean; entries: Entry[] }
export const STORAGE_KEY = 'our-household-simple-v1';
export const CARDS = [
  { person: '동욱' as Person, last4: '1949', label: '삼성카드 · 1949' },
  { person: '윤정' as Person, last4: '5814', label: '삼성카드 · 5814' },
];
export const won = (n: number) => `${Math.round(n).toLocaleString('ko-KR')}원`;
export function koreaNow(now = new Date()): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map(v => [v.type, v.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
export function validDate(value: string): boolean {
  if (typeof value !== 'string') return false;
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return false;
  const [, ys, ms, ds, hs, ns] = m, y = +ys, month = +ms, day = +ds;
  return y >= 2000 && y <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= new Date(Date.UTC(y, month, 0)).getUTCDate() && +hs < 24 && +ns < 60;
}
export const normalize = (s: string) => s.replace(/주식회사|\(주\)|㈜|\s+/g, '').toLowerCase();
export const direction = (e: Entry) => e.kind === 'refund' ? -1 : 1;
export const net = (e: Entry) => direction(e) * (e.amount - e.subsidy);
export function totals(entries: Entry[], month: string) {
  const rows = entries.filter(e => e.status === 'recorded' && e.scope === 'shared' && e.at.startsWith(month));
  return rows.reduce((s, e) => ({ cash: s.cash + net(e), support: s.support + direction(e) * e.subsidy, people: { ...s.people, [e.person]: s.people[e.person] + net(e) } }), { cash: 0, support: 0, people: { '동욱': 0, '윤정': 0 } });
}
export function refunded(entries: Entry[], originalId: string, exceptId = '') {
  return entries.filter(e => e.id !== exceptId && e.status === 'recorded' && e.kind === 'refund' && e.originalId === originalId).reduce((s, e) => ({ amount: s.amount + e.amount, subsidy: s.subsidy + e.subsidy }), { amount: 0, subsidy: 0 });
}
export function originals(entries: Entry[], draft: Entry): Entry[] {
  return entries.filter(e => e.id !== draft.id && e.kind === 'expense' && e.status === 'recorded' && e.person === draft.person && e.card === draft.card && normalize(e.merchant) === normalize(draft.merchant) && e.at <= draft.at && e.amount - refunded(entries, e.id, draft.id).amount >= draft.amount);
}
export function saveEntry(state: HouseholdState, input: Entry): HouseholdState {
  const e = { ...input, merchant: input.merchant.trim(), memo: input.memo.trim(), status: 'recorded' as const };
  if (!e.merchant || e.merchant.length > 180 || e.memo.length > 500) throw new Error('내용을 확인해주세요.');
  if (!['동욱', '윤정'].includes(e.person) || !['shared', 'personal'].includes(e.scope) || !['expense', 'refund'].includes(e.kind)) throw new Error('결제자와 지출 구분을 확인해주세요.');
  if (!Number.isSafeInteger(e.amount) || e.amount <= 0 || e.amount > 1e9) throw new Error('금액을 올바른 원 단위로 입력해주세요.');
  if (!CATEGORIES.includes(e.category as Category)) throw new Error('어떤 지출인지 골라주세요.');
  if (!validDate(e.at)) throw new Error('날짜와 시간을 확인해주세요.');
  if (!Number.isSafeInteger(e.subsidy) || e.subsidy < 0 || e.subsidy > e.amount) throw new Error('지원금은 총결제액 안에서 입력해주세요.');
  if (e.subsidy && !['first', 'voucher'].includes(e.funding)) throw new Error('사용한 지원금 종류를 골라주세요.');
  if (!e.subsidy) e.funding = '';
  if (e.kind === 'refund') {
    const original = originals(state.entries, e).find(o => o.id === e.originalId);
    if (!original) throw new Error('취소할 원래 결제를 골라주세요. 카드·금액도 확인해주세요.');
    const used = refunded(state.entries, original.id, e.id);
    if (used.subsidy + e.subsidy > original.subsidy || (e.subsidy && e.funding !== original.funding) || used.amount - used.subsidy + e.amount - e.subsidy > original.amount - original.subsidy) throw new Error('취소의 지원금 복원액과 자부담 금액을 확인해주세요.');
    e.category = original.category; e.scope = original.scope;
  } else {
    const used = refunded(state.entries, e.id);
    if (used.amount > e.amount || used.subsidy > e.subsidy || used.amount - used.subsidy > e.amount - e.subsidy) throw new Error('이미 취소된 금액보다 작게 바꿀 수 없어요.');
    const linked = state.entries.filter(r => r.kind === 'refund' && r.originalId === e.id && r.status === 'recorded');
    if (linked.length && linked.some(r => r.person !== e.person || r.card !== e.card || normalize(r.merchant) !== normalize(e.merchant) || r.at < e.at || (r.subsidy && r.funding !== e.funding))) throw new Error('취소가 연결된 결제의 카드·가맹점·날짜는 먼저 연결 내역을 확인해주세요.');
  }
  const entries = state.entries.some(x => x.id === e.id) ? state.entries.map(x => x.id === e.id ? e : x) : [e, ...state.entries];
  return { ...state, entries: entries.map(x => x.kind === 'refund' && x.originalId === e.id ? { ...x, category: e.category, scope: e.scope } : x) };
}
export function removeEntry(state: HouseholdState, id: string): HouseholdState {
  if (state.entries.some(e => e.originalId === id && e.status === 'recorded')) throw new Error('연결된 취소 내역을 먼저 확인해주세요.');
  return { ...state, entries: state.entries.filter(e => e.id !== id) };
}
export function draftEntry(person: Person = '동욱', now = new Date()): Entry {
  return { id: crypto.randomUUID(), person, merchant: '', amount: 0, category: '', at: koreaNow(now), card: 'cash', scope: 'shared', kind: 'expense', status: 'pending', funding: '', subsidy: 0, originalId: '', memo: '', raw: '' };
}
export function parseNotification(text: string, now = new Date()): Entry {
  const source = text.replace(/\r\n?/g, '\n').replace(/[\u200b\ufeff]/g, '').trim();
  const h = source.match(/삼성(?:카드)?\s*(\d{4})\s*(승인취소|취소|승인)(?:\s|$)/);
  const a = source.match(/(?:^|\s)(\d{1,3}(?:,\d{3})+|\d+)\s*원\s*(일시불|\d+\s*개월|할부)(?:\s|$)/);
  const d = source.match(/(?:^|\s)(\d{1,2})[/.](\d{1,2})\s+(\d{1,2}):(\d{2})\s+([^\n]+)/);
  if (!h || !a || !d || /USD|US\$|달러|JPY|EUR/.test(source)) throw new Error('아직 읽을 수 없는 형식이에요. 직접 입력하거나 알림 내용을 확인해주세요.');
  const card = CARDS.find(c => c.last4 === h[1]);
  if (!card) throw new Error('등록한 두 삼성카드의 알림만 읽을 수 있어요.');
  const month = +d[1], day = +d[2], hh = +d[3], mm = +d[4], year = +koreaNow(now).slice(0, 4);
  const candidates = [year - 1, year, year + 1].map(y => `${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`).filter(validDate).sort((a, b) => Math.abs(+new Date(a + '+09:00') - +now) - Math.abs(+new Date(b + '+09:00') - +now));
  const at = candidates[0];
  if (!at || +new Date(at + '+09:00') - +now > 600000 || +now - +new Date(at + '+09:00') > 45 * 86400000) throw new Error('승인 날짜를 확인해주세요. 오래된 거래는 직접 입력해주세요.');
  const merchant = d[5].split(/\s+누적\s*[\d,]+\s*원/)[0].trim(), amount = Number(a[1].replace(/,/g, ''));
  if (!merchant || !Number.isSafeInteger(amount) || amount <= 0) throw new Error('가맹점과 금액을 확인해주세요.');
  const cumulative = source.match(/누적\s*([\d,]+)\s*원/)?.[1].replace(/,/g, '') || '';
  const kind = h[2] === '승인' ? 'expense' : 'refund';
  return { ...draftEntry(card.person, now), merchant, amount, at, card: h[1], kind, raw: source, fingerprint: [card.person, h[1], at, merchant, amount, cumulative, kind].join('|') };
}
export function addNotification(state: HouseholdState, text: string, now = new Date()): { state: HouseholdState; duplicate: boolean } {
  const entry = parseNotification(text, now);
  if (state.entries.some(e => e.fingerprint === entry.fingerprint)) return { state, duplicate: true };
  return { state: { ...state, entries: [entry, ...state.entries] }, duplicate: false };
}
/** 카톡 대화 내보내기(갤럭시·아이폰·PC txt/csv)나 여러 알림을 한꺼번에 붙여넣은 글에서 삼성카드 알림을 모두 꺼낸다. */
const CARD_HEAD = /삼성(?:카드)?\s*\d{4}\s*(?:승인취소|취소|승인)/g;
const FULL_DATE = /(\d{4})\s*(?:년|[.\-/])\s*(\d{1,2})\s*(?:월|[.\-/])\s*(\d{1,2})/g;
const NEXT_MESSAGE = /^\s*"?(?:\d{4}\s*(?:년|[.\-/])\s*\d{1,2}|-{3,}|\[[^\]\n]*\]\s*\[)/;
export function chatChunks(text: string): { text: string; ref?: Date }[] {
  const src = text.replace(/\r\n?/g, '\n').replace(/[​﻿]/g, '').replace(/""/g, '"');
  const starts = [...src.matchAll(CARD_HEAD)].map(m => m.index!);
  return starts.map((start, i) => {
    const lines = src.slice(start, starts[i + 1] ?? src.length).split('\n');
    const cut = lines.findIndex((l, n) => n > 0 && NEXT_MESSAGE.test(l));
    const body = (cut > 0 ? lines.slice(0, cut) : lines).map(l => l.replace(/"\s*,?\s*$/, '').trimEnd()).join('\n').trim().slice(0, 4000);
    const dates = [...src.slice(0, start).matchAll(FULL_DATE)];
    const last = dates[dates.length - 1];
    if (!last) return { text: body };
    const [y, m, d] = [+last[1], +last[2], +last[3]];
    if (!validDate(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}T00:00`)) return { text: body };
    // 내보낸 대화의 날짜 다음 날 0시(한국시간)를 기준으로 읽는다 → 오래된 알림도 연도를 맞춰 읽는다
    return { text: body, ref: new Date(Date.UTC(y, m - 1, d + 1) - 9 * 3600000) };
  });
}
export type ChatImport = { state: HouseholdState; found: number; added: number; duplicate: number; failed: number; skipped: number };
export function importChat(state: HouseholdState, text: string, now = new Date(), max = Infinity): ChatImport {
  return importChunks(state, chatChunks(text), now, max);
}
/** 휴대폰 알림·문자 하나하나. at은 받은 시각(ms) */
export type PhoneMessage = { text: string; at: number };
/** 앱이 휴대폰에서 직접 읽은 알림·문자를 넣는다. 받은 시각을 기준으로 연도를 맞추므로 오래된 문자도 읽힌다. */
export function importMessages(state: HouseholdState, messages: PhoneMessage[], now = new Date(), max = Infinity): ChatImport {
  const chunks = messages.flatMap(m => chatChunks(m.text).map(c => ({ text: c.text, ref: Number.isFinite(m.at) ? new Date(m.at + 60000) : undefined })));
  return importChunks(state, chunks, now, max);
}
function importChunks(state: HouseholdState, chunks: { text: string; ref?: Date }[], now: Date, max: number): ChatImport {
  let entries = state.entries, found = 0, added = 0, duplicate = 0, failed = 0, skipped = 0;
  const seen = new Set(entries.map(e => e.fingerprint).filter(Boolean));
  for (const chunk of chunks) {
    found++;
    let entry: Entry;
    try { entry = parseNotification(chunk.text, chunk.ref && chunk.ref < now ? chunk.ref : now); } catch { failed++; continue; }
    if (seen.has(entry.fingerprint)) { duplicate++; continue; }
    if (added >= max) { skipped++; continue; }
    seen.add(entry.fingerprint); entries = [entry, ...entries]; added++;
  }
  return { state: added ? { ...state, entries } : state, found, added, duplicate, failed, skipped };
}
export const SAMSUNG_SAMPLES = [
  '삼성1949승인 최*욱\n13,900원 일시불\n12/03 10:22 황여사김밥\n누적275,950원',
  '[Web발신]\n삼성5814승인 오*정\n43,020원 일시불\n12/03 01:17 쿠팡\n누적1,101,319원'
];
export function initialState(): HouseholdState {
  const base = { person: '윤정' as Person, card: '5814', scope: 'shared' as const, kind: 'expense' as const, funding: '' as Funding, subsidy: 0, originalId: '', memo: '', raw: '', status: 'recorded' as const };
  return { version: 1, sample: true, entries: [
    { ...base, id: 'sample-coupang', merchant: '쿠팡', amount: 43020, category: '', at: '2026-12-03T01:17', status: 'pending', raw: SAMSUNG_SAMPLES[1], fingerprint: '윤정|5814|2026-12-03T01:17|쿠팡|43020|1101319|expense' },
    { ...base, id: 'sample-kimbap', person: '동욱', card: '1949', merchant: '황여사김밥', amount: 13900, category: '외식비', at: '2026-12-03T10:22', raw: SAMSUNG_SAMPLES[0], fingerprint: '동욱|1949|2026-12-03T10:22|황여사김밥|13900|275950|expense' },
    { ...base, id: 'example-diapers', merchant: '기저귀', amount: 58600, category: '육아', at: '2026-12-02T20:30' },
    { ...base, id: 'example-gas', person: '동욱', card: '1949', merchant: '주유소', amount: 50000, category: '교통', at: '2026-12-02T18:40' },
    { ...base, id: 'example-market', merchant: '동네 마트', amount: 34200, category: '생활비', at: '2026-12-01T18:20' }
  ] };
}
export function isState(value: unknown): value is HouseholdState {
  const s = value as HouseholdState;
  return !!s && s.version === 1 && typeof s.sample === 'boolean' && Array.isArray(s.entries) && s.entries.every(e => !!e && typeof e.id === 'string' && ['동욱', '윤정'].includes(e.person) && typeof e.merchant === 'string' && Number.isSafeInteger(e.amount) && e.amount > 0 && Number.isSafeInteger(e.subsidy) && e.subsidy >= 0 && e.subsidy <= e.amount && (!e.subsidy || e.funding !== '') && (e.category === '' ? e.status === 'pending' : CATEGORIES.includes(e.category)) && validDate(e.at) && ['shared', 'personal'].includes(e.scope) && ['expense', 'refund'].includes(e.kind) && ['pending', 'recorded'].includes(e.status) && typeof e.card === 'string' && typeof e.memo === 'string' && typeof e.raw === 'string' && typeof e.originalId === 'string' && ['', 'first', 'voucher'].includes(e.funding)) && new Set(s.entries.map(e => e.id)).size === s.entries.length;
}
export function sheetCsv(entries: Entry[], month: string): string {
  const quote = (s: string) => '"' + (/^[=+@\-]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
  const rows = [['날짜', '결제자', '내용', '분류', '총결제액', '지원금', '자부담', '공금개인', '메모']];
  entries.filter(e => e.status === 'recorded' && e.at.startsWith(month)).forEach(e => rows.push([e.at, e.person, e.merchant, e.category, String(direction(e) * e.amount), String(direction(e) * e.subsidy), String(net(e)), e.scope === 'shared' ? '공금' : '개인', e.memo]));
  return '\ufeff' + rows.map(r => r.map((v, i) => i >= 4 && i <= 6 && /^-?\d+$/.test(v) ? v : quote(v)).join(',')).join('\r\n');
}
