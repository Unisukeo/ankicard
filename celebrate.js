// ○ のときの「短くド派手な演出」（0.9秒）。ニワトリとヒヨコ（Gemini で描いた絵）を Phaser で動かす。
// 試作は proto/flash.html（2026-12-01 ぐーぐるが「いいね」）。
// 使い方：Celebrate.init(音を鳴らす関数) を最初に1回 → ○ のとき Celebrate.play()。準備ができていなければ false を返す（そのときは今までの演出）。
// 音を鳴らす関数は (名前, 長さの上限秒) を受けて、鳴らせたら true。名前は app.js の SE_FILES にある fx_* の名前。
const Celebrate = (() => {
  const W = 540, H = 960, CY = 650;   // 画面の大きさと、キャラの足もと
  const LEN = 900;                     // 1回の長さ（ms）
  const F = '"M PLUS Rounded 1c","Hiragino Maru Gothic ProN","Arial Rounded MT Bold","BIZ UDPGothic","Meiryo",system-ui,sans-serif';
  const INK = '#4a2412';
  const COLORS = [0xff6b6b, 0xffd23f, 0x4dabf7, 0x69db7c, 0xf783ac, 0xff922b, 0x9775fa];
  const IMG = 'img/chara/';
  const HENS = ['hen_joy_01', 'hen_joy_02', 'hen_joy_03', 'hen_joy_04', 'hen_joy_05'];
  const CHICKS = ['chick_joy_01', 'chick_joy_02', 'chick_joy_03', 'chick_joy_04', 'chick_joy_05', 'chick_joy_06', 'chick_joy_07', 'chick_joy_08'];
  const CHARS = [...HENS, ...CHICKS, ...CHICKS.slice(0, 3), 'duo_01'];   // ヒヨコを少し多めに
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const FLUTTER = t => (1 - Math.cos(t * Math.PI * 16)) / 2;   // 紙ふぶきが裏返りながら落ちる
  // 短いひと言（法律・司法書士・合格の言葉は使わない）。全部出るまで同じのは出さない
  const WORDS = ['ナイス！', 'すごい！', '天才！', 'さすが！', 'おみごと！', 'その調子！', 'やるね！', 'ピヨ！', 'コケッ！', 'ばっちり！', 'キレてる！', '冴えてる！', 'いいね！', '完璧！', 'お見事！', 'ブラボー！'];
  let deck = [];
  const word = () => { if (!deck.length) deck = Phaser.Utils.Array.Shuffle([...WORDS]); return deck.pop(); };

  let sound = () => false, game = null, ready = false, onEnd = null, lastN = -1;
  // 効果音：[app.js の名前, 長さの上限（秒）]
  const SND = { jajean: 'fx_jajean', cracker: 'fx_cracker', don: 'fx_don', taiko: 'fx_taiko', kira: 'fx_kira', shine: 'fx_shine', coin: 'fx_coin',
    firework: 'fx_firework', chick: 'fx_chick', boing: 'fx_boing', puyon: 'fx_puyon', thunder: 'fx_thunder' };
  const MAX = { jajean: 1.1, cracker: .9, don: 1.0, taiko: .8, kira: .8, shine: 1.0, coin: .9, firework: 1.2, chick: .7, boing: .8, puyon: .5, thunder: 1.0 };
  let first = true;   // 1回の演出で最初に鳴らす音が鳴らなかったら、ふつうの ○ の音
  const S = n => { const ok = sound(SND[n], MAX[n]); if (first && !ok) sound('correct'); first = false; };

  // ---- 12種類（どれも 0.9 秒で終わる） ----
  const E = [
    // 下からドーン：画面が光って、キャラが下から飛び出す
    s => { s.flash(); S('jajean'); const c = s.char(); s.rise(c, 260); s.time.delayedCall(180, () => { s.burst(60, 760, 50, -60); s.burst(W - 60, 760, 50, 60); }); s.word(165, 120); },
    // 集中線ズーム
    s => { S('don'); s.lines(CY - 160); const c = s.char(); c.setScale(c.k * 2.6).setAlpha(0);
      s.tweens.add({ targets: c, scale: c.k, alpha: 1, duration: 200, ease: 'Cubic.in', onComplete: () => { s.cameras.main.shake(150, .015); s.stars(W / 2, CY - 160); } }); s.word(165, 200); },
    // 横からシュッ
    s => { S('puyon'); const c = s.char(); const x0 = c.x; c.x = -250; c.setAngle(-15);
      for (let i = 0; i < 8; i++) { const l = s.add.rectangle(-100, rnd(CY - 380, CY - 20), rnd(120, 260), 8, 0xffffff, .9).setDepth(9); s.tweens.add({ targets: l, x: W + 200, duration: 260, delay: i * 18, onComplete: () => l.destroy() }); }
      s.tweens.add({ targets: c, x: x0, angle: 6, duration: 220, ease: 'Cubic.out', onComplete: () => { s.tweens.add({ targets: c, angle: 0, duration: 200, ease: 'Back.out' }); S('taiko'); s.burst(x0, CY - 120, 40); } }); s.word(165, 220); },
    // クラッカー
    s => { S('cracker'); const c = s.char(); s.rise(c, 0); [[0, -1], [W, 1]].forEach(([x, d]) => s.add.particles(0, 0, 'px', { speed: { min: 400, max: 900 }, angle: d < 0 ? { min: 290, max: 340 } : { min: 200, max: 250 },
      gravityY: 900, lifespan: 1400, rotate: { start: 0, end: 720 }, scaleY: { start: 1.2, end: -1.2, ease: FLUTTER }, tint: COLORS, emitting: false }).setDepth(40).explode(60, x, 820)); s.word(165, 120); },
    // 花火いっぱつ
    s => { S('firework'); s.dim(.35); const c = s.char(); s.rise(c, 120);
      s.time.delayedCall(80, () => { s.add.particles(0, 0, 'dot', { speed: { min: 200, max: 520 }, lifespan: 900, gravityY: 200, scale: { start: .8, end: 0 }, tint: [pick(COLORS), 0xffffff], blendMode: 'ADD', emitting: false }).setDepth(3).explode(140, W / 2, CY - 300); }); s.word(165, 160, '#ffd23f'); },
    // 花丸スタンプ
    s => { const h = s.add.image(W / 2, 380, 'item_02').setScale(3.4).setAlpha(0).setDepth(10).setAngle(-12);
      s.tweens.add({ targets: h, scale: 1.25, alpha: 1, angle: -4, duration: 180, ease: 'Cubic.in', onComplete: () => { S('taiko'); s.cameras.main.shake(140, .014); s.ring(W / 2, 380, 0xff6b6b); s.burst(W / 2, 380, 40); } });
      const c = s.add.image(W + 40, H - 150, pick(CHICKS)).setOrigin(.5, 1).setDepth(11); c.setScale(230 / c.height).setAngle(-20);
      s.tweens.add({ targets: c, x: W - 110, duration: 260, delay: 220, ease: 'Back.out' }); s.time.delayedCall(260, () => S('chick')); s.word(150, 260, '#e03131'); },
    // 回転ジャンプ
    s => { S('boing'); const c = s.char(pick(CHICKS)); c.setOrigin(.5, .5); c.y = CY - c.displayHeight / 2; const y0 = c.y;
      s.tweens.chain({ targets: c, tweens: [{ y: y0 - 260, angle: 180, duration: 260, ease: 'Quad.out' }, { y: y0, angle: 360, duration: 260, ease: 'Quad.in', onComplete: () => { c.setAngle(0); S('taiko'); s.cameras.main.shake(90, .01); s.burst(W / 2, CY, 50); } }] }); s.word(165, 420); },
    // ヒヨコ3連ぽん
    s => { [[W * .22, 0], [W * .5, 1], [W * .78, 2]].forEach(([x, i]) => { const c = s.add.image(x, CY + 40, pick(CHICKS)).setOrigin(.5, 1).setScale(0).setDepth(10 + i);
        s.tweens.add({ targets: c, scale: 230 / c.height, duration: 220, delay: i * 110, ease: 'Back.out' }); s.time.delayedCall(i * 110, () => { S('puyon'); s.burst(x, CY - 100, 18); }); });
      s.time.delayedCall(330, () => S('chick')); s.word(165, 360); },
    // 後光
    s => { S('shine'); s.rays(W / 2, CY - 170); const c = s.char(); s.rise(c, 0); s.sparkle(W / 2, CY - 170, 200); s.word(165, 150, '#ff8a00'); },
    // ハートどっさり
    s => { S('kira'); const c = s.char(pick(CHICKS)); s.rise(c, 0);
      s.add.particles(0, 0, 'heart', { speed: { min: 260, max: 620 }, lifespan: 900, scale: { start: 1.4, end: .4 }, alpha: { start: 1, end: 0 }, tint: [0xff6b9a, 0xff8fab, 0xff4d6d], emitting: false }).setDepth(30).explode(30, W / 2, CY - 160);
      s.word(165, 160, '#ff4d6d'); },
    // 雷ドン
    s => { S('thunder'); s.dim(.6); s.cameras.main.flash(120, 255, 255, 230); s.bolt();
      const c = s.char(); c.setScale(c.k * 1.4); s.tweens.add({ targets: c, scale: c.k, duration: 160, ease: 'Cubic.in', onComplete: () => { S('don'); s.cameras.main.shake(180, .02); s.ring(W / 2, CY - 160, 0xffd23f); } }); s.word(165, 200, '#ffd23f'); },
    // 金貨ザクザク
    s => { S('coin'); const c = s.char(); s.rise(c, 0);
      s.add.particles(W / 2, CY, 'dot', { speed: { min: 520, max: 900 }, angle: { min: 240, max: 300 }, gravityY: 1500, lifespan: 1000, scale: { start: 1, end: .5 }, tint: [0xffd23f, 0xffb100, 0xfff3b0], emitting: false }).setDepth(30).explode(60, W / 2, CY - 20);
      s.word(165, 150, '#ff8a00'); },
  ];

  class Boot extends Phaser.Scene {
    constructor() { super('boot'); }
    preload() { for (const k of [...HENS, ...CHICKS, 'duo_01', 'item_02']) this.load.image(k, IMG + k + '.webp'); }
    create() {
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0xffffff); g.fillRect(0, 0, 14, 9); g.generateTexture('px', 14, 9); g.clear();
      g.fillStyle(0xffffff); g.fillCircle(8, 8, 8); g.generateTexture('dot', 16, 16); g.clear();
      g.fillStyle(0xffffff); g.fillPoints([{ x: 16, y: 0 }, { x: 20, y: 12 }, { x: 32, y: 16 }, { x: 20, y: 20 }, { x: 16, y: 32 }, { x: 12, y: 20 }, { x: 0, y: 16 }, { x: 12, y: 12 }], true); g.generateTexture('spark', 32, 32); g.clear();
      const st = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 7 : 16, a = -Math.PI / 2 + i * Math.PI / 5; st.push({ x: 16 + r * Math.cos(a), y: 16 + r * Math.sin(a) }); }
      g.fillStyle(0xffffff); g.fillPoints(st, true); g.generateTexture('star', 32, 32); g.clear();
      g.fillStyle(0xffffff); g.fillCircle(10, 11, 10); g.fillCircle(26, 11, 10); g.fillTriangle(1, 15, 35, 15, 18, 35); g.generateTexture('heart', 36, 36); g.clear();
      g.lineStyle(8, 0xffffff); g.strokeCircle(64, 64, 58); g.generateTexture('ring', 128, 128); g.clear();
      g.fillStyle(0xffffff); g.fillTriangle(0, 0, 46, 0, 23, 340); g.generateTexture('ray', 46, 340); g.destroy();
      ready = true; this.game.loop.sleep();   // ふだんは止めておく（電池のため）
    }
  }

  class Fx extends Phaser.Scene {
    constructor() { super('fx'); }
    init(d) { this.n = d.n; }
    create() {
      first = true; E[this.n](this);
      this.time.delayedCall(LEN - 160, () => { this.tweens.add({ targets: this.children.list, alpha: 0, duration: 160 }); });
      this.time.delayedCall(LEN, () => { this.scene.stop(); layer.hidden = true; this.game.loop.sleep(); const f = onEnd; onEnd = null; if (f) f(); });
    }
    char(key = pick(CHARS)) { const c = this.add.image(W / 2, CY, key).setOrigin(.5, 1).setDepth(10); c.k = (key === 'duo_01' ? 400 : 360) / c.height; c.setScale(c.k); return c; }
    rise(c, from) { const y = c.y; c.y = H + c.displayHeight + from; c.setScale(c.k * .8);
      this.tweens.add({ targets: c, y, scale: c.k, duration: 260, ease: 'Back.out' }); this.tweens.add({ targets: c, y: y - 18, duration: 160, yoyo: true, repeat: 1, delay: 300, ease: 'Sine.out' }); }
    // 光る・暗くするのは画面全体（絵の枠は 9:16 なので、PC の横長の画面でもはみ出さないように、重ねた層の背景でやる）
    flash() { layer.animate([{ background: 'rgba(255,255,255,.9)' }, { background: 'rgba(255,255,255,0)' }], { duration: 260, easing: 'ease-out' }); }
    dim(a) { layer.animate([{ background: 'rgba(27,29,58,0)', offset: 0 }, { background: `rgba(27,29,58,${a})`, offset: .1 }, { background: `rgba(27,29,58,${a})`, offset: .8 }, { background: 'rgba(27,29,58,0)', offset: 1 }], { duration: LEN }); }
    word(y, delay, color = '#ff4d6d') {
      const msg = word(), size = 96;
      const back = this.add.text(W / 2, y, msg, { fontFamily: F, fontSize: size + 'px', fontStyle: '900', color: '#fff', stroke: '#fff', strokeThickness: 34 }).setOrigin(.5).setDepth(59);
      const t = this.add.text(W / 2, y, msg, { fontFamily: F, fontSize: size + 'px', fontStyle: '900', color, stroke: INK, strokeThickness: 14 }).setOrigin(.5).setDepth(60);
      const k = Math.min(1, (W - 40) / back.width); [back, t].forEach(o => o.setScale(k * 2.2).setAlpha(0).setAngle(-8));
      this.tweens.add({ targets: [back, t], scale: k, alpha: 1, angle: -4, duration: 170, delay, ease: 'Back.out' });
      this.time.delayedCall(delay + 120, () => { this.cameras.main.shake(90, .008); });
    }
    burst(x, y, n, dir = 0) { this.add.particles(0, 0, 'px', { speed: { min: 380, max: 900 }, angle: { min: 225 + dir, max: 315 + dir }, gravityY: 900, lifespan: 1400,
      rotate: { start: 0, end: 900 }, scaleX: { min: .8, max: 1.4 }, scaleY: { start: 1.2, end: -1.2, ease: FLUTTER }, tint: COLORS, emitting: false }).setDepth(40).explode(n, x, y); }
    ring(x, y, color) { [0, 70].forEach(d => { const r = this.add.image(x, y, 'ring').setTint(d ? 0xffffff : color).setScale(.2).setDepth(55);
      this.tweens.add({ targets: r, scale: 5, alpha: 0, duration: 420, delay: d, ease: 'Cubic.out' }); }); }
    stars(x, y) { this.add.particles(0, 0, 'star', { speed: { min: 380, max: 900 }, lifespan: 700, scale: { start: 1.3, end: 0 }, rotate: { start: 0, end: 360 }, tint: COLORS, emitting: false }).setDepth(58).explode(24, x, y); this.ring(x, y, 0xffd23f); }
    lines(y) { const c = this.add.container(W / 2, y).setDepth(4); for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2, r0 = rnd(220, 300);
      c.add(this.add.image(Math.cos(a) * r0, Math.sin(a) * r0, 'ray').setOrigin(.5, 1).setRotation(a - Math.PI / 2).setScale(rnd(.1, .25), rnd(2, 3)).setTint(0x2b2420).setAlpha(.55)); }
      c.setScale(1.4); this.tweens.add({ targets: c, scale: 1, duration: 200, ease: 'Cubic.out' }); }
    rays(x, y) { const c = this.add.container(x, y).setDepth(2).setScale(0); for (let i = 0; i < 12; i++) c.add(this.add.image(0, 0, 'ray').setOrigin(.5, 1).setAngle(i * 30).setTint(0xffd23f).setAlpha(.5));
      this.tweens.add({ targets: c, scale: 1.6, duration: 260, ease: 'Back.out' }); this.tweens.add({ targets: c, angle: 40, duration: LEN }); }
    sparkle(x, y, r) { this.add.particles(x, y, 'spark', { emitZone: { type: 'random', source: new Phaser.Geom.Circle(0, 0, r) }, lifespan: 450, scale: { start: 1.5, end: 0 }, rotate: { start: 0, end: 120 },
      tint: [0xffd23f, 0xffffff, 0xffb100], frequency: 20 }).setDepth(30); }
    bolt() { const g = this.add.graphics().setDepth(2); g.fillStyle(0xffe066); g.fillPoints([{ x: 330, y: 0 }, { x: 250, y: 220 }, { x: 310, y: 220 }, { x: 220, y: 460 }, { x: 380, y: 180 }, { x: 315, y: 180 }, { x: 400, y: 0 }], true);
      this.tweens.add({ targets: g, alpha: { from: 1, to: .2 }, duration: 60, yoyo: true, repeat: 3 }); }
  }

  let layer = null;
  function init(playSound) {
    if (game || typeof Phaser === 'undefined') return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;   // 動きを減らす設定なら、今までの演出のまま
    sound = playSound || sound;
    layer = document.createElement('div'); layer.id = 'celebrate'; layer.hidden = true; document.body.appendChild(layer);
    try {
      game = new Phaser.Game({ type: Phaser.AUTO, width: W, height: H, parent: layer, transparent: true, banner: false, audio: { noAudio: true },
        scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH }, scene: [Boot, Fx] });
    } catch { game = null; }
  }
  // ○ の演出を出す。出せたら true（done は終わったときに呼ぶ）
  function play(done) {
    if (!ready || !game || onEnd) return false;
    let n; do { n = Math.floor(Math.random() * E.length); } while (n === lastN); lastN = n;   // 同じのが続かないように
    onEnd = done || (() => {}); layer.hidden = false; game.loop.wake(); game.scale.refresh();
    game.scene.start('fx', { n });
    return true;
  }
  return { init, play, get ready() { return ready; }, LEN };
})();
