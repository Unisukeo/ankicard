// 暗記カード：新しい答え方（2026-12-03〜。議題ボード「問題集から暗記カードへ」の議題5・6）
//   穴埋め（スロットにチップを選ぶ。フェーズが上がるとスロットが増え、上のフェーズで並べ替え）・
//   2ステップ（ステップ1 ○× → ステップ2 理由の穴埋め）・グループ分け（チップをカテゴリへ）
//   名前は議題7（2026-12-07 ぐーぐる決定）。app.js の SESSION・record・markO・markX・SE などを使う
//   （app.js より前に読み、呼ばれるのは app.js が読まれたあと）。
//
// カードの形（cards/<科目>_<分野>.json）：
//   どの形も { id, subject（科目）, field（分野）, title（タイトル）, cluster（クラスタ）, kind（種別：条文・判例・知識・事例）,
//             tier（ティア 1〜3）, source（出典 {book, place, q, tags, count}）, note?（解説の本文）, shushi?, hanrei? }
//   穴埋め     { type:'穴埋め', text:'…【法定代理人】…', slots:[{ ans, stage, dummy:[…] }, …],
//               sort?:{ stage, lead?, chips:[…], dummy:[…] } }
//     【 】がスロット。slots は文の中の順。stage は「フェーズNから開く」（書かなければ1）。
//     ans が正解チップ、dummy がダミーチップ（3つまで出す。足りなければほかのスロットの答えで埋める）。
//     sort があると、そのフェーズからは並べ替え（chips を正しい順に。dummy はダミーチップ）。
//   2ステップ  { type:'2ステップ', step1:{ text, ans:'o'|'x' }, step2:{ text:'…【 】…', slots:[…] } }
//     ステップ1を間違えてもステップ2に進む。両方 ○ のときだけカードが ○（2026-12-03 ぐーぐる）
//   グループ分け { type:'グループ分け', text, categories:['…', …], chips:[{ text, cat:0, basis? }, …] }
//     チップを1枚ずつ出し、カテゴリを押して分ける。全部合っていれば ○
//   どの形でも shushi:{ text, src? } を書くと、答えのあとに条文の趣旨を出す（src は出典。なければ AI のまとめ）
//   古い名前（bundle・topic・tier 土台/標準/仕上げ・memo・unit・blanks・2段 q1/q2・question・boxes・items）は
//   normCard が読み替える（暗記カード/card_v2.py と同じ）

// 古い名前のカードを新しい名前にする（新しい名前のカードはそのまま）
const TIER_NO = { 土台: 1, 標準: 2, 仕上げ: 3 };
function normCard(c) {
  const o = Object.assign({}, c);
  const mv = (from, to) => { if (o[to] === undefined && o[from] !== undefined) o[to] = o[from]; delete o[from]; };
  if (o.type === '2段') o.type = '2ステップ';
  mv('bundle', 'cluster'); mv('topic', 'title'); mv('memo', 'note');
  if (TIER_NO[o.tier]) o.tier = TIER_NO[o.tier];
  if (typeof o.source !== 'object' || o.source === null) {
    o.source = { book: o.unit || '', q: o.source || '' };
  }
  delete o.unit;
  const slotsOf = x => x && (x.slots || x.blanks) || [];
  if (o.type === '穴埋め') {
    o.slots = slotsOf(o); delete o.blanks;
    if (o.sort && o.sort.pieces && !o.sort.chips) { o.sort = Object.assign({}, o.sort, { chips: o.sort.pieces }); delete o.sort.pieces; }
  } else if (o.type === '2ステップ') {
    const s1 = o.step1 || o.q1, s2 = o.step2 || o.q2;
    o.step1 = { text: s1.text, ans: s1.ans };
    o.step2 = { text: s2.text, slots: slotsOf(s2) };
    delete o.q1; delete o.q2;
  } else if (o.type === 'グループ分け') {
    mv('question', 'text'); mv('boxes', 'categories');
    if (!o.chips && o.items) o.chips = o.items.map(it => Object.assign({ text: it.text, cat: it.box }, it.basis ? { basis: it.basis } : {}));
    delete o.items;
  }
  if (!o.kind) o.kind = o.type === '2ステップ' ? '事例' : o.hanrei ? '判例' : (o.shushi || /^\S*?\d+条/.test(o.title || '')) ? '条文' : '知識';
  return o;
}

