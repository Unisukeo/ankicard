// 暗記カード：問題のつながりの地図（2026-12-22〜）
//   カードの JSON に map（flow：段と単元、issues：論点）があり、カードに issue（論点）・parent（元の問題の id）・rel（関係）があるとき、
//   「全体の流れ（単元）→ 論点 → 問題の枝」で見せる。app.js の CARDS・state・render・startSession などを使う（app.js より前に読む）。
//   関係：言いかえ・同じ考え方・くらべる・続き・例外・事例

let MAPS = []; // [{ subject, field, flow, issues }]
const MAP = Object.assign({ subject: '', field: '', unit: '', points: false }, loadMap(), { pos: {}, last: [] }); // 最後に見ていた場所を覚えておく。pos は場所ごとのスクロールの位置、last はひとつ前に見ていた場所
function loadMap() { try { return JSON.parse(localStorage.getItem('ankicard.map')) || {}; } catch { return {}; } }
const saveMap = () => localStorage.setItem('ankicard.map', JSON.stringify({ subject: MAP.subject, field: MAP.field, unit: MAP.unit }));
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

const lawOf = s => (/^(民法|不登法|会社法|商法|商登法|民訴法|民執法|民保法)/.exec(s) || [s])[0]; // 科目の名前の頭が法律の名前
// ホーム（2026-12-22〜。論点の階層をふだんから見る。2026-12-23 から1段ずつ下りる形）
//   すべて（科目の一覧）→ 科目（章の一覧）→ 章（単元の流れ）→ 単元（論点と問題の枝）。場所は #at/科目›章›単元 で表す
const savePos = () => { if (document.querySelector('.pl')) MAP.pos[MAP.here] = scrollY; else if (document.querySelector('.fd')) FIND.y = scrollY; }; // 画面を替える前に、見ていた位置を覚える
const atHash = (...p) => '#at' + (p.length ? '/' + encodeURIComponent(p.join('›')) : '');
// at は「科目›章›単元」（空ならいちばん上）。null なら最後に見ていた場所。jump は論点の名前（「章›論点」）
function viewMap(jump, at) {
  setNav('home');
  const hit = jump && findIssue(jump, MAPS.find(x => x.field === MAP.field) || MAPS[0]);
  let [subject, field, unit] = hit ? [hit.map.subject, hit.map.field, hit.issue.unit] : at == null ? [MAP.subject, MAP.field, MAP.unit] : at.split('›');
  let m = MAPS.find(x => x.field === field && (!subject || x.subject === subject)); // ない場所なら、その手前の段を出す
  if (m) subject = m.subject;
  if (!MAPS.some(x => x.subject === subject)) subject = '';
  if (!m) field = '';
  if (!m || !m.flow.some(f => f.units.includes(unit))) unit = '';
  const path = [subject, field, unit].filter(Boolean), key = path.join('›');
  if (MAP.here !== undefined && MAP.here !== key) MAP.last = MAP.here.split('›');
  MAP.here = key;
  Object.assign(MAP, { subject: subject || '', field: field || '', unit: unit || '' });
  saveMap();

  const st = state(), set = settings();
  const inMap = x => CARDS.filter(c => c.subject === x.subject && c.field === x.field);
  const bar = cs => {
    const n = { o: 0, x: 0 };
    cs.forEach(c => { const k = markOf(st[c.id])[0]; if (k !== 'new') n[k]++; });
    return `<span class="pbar" role="img" aria-label="○ ${n.o}、× ${n.x}、まだ ${cs.length - n.o - n.x}"><i class="o" style="width:${100 * n.o / cs.length}%"></i><i class="x" style="width:${100 * n.x / cs.length}%"></i></span>`;
  };
  const was = (...p) => p.every((x, i) => MAP.last[i] === x) ? '<small class="was">さっき見た</small>' : ''; // 上にもどったとき、どこから来たか
  const row = (p, name, note, cs) => `<li><a class="go" href="${atHash(...p)}"><span class="cn">${esc(name)}${was(...p)}</span><span class="muted">${note}</span>${bar(cs)}</a></li>`;
  const names = ['すべて', subject, m && placeOf(m), unit].slice(0, path.length + 1);
  const crumbs = path.length ? `<div class="crumbs"><a class="btn up" href="${atHash(...path.slice(0, -1))}"><span aria-hidden="true">‹</span> 戻る</a>
      <nav aria-label="いまの場所"><ol>${names.map((n, i) => `<li>${i === path.length ? `<span aria-current="page">${esc(n)}</span>` : `<a href="${atHash(...path.slice(0, i))}">${esc(n)}</a>`}</li>`).join('')}</ol></nav></div>` : '';
  const pager = (label, xs, i, to) => `<nav class="pn" aria-label="前後の${label}">${[[i - 1, '前'], [i + 1, '次']].map(([k, w]) => xs[k] ? `<a class="btn" href="${atHash(...to(xs[k]))}"><small>${w}の${label}</small>${esc(xs[k].name)}</a>` : '<span></span>').join('')}</nav>`;

  // 科目・章をまるごと解く：まだのを本の順に、なくなったら要注意の順に。1回の枚数は設定のとおり
  const batch = cs => [...cs.filter(c => !st[c.id].solved), ...cs.filter(c => st[c.id].solved).sort(byAttention(st))].slice(0, set.perSession);
  const solveAll = (cs, what) => {
    const n = batch(cs).length, left = cs.filter(c => !st[c.id].solved).length;
    return `<button class="primary all" id="solveall" data-se="big">この${what}を解く<small>${cs.length > n ? `${cs.length}問から ${n}問ずつ` : `${n}問`}・${left ? `まだ ${left}問` : 'ひととおり解いた。要注意の順に出す'}</small></button>`;
  };
  let body, act = () => {};
  if (!path.length) {
    const solved = CARDS.filter(c => st[c.id].solved).sort(byAttention(st)), fresh = CARDS.filter(c => !st[c.id].solved);
    const hot = solved.filter(c => st[c.id].score > 0).length, flagged = CARDS.filter(c => st[c.id].flag);
    const subs = [...new Set(MAPS.map(x => x.subject))], laws = [...new Set(subs.map(lawOf))];
    body = `<div class="today">
      <button id="attn" data-se="big" ${solved.length ? '' : 'disabled'}>要注意の順<small>${solved.length ? `× ${hot}枚` : '1問解くと使える'}</small></button>
      <button id="fresh" data-se="big" ${fresh.length ? '' : 'disabled'}>まだのを解く<small>のこり ${fresh.length}枚</small></button>
      <a class="btn" href="#pick">単元を選ぶ<small>いくつでも</small></a>
    </div>
    <a class="btn tofind" href="#find">単元・論点・問題をさがす</a>
    ${flagged.length ? `<button id="flagged" data-se="big">フラグを立てたカードを解く（${flagged.length}）</button>` : ''}
    ${laws.map(l => `<h2>${esc(l)}</h2><ul class="gos">${subs.filter(s => lawOf(s) === l).map(s => {
      const xs = MAPS.filter(x => x.subject === s), cs = xs.flatMap(inMap);
      return row([s], s.slice(l.length) || s, `${xs.length}章・${cs.length}問`, cs);
    }).join('')}</ul>`).join('')}
    ${CARDS.some(c => !c.issue) ? `<h2>つながりを付けていないカード</h2>${fieldTree(st, c => !c.issue)}` : ''}`;
    act = () => {
      document.getElementById('attn').onclick = () => startSession('要注意の順', solved.slice(0, set.perSession));
      document.getElementById('fresh').onclick = () => startSession('まだ解いていない', fresh.slice(0, set.perSession));
      const fb = document.getElementById('flagged');
      if (fb) fb.onclick = () => startSession('フラグ', flagged.sort(byAttention(st)));
      bindTreeToggles();
    };
  } else if (!m) {
    const all = CARDS.filter(c => c.subject === subject && c.issue);
    act = () => { document.getElementById('solveall').onclick = () => startSession(subject, batch(all)); };
    body = `<h2>${esc(subject)}</h2>${solveAll(all, '科目')}<ul class="gos">${MAPS.filter(x => x.subject === subject).map(x => { const cs = inMap(x); return row([subject, x.field], placeOf(x), `${cs.length}問`, cs); }).join('')}</ul>`;
  } else if (!unit) {
    const chaps = MAPS.filter(x => x.subject === subject), all = inMap(m);
    act = () => { document.getElementById('solveall').onclick = () => startSession(placeOf(m), batch(all)); };
    body = `<h2>${esc(placeOf(m))}</h2>${m.intro ? `<p class="muted">${esc(m.intro)}</p>` : ''}${solveAll(all, '章')}
    <div class="flow">${m.flow.map(f => `<section><h3>${esc(f.step)}</h3><div class="us">${f.units.map(u => {
      const cs = inMap(m).filter(c => c.cluster === u);
      return `<a class="go" href="${atHash(subject, field, u)}"><b>${esc(u)}</b>${was(subject, field, u)}<span class="muted">${cs.length}問</span>${bar(cs)}</a>`;
    }).join('')}</div></section>`).join('')}</div>
    ${pager('章', chaps.map(x => ({ name: placeOf(x), f: x.field })), chaps.indexOf(m), x => [subject, x.f])}`;
  } else {
    const cur = inMap(m).filter(c => c.cluster === unit), units = m.flow.flatMap(f => f.units);
    body = `<div class="uh"><h2>${esc(unit)}</h2><label><input type="checkbox" id="mpts" ${MAP.points ? 'checked' : ''}> 要点を出す</label><button class="primary" id="solveunit" data-se="big">${cur.length}問を解く</button></div>
    <p class="muted">枝の元が基本の問題。枝の札が、元の問題との関係。印は ○ できた・× まちがえた・– まだ。</p>
    ${m.issues.filter(i => i.unit === unit).map(i => {
      const cs = issueCards(m, i.name);
      return `<section class="iss" data-issue="${esc(i.name)}"><div class="ih"><h3>${esc(i.name)}</h3><button data-solve="${esc(i.name)}" data-se="big">解く（${cs.length}）</button></div>
        ${MAP.points ? `<p class="pt">${esc(i.point)}</p>` : ''}${treeHTML(cs, st)}${compareHTML(i, m)}</section>`;
    }).join('')}
    ${pager('単元', units.map(u => ({ name: u })), units.indexOf(unit), x => [subject, field, x.name])}`;
    act = () => {
      $view.querySelectorAll('[data-solve]').forEach(b => b.onclick = () => startSession(b.dataset.solve, issueCards(m, b.dataset.solve)));
      document.getElementById('mpts').onchange = e => { savePos(); MAP.points = e.target.checked; viewMap(jump, at); };
      document.getElementById('solveunit').onclick = () => startSession(unit, cur);
    };
  }
  render(`<div class="pl">${crumbs}${body}</div>`, true);
  act();
  // 下へ進むときは上から、戻ったときは見ていた場所から
  $view.querySelectorAll('.go, .pn a').forEach(a => a.addEventListener('click', () => { delete MAP.pos[decodeURIComponent(a.getAttribute('href').slice(4))]; }));
  if (hit) {
    const el = [...$view.querySelectorAll('.iss')].find(x => x.dataset.issue === hit.issue.name);
    el.classList.add('hit');
    window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 130 });
  } else window.scrollTo(0, MAP.pos[key] || 0);
}
