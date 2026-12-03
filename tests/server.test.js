import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { createServer } from '../server.js';

const server = createServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;
test.after(() => server.close());

/** Request without the URL normalisation that `fetch` applies. */
function raw(pathname, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('serves the page, the module and the stylesheet', async () => {
  const html = await fetch(`${base}/`);
  assert.equal(html.status, 200);
  assert.equal(html.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(html.headers.get('cache-control'), 'no-cache');
  const body = await html.text();
  assert.match(body, /<html[^>]+lang="ru"/);
  assert.match(body, /js\/app\.js/);

  const js = await fetch(`${base}/js/app.js`);
  assert.equal(js.status, 200);
  assert.equal(js.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.match(await js.text(), /export|import/);

  const css = await fetch(`${base}/css/style.css`);
  assert.equal(css.status, 200);
  assert.equal(css.headers.get('content-type'), 'text/css; charset=utf-8');

  // index.html and a query string lead to the same page
  const viaIndex = await fetch(`${base}/index.html?lang=en&n=128`);
  assert.equal(await viaIndex.text(), body);

  const sizes = await Promise.all(
    ['/', '/js/app.js', '/css/style.css', '/js/i18n.js', '/js/algorithms.js'].map(async (p) => {
      const r = await fetch(base + p);
      return Number(r.headers.get('content-length'));
    }),
  );
  assert.ok(sizes.every((n) => n > 0), 'Content-Length is set');
  assert.equal(sizes[1], (await (await fetch(`${base}/js/app.js`)).arrayBuffer()).byteLength);
});

test('HEAD returns the headers without a body', async () => {
  const head = await fetch(`${base}/js/app.js`, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-type'), 'text/javascript; charset=utf-8');
  assert.ok(Number(head.headers.get('content-length')) > 0);
  assert.equal((await head.arrayBuffer()).byteLength, 0);
});

test('missing files and directories are 404', async () => {
  for (const p of ['/nope.txt', '/js/nope.js', '/js', '/js/', '/css', '/tests']) {
    const r = await fetch(base + p);
    assert.equal(r.status, 404, p);
    assert.match(r.headers.get('content-type'), /text\/plain/);
  }
});

test('only GET and HEAD are allowed', async () => {
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
    const r = await fetch(`${base}/`, { method });
    assert.equal(r.status, 405, method);
    assert.equal(r.headers.get('allow'), 'GET, HEAD');
  }
});

test('paths cannot escape the site directory', async () => {
  for (const p of [
    '/..%2fpackage.json',
    '/..%2f..%2f..%2fetc%2fpasswd',
    '/js/..%2f..%2f..%2fetc%2fpasswd',
    '/%2e%2e%2f%2e%2e%2fetc%2fpasswd',
    '/....//....//etc/passwd',
  ]) {
    const r = await raw(p);
    assert.ok(r.status === 403 || r.status === 404, `${p} → ${r.status}`);
    assert.ok(!r.body.toString().includes('root:'), `${p} leaks /etc/passwd`);
  }
  // dot segments are resolved by the URL parser, so this is just a file inside the site
  const inside = await raw('/js/../package.json');
  assert.equal(inside.status, 200);
  assert.match(inside.body.toString(), /"name": "sortingame"/);
});

test('a broken escape sequence is a bad request', async () => {
  const r = await raw('/%');
  assert.equal(r.status, 400);
  const bad = await raw('/%E0%A4%A');
  assert.equal(bad.status, 400);
});

test('createServer serves any directory', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sortingame-'));
  try {
    await writeFile(path.join(dir, 'hello.txt'), 'привет');
    await writeFile(path.join(dir, 'data.bin'), Buffer.from([1, 2, 3]));
    const other = createServer(dir);
    await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${other.address().port}`;
    try {
      const txt = await fetch(`${url}/hello.txt`);
      assert.equal(txt.status, 200);
      assert.equal(txt.headers.get('content-type'), 'text/plain; charset=utf-8');
      assert.equal(await txt.text(), 'привет');

      const bin = await fetch(`${url}/data.bin`);
      assert.equal(bin.headers.get('content-type'), 'application/octet-stream');
      assert.deepEqual([...new Uint8Array(await bin.arrayBuffer())], [1, 2, 3]);

      assert.equal((await fetch(`${url}/`)).status, 404, 'no index.html in this directory');
      assert.equal((await fetch(`${url}/../hello.txt`)).status, 200, 'stays inside the directory');
    } finally {
      other.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