const KIND_TYPES = ['穴埋め', '2ステップ', 'グループ分け'];
const isKind = c => !!c && KIND_TYPES.includes(c.type);
function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- スロット ----------
// 文を【 】で切る：['文', {i:0, ans}, '文', …]
function splitBlanks(text) {
  const out = []; let i = 0;
  String(text || '').split(/【([^】]*)】/).forEach((s, k) => { if (k % 2) out.push({ i: i++, ans: s }); else if (s) out.push(s); });
  return out;
}
// スロットを埋める状態。今のフェーズより上で開くスロットは、答えが見えたまま出す
function newFill(text, slots, stage) {
  const parts = splitBlanks(text);
  const bl = parts.filter(p => typeof p === 'object').map(p => Object.assign({ ans: p.ans }, slots[p.i] || {}));
  const active = bl.map((_, i) => i).filter(i => (bl[i].stage || 1) <= stage);
  const pool = bl.map(b => b.ans);
  const choices = {};
  for (const i of active) {
    const d = shuffle((bl[i].dummy || []).filter(x => x !== bl[i].ans)).slice(0, 3);
    for (const x of pool) if (d.length < 3 && x !== bl[i].ans && !d.includes(x)) d.push(x);
    choices[i] = shuffle([bl[i].ans, ...d]);
  }
  return { parts, bl, active, choices, pos: 0, picked: [], ok: [] };
}
const fillDone = F => F.pos >= F.active.length;
function fillHTML(F) {
  const cur = F.active[F.pos];
  return `<div class="fill">${F.parts.map(p => {
    if (typeof p === 'string') return esc(p);
    const b = F.bl[p.i], k = F.active.indexOf(p.i);
    if (k < 0) return `<span class="bk shown">${esc(b.ans)}</span>`;
    if (k < F.pos) return F.ok[k] ? `<span class="bk ok">${esc(b.ans)}</span>` : `<span class="bk ng"><s>${esc(F.picked[k])}</s> ${esc(b.ans)}</span>`;
    return `<span class="bk ${p.i === cur ? 'cur' : 'todo'}">？</span>`;
  }).join('')}</div>`;
}
function choicesHTML(F) {
  if (fillDone(F)) return '';
  return `<div class="choices">${F.choices[F.active[F.pos]].map((x, n) => `<button class="ch" data-pick="${n}" data-se="none"><span class="kn">${n + 1}</span>${esc(x)}</button>`).join('')}</div>`;
}
// 選んだ。合っていれば true
function pickFill(F, n) {
  const i = F.active[F.pos], x = F.choices[i][n];
  if (x == null) return null;
  const ok = x === F.bl[i].ans;
  F.picked.push(x); F.ok.push(ok); F.pos++;
  return ok;
}
const fillAllOk = F => F.ok.every(Boolean);

// ---------- 1枚の始まり ----------
function kindInit(c, s) {
  const stage = (s && s.stage) || 1;
  if (c.type === '穴埋め') {
    if (c.sort && stage >= (c.sort.stage || 1)) {
      return { type: 'sort', stage, pieces: shuffle([...(c.sort.chips || []), ...(c.sort.dummy || [])]), placed: [], done: null };
    }
    return { type: 'fill', stage, F: newFill(c.text, c.slots || [], stage), done: null };
  }
  if (c.type === '2ステップ') return { type: 'two', stage, step: 1, s1: null, F: newFill(c.step2.text, c.step2.slots || [], stage), done: null };
  if (c.type === 'グループ分け') return { type: 'group', order: shuffle(c.chips.map((_, i) => i)), pos: 0, chosen: {}, done: null };
  return null;
}

