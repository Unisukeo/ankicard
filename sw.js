// 電波がなくても開けるように、画面とカードを取っておく。
// 先にネットを見に行き、つながらないときだけ取っておいたものを使う（作り直しがすぐ反映されるように）。
const CACHE = 'ankicard-v18';
const SHELL = ['./', 'index.html', 'app.js', 'stats.js', 'typing.js', 'celebrate.js', 'lib/phaser.min.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-512.png',
  ...['hen_joy_01', 'hen_joy_02', 'hen_joy_03', 'hen_joy_04', 'hen_joy_05', 'chick_joy_01', 'chick_joy_02', 'chick_joy_03', 'chick_joy_04', 'chick_joy_05', 'chick_joy_06', 'chick_joy_07', 'chick_joy_08', 'duo_01', 'item_02', 'sad_01', 'sad_02', 'sad_03', 'sad_04', 'sad_05', 'sad_06'].map(n => `img/chara/${n}.webp`)];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== 'ankicard-se').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return; // GitHub の API などはそのまま通す
  e.respondWith(
    // cache: no-cache … GitHub Pages の10分のキャッシュを使わず、毎回新しいか確かめる（直したものがすぐ届く）
    fetch(e.request.url, { cache: 'no-cache' }).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
