import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { createArtifacts } from '../build.mjs';
import { releaseVersion } from '../modules.mjs';

const id = 'railway-12306-ad-clean';
const source = readFileSync(new URL(`../js/${id}.js`, import.meta.url), 'utf8');
const script = new vm.Script(source, { filename: `${id}.js` });
const url = 'https://ad.12306.cn/ad/ser/getAdList';
const valid = [url, `${url}?v=2&lang=zh`, 'http://ad.12306.cn/ad/ser/getAdList',
  'https://ad.12306.cn:443/ad/ser/getAdList?test=1', 'http://ad.12306.cn:80/ad/ser/getAdList'];
const unrelated = [
  `${url}More`, `${url}/`, `${url}#other`, `${url}?a=1#other`, `${url}/../anything`,
  'https://ad.12306.cn:8443/ad/ser/getAdList', 'https://ad.12306.cn:80/ad/ser/getAdList',
  'http://ad.12306.cn:443/ad/ser/getAdList', 'https://ad.12306.cn.example.org/ad/ser/getAdList',
  'https://www.12306.cn/ad/ser/getAdList', 'https://kyfw.12306.cn/ad/ser/getAdList',
  'https://ad.12306.cn/ad/ser/getAdListV2', 'https://ad.12306.cn/other?next=/ad/ser/getAdList',
  'https://ad.12306.cn/ad/ser/getadlist', 'https://example.org/?next=' + url,
];
const hosts = {
  qx: { $environment: { executor: 'rewrite-analyze-echo-response' } },
  surge: { $environment: { 'surge-version': '6.0' } },
  loon: { $loon: '3.5', $environment: {} },
};
const none = { code: '00', message: '无广告返回' };
const placements = [
  ['0007', { code: '00', materialsList: [{ billMaterialsId: '6491', filePath: 'ddgksf2013', creativeType: 1 }], advertParam: { skipTime: 1 } }],
  ['G0054', { code: '00', materialsList: [{}] }],
  ['future', none],
];

function run(host, request, extra = {}) {
  const done = [];
  const touched = [];
  const block = new Proxy({}, { get(_, name) { touched.push(name); throw new Error('unexpected host I/O'); } });
  const context = {
    ...hosts[host], $request: request, $done(value) { done.push(value); },
    console: block, $prefs: block, $persistentStore: block, $iCloud: block,
    $notify() { touched.push('notify'); }, $notification: block,
    ...(host === 'qx' ? { $task: block } : { $httpClient: block }), ...extra,
  };
  script.runInNewContext(context, { timeout: 1000 });
  assert.deepEqual(touched, []);
  assert.equal(done.length, 1);
  return JSON.parse(JSON.stringify(done[0]));
}

function expectReply(host, request, expected, extra) {
  const result = run(host, request, extra);
  if (host !== 'qx') assert.deepEqual(Object.keys(result), ['response']);
  const response = host === 'qx' ? result : result.response;
  const { body, ...meta } = response;
  assert.deepEqual(meta, {
    status: host === 'qx' ? 'HTTP/1.1 200 OK' : 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  if (request.method === 'HEAD') assert.equal(body, undefined);
  else assert.deepEqual(JSON.parse(body), expected);
}

for (const host of Object.keys(hosts)) {
  test(`${host}: preserve placement shapes and ignore unrelated input`, () => {
    for (const [placementNo, expected] of placements) {
      const body = JSON.stringify({ placementNo, ignored: 'synthetic' });
      expectReply(host, Object.freeze({ method: 'POST', url, body }), expected);
    }
  });

  test(`${host}: missing, non-string, malformed or oversized inputs return a local no-ad result`, () => {
    for (const body of [undefined, '', new ArrayBuffer(4), null, 'null', '[]', '{', '{}', 'false',
      '{"placementNo":7}', '{"placementNo":["0007"]}', '{"placementNo":"0007"}' + ' '.repeat(65536)]) {
      expectReply(host, { method: 'POST', url, body }, none);
    }
    expectReply(host, { method: 'POST', url, get body() { throw new Error('no body'); } }, none);
  });

  test(`${host}: URL boundary, default ports and no body access for other paths`, () => {
    for (const target of valid) expectReply(host, { url: target, method: 'GET' }, none);
    let reads = 0;
    for (const target of unrelated) {
      assert.deepEqual(run(host, { url: target, get body() { reads++; } }), {});
    }
    assert.equal(reads, 0);
    assert.deepEqual(run(host, undefined), {});
    assert.deepEqual(run(host, { url }, { $response: {} }), {});
  });

  test(`${host}: HEAD returns headers only and never reads request content`, () => {
    let reads = 0;
    expectReply(host, { method: 'HEAD', url, get body() { reads++; } });
    assert.equal(reads, 0);
  });
}

test('QX task and executor detection; native Surge/Loon flags take precedence over a task shim', () => {
  const request = { url, method: 'GET' };
  expectReply('qx', request, none, { $environment: undefined });
  expectReply('qx', request, none, { $task: undefined });
  for (const host of ['surge', 'loon']) expectReply(host, request, none, { $task: {} });
});

for (const mode of ['local', 'release']) {
  test(`${mode}: one identical JS, one narrow request hook per client and no routing rules`, async () => {
    const { files, modules } = await createArtifacts(mode);
    const reference = mode === 'release'
      ? `https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v${releaseVersion}/js/${id}.js`
      : `${id}.js`;
    assert.equal(files.get(`js/${id}.js`), source);
    assert.equal(modules[id].script_reference, reference);
    assert.deepEqual(modules[id].runtime, { adapter: 'none', dependencies: [] });
    assert.equal(modules[id].configurations.length, 3);
    const qx = files.get(`quantumult-x/rewrite/${id}.snippet`);
    const surge = files.get(`surge/modules/${id}.sgmodule`);
    const loon = files.get(`loon/plugins/${id}.plugin`);
    const active = text => text.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#'));
    const pattern = active(qx)[0].split(' ')[0];
    const matches = new RegExp(pattern);
    for (const target of valid) assert.ok(matches.test(target), target);
    for (const target of unrelated) assert.ok(!matches.test(target), target);
    assert.deepEqual(active(qx), [
      `${pattern} url script-analyze-echo-response ${reference}`, 'hostname = ad.12306.cn',
    ]);
    assert.deepEqual(active(surge), [
      '[Script]', `Railway12306AdClean = type=http-request,pattern=${pattern},requires-body=1,timeout=5,script-path=${reference}`,
      '[MITM]', 'hostname = %APPEND% ad.12306.cn',
    ]);
    assert.deepEqual(active(loon), [
      '[Script]', `http-request ${pattern} script-path=${reference},requires-body=1,timeout=5,tag=Railway12306AdClean`,
      '[MITM]', 'hostname = ad.12306.cn',
    ]);
  });
}
