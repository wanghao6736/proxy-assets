import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../js/google-captcha.js', import.meta.url), 'utf8');
const platforms = ['surge', 'quantumult-x', 'loon'];
const html = '<!doctype html><html><body>search results</body></html>';
const response = (status = 200, body = html, headers = { 'Content-Type': 'text/html; charset=UTF-8' }) => ({ status, body, headers });
const flush = () => new Promise(resolve => setImmediate(resolve));
const plain = value => JSON.parse(JSON.stringify(value));
const selectedPolicies = run => run.requests.map(retry => retry.options.opts?.policy ?? retry.options.policy ?? retry.options.node);

function host(platform, options = {}) {
  const done = [], requests = [], logs = [], timers = new Map();
  let nextTimer = 0, lookupCount = 0, releasePolicies;
  const groups = options.groups ?? ['香港'];
  const nodes = options.nodes ?? ['香港', '新加坡', '台湾'];
  const request = { url: 'https://www.google.com/search?q=private-query', method: 'GET', headers: {}, ...options.request };
  const storage = options.storage ?? {};
  const policies = platform === 'surge'
    ? { proxies: nodes, 'policy-groups': groups }
    : platform === 'quantumult-x'
      ? { ret: Object.fromEntries(groups.map(name => [name, { candidates: nodes }])) }
      : JSON.stringify({ all_policy_groups: groups, all_buildin_nodes: ['DIRECT', 'REJECT', 'PROXY'] });
  const lookup = callback => {
    lookupCount++;
    releasePolicies = () => callback(options.badPolicies ? null : policies);
    if (!options.holdPolicies) releasePolicies();
  };
  const sandbox = {
    $request: request,
    $response: { [platform === 'quantumult-x' ? 'statusCode' : 'status']: 429, headers: {}, body: 'original response', ...options.response },
    $done: value => done.push(plain(value)),
    console: Object.fromEntries(['log', 'error', 'warn'].map(method => [method, (...args) => logs.push(args.join(' '))])),
    setTimeout: (callback, ms) => { timers.set(++nextTimer, { callback, ms }); return nextTimer; },
    clearTimeout: id => timers.delete(id),
  };
  if (options.random) sandbox.Math = Object.assign(Object.create(Math), { random: options.random });
  if (options.noClearTimeout) delete sandbox.clearTimeout;
  if ('argument' in options) sandbox.$argument = options.argument;
  if (platform === 'quantumult-x') {
    sandbox.$configuration = { sendMessage: () => new Promise(resolve => lookup(resolve)) };
    sandbox.$prefs = { valueForKey: key => storage[key] ?? null };
    sandbox.$task = { fetch: value => new Promise((resolve, reject) => requests.push({
      options: value,
      reply: result => result.error ? reject(new Error(result.error)) : resolve({ statusCode: result.status, headers: result.headers, body: result.body }),
    })) };
  } else {
    sandbox.$persistentStore = { read: key => storage[key] ?? null };
    sandbox.$httpClient = { get: (value, callback) => requests.push({
      options: value,
      reply: result => callback(result.error ?? null, { status: result.status, headers: result.headers }, result.body),
    }) };
    if (platform === 'surge') {
      sandbox.$environment = { 'surge-version': 'test' };
      sandbox.$httpAPI = (method, path, body, callback) => {
        assert.equal(method, 'GET');
        assert.equal(path, 'v1/policies');
        lookup(callback);
      };
    } else {
      sandbox.$loon = 'test';
      sandbox.$config = {
        getConfig: () => { lookupCount++; return options.badPolicies ? 'not-json' : policies; },
        getSubPolicies: (group, callback) => {
          releasePolicies = () => callback(JSON.stringify(nodes.map(name => ({ name, type: 'node' }))));
          if (!options.holdPolicies) releasePolicies();
        },
      };
    }
  }
  vm.runInNewContext(source, sandbox, { filename: 'google-captcha.js', timeout: 1000 });
  return {
    done, requests, logs, timers,
    get lookupCount() { return lookupCount; },
    releasePolicies: () => releasePolicies?.(),
    expire: () => {
      const pending = [...timers.values()];
      timers.clear();
      for (const timer of pending) { assert.equal(timer.ms, 5000); timer.callback(); }
    },
  };
}

