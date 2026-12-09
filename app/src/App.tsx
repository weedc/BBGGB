import { ArrowDownLeft, ArrowUpRight, Baby, Check, ChevronDown, ChevronLeft, ChevronRight, Bus, Coffee, CreditCard, Download, FileText, Gift, Home, Landmark, List, MoreHorizontal, Plus, Popcorn, Receipt, Stethoscope, Utensils, Search, Settings, ShoppingBag, MessageSquare, BellRing, Trash2, Upload, Wallet, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { addNotification, CARDS, importChat, importMessages, type ChatImport, CATEGORIES, draftEntry, initialState, isState, koreaNow, net, originals, removeEntry, SAMSUNG_SAMPLES, saveEntry, sheetCsv, shiftMonth, STORAGE_KEY, totals, won, type Category, type Entry, type HouseholdState, type Person } from './household';
import { ConflictError, diff, dismissUnparsed, fetchSnapshot, loadRemoteConfig, pushChanges, REMOTE_CACHE_KEY, saveRemoteConfig, validRemoteUrl, type RemoteConfig, type Snapshot, type Unparsed } from './remote';
import { cardInbox, isApp } from './native';

function loadCache(): HouseholdState {
  try { const v = JSON.parse(localStorage.getItem(REMOTE_CACHE_KEY) || 'null'); if (isState(v)) return v; } catch { /* 캐시는 없어도 된다 */ }
  return { version: 1, sample: false, entries: [] };
}
/** 서버 기준 위에 이 기기에서 바꾼 내용을 다시 얹는다. 같은 기록을 양쪽에서 바꿨으면 null */
function rebase(base: Entry[], local: Entry[], server: Entry[]): Entry[] | null {
  const { upserts, deletes } = diff(base, local);
  const baseMap = new Map(base.map(e => [e.id, JSON.stringify(e)])), serverMap = new Map(server.map(e => [e.id, JSON.stringify(e)]));
  const touched = [...upserts.map(e => e.id), ...deletes];
  if (touched.some(id => baseMap.get(id) !== serverMap.get(id))) return null;
  const up = new Map(upserts.map(e => [e.id, e]));
  return [...upserts.filter(e => !serverMap.has(e.id)), ...server.filter(e => !deletes.includes(e.id)).map(e => up.get(e.id) || e)];
}
function syncTime() { return koreaNow().slice(11, 16); }

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { data: initialState(), broken: false };
    const parsed = JSON.parse(raw);
    if (!isState(parsed)) throw Error('invalid data');
    return { data: parsed, broken: false };
  } catch { return { data: { version: 1, sample: false, entries: [] } as HouseholdState, broken: true }; }
}
function download(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type })), a = document.createElement('a');
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function displayDate(at: string) { return `${Number(at.slice(5, 7))}.${Number(at.slice(8, 10))} · ${at.slice(11, 16)}`; }
const CATEGORY_ICON: Record<Category, typeof ShoppingBag> = { 생활비: ShoppingBag, 육아: Baby, 외식비: Utensils, 교통: Bus, 공과금: Receipt, 의료: Stethoscope, 여가: Popcorn, 경조비: Gift, 기타: MoreHorizontal, 금융: Landmark };

function Avatar({ person, small = false }: { person: Person; small?: boolean }) {
  return <span className={`avatar ${person === '윤정' ? 'lavender' : ''} ${small ? 'small' : ''}`} aria-label={person}>{person.slice(0, 1)}</span>;
}
function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return <div className="month-picker"><button aria-label="이전 달" onClick={() => onChange(shiftMonth(month, -1))}><ChevronLeft size={16} /></button><span>{month.slice(0, 4)}년 {Number(month.slice(5))}월</span><button aria-label="다음 달" onClick={() => onChange(shiftMonth(month, 1))}><ChevronRight size={16} /></button></div>;
}
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement, overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    (ref.current?.querySelector<HTMLElement>('input,select,textarea') || ref.current?.querySelector<HTMLElement>('button'))?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab') return;
      const focusable = [...(ref.current?.querySelectorAll<HTMLElement>('button,input,select,textarea,summary,a[href]') || [])].filter(x => !(x as HTMLButtonElement).disabled && !x.closest('details:not([open]) :not(summary)'));
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = overflow; before?.focus(); };
  }, []);
  return <div className="sheet-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section ref={ref} className="sheet" role="dialog" aria-modal="true" aria-label={title}><div className="sheet-heading"><h2>{title}</h2><button className="icon-button" aria-label="닫기" onClick={onClose}><X size={21} /></button></div>{children}</section></div>;
}

