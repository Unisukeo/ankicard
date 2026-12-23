// 暗記カード
// 合い鍵（GitHub の fine-grained token）を入れると、非公開のリポジトリ（ankicard-data）の
//   cards/<科目>.json からカードを読み、記録を records/<日付>_<端末>.jsonl に足していく。
// 合い鍵がないとき（PC で試すとき）は ../data/cards/ を読み、記録はこのブラウザの中だけ。
// 記録はまずこのブラウザの中にため、裏で送る。解いている間は待たない。
// 記録とカードは IndexedDB に取っておく（localStorage は数MBで一杯になる。2026-12-23 にカードが1万枚を超えて同期が止まったので移した）。
// 2026-11-24：復習の間隔はやめた。カードごと・日ごとの「○ が付くまでに × を押した回数」で並べる。

const LOCAL_CARD_FILES = ['民法総則_代理.json'];
const LOCAL_CARD_DIR = '../data/cards/';
const DEFAULT_REPO = 'Unisukeo/ankicard-data';
const KEY_EVENTS = 'ankicard.events';   // 前に記録を置いていた所（localStorage）。今は IndexedDB に書けないときの逃がし先。見つけたら移して消す
const KEY_SETTINGS = 'ankicard.settings';
const KEY_DECKS = 'ankicard.decks';     // 前にカードを置いていた所（localStorage）。見つけたら IndexedDB に移して消す
const DB_NAME = 'ankicard';
const DB_DECKS = 'decks';   // IndexedDB：カードのファイル名 → {sha, deck}（電波がないときもこれで解く）
const DB_EVENTS = 'events'; // IndexedDB：記録の id → 記録
const KEY_RECSHA = 'ankicard.recsha';   // 記録のファイル名 → sha（変わったものだけ読み直す）

const $view = document.getElementById('view');
let CARDS = [];
let LOAD_ERROR = '';
let SESSION = null; // 解いている最中の並び

// ---------- 日付（?today=2026-11-30 で、日付を変えて試せる） ----------
const TODAY_OVERRIDE = new URLSearchParams(location.search).get('today');
function localDay(date = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}
function today() { return TODAY_OVERRIDE && /^\d{4}-\d{2}-\d{2}$/.test(TODAY_OVERRIDE) ? TODAY_OVERRIDE : localDay(); }
function md(d) { return `${+d.slice(5, 7)}/${+d.slice(8, 10)}`; }

// ---------- 保存 ----------
function loadJSON(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; }
}
function settings() {
  const dev = /iPhone|iPad/.test(navigator.userAgent) ? 'iPhone' : 'PC';
  return Object.assign({ device: dev, perSession: 20, sound: true, token: '', repo: DEFAULT_REPO }, loadJSON(KEY_SETTINGS, {}));
}
function saveSettings(s) { localStorage.setItem(KEY_SETTINGS, JSON.stringify(s)); }
const online = () => !!settings().token;
let EVENTS = []; // 記録の全部。開いたときに loadEvents で読み、足すたびに1件ずつ IndexedDB に書く
function events() { return EVENTS; }
function addEvent(e) {
  const now = new Date();
  // 日付を変えて試しているときも、並び順が崩れないよう t は「その日付＋今の時刻」にする
  const t = TODAY_OVERRIDE ? `${today()}T${now.toISOString().slice(11)}` : now.toISOString();
  const device = settings().device;
  const id = `${t}_${device}_${Math.random().toString(36).slice(2, 7)}`;
  // _p：まだ送っていない印（送るときは外す）。日付を変えて試した記録は送らない
  const send = online() && !TODAY_OVERRIDE;
  const ev = Object.assign({ id, d: today(), t, device }, e, send ? { _p: 1 } : {});
  EVENTS.push(ev);
  keepEvents([ev]).catch(err => { SYNC.state = 'err'; SYNC.msg = `記録をこの端末に取っておけない：${err.message || err}`; showSync(); });
  if (send) schedulePush();
}
function state() { return replay(CARDS, events()); }

// ---------- 取っておく所（IndexedDB） ----------
let dbOpen = null;
function db() {
  return dbOpen ||= new Promise((ok, ng) => {
    const r = indexedDB.open(DB_NAME, 2);
    r.onupgradeneeded = () => {
      const has = r.result.objectStoreNames;
      if (!has.contains(DB_DECKS)) r.result.createObjectStore(DB_DECKS);
      if (!has.contains(DB_EVENTS)) r.result.createObjectStore(DB_EVENTS, { keyPath: 'id' });
    };
    r.onsuccess = () => {
      r.result.onclose = () => { dbOpen = null; };
      r.result.onversionchange = () => { r.result.close(); dbOpen = null; };
      ok(r.result);
    };
    r.onerror = () => ng(r.error);
  }).catch(err => { dbOpen = null; throw err; });
}
// run(store) の中で頼んだことが全部書けたら終わる
async function inStore(name, mode, run) {
  const tx = (await db()).transaction(name, mode);
  return new Promise((ok, ng) => {
    const out = run(tx.objectStore(name));
    tx.oncomplete = () => ok(out);
    tx.onerror = tx.onabort = () => ng(tx.error);
  });
}
async function savedDecks() {
  const [names, vals] = await inStore(DB_DECKS, 'readonly', st => [st.getAllKeys(), st.getAll()]);
  return Object.fromEntries(names.result.map((n, i) => [n, vals.result[i]]));
}
const saveDeck = (name, v) => inStore(DB_DECKS, 'readwrite', st => { st.put(v, name); });
const dropDecks = names => inStore(DB_DECKS, 'readwrite', st => { names.forEach(n => st.delete(n)); });
async function clearDecks() { localStorage.removeItem(KEY_DECKS); await inStore(DB_DECKS, 'readwrite', st => { st.clear(); }); }
// 前の置き場所（localStorage）にあるカードを移す。書けてから消す
async function moveOldDecks() {
  if (localStorage.getItem(KEY_DECKS) === null) return;
  const old = loadJSON(KEY_DECKS, {});
  await inStore(DB_DECKS, 'readwrite', st => { for (const [n, v] of Object.entries(old)) st.put(v, n); });
  localStorage.removeItem(KEY_DECKS);
}
const putEvents = list => inStore(DB_EVENTS, 'readwrite', st => { list.forEach(e => st.put(e)); });
// 記録を書く（同じ id は上書き）。IndexedDB に書けないときは localStorage に逃がし、次に開いたときに移す
async function keepEvents(list) {
  if (!list.length) return;
  try { await putEvents(list); }
  catch {
    const m = new Map(loadJSON(KEY_EVENTS, []).map(e => [e.id, e]));
    list.forEach(e => m.set(e.id, e));
    localStorage.setItem(KEY_EVENTS, JSON.stringify([...m.values()]));
  }
}
// 取っておいた記録を EVENTS に足す。localStorage にある記録は移して、書けてから消す
async function loadEvents() {
  let saved = [];
  try { saved = (await inStore(DB_EVENTS, 'readonly', st => st.getAll())).result; } catch { /* IndexedDB が使えない */ }
  const old = loadJSON(KEY_EVENTS, []);
  const have = new Map(EVENTS.map(e => [e.id, e]));
  for (const e of [...saved, ...old]) {
    const cur = have.get(e.id);
    if (!cur) { EVENTS.push(e); have.set(e.id, e); }
    else if (!e._p) delete cur._p; // どちらかで送り済みなら、送り済み
  }
  if (old.length) try { await putEvents(old.map(e => have.get(e.id))); localStorage.removeItem(KEY_EVENTS); } catch { /* 前の場所に残しておく */ }
  if (!EVENTS.length) localStorage.removeItem(KEY_RECSHA); // 記録がないのに「読んだ」の印だけ残っていたら、全部読み直す
}
async function clearEvents() {
  EVENTS = [];
  localStorage.removeItem(KEY_EVENTS); localStorage.removeItem(KEY_RECSHA);
  try { await inStore(DB_EVENTS, 'readwrite', st => { st.clear(); }); } catch { /* IndexedDB が使えない：そこに記録もない */ }
}

