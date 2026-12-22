// 暗記カード：問題のつながりの地図（2026-12-22〜）
//   カードの JSON に map（flow：段と単元、issues：論点）があり、カードに issue（論点）・parent（元の問題の id）・rel（関係）があるとき、
//   「全体の流れ（単元）→ 論点 → 問題の枝」で見せる。app.js の CARDS・state・render・startSession などを使う（app.js より前に読む）。
//   関係：言いかえ・同じ考え方・くらべる・続き・例外・事例

let MAPS = []; // [{ subject, field, flow, issues }]
const MAP = { field: '', unit: '', points: false };
const mapOf = c => MAPS.find(m => m.subject === c.subject && m.field === c.field);
const issueCards = (m, name) => CARDS.filter(c => c.subject === m.subject && c.field === m.field && c.issue === name);
const markOf = s => (!s.solved ? ['new', '–', 'まだ'] : s.history[0].x ? ['x', '×', '最近まちがえた'] : ['o', '○', '最近まちがえていない']);

// 1つの論点の枝。now は今のカードの id（あれば「いまここ」）
function treeHTML(cards, st, now) {
  const kids = p => cards.filter(c => (c.parent || '') === p);
  const node = c => {
    const [cls, mark, label] = markOf(st[c.id]);
    const sub = kids(c.id);
    return `<li>${c.rel ? `<span class="rel r-${esc(c.rel)}">${esc(c.rel)}</span>` : ''}<a class="nd ${c.id === now ? 'now' : ''}" href="#card/${encodeURIComponent(c.id)}" ${c.id === now ? 'aria-current="true"' : ''}>
      <span class="mk ${cls}" title="${label}" aria-label="${label}">${mark}</span><span class="nt">${esc(c.title)}</span>${c.id === now ? '<span class="tg">いまここ</span>' : ''}<span class="tg ${c.level === '応用' ? 'adv' : ''}">${esc(c.level || '')}${c.kind === '事例' ? '・事例' : ''}</span></a>
      ${sub.length ? `<ul>${sub.map(node).join('')}</ul>` : ''}</li>`;
  };
  return `<ul class="mt">${kids('').map(node).join('')}</ul>`;
}
// カードの画面・答えのあとに出す「つながる問題」
function relatedHTML(c, open) {
  const m = c.issue && mapOf(c);
  if (!m) return '';
  const cards = issueCards(m, c.issue), is = m.issues.find(i => i.name === c.issue);
  if (cards.length < 2 && !is.compare.length) return '';
  return `<details class="rels" ${open ? 'open' : ''}><summary>つながる問題：${esc(c.issue)}（${cards.length}問）</summary>${treeHTML(cards, state(), c.id)}${compareHTML(is)}</details>`;
}
const compareHTML = is => (is.compare.length ? `<div class="cmp">くらべる論点 ${is.compare.map(n => `<a href="#map/${encodeURIComponent(n)}">${esc(n)}</a>`).join('')}</div>` : '');

function viewMap(jump) {
  setNav('list');
  if (!MAPS.length) return viewList();
  const m = MAPS.find(x => x.field === MAP.field) || MAPS[0];
  const hit = jump && m.issues.find(i => i.name === jump);
  if (hit) MAP.unit = hit.unit;
  const units = m.flow.flatMap(f => f.units);
  if (!units.includes(MAP.unit)) MAP.unit = units[0];
  const st = state();
  const inUnit = u => CARDS.filter(c => c.subject === m.subject && c.field === m.field && c.cluster === u);
  const bar = cs => {
    const n = { o: 0, x: 0 };
    cs.forEach(c => { const k = markOf(st[c.id])[0]; if (k !== 'new') n[k]++; });
    return `<span class="pbar" role="img" aria-label="○ ${n.o}、× ${n.x}、まだ ${cs.length - n.o - n.x}"><i class="o" style="width:${100 * n.o / cs.length}%"></i><i class="x" style="width:${100 * n.x / cs.length}%"></i></span>`;
  };
  const cur = inUnit(MAP.unit);
  render(`
    <div class="filters"><div class="seg"><button class="sel">つながり</button><button id="totable">表</button></div>
      ${MAPS.length > 1 ? `<select id="mf">${MAPS.map(x => `<option ${x === m ? 'selected' : ''}>${esc(x.field)}</option>`).join('')}</select>` : `<b>${esc(m.field)}</b>`}</div>
    <p class="muted">上から下へ、話が進む順。単元を押すと、中の問題が下に出る。</p>
    <div class="flow">${m.flow.map(f => `<section><h3>${esc(f.step)}</h3><div class="us">${f.units.map(u => {
      const cs = inUnit(u);
      return `<button data-unit="${esc(u)}" class="${u === MAP.unit ? 'sel' : ''}" aria-pressed="${u === MAP.unit}"><b>${esc(u)}</b><span class="muted">${cs.length}問</span>${bar(cs)}</button>`;
    }).join('')}</div></section>`).join('')}</div>
    <div class="uh" id="uh"><h2>${esc(MAP.unit)}</h2><label><input type="checkbox" id="mpts" ${MAP.points ? 'checked' : ''}> 要点を出す</label><button class="primary" id="solveunit" data-se="big">${cur.length}問を解く</button></div>
    <p class="muted">枝の元が基本の問題。枝の札が、元の問題との関係。印は ○ できた・× まちがえた・– まだ。</p>
    ${m.issues.filter(i => i.unit === MAP.unit).map(i => {
      const cs = issueCards(m, i.name);
      return `<section class="iss" data-issue="${esc(i.name)}"><div class="ih"><h3>${esc(i.name)}</h3><button data-solve="${esc(i.name)}" data-se="big">解く（${cs.length}）</button></div>
        ${MAP.points ? `<p class="pt">${esc(i.point)}</p>` : ''}${treeHTML(cs, st)}${compareHTML(i)}</section>`;
    }).join('')}
  `, true);
  document.getElementById('totable').onclick = () => { location.hash = 'table'; };
  const mf = document.getElementById('mf');
  if (mf) mf.onchange = e => { MAP.field = e.target.value; MAP.unit = ''; viewMap(); };
  const to = el => el && window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 60 });
  $view.querySelectorAll('[data-unit]').forEach(b => b.onclick = () => { MAP.unit = b.dataset.unit; if (location.hash !== '#list') history.replaceState(null, '', '#list'); viewMap(); to(document.getElementById('uh')); });
  $view.querySelectorAll('[data-solve]').forEach(b => b.onclick = () => startSession(b.dataset.solve, issueCards(m, b.dataset.solve)));
  document.getElementById('mpts').onchange = e => { MAP.points = e.target.checked; viewMap(jump); };
  document.getElementById('solveunit').onclick = () => startSession(MAP.unit, cur);
  if (hit) { const el = [...$view.querySelectorAll('.iss')].find(x => x.dataset.issue === jump); el.classList.add('hit'); to(el); }
}
