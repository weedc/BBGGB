// Apps Script 서버(Code.gs)를 모의 시트 위에서 검증한다: node apps-script/test-gas.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createServer } from './gas-sandbox.mjs';

const { sheets, clock, post, postForm, APP, HOOK } = createServer();
sheets['26.12'].getRange(6, 10, 1, 6).setValues([['12.1', '기존 손입력', '생활비', '', 5000, '']]);
let n = 0; const ok = (name) => { n++; console.log('✔', name); };

// 인증
assert.equal(post({ op: 'list', token: 'x' }).ok, false);
assert.equal(post({ op: 'ingest', token: APP, text: '' }).ok, false, '앱 키로 수신 불가');
ok('키가 맞지 않으면 거절하고, 앱 키와 수신 키를 구분한다');

// 실제 형식 수신
let r = post({ op: 'ingest', token: HOOK, user: '동욱', source: 'kakao', text: '삼성카드 삼성1949승인 최*욱\n13,900원 일시불\n12/03 10:22 황여사김밥\n누적275,950원' });
assert.equal(r.ok, true); assert.equal(r.person, '동욱'); assert.equal(r.amount, 13900); assert.equal(r.merchant, '황여사김밥');
r = post({ op: 'ingest', token: HOOK, user: '윤정', source: 'sms', text: '[Web발신]\n삼성5814승인 오*정\n43,020원 일시불\n12/03 01:17 쿠팡\n누적1,101,319원' });
assert.equal(r.person, '윤정'); assert.equal(r.amount, 43020);
ok('카톡 알림(제목 포함)과 문자 실제 형식을 읽는다');
r = post({ op: 'ingest', token: HOOK, user: '윤정', source: 'sms', text: '[Web발신] 삼성5814승인 오*정 43,020원 일시불 12/03 01:17 쿠팡 누적1,101,319원' });
assert.equal(r.duplicate, true);
ok('같은 알림이 한 줄로 다시 와도 중복 저장하지 않는다');
r = postForm({ op: 'ingest', token: HOOK, user: '동욱', source: 'kakao', text: '삼성카드 삼성1949승인 최*욱\n13,900원 일시불\n12/03 10:22 황여사김밥\n누적275,950원' });
assert.equal(r.duplicate, true);
ok('MacroDroid 폼 형식(줄바꿈 포함)으로 보내도 같은 규칙으로 읽는다');
r = post({ op: 'ingest', token: HOOK, user: '윤정', source: 'sms', text: '[Web발신]\n국민행복카드 승인 12,000원 12/03 09:00 맘스마트' });
assert.equal(r.stored, 'failed');
let s = post({ op: 'list', token: APP });
assert.equal(s.entries.length, 2); assert.equal(s.unparsed.length, 1); assert(s.entries.every(e => e.status === 'pending'));
ok('읽지 못한 알림(바우처 등)은 임의 값 없이 수신실패로 보관한다');

// 확정 → 월별 탭
const kimbap = s.entries.find(e => e.merchant === '황여사김밥');
r = post({ op: 'commit', token: APP, baseRev: s.rev, upserts: [{ ...kimbap, category: '외식비', status: 'recorded' }], deletes: [] });
assert.equal(r.ok, true);
const row7 = sheets['26.12'].getRange(7, 10, 1, 6).getValues()[0];
assert.deepEqual(row7.slice(0, 5), ['12.3', '황여사김밥', '외식비', '', 13900]); assert(row7[5].includes('#' + kimbap.id.slice(0, 8)));
assert.deepEqual(sheets['26.12'].getRange(6, 10, 1, 3).getValues()[0], ['12.1', '기존 손입력', '생활비']);
ok('확정하면 26.12 탭 동욱 열의 다음 빈 줄에 기록하고 기존 손입력은 건드리지 않는다');

// 충돌
const stale = s.rev;
r = post({ op: 'commit', token: APP, baseRev: stale, upserts: [{ ...kimbap, category: '생활비', status: 'recorded' }], deletes: [] });
assert.equal(r.ok, false); assert.equal(r.conflict, true); assert.equal(r.entries.find(e => e.id === kimbap.id).category, '외식비');
ok('다른 휴대폰이 먼저 바꿨으면(rev 불일치) 덮어쓰지 않고 최신 기록을 돌려준다');

