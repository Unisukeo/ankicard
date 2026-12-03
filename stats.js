// 暗記カード：記録（できごとの列）から、カードごとの成績を出す。画面には触らない。node でも読める。
//
// できごとの形：
//   {type:'answer', card, d:'YYYY-MM-DD', t, result:'o'|'x', mode, sec?, found?, miss?, giveup?, judge?}
//     sec：思い出すのにかかった秒数（180秒を超えたら付けない）。打ち込み型（タイピングゲーム型）のとき：
//     found は見つけた項目の番号（0から、見つけた順）、miss は打ちまちがいの回数、giveup は「わからない」を押した、
//     judge はアプリの判定（'auto'）か「合ってた」を押した（'self'）か。
//     2026-11-26 の前の版（答えの欄に打って答え合わせ）の記録には typed（打った答え）がある
//     新しい答え方（kinds.js。2026-12-03〜）のとき：stage は解いたときの穴の段。
//     穴埋め：blanks は空欄ごとの正誤（1/0。出した空欄だけ、文の順）、picked は選んだ答え。並べ替え：order は並べた札。
//     2段：steps は段ごとの ○×（['o','x']。両方 ○ のときだけ result が 'o'）、s1 は段1で押した答え。
//     グループ分け：sorted は札ごとに選んだ箱の番号（札の順は items のとおり）
//   {type:'flag', card, d, t, on:true|false, memo}（チェック。前の名前は「直して」）
// 1日の記録は「○ が付くまでに × を押した回数」。その日 ○ が付いたら、そのあとの答えは数えない。
// 穴の段：続けて STAGE_UP 回 ○ で1段上げる（同じ日の2回目も数える）。× でも段は戻さない（続けた数が0に戻るだけ）。
//   いちばん上の段で STAGE_UP 回続けたら「覚えた」（2026-12-03 ぐーぐる）

const RECENT_DAYS = 3; // 最近の何日ぶんで並べるか
const STAGE_UP = 5;    // 何回続けて ○ で段を上げるか
const STAGED = ['穴埋め', '2段', 'グループ分け'];

// カードのいちばん上の段（空欄の stage・並べ替えの stage のいちばん大きいもの）
function maxStage(c) {
  let m = 1;
  const bl = [...(c.blanks || []), ...((c.q2 && c.q2.blanks) || [])];
  for (const b of bl) m = Math.max(m, b.stage || 1);
  if (c.sort) m = Math.max(m, c.sort.stage || 1);
  return m;
}

function replay(cards, events) {
  const st = {};
  const byId = {};
  for (const c of cards) { st[c.id] = { days: {}, flag: false, memo: '', stage: 1, streak: 0, mastered: false }; byId[c.id] = c; }
  const sorted = events.slice().sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  for (const e of sorted) {
    const s = st[e.card];
    if (!s) continue; // カードが消えた記録は読み飛ばす
    if (e.type === 'flag') { s.flag = !!e.on; s.memo = e.memo || ''; }
    else if (e.type === 'answer') {
      if (STAGED.includes(byId[e.card].type)) {
        if (e.result === 'o') s.streak++; else s.streak = 0;
        if (s.streak >= STAGE_UP) {
          if (s.stage < maxStage(byId[e.card])) { s.stage++; s.streak = 0; } else s.mastered = true;
        }
      }
      const day = s.days[e.d] || (s.days[e.d] = { x: 0, o: false });
      if (day.o) continue;
      if (e.result === 'o') day.o = true; else day.x += 1;
    }
  }
  for (const id in st) {
    const s = st[id];
    s.history = Object.keys(s.days).sort().reverse().map(d => ({ d, x: s.days[d].x, o: s.days[d].o }));
    s.recent = s.history.slice(0, RECENT_DAYS);
    s.score = s.recent.reduce((n, r) => n + r.x, 0);
    s.last = s.history.length ? s.history[0].d : null;
    s.solved = s.history.length > 0;
  }
  return st;
}

// 要注意の順：最近3日の × の合計が多い順 → 同じなら最後に解いた日が新しい順。まだ解いていないカードは最後
function byAttention(st) {
  return (a, b) => {
    const A = st[a.id], B = st[b.id];
    if (A.solved !== B.solved) return A.solved ? -1 : 1;
    if (B.score !== A.score) return B.score - A.score;
    if (A.last !== B.last) return A.last < B.last ? 1 : -1;
    return 0;
  };
}

if (typeof module !== 'undefined') module.exports = { RECENT_DAYS, STAGE_UP, maxStage, replay, byAttention };