// ---------- カード ----------
// 判例の印（カードの hanrei：{ status: "確認済み"|"未確認", cases: [...] }）
function hanreiNote(c) {
  const h = c.hanrei; if (!h) return '';
  const ok = h.status === '確認済み';
  const cases = (h.cases || []).map(esc).join('・');
  return `<div class="hanrei ${ok ? 'ok' : 'unchecked'}"><b>判例</b>${cases ? ` ${cases}` : ''}<span class="hs">${ok ? 'ぐーぐるが確認済み' : 'AI が照らした（未確認）'}</span></div>`;
}
function cardsFromDecks(decks) {
  const all = [];
  MAPS = []; // 問題のつながりの地図（map.js）
  for (const name of Object.keys(decks).sort()) {
    const deck = decks[name].deck;
    if (deck.map && deck.cards.length) MAPS.push(Object.assign({ subject: deck.cards[0].subject, field: deck.cards[0].field }, deck.map));
    MAPS.sort((a, b) => (a.order || 0) - (b.order || 0)); // 章の順
    for (const c0 of deck.cards || []) {
      const c = normCard(c0); // 古い名前のカードも新しい名前で読む（議題7。kinds.js）
      all.push(Object.assign({ deck: deck.deck, file: name }, c, { title: c.title || c.question }));
    }
  }
  const order = new Map(MAPS.map(m => [m.subject + '›' + m.field, m.order || 0])); // カードも章の順に並べる（地図のないカードは後ろ）
  const at = c => order.get(c.subject + '›' + c.field) ?? Infinity;
  all.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
  return all;
}
// PC で試すとき：python の http.server が出すフォルダーの一覧から .json を探す（だめなら LOCAL_CARD_FILES）
async function localCardFiles() {
  try {
    const res = await fetch(LOCAL_CARD_DIR, { cache: 'no-cache' });
    const names = [...(await res.text()).matchAll(/href="([^"?#/]+\.json)"/g)].map(m => decodeURIComponent(m[1]));
    if (names.length) return [...new Set(names)];
  } catch { /* 一覧が出ない */ }
  return LOCAL_CARD_FILES;
}
async function loadLocalCards() {
  const decks = {};
  for (const f of await localCardFiles()) {
    const res = await fetch(LOCAL_CARD_DIR + encodeURIComponent(f), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${f} が読めない（${res.status}）`);
    decks[f] = { sha: '', deck: await res.json() };
  }
  return decks;
}

// ---------- GitHub ----------
const SYNC = { state: 'idle', msg: '', at: null, step: '' }; // step：カードを何個まで読んだか
function gh(path, opts = {}) {
  const s = settings();
  return fetch(`https://api.github.com/repos/${s.repo}/${path}`, {
    method: opts.method || 'GET',
    body: opts.body,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${s.token}`,
      Accept: opts.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
}
function ghError(res, what) {
  if (res.status === 401) return new Error('合い鍵が違うか、期限が切れている');
  if (res.status === 404) return new Error(`${what} が見つからない（リポジトリの名前か、合い鍵の範囲を確かめて）`);
  if (res.status === 403) return new Error('合い鍵に書き込みの許可がないか、回数の上限');
  return new Error(`${what}：GitHub が ${res.status} を返した`);
}
function b64encode(text) {
  const b = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64decode(b64) { return new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0))); }

async function listDir(dir) {
  const res = await gh(`contents/${dir}`);
  if (res.status === 404) return [];
  if (!res.ok) throw ghError(res, dir);
  return (await res.json()).filter(f => f.type === 'file');
}
async function pullCards() {
  let old = {}, canSave = true; // 取っておけない端末でも、読んで解くことはできるようにする
  try { old = await savedDecks(); } catch { canSave = false; }
  const next = {}, todo = [];
  for (const f of (await listDir('cards')).filter(f => f.name.endsWith('.json'))) {
    if (old[f.name] && old[f.name].sha === f.sha) next[f.name] = old[f.name];
    else todo.push(f);
  }
  // 6つずつ読む。1つ読むたびに取っておくので、途中で切れても次は続きから
  const total = todo.length;
  let done = 0, failed = null;
  const worker = async () => {
    while (todo.length && !failed) {
      const f = todo.shift();
      try {
        const res = await gh(`contents/cards/${encodeURIComponent(f.name)}`, { raw: true });
        if (!res.ok) throw ghError(res, `cards/${f.name}`);
        const v = next[f.name] = { sha: f.sha, deck: JSON.parse(await res.text()) };
        if (canSave) try { await saveDeck(f.name, v); } catch { canSave = false; }
        SYNC.step = `カード ${++done}/${total}`; showSync();
      } catch (err) { failed = failed || err; }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  SYNC.step = '';
  if (failed) throw failed;
  if (canSave) try { await dropDecks(Object.keys(old).filter(n => !next[n])); } catch { /* 次の同期で消す */ }
  CARDS = cardsFromDecks(next);
  LOAD_ERROR = '';
}
async function mergeEvents(lines) {
  const have = new Set(EVENTS.map(e => e.id));
  const added = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (e.id && !have.has(e.id)) { EVENTS.push(e); have.add(e.id); added.push(e); }
    } catch { /* 読めない行は飛ばす */ }
  }
  await keepEvents(added);
}
async function pullRecords() {
  await loadEvents(); // 別のタブで読んだ・解いた記録も入れておく
  const shas = loadJSON(KEY_RECSHA, {});
  for (const f of (await listDir('records')).filter(f => f.name.endsWith('.jsonl'))) {
    if (shas[f.name] === f.sha) continue;
    const res = await gh(`contents/records/${encodeURIComponent(f.name)}`, { raw: true });
    if (!res.ok) throw ghError(res, `records/${f.name}`);
    await mergeEvents((await res.text()).split('\n'));
    shas[f.name] = f.sha;
  }
  localStorage.setItem(KEY_RECSHA, JSON.stringify(shas));
}
function stripPending(e) { const { _p, ...rest } = e; return rest; }
// まだ送っていない記録を、日付・端末ごとのファイルに足す（前の行は書き換えない）
async function pushRecords() {
  const pending = events().filter(e => e._p);
  if (!pending.length) return;
  const groups = {};
  for (const e of pending) {
    const name = `${e.d}_${String(e.device).replace(/[\\/:*?"<>|\s]/g, '')}.jsonl`;
    (groups[name] = groups[name] || []).push(e);
  }
  const shas = loadJSON(KEY_RECSHA, {});
  for (const [name, list] of Object.entries(groups)) {
    const path = `contents/records/${encodeURIComponent(name)}`;
    for (let attempt = 0; ; attempt++) {
      const cur = await gh(path);
      let text = '', sha;
      if (cur.ok) { const j = await cur.json(); sha = j.sha; text = b64decode(j.content || ''); }
      else if (cur.status !== 404) throw ghError(cur, `records/${name}`);
      const have = new Set(text.split('\n').filter(Boolean).map(l => { try { return JSON.parse(l).id; } catch { return null; } }));
      const add = list.filter(e => !have.has(e.id)).map(e => JSON.stringify(stripPending(e)));
      if (!add.length) break;
      if (text && !text.endsWith('\n')) text += '\n';
      text += add.join('\n') + '\n';
      const body = { message: `記録 ${name}（${add.length}件）`, content: b64encode(text) };
      if (sha) body.sha = sha;
      const res = await gh(path, { method: 'PUT', body: JSON.stringify(body) });
      if (res.ok) { shas[name] = (await res.json()).content.sha; break; }
      if ((res.status === 409 || res.status === 422) && attempt < 2) continue; // ほかの端末と重なった：読み直してもう一度
      throw ghError(res, `records/${name}`);
    }
  }
  localStorage.setItem(KEY_RECSHA, JSON.stringify(shas));
  pending.forEach(e => { delete e._p; });
  await keepEvents(pending);
}
let syncing = null;
function sync({ cards = true } = {}) {
  if (!online()) return Promise.resolve();
  if (syncing) return syncing;
  SYNC.state = 'busy'; showSync();
  syncing = (async () => {
    try {
      await pushRecords();
      if (cards) await pullCards();
      await pullRecords();
      SYNC.state = 'ok'; SYNC.msg = ''; SYNC.at = new Date();
    } catch (err) {
      const net = err instanceof TypeError || navigator.onLine === false; // つながらないときは fetch が TypeError を出す
      SYNC.state = net ? 'offline' : 'err';
      SYNC.msg = net ? '電波がないか、GitHub につながらない（記録はこの中にためてある）' : String(err.message || err);
    } finally {
      syncing = null; showSync();
    }
  })();
  return syncing;
}
let pushTimer = null;
function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => sync({ cards: false }), 4000);
  showSync();
}
function showSync() {
  const el = document.getElementById('sync');
  if (!el) return;
  if (!online()) { el.textContent = ''; el.className = 'sync'; return; }
  const n = events().filter(e => e._p).length;
  const text = SYNC.state === 'busy' ? (SYNC.step || '送受信中…')
    : SYNC.state === 'err' ? '同期できない'
    : SYNC.state === 'offline' ? '電波なし'
    : n ? `未送信 ${n}` : '同期済み';
  el.textContent = text;
  el.className = `sync ${SYNC.state === 'err' ? 'bad' : n || SYNC.state === 'offline' ? 'wait' : 'good'}`;
  el.title = SYNC.msg || (SYNC.at ? `最後に同期：${SYNC.at.toLocaleTimeString()}` : '');
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && online() && events().some(e => e._p)) sync({ cards: false });
});
window.addEventListener('online', () => { if (online()) sync(); });

// ---------- カードを読む（最初） ----------
async function loadCards() {
  LOAD_ERROR = '';
  if (online()) {
    try { await moveOldDecks(); CARDS = cardsFromDecks(await savedDecks()); } // まず取っておいたもので出す。新しいものは sync で
    catch { CARDS = cardsFromDecks(loadJSON(KEY_DECKS, {})); } // IndexedDB が使えない
    return;
  }
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) { LOAD_ERROR = 'NEED_TOKEN'; return; } // 公開のページ：合い鍵がないと読めない
  try { CARDS = cardsFromDecks(await loadLocalCards()); }
  catch (err) { LOAD_ERROR = String(err.message || err); }
}

// ---------- 音 ----------
let audioCtx = null;
function ctx() {
  if (!settings().sound) return null;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    return audioCtx;
  } catch { return null; }
}
// 1つの音：周波数を from → to に動かしながら、すっと消える
function tone(ac, { at = 0, from, to = from, len = 0.15, type = 'sine', vol = 0.2 }) {
  const o = ac.createOscillator(), g = ac.createGain();
  const t0 = ac.currentTime + at;
  o.type = type;
  o.frequency.setValueAtTime(from, t0);
  if (to !== from) o.frequency.exponentialRampToValueAtTime(to, t0 + len * 0.8);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
  o.connect(g).connect(ac.destination); o.start(t0); o.stop(t0 + len + 0.03);
}
// 効果音ラボ（https://soundeffect-lab.info/ ）の音（2026-11-26 ぐーぐるが選んだ）。
// 規約で再配布が禁止なので、音のファイルは公開のこのリポジトリには置かず、非公開の ankicard-data の se/ に置く。
// 合い鍵で読んで、この端末の Cache に取っておく（電波がなくても鳴る）。読めないときは、下の作った音で鳴らす。
const SE_FILES = {
  tick: 'cursor9',        // キーを打つ：カーソル移動9
  pop: 'decision2',       // ボタン：決定ボタンを押す2
  big: 'decision3',       // 大きな選択（解き始める・保存して同期）：決定ボタンを押す3
  check: 'news-title3',   // 答え合わせ：ニュースタイトル表示3
  correct: 'correct3',    // ○：クイズ正解3
  wrong: 'incorrect2',    // ×：クイズ不正解2
  finish: 'levelup1',     // 解き終わった：レベルアップ
  // ○ の短い演出（celebrate.js）で鳴らす音（2026-11-30 AI が選び、ぐーぐるが「それでいい」）
  fx_jajean: 'jajean1', fx_cracker: 'cracker1', fx_don: 'don-1', fx_taiko: 'drum-japanese1', fx_kira: 'kira1', fx_shine: 'shine4',
  fx_coin: 'money1', fx_firework: 'fireworks1', fx_chick: 'chick-cry1', fx_boing: 'boyoyon1', fx_puyon: 'puyon1', fx_thunder: 'thunder1',
  fx_trumpet: 'trumpet1', fx_cheer: 'people-stadium-cheer1', // 大解放（2026-12-02）
};
const SE_VOL = { tick: 0.5, pop: 0.6, big: 0.7, check: 0.7, correct: 0.8, wrong: 0.8, finish: 0.8,
  fx_jajean: 0.5, fx_cracker: 0.6, fx_don: 0.8, fx_taiko: 0.7, fx_kira: 0.35, fx_shine: 0.4, fx_coin: 0.45, fx_firework: 0.5, fx_chick: 0.45, fx_boing: 0.45, fx_puyon: 0.5, fx_thunder: 0.5, fx_trumpet: 0.5, fx_cheer: 0.45 };
