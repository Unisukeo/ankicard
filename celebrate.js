// ○ のときの「短くド派手な演出」（0.9秒）と、ゲージがたまったときの「大解放」（2.6秒）。Clawd のドット絵を Phaser で動かす。
// 2026-12-02：キャラをニワトリとヒヨコから Clawd（ぐーぐるが作った 4×4・16コマのドット絵）に戻し、光るキラキラを足した。
// 使い方：Celebrate.init(音を鳴らす関数) を最初に1回 → ○ のとき Celebrate.play({ level, max, release }, done)。
//   level … この ○ でたまったゲージ（1〜max）。大きいほどキラキラが多く・明るくなる
//   release … ゲージが満タンになった ○。大解放を出す
// 出せたら長さ（ms）を返す。準備ができていなければ 0（そのときは今までの演出）。
// 音を鳴らす関数は (名前, 長さの上限秒) を受けて、鳴らせたら true。名前は app.js の SE_FILES にある fx_* の名前。
const Celebrate = (() => {
  const W = 540, H = 960, CY = 680;    // 画面の大きさと、キャラの足もと
  const LEN = 900, REL_LEN = 2600;     // 1回の長さ（ms）：ふつう・大解放
  const F = '"M PLUS Rounded 1c","Hiragino Maru Gothic ProN","Arial Rounded MT Bold","BIZ UDPGothic","Meiryo",system-ui,sans-serif';
  const INK = '#5a2a14';
  const COLORS = [0xff6b6b, 0xffd23f, 0x4dabf7, 0x69db7c, 0xf783ac, 0xff922b, 0x9775fa];
  const SHINE = [0xffffff, 0xfff3b0, 0xffd23f, 0xffe9f3, 0xd0f0ff];   // 光る粒の色
  const RAINBOW = [0xff5f6d, 0xffa94d, 0xffe066, 0x69db7c, 0x4dabf7, 0x9775fa];
  const IMG = 'img/clawd/';
  // Clawd のコマ（cut_clawd.py のとおり）
  const FR = { idle: 0, blink: 2, crouch: 8, jump: 9, happy: 10, wave: 11, think: 12, wow: 13, sad: 14 };
  const BASE = 410 / 512;              // 1コマの中の足もと
  const CK = .78;                      // ふつうの大きさ
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const FLUTTER = t => (1 - Math.cos(t * Math.PI * 16)) / 2;   // 紙ふぶきが裏返りながら落ちる
  // 短いひと言（法律・司法書士・合格の言葉は使わない）。全部出るまで同じのは出さない
  const WORDS = ['ナイス！', 'すごい！', '天才！', 'さすが！', 'おみごと！', 'その調子！', 'やるね！', 'ばっちり！', 'キレてる！', '冴えてる！', 'いいね！', '完璧！', 'ブラボー！', 'キラッ！', 'まぶしい！', '光ってる！'];
  let deck = [];
  const word = () => { if (!deck.length) deck = Phaser.Utils.Array.Shuffle([...WORDS]); return deck.pop(); };

  let sound = () => false, game = null, ready = false, onEnd = null, lastN = -1;
  // 効果音：[app.js の名前, 長さの上限（秒）]
  const SND = { jajean: 'fx_jajean', cracker: 'fx_cracker', don: 'fx_don', taiko: 'fx_taiko', kira: 'fx_kira', shine: 'fx_shine', coin: 'fx_coin',
    firework: 'fx_firework', boing: 'fx_boing', puyon: 'fx_puyon', thunder: 'fx_thunder', trumpet: 'fx_trumpet', cheer: 'fx_cheer' };
  const MAX = { jajean: 1.1, cracker: .9, don: 1.0, taiko: .8, kira: .8, shine: 1.0, coin: .9, firework: 1.2, boing: .8, puyon: .5, thunder: 1.0, trumpet: 2.2, cheer: 2.4 };
  let first = true;   // 1回の演出で最初に鳴らす音が鳴らなかったら、ふつうの ○ の音
  const S = n => { const ok = sound(SND[n], MAX[n]); if (first && !ok) sound('correct'); first = false; };

  // ---- ふつうの ○：12種類（どれも 0.9 秒で終わる）。どれにも、ゲージに合わせた光（aura）がつく ----
  const E = [
    // 下からドーン：画面が光って、Clawd が下から飛び出す
    s => { s.flash(); S('jajean'); const c = s.clawd(FR.jump); s.rise(c, 260); s.pose(c, [[300, FR.happy]]);
      s.time.delayedCall(180, () => { s.burst(60, 800, 50, -60); s.burst(W - 60, 800, 50, 60); s.glitter(W / 2, CY - 170, 40); }); s.word(165, 120); },
    // 集中線ズーム
    s => { S('don'); s.lines(CY - 170); const c = s.clawd(FR.wow); c.setScale(CK * 2.6).setAlpha(0);
      s.tweens.add({ targets: c, scale: CK, alpha: 1, duration: 200, ease: 'Cubic.in', onComplete: () => { c.setFrame(FR.happy); s.cameras.main.shake(150, .015); s.stars(W / 2, CY - 170); s.glitter(W / 2, CY - 170, 50); } }); s.word(165, 200); },
    // 回転ジャンプ
    s => { S('boing'); const c = s.clawd(FR.crouch); c.setOrigin(.5, .5); c.y = CY - 512 * CK * (BASE - .5); const y0 = c.y;
      s.time.delayedCall(80, () => { c.setFrame(FR.jump);
        s.tweens.chain({ targets: c, tweens: [{ y: y0 - 280, angle: 180, duration: 260, ease: 'Quad.out' }, { y: y0, angle: 360, duration: 240, ease: 'Quad.in', onComplete: () => { c.setAngle(0).setFrame(FR.happy); S('taiko'); s.cameras.main.shake(90, .01); s.burst(W / 2, CY, 50); s.glitter(W / 2, CY - 100, 50); } }] }); });
      s.word(165, 440); },
    // クラッカー
    s => { S('cracker'); const c = s.clawd(FR.happy); s.rise(c, 0); [[0, -1], [W, 1]].forEach(([x, d]) => s.add.particles(0, 0, 'px', { speed: { min: 400, max: 900 }, angle: d < 0 ? { min: 290, max: 340 } : { min: 200, max: 250 },
      gravityY: 900, lifespan: 1400, rotate: { start: 0, end: 720 }, scaleY: { start: 1.2, end: -1.2, ease: FLUTTER }, tint: COLORS, emitting: false }).setDepth(40).explode(60, x, 860));
      s.time.delayedCall(120, () => { s.glitter(70, 840, 30); s.glitter(W - 70, 840, 30); }); s.word(165, 120); },
    // 光の花火：暗くして、光る花火を3つ
    s => { S('firework'); s.dim(.5); const c = s.clawd(FR.wave); s.rise(c, 120);
      [[W / 2, 300, 0], [130, 230, 160], [W - 130, 250, 300]].forEach(([x, y, d]) => s.time.delayedCall(60 + d, () => s.firework(x, y, d ? 70 : 120))); s.word(165, 180, '#ffd23f'); },
    // 光の輪：Clawd の後ろから光の輪が何重にも広がる
    s => { S('shine'); const c = s.clawd(FR.happy); s.rise(c, 0);
      [0, 110, 220, 330].forEach((d, i) => s.time.delayedCall(d, () => s.ring(W / 2, CY - 170, RAINBOW[i * 2 % 6]))); s.glitter(W / 2, CY - 170, 40); s.word(165, 150, '#ff8a00'); },
    // Clawd 3連ぽん
    s => { [[W * .2, 0, FR.happy], [W * .5, 1, FR.jump], [W * .8, 2, FR.wave]].forEach(([x, i, f]) => { const c = s.clawd(f, x).setScale(0).setDepth(10 + i);
        s.tweens.add({ targets: c, scale: CK * .5, duration: 220, delay: i * 110, ease: 'Back.out' }); s.time.delayedCall(i * 110, () => { S('puyon'); s.glitter(x, CY - 90, 24); }); });
      s.word(165, 360); },
    // 後光
    s => { S('shine'); s.rays(W / 2, CY - 180); const c = s.clawd(FR.happy); s.rise(c, 0); s.sparkle(W / 2, CY - 180, 220); s.word(165, 150, '#ff8a00'); },
    // ハートどっさり
    s => { S('kira'); const c = s.clawd(FR.wave); s.rise(c, 0);
      s.add.particles(0, 0, 'heart', { speed: { min: 260, max: 620 }, lifespan: 900, scale: { start: 1.4, end: .4 }, alpha: { start: 1, end: 0 }, tint: [0xff6b9a, 0xff8fab, 0xff4d6d], emitting: false }).setDepth(30).explode(30, W / 2, CY - 170);
      s.glitter(W / 2, CY - 170, 40); s.word(165, 160, '#ff4d6d'); },
    // 雷ドン
    s => { S('thunder'); s.dim(.6); s.cameras.main.flash(120, 255, 255, 230); s.bolt();
      const c = s.clawd(FR.wow); c.setScale(CK * 1.4); s.tweens.add({ targets: c, scale: CK, duration: 160, ease: 'Cubic.in', onComplete: () => { c.setFrame(FR.happy); S('don'); s.cameras.main.shake(180, .02); s.ring(W / 2, CY - 170, 0xffd23f); s.glitter(W / 2, CY - 170, 50); } }); s.word(165, 200, '#ffd23f'); },
    // 金貨ザクザク（光る金の粒）
    s => { S('coin'); const c = s.clawd(FR.happy); s.rise(c, 0);
      s.add.particles(W / 2, CY, 'glow', { speed: { min: 520, max: 900 }, angle: { min: 240, max: 300 }, gravityY: 1500, lifespan: 1000, scale: { start: .35, end: .15 }, tint: [0xffd23f, 0xffb100, 0xfff3b0], blendMode: 'ADD', emitting: false }).setDepth(30).explode(70, W / 2, CY - 20);
      s.word(165, 150, '#ff8a00'); },
    // 星の雨：光の尾を引いた星が降ってくる
    s => { S('kira'); s.dim(.35); const c = s.clawd(FR.wave); s.rise(c, 0);
      for (let i = 0; i < 9; i++) s.time.delayedCall(i * 55, () => s.shoot(rnd(40, W - 40), rnd(-60, 120))); s.word(165, 200, '#4dabf7'); },
  ];

  // ---- 大解放（ゲージが満タン）：2.6 秒 ----
  function release(s) {
    S('jajean'); sound('fx_trumpet', MAX.trumpet); s.time.delayedCall(500, () => sound('fx_cheer', MAX.cheer));
    s.flash(); s.dim(.62, REL_LEN); s.cameras.main.shake(260, .02);
    // 虹色の光の筋が回る
    const rays = s.add.container(W / 2, CY - 200).setDepth(2).setScale(0);
    for (let i = 0; i < 18; i++) rays.add(s.add.image(0, 0, 'ray').setOrigin(.5, 1).setAngle(i * 20).setScale(1.3, 1.9).setTint(RAINBOW[i % 6]).setAlpha(.55).setBlendMode('ADD'));
    s.tweens.add({ targets: rays, scale: 1.4, duration: 380, ease: 'Back.out' }); s.tweens.add({ targets: rays, angle: 160, duration: REL_LEN });
    // 衝撃の輪をくり返し
    for (let i = 0; i < 6; i++) s.time.delayedCall(i * 160, () => s.ring(W / 2, CY - 200, RAINBOW[i % 6]));
    // 大きい Clawd が跳ねつづける
    const c = s.clawd(FR.jump); c.k = CK * 1.25; s.rise(c, 300);
    let f = 0; const seq = [FR.happy, FR.jump, FR.wave, FR.jump, FR.happy];
    s.time.addEvent({ delay: 200, repeat: 10, callback: () => { c.setFrame(seq[f++ % seq.length]); } });
    s.tweens.add({ targets: c, y: c.y - 60, duration: 200, yoyo: true, repeat: 5, delay: 380, ease: 'Sine.out' });
    s.aura(W / 2, CY - 210, 1.4, REL_LEN);
    // 光る花火をつぎつぎ
    for (let i = 0; i < 9; i++) s.time.delayedCall(200 + i * 190, () => { s.firework(rnd(70, W - 70), rnd(140, 460), rnd(70, 110)); if (i % 3 === 0) S('firework'); });
    // 上から光の粒と紙ふぶきの雨
    const rain = s.add.particles(0, -20, 'flare', { x: { min: 0, max: W }, speedY: { min: 220, max: 520 }, speedX: { min: -60, max: 60 }, lifespan: 2200, scale: { start: .9, end: .2 },
      rotate: { start: 0, end: 360 }, tint: [...SHINE, ...RAINBOW], blendMode: 'ADD', frequency: 14, quantity: 2 }).setDepth(45);
    const conf = s.add.particles(0, -20, 'px', { x: { min: 0, max: W }, speedY: { min: 260, max: 480 }, speedX: { min: -80, max: 80 }, lifespan: 2400, rotate: { start: 0, end: 720 },
      scaleY: { start: 1.2, end: -1.2, ease: FLUTTER }, tint: COLORS, frequency: 30 }).setDepth(44);
    s.time.delayedCall(REL_LEN - 700, () => { rain.stop(); conf.stop(); });
    s.time.delayedCall(250, () => { s.burst(40, 900, 70, -60); s.burst(W - 40, 900, 70, 60); });
    // 大きい文字
    s.word(170, 200, '#ffd23f', '大解放！！', 120);
    s.time.delayedCall(700, () => s.sub(290, 'キラキラ全開', '#ffffff'));
  }

  class Boot extends Phaser.Scene {
    constructor() { super('boot'); }
    preload() { this.load.spritesheet('clawd', IMG + 'sheet.png', { frameWidth: 512, frameHeight: 512 }); }
    create() {
      this.textures.get('clawd').setFilter(Phaser.Textures.FilterMode.NEAREST);   // ドット絵をぼかさない
      const g = this.make.graphics({ x: 0, y: 0, add: false });
      g.fillStyle(0xffffff); g.fillRect(0, 0, 14, 9); g.generateTexture('px', 14, 9); g.clear();
      g.fillStyle(0xffffff); g.fillCircle(8, 8, 8); g.generateTexture('dot', 16, 16); g.clear();
      const st = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 7 : 16, a = -Math.PI / 2 + i * Math.PI / 5; st.push({ x: 16 + r * Math.cos(a), y: 16 + r * Math.sin(a) }); }
      g.fillStyle(0xffffff); g.fillPoints(st, true); g.generateTexture('star', 32, 32); g.clear();
      g.fillStyle(0xffffff); g.fillCircle(10, 11, 10); g.fillCircle(26, 11, 10); g.fillTriangle(1, 15, 35, 15, 18, 35); g.generateTexture('heart', 36, 36); g.clear();
      g.lineStyle(8, 0xffffff); g.strokeCircle(64, 64, 58); g.generateTexture('ring', 128, 128); g.clear();
      g.fillStyle(0xffffff); g.fillTriangle(0, 0, 46, 0, 23, 340); g.generateTexture('ray', 46, 340); g.destroy();
      // やわらかい光の玉（まん中が白く、ふちへ消える）
      const gl = this.textures.createCanvas('glow', 128, 128), x = gl.getContext();
      const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.25, 'rgba(255,255,255,.75)'); gr.addColorStop(.6, 'rgba(255,255,255,.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 128, 128); gl.refresh();
      // キラッと光る十字の星（レンズフレアのような）
      const fl = this.textures.createCanvas('flare', 64, 64), y = fl.getContext();
      const c0 = y.createRadialGradient(32, 32, 0, 32, 32, 14); c0.addColorStop(0, 'rgba(255,255,255,1)'); c0.addColorStop(1, 'rgba(255,255,255,0)');
      y.fillStyle = c0; y.fillRect(0, 0, 64, 64);
      [[32, 0, 32, 64], [0, 32, 64, 32]].forEach(([x1, y1, x2, y2]) => { const l = y.createLinearGradient(x1, y1, x2, y2);
        l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(.5, 'rgba(255,255,255,1)'); l.addColorStop(1, 'rgba(255,255,255,0)'); y.fillStyle = l;
        if (x1 === x2) y.fillRect(30, 0, 4, 64); else y.fillRect(0, 30, 64, 4); });
      fl.refresh();
      ready = true; this.game.loop.sleep();   // ふだんは止めておく（電池のため）
    }
  }

  class Fx extends Phaser.Scene {
    constructor() { super('fx'); }
    init(d) { this.d = d; }
    create() {
      first = true; const d = this.d, len = d.release ? REL_LEN : LEN;
      if (d.release) release(this);
      else { this.aura(W / 2, CY - 180, d.level / d.max, LEN); E[d.n](this); }
      this.time.delayedCall(len - 180, () => { this.tweens.add({ targets: this.children.list, alpha: 0, duration: 180 }); });
      this.time.delayedCall(len, () => { this.scene.stop(); layer.hidden = true; this.game.loop.sleep(); const f = onEnd; onEnd = null; if (f) f(); });
    }
    clawd(frame = FR.happy, x = W / 2) { const c = this.add.sprite(x, CY, 'clawd', frame).setOrigin(.5, BASE).setDepth(10); c.k = CK; c.setScale(CK); return c; }
    pose(c, list) { list.forEach(([t, f]) => this.time.delayedCall(t, () => c.setFrame(f))); }
    rise(c, from) { const y = c.y; c.y = H + 512 * c.k + from; c.setScale(c.k * .8);
      this.tweens.add({ targets: c, y, scale: c.k, duration: 260, ease: 'Back.out' }); this.tweens.add({ targets: c, y: y - 18, duration: 160, yoyo: true, repeat: 1, delay: 300, ease: 'Sine.out' }); }
    // ゲージに合わせた光：k（0〜1。大解放は 1 より大きい）が大きいほど、後ろの光が大きく、キラキラが多い
    aura(x, y, k, len) {
      const halo = this.add.image(x, y, 'glow').setDepth(3).setBlendMode('ADD').setTint(0xfff1a8).setScale(0).setAlpha(.4 + .5 * Math.min(k, 1));
      this.tweens.add({ targets: halo, scale: 3 + 3.5 * k, duration: 260, ease: 'Back.out' });
      this.tweens.add({ targets: halo, alpha: halo.alpha * .55, duration: 220, yoyo: true, repeat: -1, delay: 260, ease: 'Sine.inOut' });
      const sp = this.add.particles(x, y, 'flare', { emitZone: { type: 'random', source: new Phaser.Geom.Circle(0, 0, 150 + 110 * k) }, lifespan: { min: 300, max: 600 },
        scale: { start: .7 + .7 * k, end: 0 }, rotate: { start: 0, end: 90 }, tint: SHINE, blendMode: 'ADD', frequency: Math.max(8, 46 - 34 * k), quantity: 1 + Math.round(2 * k) }).setDepth(35);
      const up = this.add.particles(x, y + 140, 'glow', { x: { min: -200, max: 200 }, speedY: { min: -260, max: -120 }, lifespan: 800, scale: { start: .12 + .1 * k, end: 0 },
        tint: [0xfff3b0, 0xffffff, 0xffd8a8], blendMode: 'ADD', frequency: Math.max(12, 70 - 55 * k) }).setDepth(34);
      this.time.delayedCall(len - 350, () => { sp.stop(); up.stop(); });
    }
    // キラキラが一度にはじける
    glitter(x, y, n) { this.add.particles(0, 0, 'flare', { speed: { min: 120, max: 520 }, lifespan: { min: 350, max: 700 }, scale: { start: 1.2, end: 0 }, rotate: { start: 0, end: 180 },
      tint: SHINE, blendMode: 'ADD', emitting: false }).setDepth(57).explode(n, x, y); }
    firework(x, y, n) {
      const col = pick(RAINBOW);
      const core = this.add.image(x, y, 'glow').setDepth(3).setBlendMode('ADD').setTint(col).setScale(.4);
      this.tweens.add({ targets: core, scale: 3, alpha: 0, duration: 420, ease: 'Cubic.out' });
      this.add.particles(0, 0, 'glow', { speed: { min: 180, max: 420 }, lifespan: 900, gravityY: 160, scale: { start: .28, end: 0 }, tint: [col, 0xffffff], blendMode: 'ADD', emitting: false }).setDepth(4).explode(n, x, y);
      this.add.particles(0, 0, 'flare', { speed: { min: 60, max: 240 }, lifespan: 700, scale: { start: .8, end: 0 }, tint: 0xffffff, blendMode: 'ADD', emitting: false }).setDepth(5).explode(Math.round(n / 4), x, y);
    }
    shoot(x, y) { const st = this.add.image(x, y, 'flare').setDepth(30).setBlendMode('ADD').setScale(1.4).setTint(pick(SHINE));
      const tr = this.add.particles(0, 0, 'glow', { follow: st, lifespan: 380, scale: { start: .22, end: 0 }, tint: [0x9ad8ff, 0xffffff], blendMode: 'ADD', frequency: 12 }).setDepth(29);
      this.tweens.add({ targets: st, x: x - 220, y: y + 640, angle: 180, duration: 520, ease: 'Quad.in', onComplete: () => { tr.stop(); this.glitter(st.x, st.y, 10); st.destroy(); } }); }
    // 光る・暗くするのは画面全体（絵の枠は 9:16 なので、PC の横長の画面でもはみ出さないように、重ねた層の背景でやる）
    flash() { layer.animate([{ background: 'rgba(255,255,255,.9)' }, { background: 'rgba(255,255,255,0)' }], { duration: 260, easing: 'ease-out' }); }
    dim(a, len = LEN) { layer.animate([{ background: 'rgba(20,18,48,0)', offset: 0 }, { background: `rgba(20,18,48,${a})`, offset: .1 }, { background: `rgba(20,18,48,${a})`, offset: .82 }, { background: 'rgba(20,18,48,0)', offset: 1 }], { duration: len }); }
    word(y, delay, color = '#ff4d6d', msg = word(), size = 96) {
      const glow = this.add.text(W / 2, y, msg, { fontFamily: F, fontSize: size + 'px', fontStyle: '900', color: '#fff8c8', stroke: '#fff3b0', strokeThickness: 40 }).setOrigin(.5).setDepth(58).setBlendMode('ADD').setAlpha(0);
      const back = this.add.text(W / 2, y, msg, { fontFamily: F, fontSize: size + 'px', fontStyle: '900', color: '#fff', stroke: '#fff', strokeThickness: 34 }).setOrigin(.5).setDepth(59);
      const t = this.add.text(W / 2, y, msg, { fontFamily: F, fontSize: size + 'px', fontStyle: '900', color, stroke: INK, strokeThickness: 14 }).setOrigin(.5).setDepth(60);
      const k = Math.min(1, (W - 40) / back.width); [glow, back, t].forEach(o => o.setScale(k * 2.2).setAngle(-8)); [back, t].forEach(o => o.setAlpha(0));
      this.tweens.add({ targets: [back, t], scale: k, alpha: 1, angle: -4, duration: 170, delay, ease: 'Back.out' });
      this.tweens.add({ targets: glow, scale: k * 1.08, alpha: { from: 0, to: .6 }, angle: -4, duration: 170, delay, ease: 'Back.out' });
      this.tweens.add({ targets: glow, alpha: .15, duration: 260, yoyo: true, repeat: -1, delay: delay + 200 });
      this.time.delayedCall(delay + 120, () => { this.cameras.main.shake(90, .008); this.glitter(W / 2 - back.displayWidth / 2, y - 20, 8); this.glitter(W / 2 + back.displayWidth / 2, y + 10, 8); });
    }
    sub(y, msg, color) { const t = this.add.text(W / 2, y, msg, { fontFamily: F, fontSize: '44px', fontStyle: '900', color, stroke: INK, strokeThickness: 10 }).setOrigin(.5).setDepth(60).setAlpha(0).setScale(.6);
      this.tweens.add({ targets: t, alpha: 1, scale: 1, duration: 200, ease: 'Back.out' }); }
    burst(x, y, n, dir = 0) { this.add.particles(0, 0, 'px', { speed: { min: 380, max: 900 }, angle: { min: 225 + dir, max: 315 + dir }, gravityY: 900, lifespan: 1400,
      rotate: { start: 0, end: 900 }, scaleX: { min: .8, max: 1.4 }, scaleY: { start: 1.2, end: -1.2, ease: FLUTTER }, tint: COLORS, emitting: false }).setDepth(40).explode(n, x, y); }
    ring(x, y, color) { [0, 70].forEach(d => { const r = this.add.image(x, y, 'ring').setTint(d ? 0xffffff : color).setScale(.2).setDepth(55).setBlendMode('ADD');
      this.tweens.add({ targets: r, scale: 5, alpha: 0, duration: 420, delay: d, ease: 'Cubic.out' }); }); }
    stars(x, y) { this.add.particles(0, 0, 'star', { speed: { min: 380, max: 900 }, lifespan: 700, scale: { start: 1.3, end: 0 }, rotate: { start: 0, end: 360 }, tint: COLORS, emitting: false }).setDepth(58).explode(24, x, y); this.ring(x, y, 0xffd23f); }
    lines(y) { const c = this.add.container(W / 2, y).setDepth(4); for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2, r0 = rnd(220, 300);
      c.add(this.add.image(Math.cos(a) * r0, Math.sin(a) * r0, 'ray').setOrigin(.5, 1).setRotation(a - Math.PI / 2).setScale(rnd(.1, .25), rnd(2, 3)).setTint(0xfff3b0).setAlpha(.7).setBlendMode('ADD')); }
      c.setScale(1.4); this.tweens.add({ targets: c, scale: 1, duration: 200, ease: 'Cubic.out' }); }
    rays(x, y) { const c = this.add.container(x, y).setDepth(2).setScale(0); for (let i = 0; i < 12; i++) c.add(this.add.image(0, 0, 'ray').setOrigin(.5, 1).setAngle(i * 30).setTint(0xffd23f).setAlpha(.55).setBlendMode('ADD'));
      this.tweens.add({ targets: c, scale: 1.6, duration: 260, ease: 'Back.out' }); this.tweens.add({ targets: c, angle: 40, duration: LEN }); }
    sparkle(x, y, r) { this.add.particles(x, y, 'flare', { emitZone: { type: 'random', source: new Phaser.Geom.Circle(0, 0, r) }, lifespan: 450, scale: { start: 1.4, end: 0 }, rotate: { start: 0, end: 120 },
      tint: [0xffd23f, 0xffffff, 0xffb100], blendMode: 'ADD', frequency: 16 }).setDepth(30); }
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
  // ○ の演出を出す。出せたら長さ（ms）、出せなければ 0（done は終わったときに呼ぶ）
  function play({ level = 1, max = 5, release = false } = {}, done) {
    if (!ready || !game || onEnd) return 0;
    let n; do { n = Math.floor(Math.random() * E.length); } while (n === lastN); lastN = n;   // 同じのが続かないように
    onEnd = done || (() => {}); layer.hidden = false; game.loop.wake(); game.scale.refresh();
    game.scene.start('fx', { n, level, max, release });
    return release ? REL_LEN : LEN;
  }
  return { init, play, get ready() { return ready; }, LEN, REL_LEN };
})();
