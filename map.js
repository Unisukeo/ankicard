// 暗記カード：問題のつながりの地図（2026-12-22〜）
//   カードの JSON に map（flow：段と単元、issues：論点）があり、カードに issue（論点）・parent（元の問題の id）・rel（関係）があるとき、
//   「全体の流れ（単元）→ 論点 → 問題の枝」で見せる。app.js の CARDS・state・render・startSession などを使う（app.js より前に読む）。
//   関係：言いかえ・同じ考え方・くらべる・続き・例外・事例

let MAPS = []; // [{ subject, field, flow, issues }]
const MAP = Object.assign({ field: '', unit: '', points: false, y: 0 }, loadMap()); // 最後に見ていた単元を覚えておく
function loadMap() { try { return JSON.parse(localStorage.getItem('ankicard.map')) || {}; } catch { return {}; } }
const saveMap = () => localStorage.setItem('ankicard.map', JSON.stringify({ field: MAP.field, unit: MAP.unit }));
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
  return `<details class="rels" ${open ? 'open' : ''}><summary>つながる問題：${esc(c.issue)}（${cards.length}問）</summary>${treeHTML(cards, state(), c.id)}${compareHTML(is, m)}</details>`;
}
// 論点の呼び方は「章›論点」。章を書いていなければ同じ章（m）の論点
const placeOf = m => m.place || m.field.replace(/（.*）$/, '');
function findIssue(name, m) {
  const i = name.indexOf('›');
  const map = i < 0 ? m : MAPS.find(x => placeOf(x) === name.slice(0, i));
  const issue = map && map.issues.find(x => x.name === name.slice(i + 1));
  return issue ? { map, issue } : null;
}
function compareHTML(is, m) {
  const to = is.compare.map(n => findIssue(n, m)).filter(Boolean); // まだない章の論点は出さない
  const links = (label, a) => (a.length ? `<div class="cmp">${label} ${a.map(t => `<a href="#map/${encodeURIComponent(placeOf(t.map) + '›' + t.issue.name)}">${t.map === m ? '' : `<small>${esc(placeOf(t.map))} ›</small> `}${esc(t.issue.name)}</a>`).join('')}</div>` : '');
  return links('くらべる論点', to.filter(t => t.map === m)) + links('ほかの章では', to.filter(t => t.map !== m));
}

