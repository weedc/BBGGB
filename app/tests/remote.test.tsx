import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer as createServerJs } from '../apps-script/gas-sandbox.mjs';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const createServer = createServerJs as () => any;
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://ledger.test/' });
for (const [key, value] of Object.entries({ window: dom.window, document: dom.window.document, navigator: dom.window.navigator, HTMLElement: dom.window.HTMLElement, HTMLInputElement: dom.window.HTMLInputElement, localStorage: dom.window.localStorage, getComputedStyle: dom.window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true })) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
const { render, fireEvent, screen, cleanup, within, waitFor } = await import('@testing-library/react');
const { default: App } = await import('../src/App');
const { REMOTE_KEY } = await import('../src/remote');
const { koreaNow } = await import('../src/household');

const URL_ = 'https://script.google.com/macros/s/AKfycbTEST/exec';
let server: ReturnType<typeof createServer>, offline = false, requests: Record<string, unknown>[] = [];
// 실제 Apps Script 코드(Code.gs)를 모의 시트에서 돌려 앱과 끝까지 연결한다
globalThis.fetch = (async (_url: string, init: { body: string }) => {
  if (offline) throw new TypeError('network');
  const body = JSON.parse(init.body); requests.push(body);
  return { json: async () => server.post(body) };
}) as unknown as typeof fetch;
const now = koreaNow(), md = `${now.slice(5, 7)}/${now.slice(8, 10)}`, tab = `${now.slice(2, 4)}.${now.slice(5, 7)}`;
const dongwook = (merchant: string, amount: string, time = '00:01') => `삼성카드\n삼성1949승인 최*욱\n${amount}원 일시불\n${md} ${time} ${merchant}\n누적${amount}원`;
const yunjeong = (merchant: string, amount: string, time = '00:02') => `[Web발신]\n삼성5814승인 오*정\n${amount}원 일시불\n${md} ${time} ${merchant}\n누적${amount}원`;

beforeEach(() => {
  localStorage.clear(); dom.window.confirm = () => true; offline = false; requests = [];
  server = createServer(); server.clock.now = new Date();
  server.sheets[tab] = server.sheets['26.12']; // 이번 달 탭
  server.post({ op: 'ingest', token: server.HOOK, user: '동욱', source: 'kakao', text: dongwook('황여사김밥', '13,900') });
  server.post({ op: 'ingest', token: server.HOOK, user: '윤정', source: 'sms', text: yunjeong('쿠팡', '43,020') });
});
afterEach(() => cleanup());
const connected = () => localStorage.setItem(REMOTE_KEY, JSON.stringify({ url: URL_, token: server.APP }));

test('설정에서 서버 주소·공유 키로 연결하면 자동 수집된 알림이 확인함에 보인다', async () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '설정' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('서버 주소'), { target: { value: 'https://example.com' } });
  fireEvent.change(within(dialog).getByLabelText('공유 키'), { target: { value: server.APP } });
  fireEvent.click(within(dialog).getByRole('button', { name: '연결하기' }));
  assert(await screen.findByText(/script.google.com/));
  fireEvent.change(within(dialog).getByLabelText('서버 주소'), { target: { value: URL_ } });
  fireEvent.click(within(dialog).getByRole('button', { name: '연결하기' }));
  assert(await screen.findByText('부부 공유를 연결했어요'));
  assert(screen.getByText(/부부 공유 중/)); assert.equal(screen.getByText('2건').textContent, '2건');
  assert(!requests.some(r => r.op === 'commit'), '샘플 데이터는 서버로 올리지 않는다');
});

test('틀린 공유 키는 연결하지 않는다', async () => {
  render(<App />); fireEvent.click(screen.getByRole('button', { name: '설정' })); const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('서버 주소'), { target: { value: URL_ } });
  fireEvent.change(within(dialog).getByLabelText('공유 키'), { target: { value: 'wrong' } });
  fireEvent.click(within(dialog).getByRole('button', { name: '연결하기' }));
  assert(await screen.findByText('공유 키가 맞지 않아요.')); assert.equal(localStorage.getItem(REMOTE_KEY), null);
});

test('확인함에서 분류하면 서버와 월별 시트 탭에 기록된다', async () => {
  connected(); render(<App />);
  await screen.findByText('2건');
  fireEvent.click(screen.getByRole('button', { name: '외식비' })); fireEvent.click(screen.getByRole('button', { name: '기록하기' }));
  await waitFor(() => assert.equal(server.sheets[tab].getRange(6, 10, 1, 3).getValues()[0][1], '황여사김밥'));
  const snap = server.post({ op: 'list', token: server.APP });
  assert.equal(snap.entries.find((e: { merchant: string }) => e.merchant === '황여사김밥').status, 'recorded');
});