// ---------- 画面 ----------
// [問題の帯に入れる問い, 答えの面, カードの下のボタン]（2026-12-05 問題と答えを分けた）
function kindHTML(S, c) {
  const K = S.k;
  let ask = '', inner = '', bar = '';
  if (K.type === 'fill') { ask = fillHTML(K.F); inner = K.done ? '' : choicesHTML(K.F); }
  else if (K.type === 'sort') {
    const P = K.pieces;
    ask = `<div class="lead">${esc(c.sort.lead || 'チップを正しい順に並べて文にする（ダミーチップもある）')}</div>`;
    inner = `<div class="sline">${K.placed.length ? K.placed.map((i, n) => `<button class="pc on" data-unplace="${n}" data-se="none">${esc(P[i])}</button>`).join('') : '<span class="muted">下のチップを押して並べる（並べたチップを押すと戻る）</span>'}</div>
      ${K.done ? `<div class="sans ${K.done.ok ? 'ok' : 'ng'}"><b>正しい文</b>${esc(c.sort.chips.join(''))}</div>`
        : `<div class="spool">${P.map((x, i) => K.placed.includes(i) ? '' : `<button class="pc" data-place="${i}" data-se="none">${esc(x)}</button>`).join('')}</div>`}`;
    if (!K.done) bar = `<button class="primary big" id="kconfirm" style="margin-top:14px" ${K.placed.length ? '' : 'disabled'}>これで決める</button>`;
  } else if (K.type === 'two') {
    // 問題と答えが主役：ステップ1・2 を1枚の中の2つの面にする。ボタンもその面の中（2026-12-22）
    const mark = a => (a === 'o' ? '○' : '×');
    const ok1 = K.s1 === c.step1.ans;
    ask = `<section class="st ${K.step === 1 ? 'on' : 'past'}"><h2 class="sth"><b>ステップ1</b>正しい？ 誤り？</h2><div class="stq">${esc(c.step1.text)}</div>
        ${K.step === 1 ? `<div class="answer-bar"><button class="o" data-ox="o" data-se="none">○<small>正しい</small></button><button class="x" data-ox="x" data-se="none">×<small>誤り</small></button></div>`
          : `<div class="r1 ${ok1 ? 'ok' : 'ng'}">${ok1 ? `${mark(c.step1.ans)} 正解` : `正しくは ${mark(c.step1.ans)}（${mark(K.s1)} を押した）`}</div>`}</section>
      <section class="st ${K.step === 1 ? 'wait' : 'on slide-in'}"><h2 class="sth"><b>ステップ2</b>理由は？</h2>${K.step === 1 ? '' : fillHTML(K.F) + (K.done ? '' : choicesHTML(K.F))}</section>`;
  } else if (K.type === 'group') {
    const cur = K.order[K.pos];
    const placed = K.order.slice(0, K.pos);
    ask = K.done ? '' : `<div class="fuda-wrap"><span class="muted">${K.pos + 1} / ${c.chips.length}</span><div class="fuda" id="fuda">${esc(c.chips[cur].text)}</div></div>`;
    inner = `<div class="gboxes">${c.categories.map((b, n) => `<button class="gbox" data-box="${n}" data-se="none" ${K.done ? 'disabled' : ''}>
        <span class="gname">${K.done ? '' : `<span class="kn">${n + 1}</span>`}${esc(b)}</span>
        ${placed.filter(i => c.chips[i].cat === n).map(i => `<span class="gi ${K.chosen[i] === n ? 'ok' : 'ng'}">${esc(c.chips[i].text)}${K.chosen[i] === n ? '' : `<small>「${esc(c.categories[K.chosen[i]])}」に入れた</small>`}</span>`).join('')}
      </button>`).join('')}</div>`;
  }
  if (K.done) {
    inner += `<div class="judge ${K.done.ok ? 'o' : 'x'}">${K.done.ok ? '○' : '×'}${S.sec != null ? `<span class="muted" style="font-weight:400;font-size:13px;margin-left:8px">${S.sec}秒</span>` : ''}</div>`
      + shushiHTML(c) + noteHTML(c) + hanreiNote(c);
    bar = `<div class="answer-bar"><button class="next" id="bn">次へ</button></div>`;
  }
  return [ask, inner, bar];
}
function kindBind(S, c) {
  const K = S.k;
  $view.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => kindPick(S, c, +b.dataset.pick));
  $view.querySelectorAll('[data-ox]').forEach(b => b.onclick = () => kindOX(S, c, b.dataset.ox));
  $view.querySelectorAll('[data-box]').forEach(b => b.onclick = () => kindBox(S, c, +b.dataset.box));
  $view.querySelectorAll('[data-place]').forEach(b => b.onclick = () => { SE.tick(); K.placed.push(+b.dataset.place); viewSolve(); });
  $view.querySelectorAll('[data-unplace]').forEach(b => b.onclick = () => { SE.tick(); K.placed.splice(+b.dataset.unplace, 1); viewSolve(); });
  const kc = document.getElementById('kconfirm');
  if (kc) kc.onclick = () => kindConfirmSort(S, c);
  const bn = document.getElementById('bn');
  if (bn) bn.onclick = () => kindNext(S, c);
}

