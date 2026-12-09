import test from 'node:test';
import assert from 'node:assert/strict';
import { chatChunks, importChat, importMessages, type HouseholdState } from '../src/household';
const now = new Date('2026-12-09T20:00:00+09:00');
const empty = (): HouseholdState => ({ version: 1, sample: false, entries: [] });

const android = `삼성카드 님과 카카오톡 대화
저장한 날짜 : 2026-12-09 20:01:00

2026년 6월 2일 오후 7:15, 삼성카드 : 삼성1949승인 최*욱
32,000원 일시불
06/02 19:15 동네치킨
누적512,300원
2026년 6월 2일 오후 7:16, 동욱 : 확인
2026년 11월 30일 오후 11:58, 삼성카드 : 삼성1949승인 최*욱
8,900원 일시불
11/30 23:58 편의점
누적1,020,000원
2026년 12월 1일 오전 9:10, 삼성카드 : 삼성1949취소 최*욱
8,900원 일시불
12/01 09:10 편의점
2026년 12월 1일 오전 9:12, 삼성카드 : 이번 달 혜택 안내입니다
`;
const pc = `삼성카드 님과 카카오톡 대화
--------------- 2025년 12월 31일 수요일 ---------------
[삼성카드] [오후 11:50] 삼성1949승인 최*욱
120,000원 3개월
12/31 23:50 가전마트
--------------- 2026년 1월 1일 목요일 ---------------
[삼성카드] [오전 12:05] 삼성1949승인 최*욱
4,500원 일시불
01/01 00:05 카페
`;
const iphone = `2026. 3. 14. 오후 1:02, 삼성카드 : 삼성1949승인 최*욱
15,000원 일시불
03/14 13:02 김밥천국
누적300,000원
`;
const csv = `Date,User,Message
2026-10-05 12:30:00,"삼성카드","삼성1949승인 최*욱
21,000원 일시불
10/05 12:30 국밥집
누적99,000원"
2026-10-05 12:31:00,"동욱","ㅇㅋ"
`;

test('갤럭시 카톡 내보내기: 45일 지난 알림도 연도를 맞춰 모두 읽고, 일반 대화는 건너뛴다', () => {
  const r = importChat(empty(), android, now);
  assert.equal(r.found, 3); assert.equal(r.added, 3); assert.equal(r.failed, 0);
  const at = r.state.entries.map(e => e.at).sort();
  assert.deepEqual(at, ['2026-06-02T19:15', '2026-11-30T23:58', '2026-12-01T09:10']);
  const chicken = r.state.entries.find(e => e.merchant === '동네치킨')!;
  assert.equal(chicken.amount, 32000); assert.equal(chicken.person, '동욱'); assert.equal(chicken.status, 'pending');
  assert.ok(!chicken.raw.includes('확인'), '다음 사람의 대화가 알림 원문에 섞이지 않는다');
  assert.equal(r.state.entries.find(e => e.kind === 'refund')!.merchant, '편의점');
});
test('같은 파일을 다시 올리면 모두 중복으로 건너뛴다', () => {
  const once = importChat(empty(), android, now);
  const twice = importChat(once.state, android, now);
  assert.equal(twice.added, 0); assert.equal(twice.duplicate, 3); assert.equal(twice.state, once.state);
});
test('PC 내보내기: 날짜 구분선의 연도로 해를 넘긴 알림도 맞게 읽는다', () => {
  const r = importChat(empty(), pc, now);
  assert.equal(r.added, 2);
  assert.deepEqual(r.state.entries.map(e => e.at).sort(), ['2025-12-31T23:50', '2026-01-01T00:05']);
  assert.ok(r.state.entries.every(e => !e.raw.includes('---')));
});
test('아이폰 내보내기와 CSV 내보내기도 읽는다', () => {
  const a = importChat(empty(), iphone, now), b = importChat(empty(), csv, now);
  assert.equal(a.added, 1); assert.equal(a.state.entries[0].at, '2026-03-14T13:02'); assert.equal(a.state.entries[0].merchant, '김밥천국');
  assert.equal(b.added, 1); assert.equal(b.state.entries[0].merchant, '국밥집'); assert.equal(b.state.entries[0].amount, 21000);
  assert.ok(!b.state.entries[0].raw.includes('"'));
});
test('날짜 머리말 없이 여러 문자를 붙여넣으면 최근 45일 것만 읽는다', () => {
  const text = '[Web발신]\n삼성5814승인 오*정\n43,020원 일시불\n12/03 01:17 쿠팡\n누적1,101,319원\n\n[Web발신]\n삼성5814승인 오*정\n9,000원 일시불\n12/05 08:00 빵집\n누적1,110,319원';
  const r = importChat(empty(), text, now);
  assert.equal(r.added, 2); assert.ok(r.state.entries.every(e => e.person === '윤정'));
  assert.equal(chatChunks(text).length, 2);
});
test('공유 모드 한도를 넘으면 나머지는 다음에 가져오도록 남긴다', () => {
  const r = importChat(empty(), android, now, 2);
  assert.equal(r.added, 2); assert.equal(r.skipped, 1);
  assert.equal(importChat(r.state, android, now, 2).added, 1);
});
test('등록되지 않은 카드·해외 결제는 추가하지 않고 못 읽은 수로 센다', () => {
  const text = '2026년 12월 1일 오전 9:00, 삼성카드 : 삼성1234승인 홍*동\n5,000원 일시불\n12/01 09:00 가게\n2026년 12월 1일 오전 9:05, 삼성카드 : 삼성1949승인 최*욱\n10.00USD 일시불\n12/01 09:05 AMAZON';
  const r = importChat(empty(), text, now);
  assert.equal(r.found, 2); assert.equal(r.added, 0); assert.equal(r.failed, 2);
});

test('앱이 휴대폰에서 읽은 지난 문자는 받은 시각 기준으로 연도를 맞춰 넣는다', () => {
  const at = (s: string) => +new Date(s + '+09:00');
  const sms = [
    { text: '[Web발신]\n삼성5814승인 김*정\n45,000원 일시불\n01/15 12:30 소아과의원\n누적1,234,000원', at: at('2026-01-15T12:30:20') },
    { text: '[Web발신]\n삼성1949승인 최*욱\n13,900원 일시불\n12/31 23:50 황여사김밥', at: at('2025-12-31T23:50:40') },
    { text: '[Web발신]\n삼성1949승인 최*욱\n13,900원 일시불\n12/31 23:50 황여사김밥', at: at('2025-12-31T23:51:00') },
  ];
  const r = importMessages(empty(), sms, now);
  assert.deepEqual([r.found, r.added, r.duplicate, r.failed], [3, 2, 1, 0]);
  assert.deepEqual(r.state.entries.map(e => `${e.person} ${e.at} ${e.merchant} ${e.amount}`).sort(), ['동욱 2025-12-31T23:50 황여사김밥 13900', '윤정 2026-01-15T12:30 소아과의원 45000']);
  assert.equal(importMessages(r.state, sms, now).added, 0);
});

test('묶음 알림에 여러 건이 들어 있으면 모두 넣는다', () => {
  const text = '삼성1949승인 최*욱\n8,000원 일시불\n12/09 08:10 카페\n\n삼성1949승인 최*욱\n21,500원 일시불\n12/09 12:40 점심식당';
  const r = importMessages(empty(), [{ text, at: +now }], now);
  assert.equal(r.added, 2);
});
