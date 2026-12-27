'use strict';

// Service Worker : 圏外や不安定な回線でもアプリを起動できるようにする
// 方針: まずネットワーク。約3秒で返ってこなければ保存しておいた控え(キャッシュ)を使う。
// ファイルの中身を直すだけなら版の番号はそのままでよい。下の FILES を増減したら番号を上げる。
const VERSION = 'v1';
const PREFIX = `weight-log:${self.registration.scope}:`; // 同じドメインの他アプリと区別する
const CACHE_NAME = PREFIX + VERSION;
const TIMEOUT_MS = 3000;

// すべて相対パス(公開先がサブフォルダでも動くように)
const FILES = [
  './',
  'index.html',
  'style.css',
  'app.js',
  'manifest.webmanifest',
  'icon.svg',
  'apple-touch-icon.png',
];
const FILE_URLS = new Set(FILES.map((path) => new URL(path, self.registration.scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all([...FILE_URLS].map(async (url) => {
        const response = await download(url);
        if (!response.ok) throw new Error(`取得できません: ${url}`);
        await cache.put(url, response);
      })))
      .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names
        .filter((name) => name.startsWith(PREFIX) && name !== CACHE_NAME)
        .map((name) => caches.delete(name))))
      .then(() => self.clients.claim()));
});

// ネットワークから本文まで受け取る
async function download(request) {
  // no-cache : ブラウザの一時保存を使わず、サーバーに更新がないか確認する
  const response = await fetch(request, { cache: 'no-cache' });
  if (!response.ok) return response;
  const body = await response.blob(); // 途中で止まる回線もあるので、本文まで待つ
  // ブラウザが画面側で使い回すと更新が出ないので、毎回ここを通るように指定する
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-cache');
  return new Response(body, { status: response.status, statusText: response.statusText, headers });
}

// 取得に成功したら控えを更新する
async function fetchAndStore(request, key) {
  const response = await download(request);
  if (!response.ok) return response;
  try {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(key, response.clone());
  } catch (error) {
    // 控えを保存できなくても、取得できた内容はそのまま使う
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  // アプリ本体のファイル以外(別のサイトを含む)には手を出さない
  if (!FILE_URLS.has(url.href)) return;

  const network = fetchAndStore(request, url.href);
  // 控えに切り替えた後も、届けば控えを更新する
  event.waitUntil(network.catch(() => {}));

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(url.href);
    if (!cached) return network;

    let timer;
    const timeout = new Promise((resolve) => { timer = setTimeout(resolve, TIMEOUT_MS, cached); });
    const fromNetwork = network.then(
      // サーバー側の不調(404 や 500 など)のときも控えを使う
      (response) => (response.ok || response.type === 'opaqueredirect' ? response : cached),
      () => cached);
    const result = await Promise.race([fromNetwork, timeout]);
    clearTimeout(timer);
    return result;
  })());
});