const SE_CACHE = 'ankicard-se';
const KEY_SE = 'ankicard.se'; // 音の名前 → sha（取っておいたものを探す）
const SE_BUF = {};            // 音の名前 → { buf, off }（off：頭の無音を飛ばす秒数）
async function loadSE() {
  try {
    const ac = audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const map = loadJSON(KEY_SE, {});
    let list = null;
    if (online()) { try { list = await listDir('se'); } catch { /* 電波がない：取っておいたものを使う */ } }
    const cache = 'caches' in window ? await caches.open(SE_CACHE) : null;
    for (const [name, file] of Object.entries(SE_FILES)) {
      try {
        let data = null;
        if (online()) {
          const f = list && list.find(x => x.name === `${file}.mp3`);
          const sha = f ? f.sha : map[file];
          if (!sha) continue;
          const key = `se-cache/${sha}.mp3`;
          const hit = cache && await cache.match(key);
          if (hit) data = await hit.arrayBuffer();
          else if (f) {
            const res = await gh(`contents/se/${encodeURIComponent(f.name)}`, { raw: true });
            if (!res.ok) continue;
            data = await res.arrayBuffer();
            if (cache) await cache.put(key, new Response(data.slice(0), { headers: { 'Content-Type': 'audio/mpeg' } }));
            map[file] = sha;
          }
        } else if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
          const res = await fetch(`../data/se/${file}.mp3`); // PC で試すとき
          if (res.ok) data = await res.arrayBuffer();
        }
        if (!data) continue;
        const buf = await new Promise((ok, ng) => ac.decodeAudioData(data, ok, ng));
        // 頭の無音を飛ばす（押してすぐ鳴るように）
        const ch = buf.getChannelData(0);
        let i = 0; while (i < ch.length && Math.abs(ch[i]) < 0.01) i++;
        SE_BUF[name] = { buf, off: i < ch.length ? Math.max(0, i / buf.sampleRate - 0.003) : 0 };
      } catch { /* この音だけ作った音で鳴らす */ }
    }
    localStorage.setItem(KEY_SE, JSON.stringify(map));
  } catch { /* 音がなくても動く */ }
}
// 取ってきた音を鳴らす。なければ false
// max（秒）を渡すと、そこで すっと小さくして止める（長い音を短い演出に合わせる）
let FX_VOL = 1;          // 演出の効果音（fx_*）の大きさの倍率。コンボの音階を聞こえやすくするため小さめにする
const FX_LIVE = [];      // 鳴っている演出の効果音。ドッパーンが続いたら前のを止める
function hushFX() { const ac = audioCtx; if (!ac) return; const t = ac.currentTime;
  FX_LIVE.splice(0).forEach(g => { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(.0001, t + .06); }); }
function playSE(name, max) {
  const ac = ctx(), b = SE_BUF[name]; if (!ac || !b) return false;
  const s = ac.createBufferSource(), g = ac.createGain(), vol = (SE_VOL[name] ?? 0.7) * (name.startsWith('fx_') ? FX_VOL : 1);
  s.buffer = b.buf; g.gain.value = vol;
  s.connect(g).connect(ac.destination); s.start(0, b.off);
  if (name.startsWith('fx_')) { FX_LIVE.push(g); s.onended = () => { const i = FX_LIVE.indexOf(g); if (i >= 0) FX_LIVE.splice(i, 1); }; }
  const len = b.buf.duration - b.off;
  if (max && max < len) { const t = ac.currentTime; g.gain.setValueAtTime(vol, t + Math.max(0, max - 0.15)); g.gain.linearRampToValueAtTime(0.0001, t + max); s.stop(t + max + 0.02); }
  return { s, g, len: Math.min(len, max || len) };
}
// ○ の短い演出の音。correct は効果音のファイルがないときの ○ の音
function celebrateSound(name, max) {
  if (name === 'correct') { SE.correct(); return true; }
  return !!playSE(name, max);
}
const SE = {
  // さわったとき：ポコン
  pop() {
    if (playSE('pop')) return;
    const ac = ctx(); if (!ac) return;
    tone(ac, { from: 1100, to: 520, len: 0.09, vol: 0.22 });
    tone(ac, { at: 0.045, from: 700, to: 380, len: 0.11, vol: 0.16 });
  },
  // 大きな選択（解き始める など）
  big() { if (!playSE('big')) SE.pop(); },
  // ○：ピンポーン＋キラキラ
  correct() {
    if (playSE('correct')) return;
    const ac = ctx(); if (!ac) return;
    tone(ac, { from: 1318.5, len: 0.35, type: 'triangle', vol: 0.3 });
    tone(ac, { at: 0.16, from: 1046.5, len: 0.6, type: 'triangle', vol: 0.3 });
    [1568, 2093, 2637, 3136, 4186].forEach((f, i) => tone(ac, { at: 0.3 + i * 0.05, from: f, len: 0.18, vol: 0.07 }));
    [523.25, 659.25, 783.99].forEach(f => tone(ac, { at: 0.16, from: f, len: 0.7, type: 'sine', vol: 0.08 }));
  },
  // キーボードのキー：コッ（小さく短く）
  tick() {
    if (playSE('tick')) return;
    const ac = ctx(); if (!ac) return;
    tone(ac, { from: 1900, to: 1300, len: 0.045, type: 'triangle', vol: 0.1 });
  },
  // ×：ブブー
  wrong() {
    if (playSE('wrong')) return;
    const ac = ctx(); if (!ac) return;
    tone(ac, { from: 180, len: 0.16, type: 'square', vol: 0.08 });
    tone(ac, { at: 0.2, from: 150, len: 0.32, type: 'square', vol: 0.08 });
  },
  // 打ちまちがい：ブッ（短く低く）
  miss() {
    if (playSE('miss')) return;
    const ac = ctx(); if (!ac) return;
    tone(ac, { from: 150, to: 120, len: 0.12, type: 'square', vol: 0.07 });
  },
  // 指のすべり（合うキーの隣）：コツ（小さく鈍く。ミスには数えない）
  slip() {
    const ac = ctx(); if (!ac) return;
    tone(ac, { from: 520, to: 420, len: 0.05, type: 'triangle', vol: 0.09 });
  },
  // 見つけた・答え合わせ：鳴らした音を返す（○× を出すときに小さくして止める）
  check() { return playSE('check') || (SE.pop(), null); },
  // 解き終わった
  finish() { if (!playSE('finish')) SE.correct(); },
};
// 鳴っている音を、すっと小さくして止める
function fadeOut(p, sec = 0.08) {
  if (!p || !audioCtx) return;
  try { const t = audioCtx.currentTime; p.g.gain.setValueAtTime(p.g.gain.value, t); p.g.gain.linearRampToValueAtTime(0, t + sec); p.s.stop(t + sec + 0.02); } catch { /* もう止まっている */ }
}
// ボタン・リンク・チップにさわったら「ポコン」。data-se="big" は大きな選択の音、"none" は鳴らさない（○・× などは別の音）
document.addEventListener('pointerdown', e => {
  const el = e.target.closest('button, a, summary, select, input[type=checkbox]');
  if (!el || el.dataset.se === 'none') return;
  if (el.dataset.se === 'big') SE.big(); else SE.pop();
}, true);

// ---------- Clawd（アイコンと同じ絵。座標は 512×512） ----------
// face：'normal'（まばたき）・'smile'（^ ^）・'xx'（> <）
// sign：'o'・'x'・null（札を両手で上げる）／ arms：'down'・'up'（札がないとき）
function clawd({ face = 'normal', sign = null, arms = 'down', cls = '' } = {}) {
  const B = '#D97757', K = '#1F1A17';
  const rect = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${extra}/>`;
  let g = `<ellipse cx="256" cy="468" rx="126" ry="10" fill="${K}" opacity="0.1"/>`;
  let view = '100 225 312 262';
  if (sign) {
    view = '80 40 352 447';
    g += rect(127, 190, 8, 26, '#9A7356') + rect(377, 190, 8, 26, '#9A7356');
    g += `<rect x="96" y="54" width="320" height="140" rx="12" fill="#fff" stroke="${K}" stroke-width="8"/>`;
    g += sign === 'o'
      ? `<circle cx="256" cy="124" r="46" fill="none" stroke="#E53935" stroke-width="16"/>`
      : `<path d="M220 88L292 160M292 88L220 160" stroke="#1E63C8" stroke-width="17" stroke-linecap="round"/>`;
    g += rect(119, 210, 25, 102, B) + rect(369, 210, 25, 102, B);
  } else if (arms === 'up') {
    g += rect(119, 267, 25, 55, B) + rect(369, 267, 25, 55, B);
  } else {
    g += rect(119, 304, 25, 55, B) + rect(369, 304, 25, 55, B);
  }
  for (const x of [144, 194, 294, 344]) g += rect(x, 397, 25, 69, B);
  g += rect(144, 250, 225, 162, B);
  const line = pts => `<polyline points="${pts}" fill="none" stroke="${K}" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (face === 'smile') {
    g += `<ellipse cx="166" cy="354" rx="16" ry="8" fill="#EE9C86"/><ellipse cx="347" cy="354" rx="16" ry="8" fill="#EE9C86"/>`;
    g += line('162,334 183,304 204,334') + line('309,334 330,304 351,334');
  } else if (face === 'xx') {
    g += line('165,300 199,318 165,336') + line('348,300 314,318 348,336');
  } else {
    g += rect(176, 296, 17, 40, K, ' class="eye"') + rect(320, 296, 17, 40, K, ' class="eye"');
  }
  return `<svg class="clawd ${cls}" viewBox="${view}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${g}</svg>`;
}

