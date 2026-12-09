import test from 'node:test';
import assert from 'node:assert/strict';
import { addNotification, draftEntry, initialState, isState, koreaNow, originals, parseNotification, removeEntry, SAMSUNG_SAMPLES, saveEntry, sheetCsv, shiftMonth, totals, validDate, type Entry, type HouseholdState } from '../src/household';
const now = new Date('2026-12-03T13:30:00+09:00');
const empty = (): HouseholdState => ({ version: 1, sample: false, entries: [] });
const make = (patch: Partial<Entry> = {}): Entry => ({ ...draftEntry('동욱', now), merchant: '시장', amount: 10000, category: '생활비', ...patch });
test('실제 삼성 알림 두 건은 누적액과 승인 금액을 구분한다', () => {
  const a = parseNotification(SAMSUNG_SAMPLES[0], now), b = parseNotification(SAMSUNG_SAMPLES[1], now);
  assert.equal(a.person, '동욱'); assert.equal(a.amount, 13900); assert.equal(a.merchant, '황여사김밥'); assert.equal(a.card, '1949');
  assert.equal(b.person, '윤정'); assert.equal(b.amount, 43020); assert.equal(b.merchant, '쿠팡'); assert.equal(b.card, '5814');
});
test('한 줄 알림과 줄바꿈 알림은 중복으로 추가되지 않는다', () => {
  const first = addNotification(empty(), SAMSUNG_SAMPLES[0], now), second = addNotification(first.state, SAMSUNG_SAMPLES[0].replaceAll('\n', ' '), now);
  assert.equal(second.duplicate, true); assert.equal(second.state.entries.length, 1);
});
test('같은 분·금액이어도 누적액이 다른 결제를 보존한다', () => {
  const state = addNotification(empty(), SAMSUNG_SAMPLES[0], now).state;
  assert.equal(addNotification(state, SAMSUNG_SAMPLES[0].replace('275,950', '289,850'), now).state.entries.length, 2);
});
test('날짜가 없거나 해외·미등록 카드 알림은 임의 금액을 만들지 않는다', () => {
  for (const raw of ['읽을 수 없는 문자', SAMSUNG_SAMPLES[0].replace('1949', '1111'), SAMSUNG_SAMPLES[0].replace('13,900원', 'USD 13,900원'), SAMSUNG_SAMPLES[0].replace('13,900원', '1,2원')]) assert.throws(() => parseNotification(raw, now));
});
test('한국시간과 연말을 계산한다', () => {
  assert.equal(koreaNow(new Date('2026-12-02T23:30:00Z')), '2026-12-03T08:30');
  assert.equal(parseNotification(SAMSUNG_SAMPLES[0].replace('12/03 10:22', '12/31 23:58'), new Date('2027-01-01T00:02:00+09:00')).at, '2026-12-31T23:58');
});
test('잘못된 날짜·오래된 알림은 거부한다', () => {
  assert.equal(validDate('2026-02-30T12:00'), false); assert.equal(validDate('2026-12-03T24:00'), false); assert.equal(validDate(undefined as never), false);
  assert.throws(() => parseNotification(SAMSUNG_SAMPLES[0].replace('12/03', '01/01'), now));
});
test('월 이동은 연도를 넘긴다', () => { assert.equal(shiftMonth('2026-12', 1), '2027-01'); assert.equal(shiftMonth('2026-01', -1), '2025-12'); });
test('예시 두 사람과 실제 카드 끝번호만 사용한다', () => { const s = initialState(); assert(isState(s)); assert.deepEqual([...new Set(s.entries.map(e => e.person))].sort(), ['동욱', '윤정']); });
test('월 합계에서 개인돈과 확인 중인 거래를 제외한다', () => { const s = initialState(); assert.equal(totals(s.entries, '2026-12').cash, 156700); const x = saveEntry(s, make({ scope: 'personal' })); assert.equal(totals(x.entries, '2026-12').cash, 156700); });
test('확인한 거래를 한 번만 확정한다', () => { const s = initialState(), d = { ...s.entries[0], category: '육아' as const }; const first = saveEntry(s, d), second = saveEntry(first, d); assert.equal(first.entries.length, second.entries.length); assert.equal(totals(second.entries, '2026-12').cash, 199720); });
test('수정은 기존 거래를 갱신한다', () => { const s = saveEntry(empty(), make({ id: 'a' })); const next = saveEntry(s, { ...s.entries[0], amount: 15000 }); assert.equal(next.entries.length, 1); assert.equal(totals(next.entries, '2026-12').cash, 15000); });
test('지원금과 자부담을 나눠 집계한다', () => { const s = saveEntry(empty(), make({ amount: 20000, subsidy: 15000, funding: 'first' })); assert.equal(totals(s.entries, '2026-12').cash, 5000); assert.equal(totals(s.entries, '2026-12').support, 15000); });
test('지원금이 총결제액보다 크거나 종류가 없으면 거부한다', () => { assert.throws(() => saveEntry(empty(), make({ subsidy: 10001, funding: 'first' }))); assert.throws(() => saveEntry(empty(), make({ subsidy: 1000 }))); });
test('0원·음수·소수·잘못된 분류를 거부한다', () => { for (const patch of [{ amount: 0 }, { amount: -10 }, { amount: 1.1 }, { category: '' as const }]) assert.throws(() => saveEntry(empty(), make(patch))); });
test('원결제 없는 취소를 양수 지출로 기록하지 않는다', () => { assert.throws(() => saveEntry(empty(), make({ kind: 'refund', originalId: 'missing' }))); });
test('부분취소와 취소 한도를 확인한다', () => {
  let s = saveEntry(empty(), make({ id: 'original', card: '1949' }));
  const c = make({ id: 'refund1', card: '1949', kind: 'refund', amount: 3000, originalId: 'original', at: '2026-12-03T14:00' });
  s = saveEntry(s, c); assert.equal(totals(s.entries, '2026-12').cash, 7000);
  assert.throws(() => saveEntry(s, { ...c, id: 'refund2', amount: 8000 }));
});
test('취소의 카드를 원결제와 대조한다', () => { const s = saveEntry(empty(), make({ id: 'o', card: '1949' })); assert.equal(originals(s.entries, make({ kind: 'refund', card: '5814' })).length, 0); });
test('바우처 취소는 실제 복원액과 자부담을 검증한다', () => {
  let s = saveEntry(empty(), make({ id: 'o', amount: 20000, subsidy: 15000, funding: 'first' }));
  const refund = make({ kind: 'refund', amount: 10000, originalId: 'o', at: '2026-12-03T14:00' });
  assert.throws(() => saveEntry(s, refund));
  s = saveEntry(s, { ...refund, subsidy: 7000, funding: 'first' }); assert.equal(totals(s.entries, '2026-12').cash, 2000); assert.equal(totals(s.entries, '2026-12').support, 8000);
});
test('원결제 분류 변경 시 연결된 취소도 변경한다', () => {
  let s = saveEntry(empty(), make({ id: 'o' })); s = saveEntry(s, make({ id: 'r', amount: 3000, kind: 'refund', originalId: 'o', at: '2026-12-03T14:00' }));
  s = saveEntry(s, { ...s.entries.find(e => e.id === 'o')!, category: '육아', scope: 'personal' }); assert.equal(s.entries.find(e => e.id === 'r')!.category, '육아'); assert.equal(totals(s.entries, '2026-12').cash, 0);
});
test('이미 취소된 원결제를 임의로 삭제하거나 축소하지 않는다', () => {
  let s = saveEntry(empty(), make({ id: 'o' })); s = saveEntry(s, make({ kind: 'refund', amount: 6000, originalId: 'o', at: '2026-12-03T14:00' }));
  assert.throws(() => removeEntry(s, 'o')); assert.throws(() => saveEntry(s, { ...s.entries.find(e => e.id === 'o')!, amount: 5000 }));
});
test('CSV에 한글 BOM과 지원금·자부담·분류를 보존한다', () => { const s = saveEntry(empty(), make({ merchant: '=unsafe', subsidy: 1000, funding: 'first' })); const csv = sheetCsv(s.entries, '2026-12'); assert(csv.startsWith('\ufeff')); assert(csv.includes("'=unsafe")); assert(csv.includes('10000,1000,9000')); });
test('잘못된 백업을 정상 상태로 읽지 않는다', () => { assert(!isState({})); assert(!isState({ ...initialState(), entries: [null] })); assert(!isState({ ...initialState(), entries: [{ ...initialState().entries[1], category: '' }] })); });