// ---------- 答える ----------
function kindFinish(S, ok) {
  const K = S.k;
  S.sec = elapsedSec(S);
  K.done = { ok };
  if (ok) markO(); else markX();
  viewSolve();
  if (!ok) document.getElementById('qcard')?.classList.add('shake');
}
function kindPick(S, c, n) {
  const K = S.k;
  if (K.done || S.busy || !(K.type === 'fill' || (K.type === 'two' && K.step === 2))) return;
  const ok = pickFill(K.F, n);
  if (ok == null) return;
  if (!fillDone(K.F)) { if (ok) fadeOut(SE.check(), 0.5); else SE.miss(); viewSolve(); return; }
  kindFinish(S, fillAllOk(K.F) && (K.type === 'fill' || K.s1 === c.step1.ans));
}
function kindOX(S, c, a) {
  const K = S.k;
  if (K.type !== 'two' || K.step !== 1 || S.busy) return;
  K.s1 = a; K.step = 2;
  if (a === c.step1.ans) fadeOut(SE.check(), 0.5); else SE.miss();
  if (!K.F.active.length) return kindFinish(S, a === c.step1.ans); // ステップ2にスロットがないとき
  viewSolve();
}
function kindBox(S, c, n) {
  const K = S.k;
  if (K.type !== 'group' || K.done || S.busy || n < 0 || n >= c.categories.length) return;
  const i = K.order[K.pos];
  K.chosen[i] = n; K.pos++;
  const ok = c.chips[i].cat === n;
  if (K.pos < K.order.length) { if (ok) fadeOut(SE.check(), 0.5); else SE.miss(); viewSolve(); return; }
  kindFinish(S, K.order.every(j => K.chosen[j] === c.chips[j].cat));
}
function kindConfirmSort(S, c) {
  const K = S.k;
  if (K.type !== 'sort' || K.done || !K.placed.length || S.busy) return;
  const got = K.placed.map(i => K.pieces[i]);
  kindFinish(S, got.length === c.sort.chips.length && got.every((x, n) => x === c.sort.chips[n]));
}
// 記録して次へ
function kindNext(S, c) {
  const K = S.k;
  if (!K || !K.done || S.busy) return;
  let extra = {};
  if (K.type === 'fill') extra = { stage: K.stage, slots: K.F.ok.map(Number), picked: K.F.picked };
  else if (K.type === 'sort') extra = { stage: K.stage, order: K.placed.map(i => K.pieces[i]) };
  else if (K.type === 'two') extra = { stage: K.stage, steps: [K.s1 === c.step1.ans ? 'o' : 'x', fillAllOk(K.F) ? 'o' : 'x'], s1: K.s1, slots: K.F.ok.map(Number), picked: K.F.picked };
  else if (K.type === 'group') extra = { sorted: c.chips.map((_, i) => K.chosen[i] ?? null) };
  record(K.done.ok ? 'o' : 'x', extra);
  advance();
}
// キー：チップは 1〜4、2ステップのステップ1は ○ が 1 か O・× が 2 か X、カテゴリは 1〜、次へ・決めるは Enter
function kindKey(S, c, k) {
  const K = S.k;
  if (K.done) { if (k === 'enter' || k === ' ') { kindNext(S, c); return true; } return false; }
  if (K.type === 'two' && K.step === 1) {
    if (k === '1' || k === 'o') { kindOX(S, c, 'o'); return true; }
    if (k === '2' || k === 'x') { kindOX(S, c, 'x'); return true; }
    return false;
  }
  if (/^[1-9]$/.test(k)) {
    if (K.type === 'group') kindBox(S, c, +k - 1); else if (K.type !== 'sort') kindPick(S, c, +k - 1);
    return true;
  }
  if (K.type === 'sort' && k === 'enter') { kindConfirmSort(S, c); return true; }
  return false;
}