// ---------- 演出 ----------
// キャラは Clawd のドット絵（img/clawd/f00〜f15.png。2026-12-02 にニワトリとヒヨコから戻した。cut_clawd.py で切り出す）
const JOY = ['f10', 'f11', 'f09'];   // ハッピー・手振り・ジャンプ
const SAD = ['f14'];                 // しょんぼり
const pick = a => a[Math.floor(Math.random() * a.length)];
// コンボ：続けて ○ の数（2026-12-03 ぐーぐる。前の「○ 5つで大解放」のゲージから替えた）
//   ○ のたびに ド・レ・ミ…と1音ずつ上がり、8つ目の高いドで「ドッパーン」。そのあとは ○ のたびに毎回ドッパーン。× で 0 に戻る
//   ド〜シの演出は大人しめから少しずつ上げる。文字は出さず、コンボの数だけを大きく出す（10 の区切りで色が赤くなる）
//   端末に残して、次の回にも持ちこす
const COMBO_DONE = 8, KEY_COMBO = 'ankicard.combo';
const combo = () => Number(localStorage.getItem(KEY_COMBO)) || 0;
const SCALE = ['ド', 'レ', 'ミ', 'ファ', 'ソ', 'ラ', 'シ', 'ド'];
function comboHTML(n = combo()) {
  const step = Math.min(n, COMBO_DONE) - 1;
  return `<div class="combo${n > 0 ? ' on' : ''}${n >= COMBO_DONE ? ' max' : ''}" id="combo" data-dec="${Math.min(4, Math.floor(n / 10))}" title="続けて ○ の数。${COMBO_DONE} つでドッパーン">`
    + `<b>${n}</b><span class="notes">${SCALE.map((x, i) => `<i class="${i <= step ? 'on' : ''}${i === step ? ' now' : ''}">${x}</i>`).join('')}</span></div>`;
}
function paintCombo(n, cls) {
  const g = document.getElementById('combo'); if (!g) return;
  g.outerHTML = comboHTML(n);
  if (cls) document.getElementById('combo').classList.add(cls);
}
// ○ の音：鉄琴のような音で ド・レ・ミ…（C6〜C7）
const FREQ = [1046.5, 1174.7, 1318.5, 1396.9, 1568, 1760, 1975.5];
const fq = i => FREQ[i % 7] * 2 ** Math.floor(i / 7);
function bell(ac, f, at, vol = .2, len = .9) {
  [[1, 'sine', 1], [2, 'triangle', .3], [3.01, 'sine', .12]].forEach(([m, type, v]) => {
    const o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f * m;
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol * v, at + .005); g.gain.exponentialRampToValueAtTime(.0001, at + len / m);
    o.connect(g).connect(ac.destination); o.start(at); o.stop(at + len); });
}
// ドッ（低い音がずんと落ちる）＋パーン（ざっと広がる）。押した瞬間に鳴らす
function boom(ac, at) {
  const o = ac.createOscillator(), g = ac.createGain(); o.frequency.setValueAtTime(160, at); o.frequency.exponentialRampToValueAtTime(38, at + .5);
  g.gain.setValueAtTime(.7, at); g.gain.exponentialRampToValueAtTime(.001, at + .6); o.connect(g).connect(ac.destination); o.start(at); o.stop(at + .6);
  const n = ac.createBuffer(1, ac.sampleRate * .8, ac.sampleRate), d = n.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
  const s = ac.createBufferSource(), sg = ac.createGain(), hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
  s.buffer = n; sg.gain.value = .35; s.connect(hp).connect(sg).connect(ac.destination); s.start(at);
}
// ○：コンボを1つ増やして、音と演出。次の問題に移るまで待つ長さ（ms）を返す（演出は次の問題の裏で続く）
function markO() {
  const n = combo() + 1, step = Math.min(n, COMBO_DONE) - 1, done = n >= COMBO_DONE;
  localStorage.setItem(KEY_COMBO, n);
  paintCombo(n, done ? 'full' : 'up');
  const ac = ctx(), t = ac ? ac.currentTime + .005 : 0;
  const can = typeof Celebrate !== 'undefined' && Celebrate.ready;
  if (!done) {
    if (ac) bell(ac, fq(step), t);
    FX_VOL = .45;
    if (can && Celebrate.play({ step, combo: n })) return 500;
    if (!ac) SE.correct();
    bigMark('o'); return 450;
  }
  // ドッパーン：前の効果音を止めて、ドッと和音、すぐ上にキラキラと駆け上がる
  hushFX();
  if (ac) { boom(ac, t); [7, 9, 11, 14].forEach(i => bell(ac, fq(i), t, .16, 1.8)); [7, 9, 11, 14, 16, 18, 21].forEach((i, k) => bell(ac, fq(i), t + .06 + k * .04, .09, .5)); }
  FX_VOL = .55;
  if (can && Celebrate.play({ release: true, combo: n })) return 700;
  if (!ac) SE.correct();
  bigMark('o'); return 450;
}
// ×：コンボを 0 に戻して、Clawd が落ちこむ（3 以上で途切れたら「〇連続でストップ」）
function markX() {
  const n = combo();
  localStorage.setItem(KEY_COMBO, 0);
  paintCombo(0, n ? 'break' : '');
  SE.wrong();
  if (!(typeof Celebrate !== 'undefined' && Celebrate.ready && Celebrate.miss({ broke: n }))) bigMark('x');
}
function bigMark(kind) {
  const fx = document.createElement('div');
  fx.className = `fx fx-${kind}`;
  if (kind === 'o') {
    const colors = ['#e53935', '#ffb300', '#43a047', '#1e88e5', '#d81b60', '#fdd835'];
    let bits = '';
    for (let i = 0; i < 26; i++) {
      const ang = (i / 26) * Math.PI * 2 + Math.random() * 0.3, dist = 140 + Math.random() * 120;
      bits += `<i style="--dx:${Math.cos(ang) * dist}px;--dy:${Math.sin(ang) * dist}px;--r:${Math.random() * 720 - 360}deg;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.08}s"></i>`;
    }
    fx.innerHTML = `<div class="burst">${bits}</div><svg class="mark" viewBox="0 0 200 200"><circle cx="100" cy="100" r="74"/></svg>`
      + `<div class="pop"><img class="chara" src="img/clawd/${pick(JOY)}.png" alt=""></div>`;
  } else {
    fx.innerHTML = `<svg class="mark" viewBox="0 0 200 200"><path d="M50 50 L150 150 M150 50 L50 150"/></svg>`
      + `<div class="pop"><img class="chara" src="img/clawd/${pick(SAD)}.png" alt=""></div>`;
  }
  document.body.appendChild(fx);
  setTimeout(() => fx.remove(), kind === 'o' ? 1000 : 800);
}

// ---------- 小物 ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const byId = id => CARDS.find(c => c.id === id);
function setNav(name) {
  document.querySelectorAll('header a').forEach(a => a.classList.toggle('on', a.dataset.nav === name));
  $view.classList.toggle('wide', name === 'list');
}
function render(html, keepScroll) { document.body.classList.remove('kb-on'); $view.innerHTML = html; if (!keepScroll) window.scrollTo(0, 0); }
// 1日ぶんの記録の表示：11/24 ○ ／ 11/24 ×2→○ ／ 11/24 ×3（○まだ）
function dayChip(r) {
  const cls = r.x === 0 ? 'o' : r.o ? 'r' : 'x';
  const txt = r.x === 0 ? '○' : r.o ? `×${r.x}→○` : `×${r.x}（○まだ）`;
  return `<span class="d ${cls}" title="${r.d}">${md(r.d)} ${txt}</span>`;
}
function recentChips(s) { return s.recent.length ? s.recent.map(dayChip).join('') : '<span class="muted">まだ</span>'; }
function scoreBadge(s) { return s.solved ? `<span class="score ${s.score ? 'hot' : ''}" title="エラー（最近3日の × の合計）">×${s.score}</span>` : '<span class="score new">新</span>'; }
// 科目 → 分野 → カード の入れ子
function tree(only = () => true) {
  const m = new Map();
  for (const c of CARDS.filter(only)) {
    const s = c.subject || '（科目なし）';
    if (!m.has(s)) m.set(s, new Map());
    const f = m.get(s);
    if (!f.has(c.field)) f.set(c.field, []);
    f.get(c.field).push(c);
  }
  return m;
}