// ホーム（2026-12-22〜。論点の階層をふだんから見る）。jump は論点の名前。back はほかの画面から来たとき
function viewMap(jump, back) {
  setNav('home');
  const at = jump && findIssue(jump, MAPS.find(x => x.field === MAP.field) || MAPS[0]);
  const m = at ? at.map : MAPS.find(x => x.field === MAP.field) || MAPS[0];
  const hit = at && at.issue;
  MAP.field = m.field;
  if (hit) MAP.unit = hit.unit;
  const subs = [...new Set(MAPS.map(x => x.subject))], chaps = MAPS.filter(x => x.subject === m.subject); // 科目を選んでから章
  const set = settings();
  const units = m.flow.flatMap(f => f.units);
  if (!units.includes(MAP.unit)) MAP.unit = units[0];
  const st = state();
  const inMap = x => CARDS.filter(c => c.subject === x.subject && c.field === x.field);
  const inUnit = u => inMap(m).filter(c => c.cluster === u);
  const bar = cs => {
    const n = { o: 0, x: 0 };
    cs.forEach(c => { const k = markOf(st[c.id])[0]; if (k !== 'new') n[k]++; });
    return `<span class="pbar" role="img" aria-label="○ ${n.o}、× ${n.x}、まだ ${cs.length - n.o - n.x}"><i class="o" style="width:${100 * n.o / cs.length}%"></i><i class="x" style="width:${100 * n.x / cs.length}%"></i></span>`;
  };
  const cur = inUnit(MAP.unit);
  saveMap();
  const solved = CARDS.filter(c => st[c.id].solved).sort(byAttention(st)), fresh = CARDS.filter(c => !st[c.id].solved);
  const hot = solved.filter(c => st[c.id].score > 0).length;
  const flagged = CARDS.filter(c => st[c.id].flag);
  render(`
    <div class="today">
      <button class="primary" id="attn" data-se="big" ${solved.length ? '' : 'disabled'}>要注意の順<small>× ${hot}枚</small></button>
      <button id="fresh" data-se="big" ${fresh.length ? '' : 'disabled'}>まだのを解く<small>のこり ${fresh.length}枚</small></button>
      <a class="btn" href="#pick">単元を選ぶ<small>いくつでも</small></a>
    </div>
    ${subs.length > 1 ? `<nav class="sbs" aria-label="科目">${subs.map(x => `<button data-sub="${esc(x)}" class="${x === m.subject ? 'sel' : ''}" aria-pressed="${x === m.subject}">${esc(x.replace(/^民法(?=.)/, ''))}</button>`).join('')}</nav>` : ''}
    <div class="where"><span class="muted">${esc(m.subject)} ›</span>
<b>${esc(m.field)}</b></div>
    ${chaps.length > 1 ? `<nav class="chs" aria-label="章">${chaps.map(x => `<button data-map="${esc(x.field)}" class="${x === m ? 'sel' : ''}" aria-pressed="${x === m}"><b>${esc(placeOf(x))}</b><span class="muted">${inMap(x).length}問</span>${bar(inMap(x))}</button>`).join('<i aria-hidden="true">→</i>')}</nav>` : ''}
    ${m.intro ? `<p class="muted">${esc(m.intro)}</p>` : ''}
    <div class="flow">${m.flow.map(f => `<section><h3>${esc(f.step)}</h3><div class="us">${f.units.map(u => {
      const cs = inUnit(u);
      return `<button data-unit="${esc(u)}" class="${u === MAP.unit ? 'sel' : ''}" aria-pressed="${u === MAP.unit}"><b>${esc(u)}</b><span class="muted">${cs.length}問</span>${bar(cs)}</button>`;
    }).join('')}</div></section>`).join('')}</div>
    <div class="uh" id="uh"><h2>${esc(MAP.unit)}</h2><label><input type="checkbox" id="mpts" ${MAP.points ? 'checked' : ''}> 要点を出す</label><button class="primary" id="solveunit" data-se="big">${cur.length}問を解く</button></div>
    <p class="muted">枝の元が基本の問題。枝の札が、元の問題との関係。印は ○ できた・× まちがえた・– まだ。</p>
    ${m.issues.filter(i => i.unit === MAP.unit).map(i => {
      const cs = issueCards(m, i.name);
      return `<section class="iss" data-issue="${esc(i.name)}"><div class="ih"><h3>${esc(i.name)}</h3><button data-solve="${esc(i.name)}" data-se="big">解く（${cs.length}）</button></div>
        ${MAP.points ? `<p class="pt">${esc(i.point)}</p>` : ''}${treeHTML(cs, st)}${compareHTML(i, m)}</section>`;
    }).join('')}
    ${flagged.length ? `<button class="chip" id="flagged" data-se="big">フラグを立てたカードを解く<small>${flagged.length}</small></button>` : ''}
    ${CARDS.some(c => !c.issue) ? `<h2>つながりを付けていないカード</h2>${fieldTree(st, c => !c.issue)}` : ''}
  `, true);
  document.getElementById('attn').onclick = () => startSession('要注意の順', solved.slice(0, set.perSession));
  document.getElementById('fresh').onclick = () => startSession('まだ解いていない', fresh.slice(0, set.perSession));
  const fb = document.getElementById('flagged');
  if (fb) fb.onclick = () => startSession('フラグ', flagged.sort(byAttention(st)));
  const chs = $view.querySelector('.chs');
  if (chs) { const b = chs.querySelector('.sel'); chs.scrollLeft = b.offsetLeft - chs.offsetLeft - (chs.clientWidth - b.offsetWidth) / 2; } // 選んでいる章を見えるところへ
  bindTreeToggles();
  if (back && !hit) window.scrollTo(0, MAP.y); // カードや問題から戻ったら、見ていた場所へ
  $view.querySelectorAll('[data-map]').forEach(b => b.onclick = () => { MAP.field = b.dataset.map; MAP.unit = ''; if (location.hash.startsWith('#map/')) history.replaceState(null, '', '#home'); viewMap(); });
  $view.querySelectorAll('[data-sub]').forEach(b => b.onclick = () => { MAP.field = MAPS.find(x => x.subject === b.dataset.sub).field; MAP.unit = ''; if (location.hash.startsWith('#map/')) history.replaceState(null, '', '#home'); viewMap(); });
  const to = el => el && window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 60 });
  $view.querySelectorAll('[data-unit]').forEach(b => b.onclick = () => { MAP.unit = b.dataset.unit; if (location.hash.startsWith('#map/')) history.replaceState(null, '', '#home'); viewMap(); to(document.getElementById('uh')); });
  $view.querySelectorAll('[data-solve]').forEach(b => b.onclick = () => startSession(b.dataset.solve, issueCards(m, b.dataset.solve)));
  document.getElementById('mpts').onchange = e => { MAP.points = e.target.checked; viewMap(jump); };
  document.getElementById('solveunit').onclick = () => startSession(MAP.unit, cur);
  if (hit) { const el = [...$view.querySelectorAll('.iss')].find(x => x.dataset.issue === hit.name); el.classList.add('hit'); to(el); }
}