function EntryForm({ entry, entries, compact = false, onSave, onDelete }: { entry: Entry; entries: Entry[]; compact?: boolean; onSave: (e: Entry) => boolean; onDelete?: () => void }) {
  const [draft, setDraft] = useState({ ...entry });
  const [error, setError] = useState('');
  const [amountText, setAmountText] = useState(entry.amount ? String(entry.amount) : '');
  const [saving, setSaving] = useState(false);
  const patch = <K extends keyof Entry>(key: K, value: Entry[K]) => setDraft(d => ({ ...d, [key]: value }));
  const candidates = draft.kind === 'refund' ? originals(entries, { ...draft, amount: Number(amountText) }) : [];
  function submit(e: React.FormEvent) {
    e.preventDefault(); if (saving) return;
    const amount = Number(amountText), next = { ...draft, amount };
    if (!draft.merchant.trim() || !Number.isSafeInteger(amount) || amount <= 0) { setError('내용과 올바른 금액을 입력해주세요.'); return; }
    if (!draft.category) { setError('어떤 지출인지 골라주세요.'); return; }
    setSaving(true);
    if (!onSave(next)) setSaving(false);
  }
  const editFields = <><label className="field-label">어디에 썼나요?<input value={draft.merchant} onChange={e => patch('merchant', e.target.value)} placeholder="가게 이름이나 지출 내용" maxLength={180} autoComplete="off" /></label><label className="field-label">금액<div className={`amount-input ${compact ? '' : 'large'}`}><input type="text" inputMode="numeric" aria-label="금액" placeholder="0" value={amountText} onChange={e => { setAmountText(e.target.value.replace(/[^0-9]/g, '')); setError(''); }} /><span>원</span></div></label></>;
  return <form className={`entry-form ${compact ? 'compact' : ''}`} onSubmit={submit}>
    {compact ? <><div className="pending-purchase"><div><div className="purchase-name">{draft.merchant}</div><div className="purchase-meta"><Avatar person={draft.person} small />{draft.person}<span>·</span>{displayDate(draft.at)}{draft.kind === 'refund' && <span className="refund-badge">취소</span>}</div></div><div className="purchase-amount">{won(entry.amount)}</div></div></> : editFields}
    {draft.kind === 'refund' && <label className="field-label">어떤 결제를 취소했나요?<select value={draft.originalId} onChange={e => { const original = entries.find(x => x.id === e.target.value); setDraft(d => ({ ...d, originalId: e.target.value, ...(original ? { category: original.category, scope: original.scope, funding: original.funding } : {}) })); }}><option value="">원래 결제 선택</option>{candidates.map(e => <option key={e.id} value={e.id}>{displayDate(e.at)} · {e.merchant} · {won(e.amount)}</option>)}</select>{!candidates.length && <span className="field-hint">카드·가맹점이 같은 원결제를 먼저 기록해주세요.</span>}</label>}
    <fieldset className="category-fieldset"><legend>어떤 지출인가요?</legend><div className="category-chips">{CATEGORIES.map(c => { const CIcon = CATEGORY_ICON[c]; return <button type="button" key={c} className={`category-chip cat-${c} ${draft.category === c ? 'selected' : ''}`} aria-pressed={draft.category === c} onClick={() => { patch('category', c); setError(''); }}><CIcon size={17} strokeWidth={1.9} aria-hidden="true" /><span>{c}</span></button>; })}</div></fieldset>
    <details className="extra-details"><summary>메모·개인돈·지원금 <ChevronDown size={14} /></summary><div className="extra-content"><label className="field-label">메모 <span className="optional">선택</span><input value={draft.memo} onChange={e => patch('memo', e.target.value)} placeholder="기저귀, 물티슈 등" maxLength={500} /></label><fieldset className="category-fieldset"><legend>누가 부담하나요?</legend><div className="segmented"><button type="button" className={draft.scope === 'shared' ? 'selected' : ''} onClick={() => patch('scope', 'shared')}>우리돈</button><button type="button" className={draft.scope === 'personal' ? 'selected' : ''} onClick={() => patch('scope', 'personal')}>개인돈</button></div></fieldset><div className="form-grid"><label className="field-label">결제자<select value={draft.person} onChange={e => { const person = e.target.value as Person; setDraft(d => ({ ...d, person, card: d.card === 'cash' ? 'cash' : CARDS.find(c => c.person === person)!.last4 })); }}><option>동욱</option><option>윤정</option></select></label><label className="field-label">카드·결제 수단<select value={draft.card} onChange={e => patch('card', e.target.value)}><option value="cash">현금·계좌이체</option>{CARDS.filter(c => c.person === draft.person).map(c => <option key={c.last4} value={c.last4}>{c.label}</option>)}<option value="voucher">바우처 카드</option></select></label></div><label className="field-label">사용한 지원금<select value={draft.funding} onChange={e => patch('funding', e.target.value as Entry['funding'])}><option value="">사용 안 함</option><option value="first">첫만남이용권</option><option value="voucher">그 외 바우처</option></select></label><label className="field-label">{draft.kind === 'refund' ? '지원금으로 돌려받은 금액' : '지원금으로 결제한 금액'}<input aria-label="지원금액" inputMode="numeric" type="number" min="0" step="1" value={draft.subsidy} onChange={e => patch('subsidy', Number(e.target.value))} /></label>{draft.subsidy > 0 && <div className="subsidy-note">우리돈에서 나간 금액 <strong>{won(Number(amountText) - draft.subsidy)}</strong></div>}</div></details>
    <details className="extra-details"><summary>날짜·결제정보 수정 <ChevronDown size={14} /></summary><div className="extra-content">{compact && editFields}<label className="field-label">날짜·시간<input type="datetime-local" value={draft.at} onChange={e => patch('at', e.target.value)} /></label>{draft.raw && <div className="raw-message"><span>받은 알림</span><pre>{draft.raw}</pre></div>}</div></details>
    {error && <p className="form-error" role="alert">{error}</p>}
    <button type="submit" className="primary-button" disabled={saving}>{saving ? '기록 중…' : entry.kind === 'refund' ? '취소 내역 기록하기' : entry.status === 'recorded' ? '수정하기' : '기록하기'}{!saving && <Check size={18} />}</button>
    {onDelete && <button className="subtle-button delete-entry" type="button" onClick={onDelete}>{entry.status === 'pending' ? '이 내역 제외하기' : <><Trash2 size={13} />내역 삭제</>}</button>}
  </form>;
}

