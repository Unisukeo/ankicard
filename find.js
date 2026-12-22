// 暗記カード：検索（2026-12-23〜）。章・単元・論点の名前と、問題の見出し・問題文・理由の文からさがす。
//   場所は #find/ことば。map.js の atHash・placeOf・savePos、app.js の CARDS・state・render を使う
const FIND = { q: '', more: false, y: 0, cards: null, index: [] };
// 全角と半角、大文字と小文字、カタカナとひらがなを区別しない
const foldText = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
const plainText = s => String(s || '').replace(/[【】]/g, '');
const cardQuestion = c => plainText(c.step1 ? c.step1.text : qText(c));
const cardReason = c => plainText(c.step2 ? c.step2.text : '');

function findIndex() {
  if (FIND.cards === CARDS) return FIND.index; // カードを読み直したときだけ作り直す
  FIND.cards = CARDS;
  FIND.index = CARDS.map(c => ({ c, title: foldText(c.title), q: foldText(cardQuestion(c)), r: foldText(cardReason(c)) }));
  return FIND.index;
}
// 空白で区切ったら、全部を含むものだけ。見出し → 問題文 → 理由の文の順に出す
function findAll(q) {
  const words = foldText(q).split(/\s+/).filter(Boolean), has = s => words.every(w => s.includes(w));
  if (!words.length) return null;
  const places = [];
  for (const m of MAPS) {
    const up = `${m.subject} › ${placeOf(m)}`;
    if (has(foldText(placeOf(m)))) places.push({ rank: 0, kind: '章', name: placeOf(m), up: m.subject, href: atHash(m.subject, m.field) });
    for (const u of m.flow.flatMap(f => f.units)) if (has(foldText(u))) places.push({ rank: 1, kind: '単元', name: u, up, href: atHash(m.subject, m.field, u) });
    for (const i of m.issues) if (has(foldText(i.name))) places.push({ rank: 2, kind: '論点', name: i.name, up: `${up} › ${i.unit}`, href: '#map/' + encodeURIComponent(placeOf(m) + '›' + i.name) });
  }
  places.sort((a, b) => a.rank - b.rank);
  const cards = [];
  for (const x of findIndex()) {
    const rank = has(x.title) ? 0 : has(x.title + '\n' + x.q) ? 1 : has(x.title + '\n' + x.q + '\n' + x.r) ? 2 : -1;
    if (rank >= 0) cards.push({ rank, c: x.c });
  }
  cards.sort((a, b) => a.rank - b.rank);
  return { words, places, cards };
}
// 当たったことばに印。文字の数が変わる変換（㈱など）があるときは、印を付けずにそのまま出す
function markText(s, words) {
  const f = foldText(s);
  if (f.length !== s.length) return esc(s);
  const on = new Array(s.length).fill(false);
  for (const w of words) for (let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + w.length)) on.fill(true, i, i + w.length);
  let out = '';
  for (let i = 0; i < s.length;) { let j = i; while (j < s.length && on[j] === on[i]) j++; const t = esc(s.slice(i, j)); out += on[i] ? `<mark>${t}</mark>` : t; i = j; }
  return out;
}
function findResultHTML(q) {
  const R = findAll(q), PLACES = 12, N = 30;
  if (!R) return '<p class="muted">例：被担保債権、398条、詐害行為 登記（空白で区切ると、両方を含むもの）</p>';
  if (!R.places.length && !R.cards.length) return `<p>「${esc(q)}」は見つからない。</p><p class="muted">短いことばにするか、言いかえてみて。</p>`;
  const st = state(), more = FIND.more, cut = (xs, n) => (more ? xs : xs.slice(0, n));
  const rest = more ? 0 : Math.max(0, R.places.length - PLACES) + Math.max(0, R.cards.length - N);
  return `${R.places.length ? `<h2>章・単元・論点（${R.places.length}）</h2><ul class="gos">${cut(R.places, PLACES).map(p => `<li><a class="go" href="${p.href}"><span class="fp"><span class="cn"><span class="kd">${p.kind}</span>${markText(p.name, R.words)}</span><small>${esc(p.up)}</small></span></a></li>`).join('')}</ul>` : ''}
    ${R.cards.length ? `<h2>問題（${R.cards.length}）</h2><ul class="gos">${cut(R.cards, N).map(({ rank, c }) => {
      const [cls, mark, label] = markOf(st[c.id]);
      return `<li><a class="go" href="#card/${encodeURIComponent(c.id)}"><span class="fp"><span class="cn"><span class="mk ${cls}" title="${label}" aria-label="${label}">${mark}</span>${markText(c.title, R.words)}</span><span class="fq">${markText(cardQuestion(c), R.words)}</span><small>${esc(c.subject)} › ${esc(c.field.replace(/（.*）$/, ''))}${c.cluster ? ' › ' + esc(c.cluster) : ''}${rank === 2 ? '<b>・理由の文にある</b>' : ''}</small></span></a></li>`;
    }).join('')}</ul>` : ''}
    ${rest ? `<button id="fmore">残り ${rest}件も出す</button>` : ''}`;
}
function viewFind(q) {
  setNav('find');
  const keep = q === '' || q === FIND.q; // 上の「検索」から来たときと、もどったときは、前のことばのまま
  if (!keep) { FIND.q = q; FIND.more = false; FIND.y = 0; }
  render(`<div class="fd"><label class="fl" for="fq">単元・論点・問題をさがす</label>
    <input type="search" id="fq" value="${esc(FIND.q)}" autocomplete="off" enterkeyhint="search">
    <div id="fres" aria-live="polite"></div></div>`, true);
  const input = document.getElementById('fq'), res = document.getElementById('fres');
  const show = () => {
    res.innerHTML = findResultHTML(FIND.q);
    const b = document.getElementById('fmore');
    if (b) b.onclick = () => { FIND.more = true; show(); };
  };
  input.oninput = () => {
    if (input.value.trim() === FIND.q) return;
    FIND.q = input.value.trim(); FIND.more = false; FIND.y = 0;
    history.replaceState(null, '', FIND.q ? '#find/' + encodeURIComponent(FIND.q) : '#find'); // もどったとき、同じことばで出す
    show();
  };
  input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) input.blur(); }; // スマホのキーボードをしまう
  show();
  window.scrollTo(0, FIND.y);
  if (!FIND.q || (q === '' && !FIND.y)) { input.focus({ preventScroll: true }); input.select(); }
}