// ---------- ホーム ----------
function viewHome() {
  setNav('home');
  if (!LOAD_ERROR && MAPS.length) return viewMap(null, null); // つながりの地図がホーム（最後に見ていた場所）。なければ前のホーム
  if (LOAD_ERROR === 'NEED_TOKEN') return render(`<div class="panel"><b>はじめに</b><p>カードは非公開のリポジトリにあるので、合い鍵が要る。<a href="#settings">設定</a>の「合い鍵」に入れて「保存して同期」を押してね。</p></div>`);
  if (LOAD_ERROR) return render(`<div class="err">カードが読めなかった：${esc(LOAD_ERROR)}</div>`);
  if (!CARDS.length) return render(`<div class="panel">${online() ? (SYNC.state === 'busy' || SYNC.state === 'idle' ? 'カードを読み込み中…' : `カードが読めなかった：${esc(SYNC.msg || 'cards/ にカードがない')}<br><a href="#settings">設定</a>で合い鍵を確かめて`) : 'カードがない'}</div>`);
  const st = state(), set = settings();
  const solved = CARDS.filter(c => st[c.id].solved).sort(byAttention(st));
  const hot = solved.filter(c => st[c.id].score > 0).length;
  const fresh = CARDS.filter(c => !st[c.id].solved);
  const doneToday = CARDS.filter(c => st[c.id].days[today()]?.o).length;
  const flagged = CARDS.filter(c => st[c.id].flag);
  const top = solved.slice(0, 3);
  render(`
    <div class="greet"><img class="mini chara" src="img/clawd/${pick(JOY)}.png" alt=""><div class="bubble">${esc(greeting(hot, fresh.length, doneToday))}</div></div>
    <div class="counts">
      <div class="count"><b>${hot}</b><span>× あり（最近3日）</span></div>
      <div class="count"><b>${fresh.length}</b><span>まだ解いていない</span></div>
      <div class="count"><b>${doneToday}</b><span>今日 ○</span></div>
    </div>
    <button class="primary big" id="attn" data-se="big" ${solved.length ? '' : 'disabled'}>要注意の順に解く<small>${Math.min(set.perSession, solved.length)}枚</small></button>
    ${top.length ? `<div class="toplist">${top.map(c => `<a href="#card/${encodeURIComponent(c.id)}">${scoreBadge(st[c.id])}<span class="tp">${esc(c.title)}</span></a>`).join('')}</div>` : ''}
    <button class="big" id="fresh" data-se="big" ${fresh.length ? '' : 'disabled'} style="margin-top:10px">まだ解いていないのを解く<small>${Math.min(set.perSession, fresh.length)}枚</small></button>
    <a class="btn big pick-open" href="#pick" data-se="big">単元を選んで解く<small>いくつでも選べる</small></a>
    <h2>分野から選ぶ</h2>
    ${fieldTree(st)}
    ${flagged.length ? `<button class="chip" id="flagged" data-se="big" style="margin-top:4px">フラグを立てたカードを解く<small>${flagged.length}</small></button>` : ''}
    <p class="muted">カード ${CARDS.length}枚 ・ 1回に ${set.perSession}枚まで ・ 今日 ${md(today())}</p>
  `);
  document.getElementById('attn').onclick = () => startSession('要注意の順', solved.slice(0, set.perSession));
  document.getElementById('fresh').onclick = () => startSession('まだ解いていない', fresh.slice(0, set.perSession));
  const fb = document.getElementById('flagged');
  if (fb) fb.onclick = () => startSession('フラグ', flagged.sort(byAttention(st)));
  bindTreeToggles();
}
function greeting(hot, fresh, done) {
  if (done && !hot && !fresh) return `今日は ${done}枚 ○！ ばっちり`;
  if (done) return `今日は ${done}枚 ○。いい調子！`;
  if (hot) return `× が残ってるのが ${hot}枚。いっしょにやろう`;
  if (fresh) return `まだ解いてないのが ${fresh}枚あるよ`;
  return 'きょうも1枚ずつ';
}
// 科目を開くと分野が並び、分野を開くと論点（カード）が並ぶ
const OPEN = new Set(loadJSON('ankicard.open', []));
function fieldTree(st, only) {
  const t = tree(only);
  return `<div class="tree">${[...t].map(([subj, fields]) => {
    const all = [...fields.values()].flat();
    const sum = all.reduce((n, c) => n + st[c.id].score, 0);
    const key = subj;
    return `<details class="subj" data-key="${esc(key)}" ${OPEN.has(key) ? 'open' : ''}>
      <summary><span class="nm">${esc(subj)}</span><span class="muted">${all.length}枚</span>${sum ? `<span class="score hot">×${sum}</span>` : ''}</summary>
      ${[...fields].map(([field, cards]) => {
        const fkey = `${subj}/${field}`;
        const fsum = cards.reduce((n, c) => n + st[c.id].score, 0);
        const sorted = cards.slice().sort(byAttention(st));
        return `<details class="fld" data-key="${esc(fkey)}" ${OPEN.has(fkey) ? 'open' : ''}>
          <summary><span class="nm">${esc(field)}</span><span class="muted">${cards.length}</span>${fsum ? `<span class="score hot">×${fsum}</span>` : ''}</summary>
          <ul class="topics">${sorted.map(c => `<li><a href="#card/${encodeURIComponent(c.id)}">${scoreBadge(st[c.id])}<span class="tp">${esc(c.title)}</span></a><div class="dates">${recentChips(st[c.id])}</div></li>`).join('')}</ul>
          <button class="solve-field" data-se="big" data-subject="${esc(subj)}" data-field="${esc(field)}">「${esc(field)}」を解く（${cards.length}枚）</button>
          ${levelButtons(subj, field, cards)}
        </details>`;
      }).join('')}
    </details>`;
  }).join('')}</div>`;
}
// 全問カード（level のあるカード）は「基本の知識・基本の事例・応用の知識・応用の事例」に分けて解ける（2026-12-22〜）
function levelButtons(subj, field, cards) {
  const groups = ['基本', '応用'].flatMap(lv => ['知識', '事例'].map(kd => [lv, kd, cards.filter(c => c.level === lv && c.kind === kd).length])).filter(g => g[2]);
  return groups.map(([lv, kd, n]) => `<button class="solve-field" data-se="big" data-subject="${esc(subj)}" data-field="${esc(field)}" data-level="${lv}" data-kind="${kd}">${lv}の${kd}だけ（${n}枚）</button>`).join('');
}
function bindTreeToggles() {
  $view.querySelectorAll('details[data-key]').forEach(d => d.addEventListener('toggle', () => {
    if (d.open) OPEN.add(d.dataset.key); else OPEN.delete(d.dataset.key);
    localStorage.setItem('ankicard.open', JSON.stringify([...OPEN]));
  }));
  $view.querySelectorAll('.solve-field').forEach(b => b.onclick = () => {
    const st = state();
    const list = CARDS.filter(c => c.subject === b.dataset.subject && c.field === b.dataset.field
      && (!b.dataset.level || (c.level === b.dataset.level && c.kind === b.dataset.kind))).sort(byAttention(st));
    startSession(b.dataset.level ? `${b.dataset.field} ${b.dataset.level}の${b.dataset.kind}` : b.dataset.field, list);
  });
}

// ---------- 単元を選んで解く（2026-12-22〜） ----------
// 科目 › 分野 › 単元（クラスタ）にチェックを付けて、選んだところだけ解く。選んだものはこの端末に覚えておく。
const KEY_PICK = 'ankicard.pick';
const PICK = Object.assign({ units: [], level: '', kind: '', state: '' }, loadJSON(KEY_PICK, {}));
const PICK_OPEN = new Set();
const unitKey = c => JSON.stringify([c.subject || '（科目なし）', c.field, c.cluster || '（単元なし）']);
// level のない前のカードは、ティア1を基本、ほかを応用とみなす。種類は事例かどうかで分ける
const levelOf = c => c.level || (c.tier === 1 ? '基本' : '応用');
const kindOf = c => (c.kind === '事例' ? '事例' : '知識');
function pickPool(st) {
  return CARDS.filter(c => (!PICK.level || levelOf(c) === PICK.level) && (!PICK.kind || kindOf(c) === PICK.kind)
    && (!PICK.state || (PICK.state === 'まだ' ? !st[c.id].solved : st[c.id].score > 0)));
}
function viewPick() {
  setNav('home');
  if (!CARDS.length) return viewHome();
  const st = state(), sel = new Set(PICK.units), pool = pickPool(st);
  const m = new Map();
  for (const c of pool) {
    const [s, f] = JSON.parse(unitKey(c)), k = unitKey(c);
    if (!m.has(s)) m.set(s, new Map());
    if (!m.get(s).has(f)) m.get(s).set(f, new Map());
    const u = m.get(s).get(f);
    u.set(k, (u.get(k) || 0) + 1);
  }
  const box = (keys, name, n) => {
    const on = keys.filter(k => sel.has(k)).length;
    return `<label class="pk"><input type="checkbox" data-keys="${esc(JSON.stringify(keys))}" ${on === keys.length ? 'checked' : ''} ${on && on < keys.length ? 'data-part="1"' : ''} aria-label="${esc(name)}"></label><span class="nm">${esc(name)}</span><span class="muted">${n}枚</span>`;
  };
  const sum = u => [...u.values()].reduce((a, b) => a + b, 0);
  const seg = (name, opts) => `<div class="seg">${opts.map(([v, t]) => `<button data-f="${name}" data-v="${v}" class="${PICK[name] === v ? 'sel' : ''}">${t}</button>`).join('')}</div>`;
  const list = pool.filter(c => sel.has(unitKey(c)));
  render(`
    <h2>単元を選んで解く</h2>
    <div class="filters">
      ${seg('level', [['', '全部'], ['基本', '基本'], ['応用', '応用']])}
      ${seg('kind', [['', '全部'], ['知識', '知識'], ['事例', '事例']])}
      ${seg('state', [['', '全部'], ['まだ', 'まだ解いてない'], ['x', '× あり']])}
    </div>
    <div class="tree">${[...m].map(([s, fs]) => {
      const all = [...fs.values()];
      return `<details class="subj" data-open="${esc(s)}" ${PICK_OPEN.has(s) ? 'open' : ''}><summary>${box(all.flatMap(u => [...u.keys()]), s, all.reduce((n, u) => n + sum(u), 0))}</summary>
        ${[...fs].map(([f, u]) => `<details class="fld" data-open="${esc(s + '/' + f)}" ${PICK_OPEN.has(s + '/' + f) ? 'open' : ''}><summary>${box([...u.keys()], f, sum(u))}</summary>
          ${[...u].map(([k, n]) => `<label class="unit"><input type="checkbox" data-keys="${esc(JSON.stringify([k]))}" ${sel.has(k) ? 'checked' : ''}><span class="nm">${esc(JSON.parse(k)[2])}</span><span class="muted">${n}枚</span></label>`).join('')}
        </details>`).join('')}
      </details>`;
    }).join('') || '<p class="muted">当てはまるカードがない</p>'}</div>
    <div class="pickbar"><button id="pclear" ${sel.size ? '' : 'disabled'}>選び直す</button><button class="primary" id="pgo" data-se="big" ${list.length ? '' : 'disabled'}>${list.length ? `選んだ ${list.length}枚を解く` : '単元を選んでね'}</button></div>
  `, true);
  const again = () => { localStorage.setItem(KEY_PICK, JSON.stringify(PICK)); viewPick(); };
  $view.querySelectorAll('[data-part]').forEach(b => b.indeterminate = true);
  $view.querySelectorAll('.pk').forEach(l => l.onclick = e => e.stopPropagation()); // チェックで開け閉めしない
  $view.querySelectorAll('input[data-keys]').forEach(b => b.onchange = () => {
    for (const k of JSON.parse(b.dataset.keys)) { if (b.checked) sel.add(k); else sel.delete(k); }
    PICK.units = [...sel]; again();
  });
  $view.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { PICK[b.dataset.f] = b.dataset.v; again(); });
  $view.querySelectorAll('details[data-open]').forEach(d => d.addEventListener('toggle', () => { if (d.open) PICK_OPEN.add(d.dataset.open); else PICK_OPEN.delete(d.dataset.open); }));
  document.getElementById('pclear').onclick = () => { PICK.units = []; again(); };
  document.getElementById('pgo').onclick = () => startSession('選んだ単元', list.sort(byAttention(st)));
}