function TransactionRow({ entry, onClick }: { entry: Entry; onClick: () => void }) {
  const Icon = (entry.category && CATEGORY_ICON[entry.category as Category]) || Wallet;
  return <button type="button" className="transaction-row" onClick={onClick} aria-label={`${entry.merchant} ${won(entry.amount)} 상세`}><span className={`transaction-icon cat-${entry.category || 'none'}`}><Icon size={18} strokeWidth={1.7} /></span><span className="transaction-description"><strong>{entry.merchant}</strong><small>{entry.person} · {entry.category}{entry.scope === 'personal' ? ' · 개인' : ''}{entry.kind === 'refund' ? ' · 취소' : ''}</small></span><span className={`transaction-money ${entry.kind === 'refund' ? 'refund' : ''}`}><strong>{entry.kind === 'refund' ? '−' : ''}{won(entry.amount)}</strong><small>{displayDate(entry.at)}</small></span></button>;
}

export default function App() {
  const [remote, setRemote] = useState<RemoteConfig | null>(loadRemoteConfig);
  const remoteRef = useRef(remote); remoteRef.current = remote;
  const loaded = useMemo(() => remote ? { data: loadCache(), broken: false } : loadState(), []);
  const [state, setState] = useState(loaded.data), stateRef = useRef(state);
  const [storageBlocked, setStorageBlocked] = useState(loaded.broken);
  const serverRef = useRef<Entry[]>(loaded.data.entries), revRef = useRef(-1);
  const queue = useRef(Promise.resolve()), inFlight = useRef(0);
  const [sync, setSync] = useState<{ status: 'idle' | 'syncing' | 'error'; at?: string; error?: string }>({ status: remote ? 'syncing' : 'idle' });
  const [unparsed, setUnparsed] = useState<Unparsed[]>([]);
  const [unparsedOpen, setUnparsedOpen] = useState(false);
  const [connectForm, setConnectForm] = useState({ url: '', token: '' }), [connecting, setConnecting] = useState(false);
  const dismissAfterSave = useRef('');
  const [view, setView] = useState<'home' | 'history'>('home');
  const [month, setMonth] = useState(state.sample ? '2026-12' : koreaNow().slice(0, 7));
  const [person, setPerson] = useState<Person>('동욱');
  const [filter, setFilter] = useState<'전체' | Person>('전체');
  const [query, setQuery] = useState('');
  const [editor, setEditor] = useState<Entry | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false), [rawOpen, setRawOpen] = useState(false);
  const [raw, setRaw] = useState(''), [rawError, setRawError] = useState('');
  const [chatOpen, setChatOpen] = useState(false), [chatText, setChatText] = useState(''), [chatName, setChatName] = useState(''), [chatResult, setChatResult] = useState<ChatImport | null>(null), [chatError, setChatError] = useState('');
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [phone, setPhone] = useState<{ listener: boolean; sms: boolean } | null>(null), [smsBusy, setSmsBusy] = useState(false);
  const pulling = useRef(false), pullRef = useRef(() => {});
  /** 앱이 휴대폰 알림에서 모아둔 삼성카드 알림을 가계부에 넣는다 */
  async function pullPhone() {
    if (!isApp || pulling.current) return;
    if (remoteRef.current && revRef.current < 0) return; // 서버 기록을 먼저 받은 뒤에 넣는다
    pulling.current = true;
    try {
      const { items } = await cardInbox.pending();
      if (!items.length) return;
      const r = importMessages(stateRef.current, items, new Date(), remoteRef.current ? 300 : Infinity);
      if (r.added && !commit(r.state)) return;
      if (!r.skipped) await cardInbox.clear({ count: items.length });
      if (r.added) { setView('home'); setNotice({ text: `카드 알림 ${r.added}건이 확인함에 들어왔어요` }); }
    } catch { /* 다음에 다시 시도 */ } finally { pulling.current = false; }
  }
  pullRef.current = pullPhone;
  async function refreshPhone() { if (isApp) try { setPhone(await cardInbox.status()); } catch { /* 무시 */ } }
  useEffect(() => {
    if (!isApp) return;
    const onVisible = () => { if (document.visibilityState === 'visible') { pullRef.current(); refreshPhone(); } };
    const handle = cardInbox.addListener('cardNotification', () => pullRef.current());
    document.addEventListener('visibilitychange', onVisible);
    refreshPhone();
    return () => { document.removeEventListener('visibilitychange', onVisible); handle.then(h => h.remove()).catch(() => {}); };
  }, []);
  useEffect(() => { pullRef.current(); }, [sync.at]);
  async function importSms() {
    if (smsBusy) return;
    setSmsBusy(true);
    try {
      const { items } = await cardInbox.readSms({ days: 400 });
      const r = importMessages(stateRef.current, items, new Date(), remoteRef.current ? 300 : Infinity);
      if (r.added && !commit(r.state)) return;
      refreshPhone();
      setNotice({ text: !r.found ? '휴대폰에서 삼성카드 문자를 찾지 못했어요' : r.added ? `지난 카드 문자 ${r.added}건을 가져왔어요${r.skipped ? ' · 한 번 더 누르면 나머지를 가져와요' : ''}` : `새로 넣을 문자가 없어요 (이미 있음 ${r.duplicate}건${r.failed ? `, 못 읽음 ${r.failed}건` : ''})` });
      if (r.added) { setSettingsOpen(false); setView('home'); }
    } catch (e) { setNotice({ text: (e as Error).message || '문자를 읽지 못했어요' }); refreshPhone(); }
    finally { setSmsBusy(false); }
  }
  useEffect(() => { if (!notice) return; const timer = setTimeout(() => setNotice(null), notice.undo ? 9000 : 4500); return () => clearTimeout(timer); }, [notice]);
  function applySnapshot(snap: Snapshot) {
    serverRef.current = snap.entries; revRef.current = snap.rev; setUnparsed(snap.unparsed);
    const next = { version: 1 as const, sample: false, entries: snap.entries };
    stateRef.current = next; setState(next);
    try { localStorage.setItem(REMOTE_CACHE_KEY, JSON.stringify(next)); } catch { /* 캐시 실패는 무시 */ }
    setSync({ status: 'idle', at: syncTime() });
  }
  /** 이 기기에서 바꾼 내용을 서버에 순서대로 보낸다. 다른 휴대폰이 먼저 바꿨으면 겹치지 않는 한 다시 얹어 보낸다. */
  function pushRemote() {
    inFlight.current++; setSync(s => ({ ...s, status: 'syncing' }));
    queue.current = queue.current.then(async () => {
      const cfg = remoteRef.current; if (!cfg) return;
      for (let attempt = 0; attempt < 3; attempt++) {
        const target = stateRef.current;
        try {
          const snap = await pushChanges(cfg, revRef.current, serverRef.current, target.entries);
          if (stateRef.current === target) applySnapshot(snap);
          else { serverRef.current = snap.entries; revRef.current = snap.rev; setUnparsed(snap.unparsed); }
          return;
        } catch (e) {
          if (e instanceof ConflictError) {
            const merged = rebase(serverRef.current, stateRef.current.entries, e.snapshot.entries);
            serverRef.current = e.snapshot.entries; revRef.current = e.snapshot.rev;
            if (!merged) { applySnapshot(e.snapshot); setNotice({ text: '다른 휴대폰에서 같은 내역을 먼저 바꿨어요. 최신 기록을 불러왔으니 다시 확인해주세요.' }); return; }
            const next = { ...stateRef.current, entries: merged }; stateRef.current = next; setState(next);
            continue;
          }
          setSync({ status: 'error', error: (e as Error).message }); setNotice({ text: `공유 저장에 실패했어요. ${(e as Error).message}` });
          applyFallback(); return;
        }
      }
    }).finally(() => { inFlight.current--; });
  }
  /** 서버 저장 실패 시 마지막으로 서버가 확인한 기록으로 되돌린다 */
  function applyFallback() {
    const back = { version: 1 as const, sample: false, entries: serverRef.current }; stateRef.current = back; setState(back);
  }
  async function refreshRemote(quiet = true) {
    const cfg = remoteRef.current; if (!cfg || inFlight.current) return;
    try {
      const snap = await fetchSnapshot(cfg);
      const pending = diff(serverRef.current, stateRef.current.entries);
      if (inFlight.current || pending.upserts.length || pending.deletes.length) return;
      if (snap.rev !== revRef.current || !quiet) applySnapshot(snap); else setSync({ status: 'idle', at: syncTime() });
    } catch (e) { setSync({ status: 'error', error: (e as Error).message }); if (!quiet) setNotice({ text: (e as Error).message }); }
  }
  useEffect(() => {
    if (!remote) return;
    refreshRemote(false);
    const timer = setInterval(() => { if (document.visibilityState !== 'hidden') refreshRemote(); }, 20000);
    const onVisible = () => { if (document.visibilityState === 'visible') refreshRemote(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [remote]);
  async function connect() {
    const cfg = { url: connectForm.url.trim(), token: connectForm.token.trim() };
    if (!validRemoteUrl(cfg.url)) { setNotice({ text: '서버 주소는 https://script.google.com/macros/s/…/exec 형식이어야 해요.' }); return; }
    if (!cfg.token) { setNotice({ text: '공유 키를 입력해주세요.' }); return; }
    setConnecting(true);
    try {
      let snap = await fetchSnapshot(cfg);
      const local = state.sample || storageBlocked ? [] : state.entries;
      if (!snap.entries.length && local.length && window.confirm(`이 기기의 기록 ${local.length}건을 공유 서버로 올릴까요?`)) snap = await pushChanges(cfg, snap.rev, [], local);
      saveRemoteConfig(cfg); setRemote(cfg); setStorageBlocked(false); applySnapshot(snap);
      setSettingsOpen(false); setView('home'); setMonth(koreaNow().slice(0, 7)); setNotice({ text: '부부 공유를 연결했어요' });
    } catch (e) { setNotice({ text: (e as Error).message }); }
    setConnecting(false);
  }
  function disconnect() {
    if (!window.confirm('이 기기에서 공유 연결을 끊을까요? 서버 기록은 지워지지 않아요.')) return;
    saveRemoteConfig(null); setRemote(null); setUnparsed([]); setSync({ status: 'idle' });
    const local = loadState(); stateRef.current = local.data; setState(local.data); setStorageBlocked(local.broken);
    setSettingsOpen(false); setNotice({ text: '공유 연결을 끊었어요. 이 기기 기록으로 돌아왔어요.' });
  }
  async function dismiss(key: string) {
    const cfg = remoteRef.current; if (!cfg) return;
    try { const snap = await dismissUnparsed(cfg, key); serverRef.current = snap.entries; revRef.current = snap.rev; setUnparsed(snap.unparsed); }
    catch (e) { setNotice({ text: (e as Error).message }); }
  }
  function commit(next: HouseholdState, replaceBroken = false) {
    if (remoteRef.current) {
      const shared = { ...next, sample: false }; stateRef.current = shared; setState(shared);
      try { localStorage.setItem(REMOTE_CACHE_KEY, JSON.stringify(shared)); } catch { /* 캐시 실패는 무시 */ }
      pushRemote(); return true;
    }
    if (storageBlocked && !replaceBroken) { setNotice({ text: '저장된 자료를 읽지 못했어요. 설정에서 원본을 백업한 뒤 새로 시작해주세요.' }); return false; }
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); }
    catch { setNotice({ text: '이 기기에 저장하지 못했어요. 저장 공간과 브라우저 설정을 확인해주세요.' }); return false; }
    stateRef.current = next; setState(next); if (replaceBroken) setStorageBlocked(false); return true;
  }
  function save(entry: Entry) {
    try { const next = saveEntry(stateRef.current, entry); if (!commit(next)) return false; if (dismissAfterSave.current) { dismiss(dismissAfterSave.current); dismissAfterSave.current = ''; } setEditor(null); setMonth(entry.at.slice(0, 7)); if (entry.status !== 'recorded') setView('home'); setNotice({ text: entry.status === 'recorded' ? '수정했어요' : '기록했어요' }); return true; }
    catch (e) { setNotice({ text: (e as Error).message }); return false; }
  }
  function remove(entry: Entry) {
    try {
      if (!commit(removeEntry(stateRef.current, entry.id))) return;
      setEditor(null); setNotice({ text: entry.status === 'pending' ? '내역을 제외했어요' : '내역을 삭제했어요', undo: () => { if (!stateRef.current.entries.some(x => x.id === entry.id)) commit({ ...stateRef.current, entries: [entry, ...stateRef.current.entries] }); setNotice(null); } });
    } catch (e) { setNotice({ text: (e as Error).message }); }
  }
  const summary = useMemo(() => totals(state.entries, month), [state, month]);
  const pending = state.entries.filter(e => e.status === 'pending' && e.at.startsWith(month)).sort((a, b) => a.at.localeCompare(b.at));
  const records = state.entries.filter(e => e.status === 'recorded' && e.at.startsWith(month)).sort((a, b) => b.at.localeCompare(a.at));
  const filtered = records.filter(e => (filter === '전체' || e.person === filter) && (!query.trim() || `${e.merchant} ${e.category} ${e.memo}`.includes(query.trim())));
  const categoryTotals = CATEGORIES.map(category => ({ category, amount: records.filter(e => e.scope === 'shared' && e.category === category).reduce((n, e) => n + net(e), 0) })).sort((a, b) => b.amount - a.amount);
  function reset(sample: boolean) {
    if (!window.confirm(sample ? '현재 이 기기의 기록을 예시 데이터로 바꿀까요? 필요한 기록은 먼저 백업해주세요.' : '현재 이 기기의 기록을 비우고 시작할까요? 필요한 기록은 먼저 백업해주세요.')) return;
    if (commit(sample ? initialState() : { version: 1, sample: false, entries: [] }, true)) { setSettingsOpen(false); setView('home'); setMonth(sample ? '2026-12' : koreaNow().slice(0, 7)); setNotice({ text: sample ? '예시 데이터로 돌아왔어요' : '빈 가계부로 시작해요' }); }
  }
  async function restore(file?: File) {
    if (!file) return;
    try {
      if (file.size > 5e6) throw Error('5MB 이하의 백업 파일을 선택해주세요.');
      const next = JSON.parse(await file.text()); if (!isState(next)) throw Error('이 앱에서 내보낸 백업 파일을 선택해주세요.');
      if (!window.confirm('이 기기의 기록을 백업 파일 내용으로 바꿀까요?')) return;
      if (commit(next, true)) { setSettingsOpen(false); setMonth(next.entries[0]?.at.slice(0, 7) || koreaNow().slice(0, 7)); setNotice({ text: '백업을 불러왔어요' }); }
    } catch (e) { setNotice({ text: (e as Error).message }); }
    if (importRef.current) importRef.current.value = '';
  }
  return <>
    {remote ? <div className={`device-notice ${sync.status === 'error' ? 'error' : 'shared'}`}>{sync.status === 'error' ? '공유 저장 오류' : sync.status === 'syncing' ? '동기화 중…' : '부부 공유 중'}{sync.at && <><span>·</span>마지막 동기화 {sync.at}</>}</div>
      : <div className={`device-notice ${state.sample ? 'sample' : ''}`}>{state.sample ? '샘플 미리보기' : '이 기기에 저장 중'}<span>·</span>부부 공유·자동 수집은 연결 전이에요</div>}
    <header className="app-header"><a className="wordmark" href="#" onClick={e => { e.preventDefault(); setView('home'); }}>우리집 가계부</a><div className="header-right"><span className="couple-avatars"><Avatar person="동욱" /><Avatar person="윤정" /></span><button className="icon-button settings-button" aria-label="설정" onClick={() => setSettingsOpen(true)}><Settings size={19} strokeWidth={1.6} /></button></div></header>
    <main className="app-main">
      {storageBlocked && <div className="storage-error" role="alert">기존 자료를 읽지 못해 덮어쓰기를 멈췄어요. 설정에서 원본을 백업해주세요.</div>}
      {view === 'home' ? <>
        <section className="summary-card card"><MonthPicker month={month} onChange={setMonth} /><p className="summary-label">우리집에서 쓴 돈</p><div className="summary-amount">{summary.cash.toLocaleString('ko-KR')}<span>원</span></div><div className="member-totals"><span><span className="person-dot" />동욱 <strong>{won(summary.people.동욱)}</strong></span><span><span className="person-dot purple" />윤정 <strong>{won(summary.people.윤정)}</strong></span></div>{summary.support !== 0 && <p className="support-summary">지원금으로 결제한 금액 <strong>{won(summary.support)}</strong></p>}</section>
        {unparsed.length > 0 && <button type="button" className="card unparsed-card" onClick={() => setUnparsedOpen(true)}><FileText size={17} /><span>읽지 못한 알림 <strong>{unparsed.length}건</strong></span><ChevronRight size={15} /></button>}
        {pending.length ? <section className="review-card card"><div className="section-heading review-heading"><h2><span className="pending-dot" />이 내역만 확인해주세요</h2><span className="count-pill">{pending.length}건</span></div><EntryForm key={pending[0].id} entry={pending[0]} entries={state.entries} compact onSave={save} onDelete={() => remove(pending[0])} /></section> : <section className="card all-done"><span className="done-check"><Check size={20} /></span><div><strong>모두 정리됐어요</strong><p>새 결제가 들어오면 여기에 보여드릴게요.</p></div></section>}
        <div className="section-heading"><h2>최근 내역</h2><button className="text-button" onClick={() => setView('history')}>전체 보기<ChevronRight size={13} /></button></div><section className="card transaction-list">{records.slice(0, 4).map(e => <TransactionRow key={e.id} entry={e} onClick={() => setEditor(e)} />)}{!records.length && <div className="empty-state"><Wallet size={24} strokeWidth={1.4} /><strong>아직 기록된 지출이 없어요</strong><span>아래 추가 버튼으로 첫 내역을 적어보세요.</span></div>}</section><div className="home-footnote"><Wallet size={12} />우리돈 기준 · 개인돈과 확인 중인 내역은 제외돼요</div>
      </> : <>
        <div className="page-title-row"><div><p className="eyebrow">차곡차곡 모은 우리 기록</p><h1>지출 내역</h1></div><button className="icon-button" aria-label="이번 달 엑셀용 CSV 내보내기" onClick={() => download(`우리집_가계부_${month}.csv`, sheetCsv(state.entries, month), 'text/csv;charset=utf-8')}><Download size={19} /></button></div><MonthPicker month={month} onChange={setMonth} /><div className="history-toolbar"><div className="filter-chips">{(['전체', '동욱', '윤정'] as const).map(p => <button key={p} className={filter === p ? 'selected' : ''} onClick={() => setFilter(p)}>{p}</button>)}</div><label className="search-box"><Search size={16} /><input aria-label="내역 검색" placeholder="내역 검색" value={query} onChange={e => setQuery(e.target.value)} /></label></div><p className="result-count">{filtered.length}건<span>개인돈도 함께 보여드려요</span></p><section className="card transaction-list">{filtered.map(e => <TransactionRow key={e.id} entry={e} onClick={() => setEditor(e)} />)}{!filtered.length && <div className="empty-state"><Search size={25} strokeWidth={1.4} /><strong>해당하는 내역이 없어요</strong><span>다른 달이나 검색어로 찾아보세요.</span></div>}</section><section className="category-analysis"><div className="section-heading"><h2>이번 달 어디에 썼을까요?</h2><span className="count-pill">우리돈</span></div><div className="card category-summary">{categoryTotals.map(c => { const CIcon = CATEGORY_ICON[c.category]; return <div key={c.category} className={`category-row cat-${c.category} ${c.amount ? '' : 'zero'}`}><span className="category-badge"><CIcon size={15} strokeWidth={1.9} /></span><div className="category-body"><div className="category-stat"><span>{c.category}</span><strong>{won(c.amount)}</strong></div><div className="category-bar"><i style={{ width: `${Math.max(0, Math.min(100, c.amount / (summary.cash || 1) * 100))}%` }} /></div></div></div>; })}</div></section>
      </>}
    </main>
    <nav className="bottom-navigation" aria-label="주요 메뉴"><div><button className={view === 'home' && !editor ? 'active' : ''} onClick={() => { setView('home'); setEditor(null); }}><Home size={22} strokeWidth={1.7} /><span>홈</span></button><button className={view === 'history' && !editor ? 'active' : ''} onClick={() => { setView('history'); setEditor(null); }}><List size={23} strokeWidth={1.7} /><span>내역</span></button><button className={editor ? 'active' : ''} onClick={() => setEditor(draftEntry(person))}><span className="add-icon"><Plus size={19} strokeWidth={1.7} /></span><span>추가</span></button></div></nav>
    {editor && <Sheet title={editor.status === 'recorded' ? '내역 수정하기' : '직접 기록하기'} onClose={() => { dismissAfterSave.current = ''; setEditor(null); }}><EntryForm key={editor.id} entry={editor} entries={state.entries} onSave={save} onDelete={state.entries.some(e => e.id === editor.id) ? () => remove(editor) : undefined} /></Sheet>}
    {settingsOpen && <Sheet title="우리집 설정" onClose={() => setSettingsOpen(false)}><div className="settings-couple"><Avatar person="동욱" /><span>동욱과 윤정의 가계부</span><Avatar person="윤정" /></div><label className="field-label">직접 입력할 때 기본 결제자<select value={person} onChange={e => setPerson(e.target.value as Person)}><option>동욱</option><option>윤정</option></select></label>
      <div className="settings-section"><h3>부부 공유</h3>{remote ? <><div className="card-info"><Check size={17} /><span>구글 시트 공유 서버에 연결됨</span><small>{sync.status === 'error' ? '오류' : sync.at ? `${sync.at} 동기화` : '동기화 중'}</small></div>{sync.status === 'error' && <p className="form-error">{sync.error}</p>}<p className="settings-note">두 휴대폰이 같은 기록을 봐요. 확정한 우리돈 내역은 가계부 시트의 월별 탭에도 자동으로 적혀요.</p><button className="settings-row" onClick={() => refreshRemote(false)}><Download size={17} /><span>지금 새로고침</span><ChevronRight size={15} /></button><button className="subtle-button" onClick={disconnect}>이 기기에서 연결 끊기</button></>
        : <><p className="settings-note">현재 기록은 이 브라우저에만 저장돼요. 구글 시트 공유 서버를 연결하면 두 휴대폰이 같은 기록을 보고, 카드 알림도 자동으로 들어와요.</p><label className="field-label">서버 주소<input value={connectForm.url} onChange={e => setConnectForm(f => ({ ...f, url: e.target.value }))} placeholder="https://script.google.com/macros/s/…/exec" autoComplete="off" inputMode="url" /></label><label className="field-label">공유 키<input value={connectForm.token} onChange={e => setConnectForm(f => ({ ...f, token: e.target.value }))} placeholder="setup 실행 로그의 APP_TOKEN" autoComplete="off" type="password" /></label><button className="primary-button" disabled={connecting} onClick={connect}>{connecting ? '연결 중…' : '연결하기'}</button></>}</div>
      {isApp && <div className="settings-section"><h3>휴대폰에서 자동으로 가져오기</h3><button className="settings-row" onClick={() => cardInbox.openListenerSettings()}><BellRing size={17} /><span>카드 알림 자동 수집</span><small className={`phone-state ${phone?.listener ? 'on' : ''}`}>{phone?.listener ? '켜짐' : '꺼짐 · 눌러서 켜기'}</small></button><button className="settings-row" disabled={smsBusy} onClick={importSms}><MessageSquare size={17} /><span>{smsBusy ? '문자 읽는 중…' : '휴대폰의 지난 카드 문자 가져오기'}</span><ChevronRight size={15} /></button><p className="settings-note">자동 수집을 켜두면 카톡·문자·카드앱으로 오는 삼성카드 알림이 앱을 열 때 ‘확인할 거래’로 들어와요. 지난 문자는 최근 1년 치를 읽어요. 카톡 알림톡으로만 받은 지난 내역은 카톡이 막아둬서 못 읽어요.</p></div>}<div className="settings-section"><h3>카드 알림</h3>{CARDS.map(c => { const last = state.entries.filter(e => e.card === c.last4 && e.raw).sort((a, b) => b.at.localeCompare(a.at))[0]; return <div key={c.last4} className="card-info"><CreditCard size={17} /><span>{c.person} · {c.label}</span><small>{!remote ? '연결 전' : last ? `마지막 알림 ${displayDate(last.at)}` : '알림 기다리는 중'}</small></div>; })}{remote && <p className="settings-note">알림이 들어오지 않으면 휴대폰 자동화(MacroDroid·단축어) 설정을 확인해주세요.</p>}<button className="settings-row" onClick={() => { setSettingsOpen(false); setRawOpen(true); }}><FileText size={17} /><span>받은 카드 알림 붙여넣기</span><ChevronRight size={15} /></button><button className="settings-row" onClick={() => { setSettingsOpen(false); setChatResult(null); setChatError(''); setChatOpen(true); }}><Upload size={17} /><span>지난 카드 알림 한꺼번에 가져오기</span><ChevronRight size={15} /></button></div>
      <div className="settings-section"><h3>기록 보관하기</h3><button className="settings-row" onClick={() => download(`우리집_가계부_백업_${koreaNow().slice(0, 10)}.json`, storageBlocked ? localStorage.getItem(STORAGE_KEY) || '{}' : JSON.stringify(state, null, 2))}><Download size={17} /><span>전체 기록 백업</span><ChevronRight size={15} /></button>{!remote && <><button className="settings-row" onClick={() => importRef.current?.click()}><Upload size={17} /><span>백업 불러오기</span><ChevronRight size={15} /></button><input ref={importRef} type="file" accept=".json,application/json" hidden onChange={e => restore(e.target.files?.[0])} /></>}<button className="settings-row" onClick={() => download(`우리집_가계부_${month}.csv`, sheetCsv(state.entries, month), 'text/csv;charset=utf-8')}><FileText size={17} /><span>이번 달 엑셀용 CSV</span><ChevronRight size={15} /></button></div>
      {!remote && <div className="settings-section"><h3>새로 시작하기</h3><button className="settings-row" onClick={() => reset(false)}><Trash2 size={17} /><span>기록 비우고 시작</span><ChevronRight size={15} /></button><button className="subtle-button" onClick={() => reset(true)}>예시 데이터 다시 보기</button></div>}</Sheet>}
    {unparsedOpen && <Sheet title="읽지 못한 알림" onClose={() => setUnparsedOpen(false)}><p className="sheet-description">자동으로 읽지 못한 알림이에요. 내용을 보고 직접 기록하거나 지워주세요.</p>{unparsed.map(u => <div key={u.key} className="raw-message unparsed-item"><span>{u.user || '알 수 없음'} · {u.at.replace('T', ' ')}</span><pre>{u.raw}</pre><div className="unparsed-actions"><button className="subtle-button" onClick={() => dismiss(u.key)}>지우기</button><button className="text-button" onClick={() => { dismissAfterSave.current = u.key; setUnparsedOpen(false); setEditor({ ...draftEntry(u.user === '윤정' ? '윤정' : '동욱'), raw: u.raw.slice(0, 4000) }); }}>직접 기록하기<ChevronRight size={13} /></button></div></div>)}{!unparsed.length && <div className="empty-state"><Check size={22} /><strong>모두 정리됐어요</strong></div>}</Sheet>}
    {chatOpen && <Sheet title="지난 카드 내역 가져오기" onClose={() => setChatOpen(false)}><p className="sheet-description">카톡 <b>삼성카드</b> 채팅방 → 메뉴(≡) → 설정 → <b>대화 내보내기 → 텍스트만 보내기</b>로 저장한 파일을 골라주세요. 여러 문자를 한꺼번에 복사해 붙여넣어도 돼요. 찾은 결제는 ‘확인할 거래’로 들어가고, 이미 있는 건 다시 넣지 않아요.</p><label className="chat-file"><Upload size={18} /><span>{chatName || '대화 파일 고르기 (.txt)'}</span><input type="file" accept=".txt,.csv,text/plain,text/csv" onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; const buf = await f.arrayBuffer(); let text = new TextDecoder('utf-8').decode(buf); if ((text.match(/\uFFFD/g) || []).length > 20) { try { text = new TextDecoder('euc-kr').decode(buf); } catch { /* 그대로 사용 */ } } setChatName(f.name); setChatText(text); setChatResult(null); setChatError(''); }} /></label><label className="field-label">또는 붙여넣기<textarea rows={5} value={chatName ? '' : chatText} onChange={e => { setChatName(''); setChatText(e.target.value); setChatResult(null); setChatError(''); }} placeholder={'삼성1949승인 최*욱\n13,900원 일시불\n12/03 10:22 황여사김밥\n\n삼성1949승인 …'} /></label>{chatError && <p className="form-error" role="alert">{chatError}</p>}{chatResult && <div className="chat-result" role="status"><strong>{chatResult.added}건을 확인할 거래에 넣었어요</strong><span>찾은 알림 {chatResult.found}건 · 이미 있음 {chatResult.duplicate}건{chatResult.failed ? ` · 못 읽음 ${chatResult.failed}건` : ''}{chatResult.skipped ? ` · 남은 ${chatResult.skipped}건은 한 번 더 가져오기를 눌러주세요` : ''}</span></div>}<button className="primary-button" disabled={!chatText.trim()} onClick={() => { const r = importChat(stateRef.current, chatText, new Date(), remoteRef.current ? 300 : Infinity); if (!r.found) { setChatError('삼성카드 승인·취소 알림을 찾지 못했어요. 삼성카드 채팅방을 내보낸 파일인지 확인해주세요.'); return; } if (r.added && !commit(r.state)) return; setChatResult(r); setChatError(''); if (r.added) { setView('home'); setNotice({ text: `지난 내역 ${r.added}건을 가져왔어요` }); } }}>가져오기<ArrowDownLeft size={17} /></button></Sheet>}
    {rawOpen && <Sheet title="카드 알림 붙여넣기" onClose={() => setRawOpen(false)}><p className="sheet-description">카톡이나 문자로 받은 삼성카드 알림을 붙여넣어주세요. 확인함에 한 번만 추가해드릴게요.</p><label className="field-label">알림 원문<textarea rows={7} value={raw} onChange={e => { setRaw(e.target.value); setRawError(''); }} placeholder={'삼성1949승인…\n13,900원 일시불\n12/03 10:22 황여사김밥'} maxLength={12000} /></label><div className="sample-links">{SAMSUNG_SAMPLES.map((s, i) => <button key={i} onClick={() => { const at = koreaNow(); setRaw(s.replace('12/03', `${at.slice(5, 7)}/${at.slice(8, 10)}`)); }}>{i === 0 ? '동욱' : '윤정'} 알림 예시</button>)}</div>{rawError && <p className="form-error" role="alert">{rawError}</p>}<button className="primary-button" onClick={() => { try { const result = addNotification(stateRef.current, raw); if (result.duplicate) { setRawError('이미 들어온 알림이에요. 중복으로 기록하지 않았어요.'); return; } if (commit(result.state)) { setRaw(''); setRawOpen(false); setMonth(result.state.entries[0].at.slice(0, 7)); setView('home'); setNotice({ text: '확인할 내역에 추가했어요' }); } } catch (e) { setRawError((e as Error).message); } }}>확인함에 추가하기<ArrowDownLeft size={17} /></button></Sheet>}
    {notice && <div className="toast" role="status"><span>{notice.text}</span>{notice.undo && <button onClick={notice.undo}>되돌리기</button>}<button aria-label="알림 닫기" onClick={() => setNotice(null)}><X size={15} /></button></div>}
  </>;
}