// 条文の趣旨（条文のカードの答えのあとに出す。2026-12-04 ぐーぐるの希望）
//   shushi:{ text, src }。src は出典（本と頁）。書いていなければ「AI のまとめ」と出す
function shushiHTML(c) {
  const h = c.shushi; if (!h || !h.text) return '';
  return `<div class="shushi"><b>趣旨</b>${esc(h.text)}<span class="src ${h.src ? 'ok' : ''}">${h.src ? esc(h.src) : 'AI のまとめ（テキストで確かめてね）'}</span></div>`;
}

// 解説の本文（前のメモ。JSON の note）
function noteHTML(c) { return c.note ? `<div class="memo">${esc(c.note)}</div>` : ''; }

// ---------- カードの記録の画面：答えを全部見せる ----------
function kindAnswerHTML(c) {
  return kindAnswerBody(c) + shushiHTML(c);
}
function kindAnswerBody(c) {
  const fillAll = (text, slots) => `<div class="fill">${splitBlanks(text).map(p => typeof p === 'string' ? esc(p)
    : `<span class="bk ok">${esc((slots[p.i] && slots[p.i].ans) || p.ans)}${c.type === '穴埋め' ? `<sup>${(slots[p.i] && slots[p.i].stage) || 1}</sup>` : ''}</span>`).join('')}</div>`;
  if (c.type === '穴埋め') {
    return fillAll(c.text, c.slots || [])
      + (c.sort ? `<div class="lead">フェーズ${c.sort.stage || 1}から並べ替え：${c.sort.chips.map(esc).join(' ／ ')}${(c.sort.dummy || []).length ? `<span class="muted">（ダミーチップ：${c.sort.dummy.map(esc).join('・')}）</span>` : ''}</div>` : '')
      + '<p class="muted" style="margin:6px 0 0">スロットの右上の数字は、そのスロットが開くフェーズ</p>';
  }
  if (c.type === '2ステップ') {
    return `<section class="st on"><h2 class="sth"><b>ステップ1</b>正しい？ 誤り？</h2><div class="stq">${esc(c.step1.text)}</div><div class="r1 ok">${c.step1.ans === 'o' ? '○ 正しい' : '× 誤り'}</div></section>
      <section class="st on"><h2 class="sth"><b>ステップ2</b>理由は？</h2>${fillAll(c.step2.text, c.step2.slots || [])}</section>`;
  }
  if (c.type === 'グループ分け') {
    return `<div class="gboxes">${c.categories.map((b, n) => `<div class="gbox"><span class="gname">${esc(b)}</span>${c.chips.filter(it => it.cat === n).map(it => `<span class="gi ok">${esc(it.text)}${it.basis ? `<small>${esc(it.basis)}</small>` : ''}</span>`).join('')}</div>`).join('')}</div>`;
  }
  return '';
}