// 수정은 같은 줄, 개인돈 전환은 줄 삭제
s = r;
r = post({ op: 'commit', token: APP, baseRev: s.rev, upserts: [{ ...kimbap, category: '외식비', status: 'recorded', amount: 15000, memo: '점심' }], deletes: [] });
assert.deepEqual(sheets['26.12'].getRange(7, 10, 1, 5).getValues()[0], ['12.3', '황여사김밥(점심)', '외식비', '', 15000]);
assert.equal(sheets['26.12'].getRange(8, 10).getValue(), '');
r = post({ op: 'commit', token: APP, baseRev: r.rev, upserts: [{ ...kimbap, category: '외식비', status: 'recorded', amount: 15000, scope: 'personal' }], deletes: [] });
assert.deepEqual(sheets['26.12'].getRange(7, 10, 1, 6).getValues()[0], ['', '', '', '', '', '']);
ok('수정은 같은 줄을 고치고, 개인돈으로 바꾸면 그 줄을 비운다');

// 지원금·취소·삭제
const coupang = r.entries.find(e => e.merchant === '쿠팡');
r = post({ op: 'commit', token: APP, baseRev: r.rev, upserts: [{ ...coupang, category: '육아', status: 'recorded', subsidy: 20000, funding: 'first' }], deletes: [] });
const yRow = sheets['26.12'].getRange(6, 18, 1, 6).getValues()[0];
assert.equal(yRow[4], 23020); assert(yRow[5].includes('첫만남 20000원'));
const refund = { ...coupang, id: crypto.randomUUID(), kind: 'refund', amount: 3020, subsidy: 0, funding: '', originalId: coupang.id, category: '육아', status: 'recorded', fingerprint: undefined };
r = post({ op: 'commit', token: APP, baseRev: r.rev, upserts: [refund], deletes: [] });
assert.equal(sheets['26.12'].getRange(7, 18, 1, 6).getValues()[0][4], -3020);
r = post({ op: 'commit', token: APP, baseRev: r.rev, upserts: [], deletes: [refund.id] });
assert.equal(sheets['26.12'].getRange(7, 18).getValue(), ''); assert(!r.entries.some(e => e.id === refund.id));
ok('지원금은 자부담만 지출로 쓰고 비고에 남기며, 취소는 음수, 삭제하면 줄을 비운다');

// 손으로 고친 줄은 지우지 않음
sheets['26.12'].getRange(6, 23).setValue('손으로 고침');
r = post({ op: 'commit', token: APP, baseRev: r.rev, upserts: [], deletes: [coupang.id] });
assert.equal(sheets['26.12'].getRange(6, 19).getValue(), '쿠팡');
ok('비고 표식이 사라진(손으로 고친) 줄은 삭제·덮어쓰지 않는다');

// 검증
assert.throws(() => { throw new Error(post({ op: 'commit', token: APP, baseRev: r.rev, upserts: [{ id: 'x', person: '민준', merchant: 'a', amount: 1 }], deletes: [] }).error); }, /형식 오류/);
r = post({ op: 'list', token: APP });
r = post({ op: 'dismiss', token: APP, key: r.unparsed[0].key }); assert.equal(r.unparsed.length, 0);
ok('잘못된 기록은 거부하고, 읽지 못한 알림은 지울 수 있다');

// 오래된 알림·미등록 카드
clock.now = new Date('2027-03-01T00:00:00Z');
r = post({ op: 'ingest', token: HOOK, user: '동욱', source: 'kakao', text: '삼성1949승인 최*욱\n13,900원 일시불\n12/03 10:22 황여사김밥\n누적1원' });
assert.equal(r.stored, 'failed');
r = post({ op: 'ingest', token: HOOK, user: '동욱', source: 'kakao', text: '삼성1234승인 최*욱\n9,000원 일시불\n02/28 10:22 가게\n누적1원' });
assert.equal(r.stored, 'failed');
ok('45일 지난 알림과 등록되지 않은 카드는 받지 않는다');
console.log(`\n${n}개 서버 검증 통과`);