// ---------- 解く ----------
// カードの項目に yomi（答えの読み）があれば打ち込み型（タイピングゲーム型）、なければ自分で ○× を押す形（2026-11-26〜）。
// どちらも、カードが出てから ○× が決まる（打ち込み型）か「答えを見る」までの秒数を sec に記録する。
const SEC_LIMIT = 180; // これより長いのは、手を止めていたとみなして記録しない
function startSession(label, list) {
  if (!list.length) return;
  SESSION = { label, queue: list.map(c => ({ id: c.id, again: false })), pos: 0, o: 0, x: 0, total: list.length, busy: false };
  beginCard(SESSION);
  location.hash = '#solve';
}
// 1枚ごとの状態を作り直す
function beginCard(S) {
  const item = S.queue[S.pos], c = item && byId(item.id);
  S.shown = false; S.sec = null; S.t0 = performance.now(); S.hidAt = null;
  S.k = isKind(c) ? kindInit(c, state()[c.id]) : null; // 新しい答え方（kinds.js）
  S.typing = !S.k && !!(c && typeable(c));
  S.chk = null; // フラグの欄（開いているか・書きかけのメモ）
  S.fresh = true; // 新しいカード：出すときは上に戻す（同じカードを出し直すときは、見ている位置のまま）
  S.game = S.typing ? newGame(c) : null;
  S.graded = null; S.self = false; S.giveup = false; S.flash = null;
}
function elapsedSec(S) {
  const sec = Math.round((performance.now() - S.t0) / 1000);
  return sec <= SEC_LIMIT ? sec : null;
}
// 画面を閉じていた時間は数えない
document.addEventListener('visibilitychange', () => {
  const S = SESSION; if (!S) return;
  if (document.visibilityState === 'hidden') S.hidAt = performance.now();
  else if (S.hidAt) { S.t0 += performance.now() - S.hidAt; S.hidAt = null; }
});
function itemsHTML(c, got) {
  return `<ol class="items">${c.items.map((it, j) => {
    const cls = got ? (got[j] >= 0 ? 'got' : 'missed') : '';
    return `<li class="${cls}">${esc(it.text)}${it.basis ? `<span class="basis">${esc(it.basis)}</span>` : ''}</li>`;
  }).join('')}</ol>`;
}
function viewSolve() {
  setNav('');
  if (!SESSION) return (location.hash = '#home');
  const S = SESSION;
  if (S.pos >= S.queue.length) {
    render(`<div class="panel done">
      <div class="done-clawd"><div class="sparkle">${'<i></i>'.repeat(6)}</div><img class="chara hop" src="img/clawd/f10.png" alt=""></div>
      <p><b>「${esc(S.label)}」おわり</b></p>
      <p class="muted">${S.total}枚 ・ 1回目で ○ ${S.o}枚 ・ × のあと やり直し ${S.x}枚</p>
      <a class="btn primary" href="#home">ホームへ</a>
    </div>`);
    SE.finish();
    SESSION = null; if (online()) sync({ cards: false }); return;
  }
  const item = S.queue[S.pos], c = byId(item.id);
  if (!c) { S.pos++; beginCard(S); return viewSolve(); } // カードが消えていたら飛ばす
  const s = state()[c.id];
  const n = c.show_count && c.items ? `（${c.items.length}つ）` : '';
  const head = `
    <div class="progress"><span>${esc(S.label)}</span>${comboHTML()}<span>のこり ${S.queue.length - S.pos}枚</span></div>
    <div class="qcard" id="qcard">
      <div class="qhead"><span class="qlabel">問題</span>
      <div class="meta">${esc(c.subject)} › ${esc(c.field)} › <b>${esc(c.title)}</b>${tierTag(c)}${stageTag(c, s)}${item.again ? '<span class="retry-tag">やり直し</span>' : ''}</div>
      ${qText(c) ? `<div class="q">${esc(qText(c))}<span class="n">${n}</span></div>` : ''}
      <div class="dates" style="margin-top:8px">${s.solved ? recentChips(s) : '<span class="muted">はじめて</span>'}</div>`;
  // 問題の帯を閉じて、答えの面を始める（答えの面が空のときは「答え」の札を出さない）
  const split = (ask = '', ans = 'x') => `${ask ? `<div class="ask">${ask}</div>` : ''}</div>${ans ? '<div class="alabel">答え</div>' : ''}`;
  const foot = `${checkHTML(S, s)}<div class="subacts"><a href="#home" id="quit">やめる</a><a href="#card/${encodeURIComponent(c.id)}">このカードの記録</a></div>`;
  if (S.k) {
    const [ask, inner, bar] = kindHTML(S, c);
    const top = `<div class="progress"><span>${esc(S.label)}${item.again ? '<span class="retry-tag">やり直し</span>' : ''}</span>${comboHTML()}<span>のこり ${S.queue.length - S.pos}枚</span></div>`;
    render(`${top}<div class="qcard kq" id="qcard">${S.k.type === 'two' ? `${ask}${inner ? `<div id="kind" class="after">${inner}</div>` : ''}`
      : `<section class="st on">${qText(c) ? `<div class="stq">${esc(qText(c))}</div>` : ''}${ask}<div id="kind">${inner}</div></section>`}</div>${bar}
      ${S.k.done ? relatedHTML(c) : ''}
      <div class="keys">${S.k.done ? '次へ … Enter' : '選ぶ … 1〜4 の数字 ・ ○× … O と X'}</div>
      ${foot}${infoHTML(c, s, !!S.k.done)}`, keepPos(S));
    kindBind(S, c); bindCheck(S, c, s);
    document.getElementById('quit').onclick = () => { SESSION = null; };
    return;
  }
  if (S.typing) {
    const g = S.graded;
    render(`${head}${split()}
        ${g ? `<div class="judge ${g.ok ? 'o' : 'x'}">${g.ok ? '○ 全部見つけた！' : `× ${S.giveup ? 'わからない' : 'ミスが4回'}・あと${c.items.length - S.game.order.length}つ`}${S.sec != null ? `<span class="muted" style="font-weight:400;font-size:14px;margin-left:8px">${S.sec}秒</span>` : ''}</div>
          ${itemsHTML(c, g.got)}${noteHTML(c)}${hanreiNote(c)}`
        : `<div id="play">${playHTML(S, c)}</div>`}
      </div>
      ${g ? `<div class="answer-bar"><button class="next" id="bn">次へ</button>${g.ok ? '' : '<button class="self" id="bs" data-se="none">合ってた<small>○ にする</small></button>'}</div>
        <div class="keys">次へ … Enter</div>` : `<div class="keys">ローマ字で打つ ・ 確定 … スペース</div>`}
      ${foot}
      ${g ? '' : keyboardHTML()}`, keepPos(S));
    bindCheck(S, c, s);
    if (!g) { document.body.classList.add('kb-on'); bindKeyboard(); }
    else {
      document.getElementById('bn').onclick = () => nextTyped();
      const bs = document.getElementById('bs');
      if (bs) bs.onclick = () => { if (S.busy) return; S.self = true; const wait = markO(); S.busy = true; setTimeout(() => { S.busy = false; nextTyped(); }, wait); };
    }
    document.getElementById('quit').onclick = () => { SESSION = null; };
    return;
  }
  render(`${head}${split('', '')}
      <div id="ans" ${S.shown ? '' : 'hidden'}>
        <div class="alabel">答え</div>
        ${itemsHTML(c)}
        ${noteHTML(c)}
        ${hanreiNote(c)}
      </div>
    </div>
    <div id="bar">
      ${S.shown
        ? `<div class="answer-bar"><button class="o" id="bo" data-se="none">○<small>全部わかった</small></button><button class="x" id="bx" data-se="none">×<small>1つでもわからない</small></button></div>`
        : `<button class="primary big" id="show" style="margin-top:16px">答えを見る</button>`}
    </div>
    <div class="keys">${S.shown ? '○ … 1 か O ／ × … 2 か X' : '答えを見る … スペース'}</div>
    ${foot}
  `, keepPos(S));
  bindCheck(S, c, s);
  const show = document.getElementById('show');
  if (show) show.onclick = () => showAnswer();
  const bo = document.getElementById('bo'), bx = document.getElementById('bx');
  if (bo) bo.onclick = () => answer('o');
  if (bx) bx.onclick = () => answer('x');
  document.getElementById('quit').onclick = () => { SESSION = null; };
}
function keepPos(S) { const keep = !S.fresh; S.fresh = false; return keep; }
// グループ分けの問いはカードの本文（text）、前の形（まとめ型）は question
function qText(c) { return c.question || (c.type === 'グループ分け' ? c.text : ''); }
// カードの記録の画面に出すメタデータ：種別・クラスタ・出典（議題7）
// 解く画面の下に小さく出すカードの情報（問題と答えから分ける。2026-12-22）。出典は答えたあとだけ
function infoHTML(c, s, done) {
  return `<div class="info" aria-label="カードの情報"><div>${esc(c.subject)} › ${esc(c.field)}${c.cluster ? ` › ${esc(c.cluster)}` : ''}</div>
    <div class="ir">${c.level ? `<span>${esc(c.level)}・${esc(c.kind)}</span>` : tierTag(c)}${stageTag(c, s)}${s.solved ? recentChips(s) : '<span>はじめて</span>'}</div>
    ${done && c.source && c.source.q ? `<div>出典：${esc(c.source.q)}</div>` : ''}</div>`;
}
function metaHTML(c) {
  const src = c.source || {};
  const where = [src.book, src.place].filter(Boolean).join(' ');
  const q = [src.q, src.count ? `出題${src.count}回` : ''].filter(Boolean).join('・');
  const rows = [
    c.kind ? `<dt>種別</dt><dd>${esc(c.kind)}</dd>` : '',
    c.cluster ? `<dt>クラスタ</dt><dd>${esc(c.cluster)}</dd>` : '',
    (where || q) ? `<dt>出典</dt><dd>${esc(where)}${q ? `<br>${esc(q)}` : ''}${(src.tags || []).map(t => ` <span class="tag">${esc(t)}</span>`).join('')}</dd>` : '',
  ].join('');
  return rows ? `<dl class="cmeta">${rows}</dl>` : '';
}
// ティア・フェーズ・チェイン・マスター（議題7）
function tierTag(c) { return c.tier ? `<span class="tier t-${esc(c.tier)}" title="ティア${esc(c.tier)}（1がいちばん先に覚える）">ティア${esc(c.tier)}</span>` : ''; }
function stageTag(c, s) {
  if (!isKind(c)) return '';
  const max = maxStage(c);
  if (s.mastered) return '<span class="stg done">マスター</span>';
  return `<span class="stg" title="チェイン（続けて ○）が ${STAGE_UP} で次のフェーズ">${max > 1 ? `フェーズ ${s.stage}/${max} ・ ` : ''}チェイン ${s.streak}/${STAGE_UP}</span>`;
}
// 要修正フラグ（ふだんは「フラグ」。解きながら立てる。一言メモつき。記録は type:'flag'。2026-12-03〜、名前は 12/7）
function checkHTML(S, s) {
  if (S.chk && S.chk.open) {
    return `<div class="chk open"><textarea id="chkmemo" placeholder="一言メモ（なくてもよい）。例：選択肢が簡単すぎる">${esc(S.chk.draft)}</textarea>
      <div class="row"><button class="primary" id="chksave" data-se="big">フラグを立てる</button>${s.flag ? '<button id="chkoff">フラグを外す</button>' : ''}<button id="chkcancel">やめる</button></div></div>`;
  }
  return `<div class="chk"><button class="chip ${s.flag ? 'sel' : ''}" id="chkopen">${s.flag ? '🚩 フラグあり' : '🚩 要修正フラグ'}${s.flag && s.memo ? `<small>${esc(s.memo)}</small>` : ''}</button></div>`;
}
function bindCheck(S, c, s) {
  const $ = id => document.getElementById(id);
  if ($('chkopen')) $('chkopen').onclick = () => { S.chk = { open: true, draft: s.memo || '' }; viewSolve(); $('chkmemo')?.focus(); };
  if ($('chkmemo')) $('chkmemo').oninput = e => { S.chk.draft = e.target.value; };
  const close = () => { S.chk = null; viewSolve(); };
  if ($('chkcancel')) $('chkcancel').onclick = close;
  if ($('chksave')) $('chksave').onclick = () => { addEvent({ type: 'flag', card: c.id, on: true, memo: S.chk.draft.trim() }); close(); };
  if ($('chkoff')) $('chkoff').onclick = () => { addEvent({ type: 'flag', card: c.id, on: false, memo: '' }); close(); };
}
function showAnswer() { const S = SESSION; if (!S || S.shown) return; S.sec = elapsedSec(S); S.shown = true; viewSolve(); }
// 記録して次のカードへ（× のカードは最後にもう1回）
function record(result, extra) {
  const S = SESSION, item = S.queue[S.pos];
  addEvent(Object.assign({ type: 'answer', card: item.id, result, mode: S.label }, S.sec != null ? { sec: S.sec } : {}, extra));
  if (result === 'o') { if (!item.again) S.o++; }
  else { if (!item.again) S.x++; S.queue.push({ id: item.id, again: true }); }
}
function advance() { const S = SESSION; S.pos++; beginCard(S); viewSolve(); }
// 自分で ○× を押す形
function answer(result) {
  const S = SESSION; if (!S || S.typing || !S.shown || S.busy) return;
  record(result);
  let wait = 380;
  if (result === 'o') wait = markO();
  else { markX(); document.getElementById('qcard')?.classList.add('shake'); }
  // 演出を見せてから次へ
  S.busy = true;
  setTimeout(() => { S.busy = false; advance(); }, wait);
}

