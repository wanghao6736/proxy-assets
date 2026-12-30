/*
@Name      GoogleCAPTCHA
@Source    https://github.com/NobyDa/Script/blob/e28453c223da9784020a8c6ecbc4ffa31c0d71f7/Surge/JS/Google_CAPTCHA.js
@Updated   2026-12-30 @wanghao6736
@Version   0.1.1
*/

(async () => {
  const DEFAULT_POLICY_REGEX = '';
  const MAX_ATTEMPTS = 20;
  const TIMEOUT_MS = 5000;
  let finished = false;
  let timer;
  const finish = (result = {}) => {
    if (finished) return;
    finished = true;
    if (timer !== undefined && typeof clearTimeout === 'function') clearTimeout(timer);
    $done(result);
  };

  try {
    const url = $request.url;
    const status = Number($response.statusCode ?? $response.status);
    const location = header($response.headers, 'location');
    const captchaRedirect = [302, 303].includes(status) &&
      /^(?:https:\/\/www\.google\.com(?::443)?)?\/sorry\//.test(location);
    if ($request.method !== 'GET' ||
        !/^https:\/\/www\.google\.com(?::443)?\/search\?(?:[^#]*&)?q=/.test(url) ||
        (status !== 429 && !captchaRedirect)) return finish();

    timer = setTimeout(() => finish(), TIMEOUT_MS);
    const client = new NobyDa_Tools();
    const regex = policyRegex(client.read, DEFAULT_POLICY_REGEX);
    const { group, proxy } = await client.policy();
    if (finished) return;
    const candidates = [...new Set([...group, ...proxy])]
      .filter(name => typeof name === 'string' && name.trim() &&
        !/^(?:direct|proxy|reject(?:-.*)?)$/i.test(name) && regex.test(name));
    for (let i = candidates.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    candidates.length = Math.min(candidates.length, MAX_ATTEMPTS);
    if (!candidates.length) return finish();

    // Replay only browser presentation headers, never account/session credentials.
    const headers = Object.fromEntries(Object.entries($request.headers || {})
      .filter(([name]) => /^(?:user-agent|accept|accept-language)$/i.test(name)));
    const result = await Promise.any(candidates.map(async policy => {
      const response = await client.get(url, headers, policy, TIMEOUT_MS);
      if (response.status !== 200 || typeof response.body !== 'string' ||
          !response.body.trim() || !/^text\/html(?:\s*;|\s*$)/i.test(header(response.headers, 'content-type'))) {
        throw new Error('No search HTML');
      }
      return response;
    }));
    finish({
      status: client.isQuanX ? 'HTTP/1.1 200' : 200,
      headers: Object.fromEntries(Object.entries(result.headers || {})
        .filter(([name]) => !/^(?:set-cookie|content-length|content-encoding|transfer-encoding)$/i.test(name))),
      body: result.body,
    });
  } catch (_) {
    // Network, settings and host API failures preserve the original response.
    finish();
  }
})();

function header(headers, name) {
  const entry = Object.entries(headers || {}).find(([key]) => key.toLowerCase() === name);
  return entry && typeof entry[1] === 'string' ? entry[1] : '';
}

function policyRegex(read, fallback) {
  const usable = value => {
    if (value == null) return '';
    if (typeof value !== 'string') throw new Error('Invalid policy setting');
    return value.trim();
  };
  const explicit = usable(typeof $argument === 'undefined' ? null : $argument);
  const stored = explicit || usable(read('GOOGLE_CAPTCHA_REGEX'));
  // Read-only compatibility with upstream settings; no new persistent state.
  const legacy = stored ? '' : usable(JSON.parse(read('GOOGLE_CAPTCHA') || '{}').Regex);
  return new RegExp(stored || legacy || fallback);
}

// NobyDa's three host adapters, reduced to the capabilities used by this module.
function NobyDa_Tools() {
  this.isLoon = typeof $loon !== 'undefined';
  this.isQuanX = typeof $configuration !== 'undefined';
  this.isSurge = typeof $environment !== 'undefined' && !!$environment['surge-version'];
  if (!this.isLoon && !this.isQuanX && !this.isSurge) throw new Error('Unsupported host');

  this.read = key => this.isQuanX ? $prefs.valueForKey(key) : $persistentStore.read(key);
  this.get = (url, headers, policy, timeout) => {
    if (this.isQuanX) {
      return $task.fetch({
        url, method: 'GET', headers,
        opts: { policy, redirection: false, 'auto-cookie': false, 'skip-cert-verify': false },
      }).then(response => ({ status: response.statusCode, headers: response.headers, body: response.body }));
    }
    return new Promise((resolve, reject) => {
      $httpClient.get({
        url, headers,
        [this.isLoon ? 'node' : 'policy']: policy,
        timeout: this.isLoon ? timeout : timeout / 1000,
        'auto-redirect': false, 'auto-cookie': false, insecure: false,
      }, (error, response, body) => {
        if (error) return reject(new Error('HTTP failed'));
        resolve({ status: response?.status ?? response?.statusCode, headers: response?.headers, body });
      });
    });
  };

  this.policy = async () => {
    if (this.isSurge) {
      const result = await new Promise(resolve => $httpAPI('GET', 'v1/policies', null, resolve));
      if (!Array.isArray(result?.proxies) || !Array.isArray(result?.['policy-groups'])) {
        throw new Error('Invalid policies');
      }
      return { proxy: result.proxies, group: result['policy-groups'] };
    }
    if (this.isQuanX) {
      const result = await $configuration.sendMessage({ action: 'get_customized_policy' });
      if (!result?.ret || typeof result.ret !== 'object' || Array.isArray(result.ret)) {
        throw new Error('Invalid policies');
      }
      const group = Object.keys(result.ret);
      const proxy = group.flatMap(name => Array.isArray(result.ret[name]?.candidates) ? result.ret[name].candidates : [])
        .filter(name => !group.includes(name));
      return { group, proxy };
    }
    const config = JSON.parse($config.getConfig());
    if (!Array.isArray(config.all_policy_groups) || !Array.isArray(config.all_buildin_nodes)) {
      throw new Error('Invalid policies');
    }
    const policies = await Promise.all(config.all_policy_groups.map(name =>
      new Promise(resolve => $config.getSubPolicies(name, resolve)).then(value => JSON.parse(value || '[]'))));
    if (!policies.every(Array.isArray)) throw new Error('Invalid policies');
    return {
      group: config.all_policy_groups,
      proxy: policies.flatMap(nodes => nodes
        .filter(node => node?.type === 'node' && !config.all_buildin_nodes.includes(node.name))
        .map(node => node.name)),
    };
  };
}