function assertPassThrough(run) {
  assert.deepEqual(run.done, [{}]);
  assert.equal(run.timers.size, 0);
}

for (const platform of platforms) {
  test(`${platform}: out-of-scope requests and responses pass through without policy lookup`, async () => {
    const cases = [
      { request: { url: 'http://www.google.com/search?q=x' } },
      { request: { url: 'https://google.com/search?q=x' } },
      { request: { url: 'https://www.google.com.hk/search?q=x' } },
      { request: { url: 'https://www.google.com.evil.test/search?q=x' } },
      { request: { url: 'https://www.google.com:444/search?q=x' } },
      { request: { url: 'https://www.google.com/search/other?q=x' } },
      { request: { url: 'https://www.google.com/search?query=x' } },
      { request: { method: 'POST' } },
      ...[200, 400, 403, 500, 301, 307].map(status => ({ response: { status, statusCode: status } })),
      { response: { status: 302, statusCode: 302, headers: { Location: 'https://elsewhere.test/sorry/' } } },
      { response: { status: 302, statusCode: 302, headers: { Location: '/accounts/' } } },
      { response: { status: 303, statusCode: 303, headers: { Location: 'http://www.google.com/sorry/' } } },
    ];
    for (const fixture of cases) {
      const run = host(platform, fixture);
      await flush();
      assertPassThrough(run);
      assert.equal(run.lookupCount, 0, JSON.stringify(fixture));
      assert.equal(run.requests.length, 0);
    }
  });

  test(`${platform}: first successful HTML retry wins with native policy options`, async () => {
    const run = host(platform, { request: { url: 'https://www.google.com:443/search?hl=en&q=x' } });
    await flush();
    assert.equal(run.requests.length, 3);
    assert.deepEqual(new Set(selectedPolicies(run)), new Set(['香港', '新加坡', '台湾']));
    for (const retry of run.requests) {
      if (platform === 'quantumult-x') {
        assert.ok(['香港', '新加坡', '台湾'].includes(retry.options.opts.policy));
        assert.equal(retry.options.opts.redirection, false);
        assert.equal(retry.options.opts['auto-cookie'], false);
        assert.equal(retry.options.opts['skip-cert-verify'], false);
      } else {
        assert.ok(['香港', '新加坡', '台湾'].includes(retry.options[platform === 'surge' ? 'policy' : 'node']));
        assert.equal(retry.options['auto-redirect'], false);
        assert.equal(retry.options['auto-cookie'], false);
        assert.equal(retry.options.insecure, false);
        assert.equal(retry.options.timeout, platform === 'surge' ? 5 : 5000);
      }
    }
    run.requests[1].reply(response());
    await flush();
    assert.equal(run.done.length, 1);
    assert.equal(run.done[0].status, platform === 'quantumult-x' ? 'HTTP/1.1 200' : 200);
    assert.equal(run.done[0].body, html);
    assert.equal(run.timers.size, 0);
    run.requests.filter((_, index) => index !== 1).forEach(retry => retry.reply(response(200, '<html>late result</html>')));
    await flush();
    assert.equal(run.done.length, 1);
  });

  test(`${platform}: redirect guard accepts only same-host CAPTCHA targets`, async () => {
    for (const [status, location] of [[302, '/sorry/index'], [303, 'https://www.google.com:443/sorry/index']]) {
      const run = host(platform, { response: { status, statusCode: status, headers: { location } } });
      await flush();
      assert.equal(run.requests.length, 3);
      run.requests.forEach(retry => retry.reply(response(429)));
      await flush();
      assertPassThrough(run);
    }
  });

  test(`${platform}: network failures and non-HTML responses retain the original`, async () => {
    const run = host(platform);
    await flush();
    run.requests[0].reply({ error: 'private-query Cookie=secret' });
    run.requests.slice(1).forEach(retry => retry.reply(response(200, '{}', { 'Content-Type': 'application/json' })));
    await flush();
    assertPassThrough(run);
    assert.doesNotMatch(run.logs.join('\n'), /private-query|Cookie=secret/);
  });

  test(`${platform}: deadline bounds policy lookup and ignores its late completion`, async () => {
    const run = host(platform, { holdPolicies: true });
    await flush();
    assert.equal(run.requests.length, 0);
    assert.equal(run.timers.size, 1);
    run.expire();
    await flush();
    assertPassThrough(run);
    run.releasePolicies();
    await flush();
    assert.equal(run.requests.length, 0);
    assert.equal(run.done.length, 1);
  });

  test(`${platform}: deadline bounds HTTP callbacks and ignores late success`, async () => {
    const run = host(platform);
    await flush();
    assert.equal(run.requests.length, 3);
    run.expire();
    await flush();
    assertPassThrough(run);
    run.requests.forEach(retry => retry.reply(response()));
    await flush();
    assert.equal(run.done.length, 1);
  });

  test(`${platform}: invalid settings, malformed policies and no candidates fail open`, async () => {
    for (const fixture of [
      { argument: '[' },
      { argument: 42 },
      { storage: { GOOGLE_CAPTCHA: '{broken' } },
      { storage: { GOOGLE_CAPTCHA: '{"Regex":42}' } },
      { badPolicies: true },
      { nodes: [], groups: [] },
      { argument: '^missing$' },
    ]) {
      const run = host(platform, fixture);
      await flush();
      assertPassThrough(run);
      assert.equal(run.requests.length, 0);
    }
  });

  test(`${platform}: regex precedence, legacy settings and blank default are bounded`, async () => {
    for (const [fixture, expected] of [
      [{ argument: '^新加坡$', storage: { GOOGLE_CAPTCHA_REGEX: '^香港$' } }, ['新加坡']],
      [{ storage: { GOOGLE_CAPTCHA_REGEX: '^新加坡$', GOOGLE_CAPTCHA: '{"Regex":"^香港$"}' } }, ['新加坡']],
      [{ storage: { GOOGLE_CAPTCHA: '{"Regex":"^香港$"}' } }, ['香港']],
      [{ argument: '   ' }, ['香港', '新加坡', '台湾']],
    ]) {
      const run = host(platform, fixture);
      await flush();
      assert.deepEqual(new Set(selectedPolicies(run)), new Set(expected));
      run.requests.forEach(retry => retry.reply(response(429)));
      await flush();
      assertPassThrough(run);
    }
  });

  test(`${platform}: default policy selection has no region restriction`, async () => {
    const run = host(platform, { groups: ['自动选择'], nodes: ['美国', '日本', '德国'] });
    await flush();
    assert.deepEqual(new Set(selectedPolicies(run)), new Set(['自动选择', '美国', '日本', '德国']));
    run.requests.forEach(retry => retry.reply(response(429)));
    await flush();
    assertPassThrough(run);
  });

  test(`${platform}: randomized sampling excludes built-ins, deduplicates and caps at twenty`, async () => {
    const nodes = Array.from({ length: 30 }, (_, index) => `Node-${index}`);
    const samples = [];
    for (const random of [() => 0, () => 0.999999]) {
      const run = host(platform, {
        random,
        groups: ['DIRECT', 'REJECT', 'PROXY', 'Group', 'Group'],
        nodes: ['DIRECT', 'reject', 'proxy', 'REJECT-TINYGIF', '', '   ', null, 42, 'Group', ...nodes, ...nodes],
      });
      await flush();
      const selected = selectedPolicies(run);
      assert.equal(selected.length, 20);
      assert.equal(new Set(selected).size, 20);
      assert.ok(selected.every(name => name === 'Group' || nodes.includes(name)));
      samples.push(new Set(selected));
      run.requests.forEach(retry => retry.reply(response(429)));
      await flush();
      assertPassThrough(run);
    }
    // Sampling must reach beyond the first twenty entries, not just reorder a fixed subset.
    assert.notDeepEqual(samples[0], samples[1]);
  });

  test(`${platform}: retry and replacement headers do not carry credentials or stale framing`, async () => {
    const run = host(platform, { request: { headers: {
      'User-Agent': 'Test Browser', Accept: 'text/html', Cookie: 'secret-cookie', cookie: 'secret-cookie-2',
      Authorization: 'Bearer secret', HOST: 'www.google.com', 'Content-Length': '1', 'Proxy-Authorization': 'secret-proxy',
    } } });
    await flush();
    for (const retry of run.requests) {
      assert.doesNotMatch(Object.keys(retry.options.headers).join(','), /cookie|authorization|host|content-length/i);
      assert.equal(retry.options.headers['User-Agent'], 'Test Browser');
      assert.equal(retry.options.headers.Accept, 'text/html');
    }
    run.requests[0].reply(response(200, html, {
      'Content-Type': 'text/html', 'Set-Cookie': 'new-secret', 'transfer-encoding': 'chunked',
      'Content-Encoding': 'gzip', 'content-length': '999', 'Cache-Control': 'private',
    }));
    await flush();
    assert.equal(run.done.length, 1);
    assert.doesNotMatch(Object.keys(run.done[0].headers).join(','), /set-cookie|transfer-encoding|content-encoding|content-length/i);
    assert.equal(run.done[0].headers['Content-Type'], 'text/html');
    assert.doesNotMatch(run.logs.join('\n'), /private-query|secret/);
  });
}