test('다른 휴대폰이 다른 내역을 바꿔도 이 기기 변경을 다시 얹어 저장한다', async () => {
  connected(); render(<App />);
  await screen.findByText('2건');
  // 그 사이 윤정 휴대폰이 쿠팡을 육아로 확정하고, 새 알림도 하나 들어옴
  const snap = server.post({ op: 'list', token: server.APP });
  const coupang = snap.entries.find((e: { merchant: string }) => e.merchant === '쿠팡');
  server.post({ op: 'commit', token: server.APP, baseRev: snap.rev, upserts: [{ ...coupang, category: '육아', status: 'recorded' }], deletes: [] });
  server.post({ op: 'ingest', token: server.HOOK, user: '동욱', source: 'kakao', text: dongwook('주유소', '50,000', '00:03') });
  fireEvent.click(screen.getByRole('button', { name: '외식비' })); fireEvent.click(screen.getByRole('button', { name: '기록하기' }));
  await waitFor(() => {
    const after = server.post({ op: 'list', token: server.APP }).entries;
    assert.equal(after.find((e: { merchant: string }) => e.merchant === '황여사김밥').category, '외식비');
    assert.equal(after.find((e: { merchant: string }) => e.merchant === '쿠팡').category, '육아');
    assert(after.some((e: { merchant: string }) => e.merchant === '주유소'));
  });
  assert(requests.filter(r => r.op === 'commit').length >= 2, '충돌 후 다시 보냄');
});

test('같은 내역을 두 휴대폰이 동시에 바꾸면 덮어쓰지 않고 최신 기록을 불러온다', async () => {
  connected(); render(<App />);
  await screen.findByText('2건');
  const snap = server.post({ op: 'list', token: server.APP });
  const kimbap = snap.entries.find((e: { merchant: string }) => e.merchant === '황여사김밥');
  server.post({ op: 'commit', token: server.APP, baseRev: snap.rev, upserts: [{ ...kimbap, category: '생활비', status: 'recorded' }], deletes: [] });
  fireEvent.click(screen.getByRole('button', { name: '외식비' })); fireEvent.click(screen.getByRole('button', { name: '기록하기' }));
  assert(await screen.findByText(/다른 휴대폰에서 같은 내역을 먼저 바꿨어요/));
  assert.equal(server.post({ op: 'list', token: server.APP }).entries.find((e: { merchant: string }) => e.merchant === '황여사김밥').category, '생활비');
});

test('읽지 못한 알림은 직접 기록하면 목록에서 지워진다', async () => {
  server.post({ op: 'ingest', token: server.HOOK, user: '윤정', source: 'sms', text: `[Web발신]\n국민행복카드 승인 12,000원 ${md} 09:00 맘스마트` });
  connected(); render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: /읽지 못한 알림/ }));
  const sheet = screen.getByRole('dialog'); assert(within(sheet).getByText(/국민행복카드/));
  fireEvent.click(within(sheet).getByRole('button', { name: /직접 기록하기/ }));
  const form = screen.getByRole('dialog');
  fireEvent.change(within(form).getByLabelText('어디에 썼나요?'), { target: { value: '맘스마트' } });
  fireEvent.change(within(form).getByRole('textbox', { name: '금액' }), { target: { value: '12000' } });
  fireEvent.click(within(form).getByRole('button', { name: '육아' })); fireEvent.click(within(form).getByRole('button', { name: '기록하기' }));
  await waitFor(() => assert.equal(server.post({ op: 'list', token: server.APP }).unparsed.length, 0));
  await waitFor(() => assert(!screen.queryByRole('button', { name: /읽지 못한 알림/ })));
});

test('서버 저장에 실패하면 성공으로 남기지 않고 되돌린다', async () => {
  connected(); render(<App />);
  await screen.findByText('2건');
  offline = true;
  fireEvent.click(screen.getByRole('button', { name: '외식비' })); fireEvent.click(screen.getByRole('button', { name: '기록하기' }));
  assert(await screen.findByText(/공유 저장에 실패했어요/));
  await waitFor(() => assert.equal(screen.getByText('2건').textContent, '2건'));
  assert(screen.getByText('공유 저장 오류'));
});

test('연결을 끊으면 이 기기 기록으로 돌아가고 서버 기록은 그대로다', async () => {
  connected(); render(<App />);
  await screen.findByText('2건');
  fireEvent.click(screen.getByRole('button', { name: '설정' }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '이 기기에서 연결 끊기' }));
  assert(await screen.findByText(/이 기기 기록으로 돌아왔어요/)); assert.equal(localStorage.getItem(REMOTE_KEY), null);
  assert.equal(server.post({ op: 'list', token: server.APP }).entries.length, 2);
});