// ----- 打ち込み型（タイピングゲーム型） -----
// 1文字打つたびに、まだ見つけていない答えのどれかの頭と合っているかを見る（typing.js）。
// 合えばコッ、合わなければブッで字は入らずミス1回。読みを打ち終えたらその行が開く。
// 合うキーの隣を押したとき（指のすべり）はコツと鳴るだけでミスに数えない。同じところのまちがいは1回だけ数える。
// 全部見つけたら ○、ミスが MISS_MAX を超えるか「わからない」で ×。
function playHTML(S, c) {
  const G = S.game, n = G.order.length;
  const rows = c.show_count
    ? c.items.map((it, j) => G.found[j]
      ? `<li class="got${S.flash === j ? ' flash' : ''}">${esc(it.text)}</li>`
      : '<li class="hid">？</li>').join('')
    : G.order.map(j => `<li class="got${S.flash === j ? ' flash' : ''}" value="${j + 1}">${esc(c.items[j].text)}</li>`).join('');
  const lives = Array.from({ length: MISS_MAX }, (_, i) => `<i class="${i < G.miss ? 'used' : ''}"></i>`).join('');
  return `<div class="tstat"><span>見つけた <b>${n}</b>${c.show_count ? ` / ${c.items.length}` : ''}</span><span class="lives" title="ミスはあと${Math.max(0, MISS_MAX - G.miss)}回">ミス ${lives}</span></div>
    <div class="tline" id="tline">${esc(G.kana)}<span class="buf">${esc(G.buf)}</span><span class="caret"></span></div>
    ${rows ? `<ol class="items play">${rows}</ol>` : ''}`;
}
function updatePlay(shake) {
  const S = SESSION, el = document.getElementById('play'); if (!el) return;
  el.innerHTML = playHTML(S, byId(S.queue[S.pos].id));
  S.flash = null;
  if (shake) { const t = document.getElementById('tline'); t.classList.remove('shake'); void t.offsetWidth; t.classList.add('shake'); }
}
// キーボード：文字の段は3つ（大きめのキー）。数字は「123」で上の段と入れかえる（数字を打つのは「5ねん」くらい）
const KB_ROWS = ['qwertyuiop', 'asdfghjkl-', 'zxcvbnm'];
let KB_NUM = false;
function keyboardHTML() { return `<div id="kb" aria-label="キーボード">${kbRows()}</div>`; }
function kbRows() {
  const key = (k, label = k, cls = '') => `<button class="k ${cls}" data-k="${k}" data-se="none" tabindex="-1">${label}</button>`;
  const rows = KB_ROWS.slice(); if (KB_NUM) rows[0] = '1234567890';
  return `${rows.map((r, i) => `<div class="kb-row ${i === 2 ? 'r3' : ''}">${[...r].map(k => key(k, k === '-' ? 'ー' : k)).join('')}${i === 2 ? key('BS', '⌫', 'bs') : ''}</div>`).join('')}
    <div class="kb-row bottom">${key('NUM', KB_NUM ? 'abc' : '123', 'num')}${key('GIVEUP', 'わからない', 'giveup')}${key('SPACE', '確定', 'next')}</div>`;
}
function bindKeyboard() {
  const kb = document.getElementById('kb');
  kb.addEventListener('pointerdown', e => {
    const b = e.target.closest('.k'); if (!b) return;
    e.preventDefault();
    if (b.dataset.k === 'NUM') { SE.tick(); KB_NUM = !KB_NUM; kb.innerHTML = kbRows(); return; }
    const evs = typeKey(b.dataset.k) || [];
    const cls = evs.some(x => x.ev === 'slip') ? 'slipped' : 'pressed';
    b.classList.add(cls); setTimeout(() => b.classList.remove(cls), cls === 'slipped' ? 260 : 110);
  });
}
function typeKey(k) {
  const S = SESSION; if (!S || !S.typing || S.graded || S.busy) return;
  const G = S.game;
  if (k === 'GIVEUP') { S.giveup = true; finishTyped(false); return; }
  if (k === 'BS') { SE.tick(); backspace(G); updatePlay(); return; }
  const evs = k === 'SPACE' ? commit(G) : press(G, k);
  const found = evs.filter(e => e.ev === 'found'), miss = evs.find(e => e.ev === 'miss'), slip = evs.some(e => e.ev === 'slip');
  if (done(G)) { finishTyped(true); return evs; }
  if (lost(G)) { finishTyped(false); return evs; }
  if (found.length) { S.flash = found[found.length - 1].j; fadeOut(SE.check(), 0.6); }
  else if (miss) SE.miss();
  else if (slip) SE.slip();
  else if (k !== 'SPACE') SE.tick();
  updatePlay(miss && !miss.again);
  return evs;
}
// ○× が決まった
function finishTyped(ok) {
  const S = SESSION, c = byId(S.queue[S.pos].id), G = S.game;
  S.sec = elapsedSec(S);
  S.graded = { ok, got: c.items.map((_, j) => (G.found[j] ? 0 : -1)) };
  if (ok) markO();
  else markX();
  viewSolve();
  if (!ok) document.getElementById('qcard')?.classList.add('shake');
}
function nextTyped() {
  const S = SESSION; if (!S || !S.graded) return;
  const result = S.graded.ok || S.self ? 'o' : 'x', G = S.game;
  record(result, Object.assign({ found: G.order.slice(), miss: G.miss, judge: S.self ? 'self' : 'auto' }, S.giveup ? { giveup: true } : {}));
  advance();
}