test('Surge without clearTimeout still completes exactly once after a late timer', async () => {
  const run = host('surge', { noClearTimeout: true });
  await flush();
  run.requests[0].reply(response());
  await flush();
  assert.equal(run.done.length, 1);
  assert.equal(run.done[0].body, html);
  run.expire();
  run.requests.slice(1).forEach(retry => retry.reply(response()));
  await flush();
  assert.equal(run.done.length, 1);
});

test('native configurations share the URL scope, JS reference and exact MITM hostname', () => {
  const definitions = [
    ['surge/google-captcha.sgmodule', /pattern=([^,]+),requires-body=1,script-path=([^,]+)/],
    ['quantumult-x/google-captcha.conf', /^(\S+) url script-response-body (\S+)$/m],
    ['loon/google-captcha.plugin', /^http-response (\S+) script-path=([^,]+),requires-body=1/m],
  ].map(([file, rule]) => {
    const config = readFileSync(new URL(`../configs/${file}`, import.meta.url), 'utf8');
    const match = config.match(rule);
    assert.ok(match, file);
    assert.equal(match[2], 'google-captcha.js');
    assert.deepEqual(config.match(/^hostname\s*=.*$/gm), [file.startsWith('surge/')
      ? 'hostname = %APPEND% www.google.com' : 'hostname = www.google.com']);
    return match[1];
  });
  assert.equal(new Set(definitions).size, 1);
  const pattern = new RegExp(definitions[0]);
  for (const url of ['https://www.google.com/search?q=x', 'https://www.google.com:443/search?hl=en&q=x']) {
    assert.ok(pattern.test(url), url);
  }
  for (const url of ['http://www.google.com/search?q=x', 'https://www.google.com.hk/search?q=x',
    'https://www.google.com:444/search?q=x', 'https://www.google.com/other?q=x', 'https://www.google.com/search?query=x']) {
    assert.equal(pattern.test(url), false, url);
  }
});
