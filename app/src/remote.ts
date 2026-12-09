import { isState, type Entry, type HouseholdState } from './household';

/** 부부 공유 서버(구글 시트 Apps Script) 연결 */
export interface RemoteConfig { url: string; token: string }
export interface Unparsed { key: string; at: string; user: string; source: string; raw: string; reason: string }
export interface Snapshot { rev: number; entries: Entry[]; unparsed: Unparsed[] }
export class ConflictError extends Error { constructor(public snapshot: Snapshot) { super('conflict'); } }

export const REMOTE_KEY = 'our-household-remote-v1';
export const REMOTE_CACHE_KEY = 'our-household-remote-cache-v1';

export function loadRemoteConfig(): RemoteConfig | null {
  try {
    const v = JSON.parse(localStorage.getItem(REMOTE_KEY) || 'null');
    return v && typeof v.url === 'string' && typeof v.token === 'string' ? v : null;
  } catch { return null; }
}
export function saveRemoteConfig(c: RemoteConfig | null) {
  if (c) localStorage.setItem(REMOTE_KEY, JSON.stringify(c)); else { localStorage.removeItem(REMOTE_KEY); localStorage.removeItem(REMOTE_CACHE_KEY); }
}
export function validRemoteUrl(url: string) {
  return /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url.trim());
}

function toSnapshot(data: unknown): Snapshot {
  const d = data as { rev?: unknown; entries?: unknown; unparsed?: unknown };
  const state = { version: 1, sample: false, entries: d.entries } as HouseholdState;
  if (typeof d.rev !== 'number' || !isState(state)) throw new Error('공유 서버의 기록 형식을 읽지 못했어요.');
  return { rev: d.rev, entries: state.entries, unparsed: Array.isArray(d.unparsed) ? d.unparsed as Unparsed[] : [] };
}

async function call(c: RemoteConfig, body: Record<string, unknown>): Promise<Snapshot> {
  let res: Response;
  // text/plain으로 보내야 Apps Script가 사전요청(CORS preflight) 없이 받는다
  try { res = await fetch(c.url.trim(), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ ...body, token: c.token.trim() }) }); }
  catch { throw new Error('공유 서버에 연결하지 못했어요. 인터넷 연결을 확인해주세요.'); }
  let data: { ok?: boolean; conflict?: boolean; error?: string };
  try { data = await res.json(); } catch { throw new Error('공유 서버 주소를 확인해주세요. (배포 주소가 /exec로 끝나야 해요)'); }
  if (data.conflict) throw new ConflictError(toSnapshot(data));
  if (!data.ok) throw new Error(data.error === '인증 실패' ? '공유 키가 맞지 않아요.' : `공유 서버 오류: ${data.error || '알 수 없음'}`);
  return toSnapshot(data);
}

export const fetchSnapshot = (c: RemoteConfig) => call(c, { op: 'list' });
export const dismissUnparsed = (c: RemoteConfig, key: string) => call(c, { op: 'dismiss', key });

/** 이전·다음 상태를 비교해 바뀐 기록만 보낸다 */
export function diff(prev: Entry[], next: Entry[]) {
  const before = new Map(prev.map(e => [e.id, JSON.stringify(e)]));
  const after = new Set(next.map(e => e.id));
  return {
    upserts: next.filter(e => before.get(e.id) !== JSON.stringify(e)),
    deletes: prev.filter(e => !after.has(e.id)).map(e => e.id),
  };
}
export function pushChanges(c: RemoteConfig, baseRev: number, prev: Entry[], next: Entry[]) {
  const { upserts, deletes } = diff(prev, next);
  return call(c, { op: 'commit', baseRev, upserts, deletes });
}
