import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://ledger.test/' });
for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement, localStorage: dom.window.localStorage, getComputedStyle: dom.window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true })) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { render, fireEvent, screen, cleanup, within } = await import('@testing-library/react');
const { default: App } = await import('../src/App');
const { STORAGE_KEY } = await import('../src/household');
beforeEach(() => { localStorage.clear(); dom.window.confirm = () => true; });
afterEach(() => cleanup());
test('첫 화면은 두 사람 지출·확인할 거래 한 건·세 메뉴만 보여준다', () => {
  render(<App />);
  assert(screen.getByText('우리집 가계부')); assert(screen.getByText(/샘플 미리보기/)); assert(screen.getByText('쿠팡'));
  assert(screen.getByRole('button', { name: '홈' })); assert(screen.getByRole('button', { name: '내역' })); assert(screen.getByRole('button', { name: '추가' }));
  assert(!screen.queryByText('대시보드')); assert(!screen.queryByText('참여자·카드')); assert(!screen.queryByText('김민준')); assert(!screen.queryByText('박서연'));
});
test('쿠팡 분류를 골라 기록하면 확인함에서 사라지고 합계가 바뀐다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '육아' })); fireEvent.click(screen.getByRole('button', { name: '기록하기' }));
  assert(screen.getByText('모두 정리됐어요')); assert(screen.getByText('199,720')); const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!); assert.equal(saved.entries[0].status, 'recorded');
});
test('분류 없이 기록하면 안내하고 거래를 유지한다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '기록하기' })); assert(screen.getByRole('alert').textContent?.includes('골라주세요')); assert(screen.getByText('쿠팡'));
});
test('직접 입력은 내용·금액·분류로 기록한다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '추가' })); const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('어디에 썼나요?'), { target: { value: '시장 현금' } }); fireEvent.change(within(dialog).getByRole('textbox', { name: '금액' }), { target: { value: '7000' } }); fireEvent.click(within(dialog).getByRole('button', { name: '생활비' })); fireEvent.click(within(dialog).getByRole('button', { name: '기록하기' }));
  assert(!screen.queryByRole('dialog')); const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!); assert(saved.entries.some((e: { merchant: string; amount: number }) => e.merchant === '시장 현금' && e.amount === 7000));
});
test('내역의 결제자 필터·검색이 동작한다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '내역' })); fireEvent.click(screen.getByRole('button', { name: '동욱' })); assert(!screen.queryByText('동네 마트')); assert(screen.getByText('황여사김밥'));
  fireEvent.change(screen.getByLabelText('내역 검색'), { target: { value: '주유소' } }); assert(screen.getByText('주유소')); assert(!screen.queryByText('황여사김밥'));
});
test('기록 수정·삭제·되돌리기를 지원한다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '황여사김밥 13,900원 상세' })); const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByRole('textbox', { name: '금액' }), { target: { value: '15000' } }); fireEvent.click(within(dialog).getByRole('button', { name: '수정하기' })); assert(screen.getByRole('button', { name: '황여사김밥 15,000원 상세' }));
  fireEvent.click(screen.getByRole('button', { name: '황여사김밥 15,000원 상세' })); fireEvent.click(screen.getByRole('button', { name: '내역 삭제' })); assert(!screen.queryByRole('button', { name: '황여사김밥 15,000원 상세' })); fireEvent.click(screen.getByRole('button', { name: '되돌리기' })); assert(screen.getByRole('button', { name: '황여사김밥 15,000원 상세' }));
});
test('설정에서 실제 카드와 미연결 상태를 정확히 표시한다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '설정' })); const dialog = screen.getByRole('dialog'); assert(within(dialog).getByText('동욱 · 삼성카드 · 1949')); assert(within(dialog).getByText('윤정 · 삼성카드 · 5814')); assert.equal(within(dialog).getAllByText('연결 전').length, 2);
});
test('새로 시작해도 샘플 기록을 다시 채우지 않는다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '설정' })); fireEvent.click(screen.getByRole('button', { name: '기록 비우고 시작' })); assert(screen.getByText(/이 기기에 저장 중/)); assert(!screen.queryByText('쿠팡')); cleanup(); render(<App />); assert(!screen.queryByText('쿠팡')); assert(screen.getByText('아직 기록된 지출이 없어요'));
});
test('이전 AI Studio의 가상 참여자 데이터는 덮어쓰지 않는다', () => {
  const old = '{"members":["old"]}'; localStorage.setItem('durigyeol_ledger_v1', old); render(<App />); fireEvent.click(screen.getByRole('button', { name: '육아' })); fireEvent.click(screen.getByRole('button', { name: '기록하기' })); assert.equal(localStorage.getItem('durigyeol_ledger_v1'), old);
});
test('손상된 저장 데이터를 자동으로 덮어쓰지 않는다', () => {
  localStorage.setItem(STORAGE_KEY, '{bad'); render(<App />); assert(screen.getByRole('alert').textContent?.includes('덮어쓰기')); assert.equal(localStorage.getItem(STORAGE_KEY), '{bad');
});
test('Escape로 열린 입력 창을 닫는다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '추가' })); assert(screen.getByRole('dialog')); fireEvent.keyDown(document, { key: 'Escape' }); assert(!screen.queryByRole('dialog'));
});
test('저장 공간 오류를 숨기거나 저장 성공으로 표시하지 않는다', () => {
  render(<App />); const proto = dom.window.Storage.prototype, original = proto.setItem; proto.setItem = () => { throw new Error('quota'); };
  try { fireEvent.click(screen.getByRole('button', { name: '육아' })); fireEvent.click(screen.getByRole('button', { name: '기록하기' })); assert(screen.getByRole('status').textContent?.includes('저장하지 못했어요')); assert(screen.getByText('쿠팡')); }
  finally { proto.setItem = original; }
});
test('알림 붙여넣기는 날짜·가맹점을 읽어 확인함에 추가한다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '설정' })); fireEvent.click(screen.getByRole('button', { name: '받은 카드 알림 붙여넣기' }));
  const at = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).replace(' ', 'T');
  fireEvent.change(screen.getByLabelText('알림 원문'), { target: { value: `삼성1949승인 최*욱\n9,500원 일시불\n${at.slice(5, 10).replace('-', '/')} ${at.slice(11, 16)} 샘플커피\n누적9,999,999원` } }); fireEvent.click(screen.getByRole('button', { name: '확인함에 추가하기' }));
  assert(!screen.queryByRole('dialog')); const s = JSON.parse(localStorage.getItem(STORAGE_KEY)!); assert(s.entries.some((e: { merchant: string; amount: number; status: string }) => e.merchant === '샘플커피' && e.amount === 9500 && e.status === 'pending'));
});
test('월 이동으로 해당 월의 지출과 빈 상태를 볼 수 있다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '이전 달' })); assert(screen.getByText('2026년 11월')); assert(!screen.queryByText('쿠팡')); assert(screen.getByText('아직 기록된 지출이 없어요')); fireEvent.click(screen.getByRole('button', { name: '다음 달' })); assert(screen.getByText('쿠팡'));
});
test('설정에서 여러 알림을 한꺼번에 붙여넣으면 확인할 거래로 모두 들어온다', () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '설정' })); fireEvent.click(screen.getByRole('button', { name: '지난 카드 알림 한꺼번에 가져오기' }));
  const dialog = screen.getByRole('dialog'); const at = new Date(Date.now() - 86400000).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }); const md = `${at.slice(5, 7)}/${at.slice(8, 10)}`;
  fireEvent.change(within(dialog).getByLabelText('또는 붙여넣기'), { target: { value: `삼성1949승인 최*욱\n5,500원 일시불\n${md} 08:10 빵집A\n\n[Web발신]\n삼성5814승인 오*정\n7,700원 일시불\n${md} 09:20 꽃집B` } });
  fireEvent.click(within(dialog).getByRole('button', { name: '가져오기' }));
  assert(screen.getByText(/지난 내역 2건을 가져왔어요/));
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)!); assert.ok(['빵집A', '꽃집B'].every(m => saved.entries.some((e: { merchant: string; status: string }) => e.merchant === m && e.status === 'pending')));
});
