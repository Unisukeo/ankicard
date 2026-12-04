// ○ のときの「短くド派手な演出」（0.9秒）と、ゲージがたまったときの「大解放」（2.6秒）。Clawd のドット絵を Phaser で動かす。
// 2026-12-02：キャラをニワトリとヒヨコから Clawd（ぐーぐるが作った 4×4・16コマのドット絵）に戻し、光るキラキラを足した。
// 使い方：Celebrate.init(音を鳴らす関数) を最初に1回 → ○ のとき Celebrate.play({ level, max, release }, done)。
//   level … この ○ でたまったゲージ（1〜max）。大きいほどキラキラが多く・明るくなる
//   release … ゲージが満タンになった ○。大解放を出す
// 出せたら長さ（ms）を返す。準備ができていなければ 0（そのときは今までの演出）。
// 音を鳴らす関数は (名前, 長さの上限秒) を受けて、鳴らせたら true。名前は app.js の SE_FILES にある fx_* の名前。
const Celebrate = (() => {
  const W = 540, H = 960, CY = 680;    // 画面の大きさと、キャラの足もと
  const LEN = 900, REL_LEN = 1500;     // 1回の長さ（ms）：ふつう・ドッパーン（2026-12-05 2.6→1.5 秒。答えに重なって見えにくいので）
  const F = '"M PLUS Rounded 1c","Hiragino Maru Gothic ProN","Arial Rounded MT Bold","BIZ UDPGothic","Meiryo",system-ui,sans-serif';
  const INK = '#5a2a14';
  const COLORS = [0xff6b6b, 0xffd23f, 0x4dabf7, 0x69db7c, 0xf783ac, 0xff922b, 0x9775fa];
  const SHINE = [0xffffff, 0xfff3b0, 0xffd23f, 0xffe9f3, 0xd0f0ff];   // 光る粒の色
  const RAINBOW = [0xff5f6d, 0xffa94d, 0xffe066, 0x69db7c, 0x4dabf7, 0x9775fa];
  const IMG = 'img/clawd/';
  // コンボの数の色：10 の区切りごと（0 は 1〜9：金・ドッパーンは虹）
  const DECADE = [null,
    { fill: ['#fff3bf', '#ffa94d', '#ff6b1a'], glow: '#ffd8a8', ring: [0xffa94d, 0xff6b1a, 0xffe066] },
    { fill: ['#ffd0d0', '#ff4d4d', '#d91a1a'], glow: '#ffc9c9', ring: [0xff4d4d, 0xff8787, 0xffd23f] },
    { fill: ['#ff9b9b', '#e01e1e', '#8f0a0a'], glow: '#ff9b9b', ring: [0xe01e1e, 0xff4d4d, 0xffa94d] },
    { fill: ['#ff8fb1', '#d6105a', '#6e0630'], glow: '#ff8fb1', ring: [0xd6105a, 0xff4d6d, 0xffd23f] }];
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
  const MAX = { jajean: 1.1, cracker: .9, don: 1.0, taiko: .8, kira: .8, shine: 1.0, coin: .9, firework: 1.2, boing: .8, puyon: .5, thunder: 1.0, trumpet: 1.4, cheer: 1.3 };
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

  // ---- コンボの段（ド〜シ、step 0〜6）：大人しめから少しずつ上げる。音はアプリの音階に任せ、効果音は後半だけ（2026-12-03） ----
  const ST = [
    // ド：小さい Clawd が下からのぞいて、小さな光の輪
    s => { const c = s.clawd(FR.happy); c.k = CK * .45; s.rise(c, 0); s.time.delayedCall(200, () => { s.ring(W / 2, CY - 70, 0xfff3b0, .45); s.glitter(W / 2, CY - 70, 8); }); },
    // レ：Clawd が手を振って、光の輪を2つ
    s => { const c = s.clawd(FR.wave); c.k = CK * .5; s.rise(c, 0); [200, 290].forEach(d => s.time.delayedCall(d, () => s.ring(W / 2, CY - 80, 0xffd23f, .55))); s.glitter(W / 2, CY - 80, 12); },
    // ミ：Clawd がひょいとはねて、キラキラ
    s => { const c = s.clawd(FR.jump); c.k = CK * .55; s.rise(c, 0); s.pose(c, [[280, FR.happy]]); s.glitter(W / 2, CY - 90, 18); },
    // ファ：Clawd が出て、両わきから小さな紙ふぶき
    s => { const c = s.clawd(FR.wave); c.k = CK * .6; s.rise(c, 0); s.time.delayedCall(120, () => { s.burst(60, 860, 18, -60); s.burst(W - 60, 860, 18, 60); }); s.glitter(W / 2, CY - 110, 20); },
    // ソ：Clawd がはねて、星が散る。ひと言（小さめ）
    s => { S('puyon'); const c = s.clawd(FR.jump); c.k = CK * .65; s.rise(c, 0); s.pose(c, [[260, FR.happy]]);
      s.time.delayedCall(200, () => s.stars(W / 2, CY - 130)); },
    // ラ：後光とキラキラ。ひと言
    s => { S('kira'); s.rays(W / 2, CY - 170); const c = s.clawd(FR.happy); c.k = CK * .72; s.rise(c, 0); s.sparkle(W / 2, CY - 170, 180); },
    // シ：あと1つ。少し暗くして集中線、Clawd がためる
    s => { S('shine'); s.dim(.3); s.lines(CY - 170); const c = s.clawd(FR.crouch); c.k = CK * .8; s.rise(c, 0); s.pose(c, [[300, FR.wow]]);
      s.cameras.main.shake(120, .006); s.glitter(W / 2, CY - 170, 30); },
  ];

  // ---- × のとき：Clawd が落ちこむ（4種類、0.9 秒）。責めない・長くしない。broke：途切れたコンボの数 ----
  const MS = [
    // しょんぼり：涙がぽろぽろ
    s => { const c = s.clawd(FR.sad); c.k = CK * .7; s.rise(c, 0); s.time.delayedCall(260, () => s.tears(W / 2, CY - 150)); },
    // びっくり → しょんぼり
    s => { const c = s.clawd(FR.wow); c.k = CK * .7; s.rise(c, 0); s.mark(W / 2 + 120, CY - 330, '！', '#ff6b6b');
      s.time.delayedCall(420, () => { c.setFrame(FR.sad); s.tweens.add({ targets: c, y: CY + 14, duration: 200, ease: 'Quad.out' }); s.tears(W / 2, CY - 140); }); },
    // 考え中：「？」が浮かぶ
    s => { const c = s.clawd(FR.think); c.k = CK * .7; s.rise(c, 0); [[-130, 0], [120, 140], [10, 280]].forEach(([dx, d]) => s.time.delayedCall(200 + d, () => s.mark(W / 2 + dx, CY - 300, '？', '#4dabf7'))); },
    // ガーン：後ろに縦線、Clawd がずーんと沈む
    s => { s.gloom(); const c = s.clawd(FR.sad); c.k = CK * .72; s.rise(c, 0); s.time.delayedCall(300, () => s.tweens.add({ targets: c, y: CY + 24, scaleY: c.k * .92, duration: 300, ease: 'Quad.out' })); },
  ];
  let lastM = -1;

  // ---- ドッパーン（コンボ完成）：5種類。どれも押した瞬間に光と揺れ（反応を速く見せる）。2.6 秒 ----
  const R = [
    // 虹の大解放（はじめの1つ）
    s => release(s),
    // 雷鳴：暗転して雷が何本も落ち、大きい Clawd が上から落ちてくる
    s => { S('thunder'); s.dim(.38, REL_LEN); s.flash(); s.cameras.main.shake(300, .03);
      for (let i = 0; i < 5; i++) s.time.delayedCall(i * 110, () => { s.zap(rnd(60, W - 60), rnd(380, 620)); if (i === 2) S('don'); });
      const c = s.clawd(FR.wow); c.k = CK * 1.3; c.setScale(c.k); const y = c.y; c.y = -200;
      s.tweens.add({ targets: c, y, duration: 260, ease: 'Quad.in', onComplete: () => { c.setFrame(FR.happy); s.cameras.main.shake(260, .035); s.burst(W / 2, CY, 70); s.glitter(W / 2, CY - 200, 60);
        for (let i = 0; i < 4; i++) s.time.delayedCall(i * 120, () => s.ring(W / 2, CY, 0xffe066, 1.4)); } });
      s.aura(W / 2, CY - 210, 1.3, REL_LEN); s.time.delayedCall(600, () => sound('fx_cheer', MAX.cheer));
 },
    // 花火大会：夜空に大きい花火が開き、つづけて何発も
    s => { S('firework'); s.dim(.42, REL_LEN); s.firework(W / 2, 330, 220); s.cameras.main.shake(200, .02);
      for (let i = 0; i < 9; i++) s.time.delayedCall(100 + i * 100, () => { s.firework(rnd(60, W - 60), rnd(120, 520), rnd(60, 130)); if (i % 4 === 0) S('firework'); });
      const c = s.clawd(FR.wave); c.k = CK * 1.1; s.rise(c, 0); let f = 0; s.time.addEvent({ delay: 260, repeat: 8, callback: () => c.setFrame([FR.wave, FR.happy][f++ % 2]) });
      s.time.delayedCall(500, () => sound('fx_cheer', MAX.cheer)); },
    // 衝撃波：白く光って、光の柱と衝撃の輪が何重にも。Clawd が奥から飛び込んでくる
    s => { S('don'); s.flash(); s.dim(.32, REL_LEN); s.lines(CY - 200); s.pillar(W / 2);
      const c = s.clawd(FR.jump); c.k = CK * 1.2; c.setScale(CK * 4).setAlpha(0);
      s.tweens.add({ targets: c, scale: c.k, alpha: 1, duration: 180, ease: 'Cubic.in', onComplete: () => { c.setFrame(FR.happy); S('taiko'); s.cameras.main.shake(320, .04); s.stars(W / 2, CY - 200);
        for (let i = 0; i < 8; i++) s.time.delayedCall(i * 110, () => s.ring(W / 2, CY - 200, RAINBOW[i % 6], 1.6)); } });
      s.time.delayedCall(300, () => sound('fx_trumpet', MAX.trumpet)); s.aura(W / 2, CY - 210, 1.4, REL_LEN);
 },
    // 金の嵐：金の光が下から噴き上がりつづけ、金の筋が回る
    s => { S('coin'); s.flash(); s.dim(.3, REL_LEN); s.cameras.main.shake(220, .02);
      const rays = s.add.container(W / 2, CY - 200).setDepth(2).setScale(0);
      for (let i = 0; i < 16; i++) rays.add(s.add.image(0, 0, 'ray').setOrigin(.5, 1).setAngle(i * 22.5).setScale(1.2, 2).setTint(i % 2 ? 0xffd23f : 0xfff3b0).setAlpha(.5).setBlendMode('ADD'));
      s.tweens.add({ targets: rays, scale: 1.4, duration: 300, ease: 'Back.out' }); s.tweens.add({ targets: rays, angle: -150, duration: REL_LEN });
      const gold = s.add.particles(W / 2, H + 20, 'glow', { x: { min: -220, max: 220 }, speedY: { min: -1300, max: -800 }, speedX: { min: -200, max: 200 }, gravityY: 1300, lifespan: 1600,
        scale: { start: .32, end: .12 }, tint: [0xffd23f, 0xffb100, 0xfff3b0], blendMode: 'ADD', frequency: 10, quantity: 3 }).setDepth(30);
      s.time.delayedCall(REL_LEN - 600, () => gold.stop());
      for (let i = 0; i < 3; i++) s.time.delayedCall(200 + i * 300, () => S('coin'));
      const c = s.clawd(FR.jump); c.k = CK * 1.2; s.rise(c, 0); s.tweens.add({ targets: c, y: CY - 70, duration: 190, yoyo: true, repeat: 5, delay: 300, ease: 'Sine.out' });
      s.time.delayedCall(400, () => sound('fx_cheer', MAX.cheer)); s.aura(W / 2, CY - 210, 1.3, REL_LEN);
 },
  ];
  let lastR = -1;

  // ---- 大解放（ゲージが満タン）：2.6 秒 ----
  function release(s) {
    S('jajean'); sound('fx_trumpet', MAX.trumpet); s.time.delayedCall(500, () => sound('fx_cheer', MAX.cheer));
    s.flash(); s.dim(.35, REL_LEN); s.cameras.main.shake(260, .02);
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
    s.tweens.add({ targets: c, y: CY - 60, duration: 200, yoyo: true, repeat: 5, delay: 380, ease: 'Sine.out' });
    s.aura(W / 2, CY - 210, 1.4, REL_LEN);
    // 光る花火をつぎつぎ
    for (let i = 0; i < 6; i++) s.time.delayedCall(150 + i * 140, () => { s.firework(rnd(70, W - 70), rnd(140, 460), rnd(70, 110)); if (i % 3 === 0) S('firework'); });
    // 上から光の粒と紙ふぶきの雨
    const rain = s.add.particles(0, -20, 'flare', { x: { min: 0, max: W }, speedY: { min: 220, max: 520 }, speedX: { min: -60, max: 60 }, lifespan: 2200, scale: { start: .9, end: .2 },
      rotate: { start: 0, end: 360 }, tint: [...SHINE, ...RAINBOW], blendMode: 'ADD', frequency: 14, quantity: 2 }).setDepth(45);
    const conf = s.add.particles(0, -20, 'px', { x: { min: 0, max: W }, speedY: { min: 260, max: 480 }, speedX: { min: -80, max: 80 }, lifespan: 2400, rotate: { start: 0, end: 720 },
      scaleY: { start: 1.2, end: -1.2, ease: FLUTTER }, tint: COLORS, frequency: 30 }).setDepth(44);
    s.time.delayedCall(REL_LEN - 500, () => { rain.stop(); conf.stop(); });
    s.time.delayedCall(250, () => { s.burst(40, 900, 70, -60); s.burst(W - 40, 900, 70, 60); });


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
      if (d.miss) { this.cool(); MS[d.m](this); if (d.broke >= 3) this.sub(250, `${d.broke}連続でストップ`, '#ffffff'); }
      else if (d.release) R[d.r](this);
      else if (d.step >= 0) { if (d.step >= 3) this.aura(W / 2, CY - 180, (d.step - 2) / 6, LEN); ST[d.step](this); }
      else { this.aura(W / 2, CY - 180, d.level / d.max, LEN); E[d.n](this); }
      if (d.combo > 0 && !d.miss) this.combo(d.combo, d.release ? 1 : (d.step + 1) / 8);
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
    cool() { layer.animate([{ background: 'rgba(60,90,160,0)', offset: 0 }, { background: 'rgba(60,90,160,.22)', offset: .15 }, { background: 'rgba(60,90,160,.22)', offset: .8 }, { background: 'rgba(60,90,160,0)', offset: 1 }], { duration: LEN }); }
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
    ring(x, y, color, k = 1) { [0, 70].forEach(d => { const r = this.add.image(x, y, 'ring').setTint(d ? 0xffffff : color).setScale(.2).setDepth(55).setBlendMode('ADD');
      this.tweens.add({ targets: r, scale: 5 * k, alpha: 0, duration: 420, delay: d, ease: 'Cubic.out' }); }); }
    stars(x, y) { this.add.particles(0, 0, 'star', { speed: { min: 380, max: 900 }, lifespan: 700, scale: { start: 1.3, end: 0 }, rotate: { start: 0, end: 360 }, tint: COLORS, emitting: false }).setDepth(58).explode(24, x, y); this.ring(x, y, 0xffd23f); }
    lines(y) { const c = this.add.container(W / 2, y).setDepth(4); for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2, r0 = rnd(220, 300);
      c.add(this.add.image(Math.cos(a) * r0, Math.sin(a) * r0, 'ray').setOrigin(.5, 1).setRotation(a - Math.PI / 2).setScale(rnd(.1, .25), rnd(2, 3)).setTint(0xfff3b0).setAlpha(.7).setBlendMode('ADD')); }
      c.setScale(1.4); this.tweens.add({ targets: c, scale: 1, duration: 200, ease: 'Cubic.out' }); }
    rays(x, y) { const c = this.add.container(x, y).setDepth(2).setScale(0); for (let i = 0; i < 12; i++) c.add(this.add.image(0, 0, 'ray').setOrigin(.5, 1).setAngle(i * 30).setTint(0xffd23f).setAlpha(.55).setBlendMode('ADD'));
      this.tweens.add({ targets: c, scale: 1.6, duration: 260, ease: 'Back.out' }); this.tweens.add({ targets: c, angle: 40, duration: LEN }); }
    sparkle(x, y, r) { this.add.particles(x, y, 'flare', { emitZone: { type: 'random', source: new Phaser.Geom.Circle(0, 0, r) }, lifespan: 450, scale: { start: 1.4, end: 0 }, rotate: { start: 0, end: 120 },
      tint: [0xffd23f, 0xffffff, 0xffb100], blendMode: 'ADD', frequency: 16 }).setDepth(30); }
    // コンボの数（文字の代わり）。k：0〜1。段が上がるほど大きく・派手に、ドッパーン（1）は特大で虹色に光る
    combo(n, k) {
      const big = k >= 1, size = Math.round(big ? 250 : 90 + 90 * k), y = big ? 250 : 215;
      const mk = (fill, stroke, sw) => this.add.text(W / 2, y, String(n), { fontFamily: F, fontSize: size + 'px', fontStyle: '900', color: fill, stroke, strokeThickness: sw }).setOrigin(.5);
      // 10 の区切りで色が変わり、だんだん赤くなる（10台：だいだい、20台：赤、30台：深紅、40 から：紅）（2026-12-03 ぐーぐる）
      const dec = Math.min(4, Math.floor(n / 10)), HUE = DECADE[dec];
      const glow = mk('#fff8c8', dec ? HUE.glow : big ? '#fff3b0' : '#ffe9a8', Math.round(size * .32)).setDepth(58).setBlendMode('ADD').setAlpha(0);
      const back = mk('#fff', '#fff', Math.round(size * .26)).setDepth(59);
      const t = mk('#ffd23f', INK, Math.round(size * .1)).setDepth(60);
      // 中の色：ふつうは金、ドッパーンは虹
      const g = t.context.createLinearGradient(0, 0, 0, t.height);
      (dec ? HUE.fill : big ? ['#ff5f6d', '#ffa94d', '#ffe066', '#69db7c', '#4dabf7', '#9775fa'] : ['#fff6b0', '#ffd23f', '#ff8a00']).forEach((c, i, a) => g.addColorStop(i / (a.length - 1), c));
      t.setFill(g);
      const all = [glow, back, t], s0 = big ? 3.2 : 1.8 + k;
      all.forEach(o => o.setScale(s0).setAngle(-10)); [back, t].forEach(o => o.setAlpha(0));
      this.tweens.add({ targets: [back, t], scale: 1, alpha: 1, angle: -5, duration: big ? 160 : 140, ease: 'Back.out' });
      this.tweens.add({ targets: glow, scale: 1.06, alpha: { from: 0, to: big ? .9 : .4 + .4 * k }, angle: -5, duration: big ? 160 : 140, ease: 'Back.out' });
      this.time.delayedCall(big ? 120 : 100, () => {
        this.cameras.main.shake(big ? 220 : 60 + 80 * k, big ? .03 : .004 + .01 * k);
        this.glitter(W / 2 - t.displayWidth / 2, y, big ? 24 : Math.round(4 + 10 * k)); this.glitter(W / 2 + t.displayWidth / 2, y, big ? 24 : Math.round(4 + 10 * k));
        if (big) { this.stars(W / 2, y); [0, 90, 180].forEach((d, i) => this.time.delayedCall(d, () => this.ring(W / 2, y, dec ? HUE.ring[i] : RAINBOW[i * 2], 1.3))); }
        else if (k > .4) this.ring(W / 2, y, 0xffd23f, .4 + .5 * k);
      });
      // 光の脈：ドッパーンは数字が鼓動するように大きくなったり戻ったり
      this.tweens.add({ targets: glow, alpha: big ? .35 : .1, duration: 200, yoyo: true, repeat: -1, delay: 260 });
      if (big) this.tweens.add({ targets: all, scale: 1.08, duration: 160, yoyo: true, repeat: 1, delay: 260, ease: 'Sine.inOut' });
      this.tweens.add({ targets: all, alpha: 0, scale: '+=.15', duration: 220, delay: big ? 1000 : 560 });
    }
    // 涙のしずくがこぼれる
    tears(x, y) { [-1, 1].forEach(d => this.add.particles(x + d * 95, y, 'dot', { speedX: { min: 20 * d, max: 90 * d }, speedY: { min: -120, max: -40 }, gravityY: 900, lifespan: 700,
      scale: { start: .9, end: .5 }, tint: 0x74c0fc, frequency: 90, quantity: 1, duration: 450 }).setDepth(12)); }
    // ！ や ？ がぽんと出て、ふわっと上がる
    mark(x, y, ch, color) { const t = this.add.text(x, y, ch, { fontFamily: F, fontSize: '96px', fontStyle: '900', color, stroke: '#fff', strokeThickness: 12 }).setOrigin(.5).setDepth(20).setScale(0);
      this.tweens.add({ targets: t, scale: 1, duration: 180, ease: 'Back.out' }); this.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 500, delay: 300 }); }
    // ガーンの縦線（青い線が上から垂れる）
    gloom() { for (let i = 0; i < 9; i++) { const r = this.add.rectangle(W / 2 - 200 + i * 50, 120, 8, rnd(280, 460), 0x5c7cfa, .55).setOrigin(.5, 0).setDepth(2).setScale(1, 0);
      this.tweens.add({ targets: r, scaleY: 1, duration: 260, delay: i * 25, ease: 'Quad.out' }); } }
    // ギザギザの雷を上から (x, y) まで落とす
    zap(x, y) { const g = this.add.graphics().setDepth(3).setBlendMode('ADD'); const pts = [{ x: x + rnd(-80, 80), y: -10 }];
      for (let i = 1; i <= 8; i++) pts.push({ x: x + rnd(-50, 50) * (1 - i / 9), y: y * i / 8 });
      [[18, 0xffe066, .5], [6, 0xffffff, 1]].forEach(([w, c, a]) => { g.lineStyle(w, c, a); g.strokePoints(pts); });
      this.glitter(x, y, 14); const hit = this.add.image(x, y, 'glow').setDepth(3).setBlendMode('ADD').setTint(0xffe066).setScale(1.5);
      this.tweens.add({ targets: [g, hit], alpha: 0, duration: 260, ease: 'Cubic.in' }); }
    // Clawd の後ろに立つ光の柱
    pillar(x) { const p = this.add.image(x, H / 2, 'glow').setDepth(2).setBlendMode('ADD').setTint(0xfff3b0).setScale(0, 14);
      this.tweens.add({ targets: p, scaleX: 2.4, duration: 220, ease: 'Back.out' }); this.tweens.add({ targets: p, scaleX: 1.6, alpha: .7, duration: 300, yoyo: true, repeat: -1, delay: 220 }); }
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
  // n を渡すとその番号の演出（見るだけのページ proto/celebrate_test.html 用）
  // コンボ：step（0〜6。ド〜シ）を渡すと段の演出。release のとき r を渡すとそのドッパーン、渡さなければばらばら（同じのが続かない）
  // combo：コンボの数。渡すと、文字の代わりにその数をド派手に出す
  function play({ level = 1, max = 5, release = false, n, step, r, combo = 0 } = {}, done) {
    if (!ready || !game) return 0;
    onEnd = null;   // 前の演出が動いていたら打ち切って、新しいのにする（scene.start でやり直しになる）
    if (!(n >= 0 && n < E.length)) { do { n = Math.floor(Math.random() * E.length); } while (n === lastN); }
    lastN = n;   // 同じのが続かないように
    if (release && !(r >= 0 && r < R.length)) { do { r = Math.floor(Math.random() * R.length); } while (r === lastR); }
    if (release) lastR = r;
    onEnd = done || (() => {}); layer.hidden = false; game.loop.wake(); game.scale.refresh();
    game.scene.start('fx', { n, level, max, release, step: step >= 0 && step < ST.length ? step : -1, r, combo });
    return release ? REL_LEN : LEN;
  }
  // × の演出を出す。broke：途切れたコンボの数（3 以上なら「〇連続でストップ」）。m を渡すとその番号
  function miss({ broke = 0, m } = {}) {
    if (!ready || !game) return 0;
    if (!(m >= 0 && m < MS.length)) { do { m = Math.floor(Math.random() * MS.length); } while (m === lastM); }
    lastM = m;
    onEnd = () => {}; layer.hidden = false; game.loop.wake(); game.scale.refresh();
    game.scene.start('fx', { miss: true, m, broke, step: -1 });
    return LEN;
  }
  return { init, play, miss, MISSES: ['しょんぼり', 'びっくり', '考え中', 'ガーン'], get ready() { return ready; }, LEN, REL_LEN, RELEASES: ['虹の大解放', '雷鳴', '花火大会', '衝撃波', '金の嵐'] };
})();