document.addEventListener('keydown', e => {
  if (location.hash !== '#solve' || !SESSION || e.ctrlKey || e.metaKey || e.altKey) return;
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  const S = SESSION, k = e.key.toLowerCase();
  if (S.k) { if (kindKey(S, byId(S.queue[S.pos].id), k)) e.preventDefault(); return; }
  if (S.typing) {
    if (S.graded) { if (k === 'enter' || k === ' ') { e.preventDefault(); if (!S.busy) nextTyped(); } return; }
    if (k === 'enter' || k === ' ') { e.preventDefault(); typeKey('SPACE'); }
    else if (k === 'backspace') { e.preventDefault(); typeKey('BS'); }
    else if (/^[a-z0-9\-']$/.test(k)) { e.preventDefault(); typeKey(k); }
    return;
  }
  if (!S.shown && (k === ' ' || k === 'enter')) { e.preventDefault(); SE.pop(); showAnswer(); }
  else if (S.shown && (k === '1' || k === 'o')) { e.preventDefault(); answer('o'); }
  else if (S.shown && (k === '2' || k === 'x')) { e.preventDefault(); answer('x'); }
});

// ---------- カードの記録 ----------
function viewCard(id) {
  setNav('');
  const c = byId(id);
  if (!c) return render(`<div class="err">カードが見つからない：${esc(id)}</div>`);
  const s = state()[id];
  const back = SESSION ? `<a class="btn" href="#solve">← 解くにもどる</a>` : `<a class="btn" href="javascript:history.back()">← もどる</a>`;
  render(`
    <div class="row">${back}</div>
    <h2>${esc(c.title)}</h2>
    <div class="qcard ${c.type === '2ステップ' ? 'kq' : ''}">
      ${qText(c) ? `<div class="q">${esc(qText(c))}</div>` : ''}
      ${isKind(c) ? kindAnswerHTML(c) : `<ol class="items">${c.items.map(it => `<li>${esc(it.text)}${it.basis ? `<span class="basis">${esc(it.basis)}</span>` : ''}</li>`).join('')}</ol>`}
      ${noteHTML(c) || hanreiNote(c) ? `<div class="${c.type === '2ステップ' ? 'after' : ''}">${noteHTML(c)}${hanreiNote(c)}</div>` : ''}
    </div>
    ${relatedHTML(c, true)}
    <h2>カードの情報と記録</h2>
    <div class="panel">
      <p class="muted">${esc(c.subject)} › ${esc(c.field)} ・ ${esc(c.id)}${tierTag(c)}${stageTag(c, s)}</p>
      ${metaHTML(c)}
      <dl class="kv">
        <dt>エラー（最近3日の ×）</dt><dd>${s.solved ? `${s.score}回` : 'まだ解いていない'}</dd>
        <dt>解いた日</dt><dd>${s.history.length}日</dd>
      </dl>
      <h3>日ごと（新しい順。○ が付くまでに × を押した回数）</h3>
      ${s.history.length ? `<div class="dates">${s.history.map(dayChip).join('')}</div>` : '<p class="muted">まだない</p>'}
    </div>
    <h2>要修正フラグ</h2>
    <div class="panel">
      <label class="row"><input type="checkbox" id="flag" ${s.flag ? 'checked' : ''}> フラグを立てる（AI が見て直す）</label>
      <textarea id="memo" placeholder="一言メモ（なくてもよい）">${esc(s.memo)}</textarea>
      <div class="row"><button id="saveflag">保存</button><span class="muted" id="flagmsg"></span></div>
    </div>
  `);
  document.getElementById('saveflag').onclick = () => {
    const on = document.getElementById('flag').checked, memo = document.getElementById('memo').value.trim();
    if (on === s.flag && memo === s.memo) return;
    addEvent({ type: 'flag', card: id, on, memo });
    document.getElementById('flagmsg').textContent = '保存した';
    s.flag = on; s.memo = memo;
  };
}

// ---------- 一覧（PC 向け） ----------
const LIST_FILTER = { field: '', flag: false, sort: 'attn' };
function viewList() {
  setNav('list');
  const st = state();
  const fields = [...new Set(CARDS.map(c => `${c.subject} › ${c.field}`))];
  let rows = CARDS.filter(c =>
    (!LIST_FILTER.field || `${c.subject} › ${c.field}` === LIST_FILTER.field) &&
    (!LIST_FILTER.flag || st[c.id].flag));
  if (LIST_FILTER.sort === 'attn') rows = rows.slice().sort(byAttention(st));
  render(`
    <div class="filters">
      <select id="fs"><option value="attn" ${LIST_FILTER.sort === 'attn' ? 'selected' : ''}>要注意の順</option><option value="file" ${LIST_FILTER.sort === 'file' ? 'selected' : ''}>分野の順</option></select>
      <select id="ff"><option value="">分野：すべて</option>${fields.map(f => `<option ${f === LIST_FILTER.field ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select>
      <label><input type="checkbox" id="fflag" ${LIST_FILTER.flag ? 'checked' : ''}> フラグだけ</label>
      <span class="muted">${rows.length}枚</span>
    </div>
    <table>
      <thead><tr><th>最近3日の ×</th><th>分野</th><th>論点</th><th>最近3日（○ が付くまでの × の回数）</th><th>解いた日数</th></tr></thead>
      <tbody>${rows.map(c => {
        const s = st[c.id];
        return `<tr>
          <td>${scoreBadge(s)}</td>
          <td>${esc(c.subject)} › ${esc(c.field)}</td>
          <td><a href="#card/${encodeURIComponent(c.id)}">${esc(c.title)}</a>${s.flag ? ` <span class="flag">🚩</span>` : ''}</td>
          <td><div class="dates">${recentChips(s)}</div></td>
          <td>${s.history.length}</td>
        </tr>`;
      }).join('')}</tbody>
    </table>
  `);
  document.getElementById('fs').onchange = e => { LIST_FILTER.sort = e.target.value; viewList(); };
  document.getElementById('ff').onchange = e => { LIST_FILTER.field = e.target.value; viewList(); };
  document.getElementById('fflag').onchange = e => { LIST_FILTER.flag = e.target.checked; viewList(); };
}

// ---------- 設定 ----------
function viewSettings() {
  setNav('settings');
  const s = settings();
  const ev = events();
  render(`
    <h2>設定</h2>
    <div class="panel">
      <div class="row"><label>1回に解く枚数 <input type="number" id="ps" min="1" max="500" value="${s.perSession}" style="width:5em"> 枚まで</label><span class="muted">要注意の順・まだ解いていない・章や科目をまるごと解く、のとき</span></div>
      <div class="row"><label><input type="checkbox" id="snd" ${s.sound ? 'checked' : ''}> 音を出す（さわったとき・○・×）</label></div>
      <div class="row" style="flex-wrap:wrap"><button id="t1" data-se="none">○ と演出</button><button id="t2" data-se="none">×</button><button id="t3" data-se="none">キー</button><button id="t8" data-se="none">打ちまちがい</button><button id="t4">ボタン</button><button id="t5" data-se="big">大きな選択</button><button id="t6" data-se="none">見つけた</button><button id="t7" data-se="none">解き終わり</button></div>
      <p class="muted" style="margin:0">音：効果音ラボ（${Object.keys(SE_BUF).length}/${Object.keys(SE_FILES).length} 読めた。読めない音は作った音で鳴る）</p>
      <div class="row"><label>この端末の名前 <input type="text" id="dev" value="${esc(s.device)}" style="width:8em"></label><span class="muted">記録のファイル名に使う（例：PC、iPhone）</span></div>
    </div>
    <h2>合い鍵（GitHub）</h2>
    <div class="panel">
      <div class="row"><label>リポジトリ <input type="text" id="repo" value="${esc(s.repo)}" style="width:16em" autocapitalize="off" autocorrect="off" spellcheck="false"></label></div>
      <div class="row"><label>合い鍵 <input type="password" id="tok" value="${esc(s.token)}" placeholder="github_pat_…" style="width:16em" autocomplete="off" autocapitalize="off" spellcheck="false"></label></div>
      <div class="row"><button class="primary" id="savetok" data-se="big">保存して同期</button><button id="syncnow" ${s.token ? '' : 'disabled'}>今すぐ同期</button></div>
      <p class="muted" id="syncmsg" style="margin:4px 0 0">${s.token ? esc(SYNC.state === 'err' ? `同期できない：${SYNC.msg}` : SYNC.at ? `最後に同期：${SYNC.at.toLocaleString()}` : '') : '合い鍵がないときは、このブラウザの中だけで動く（PC で試す形）'}</p>
    </div>
    <h2>記録</h2>
    <div class="panel">
      <p style="margin-top:0">このブラウザにたまっている記録：${ev.length}件</p>
      <div class="row"><button id="export">記録を書き出す（.jsonl）</button></div>
      <div class="row"><button id="wipe" style="color:var(--fix)">${s.token ? 'この端末の記録を消して、GitHub から読み直す' : '記録を全部消す'}</button></div>
      <p class="muted" style="margin:0">${s.token ? 'GitHub にある記録は消えない（消すときは AI に頼む）。この端末の中を GitHub と同じにするとき' : '試しに解いたぶんを消すとき'}</p>
    </div>
  `);
  const save = () => saveSettings(Object.assign(settings(), {
    perSession: Math.max(1, parseInt(document.getElementById('ps').value, 10) || 20),
    sound: document.getElementById('snd').checked,
    device: document.getElementById('dev').value.trim() || 'PC',
  }));
  ['ps', 'snd', 'dev'].forEach(id => document.getElementById(id).onchange = save);
  const after = () => { viewSettings(); };
  document.getElementById('savetok').onclick = async () => {
    const tok = document.getElementById('tok').value.trim(), repo = document.getElementById('repo').value.trim() || DEFAULT_REPO;
    const was = settings().token;
    saveSettings(Object.assign(settings(), { token: tok, repo }));
    if (tok && !was) {
      // 合い鍵なしで試した記録は送らない（PC の試しのぶん）。カードも GitHub から読み直す
      await clearEvents(); CARDS = [];
      try { await clearDecks(); } catch { /* 取っておいたものがない */ }
    }
    if (!tok) { await loadCards(); return after(); }
    document.getElementById('syncmsg').textContent = '同期中…';
    await sync(); after();
  };
  document.getElementById('syncnow').onclick = async () => { document.getElementById('syncmsg').textContent = '同期中…'; await sync(); after(); };
  document.getElementById('t1').onclick = () => markO();
  document.getElementById('t2').onclick = () => markX();
  document.getElementById('t3').onclick = () => SE.tick();
  document.getElementById('t6').onclick = () => fadeOut(SE.check(), 0.6);
  document.getElementById('t8').onclick = () => SE.miss();
  document.getElementById('t7').onclick = () => SE.finish();
  document.getElementById('export').onclick = () => {
    const blob = new Blob([ev.map(e => JSON.stringify(e)).join('\n') + (ev.length ? '\n' : '')], { type: 'application/x-ndjson' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `${today()}_${settings().device}.jsonl`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  document.getElementById('wipe').onclick = async () => {
    if (!settings().token) {
      if (!confirm(`記録 ${ev.length}件を全部消す？（元に戻せない）`)) return;
      await clearEvents(); return viewSettings();
    }
    const n = ev.filter(e => e._p).length;
    if (!confirm(`この端末の記録を消して、GitHub から読み直す？${n ? `\nまだ送っていない記録 ${n}件は消える。` : ''}`)) return;
    await clearEvents();
    document.getElementById('syncmsg').textContent = '読み直し中…';
    await sync({ cards: false }); viewSettings();
  };
}

// ---------- 画面の切り替え ----------
function route() {
  savePos();
  const h = decodeURIComponent(location.hash.slice(1));
  if (h === 'solve') return viewSolve();
  if (h.startsWith('card/')) return viewCard(h.slice(5));
  if (h === 'list') return viewList();
  if (h.startsWith('map/')) return viewMap(h.slice(4));
  if ((h === 'at' || h.startsWith('at/')) && !LOAD_ERROR && MAPS.length) { SESSION = null; return viewMap(null, h.slice(3)); }
  if (h === 'find' || h.startsWith('find/')) return viewFind(h.slice(5));
  if (h === 'pick') return viewPick();
  if (h === 'settings') return viewSettings();
  if (SESSION && h === 'home') SESSION = null;
  return viewHome();
}
window.addEventListener('hashchange', route);
history.scrollRestoration = 'manual';
new ResizeObserver(([e]) => document.documentElement.style.setProperty('--hh', Math.floor(e.target.offsetHeight) + 'px')).observe(document.querySelector('header')); // 上に固定するものを、見出しの帯のすぐ下に置く

(async () => {
  if (TODAY_OVERRIDE) document.getElementById('banner').innerHTML = `<div class="banner">試しの日付：${esc(today())}（?today= を外すと今日に戻る）</div>`;
  if (typeof Celebrate !== 'undefined') Celebrate.init(celebrateSound); // ○ の短い演出（絵を先に読んでおく）
  await loadEvents();
  await loadCards();
  route();
  showSync();
  if (!online()) loadSE();
  if (online()) {
    await sync();
    loadSE(); // 音は合い鍵で非公開のリポジトリから（取っておいたものがあれば、それを使う）
    const h = location.hash;
    if (!SESSION && (h === '' || h === '#home' || h.startsWith('#at') || h === '#list')) route(); // 新しいカード・記録で出し直す
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
