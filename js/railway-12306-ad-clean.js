/*
@Name      Railway12306AdClean
@Source    https://github.com/ddgksf2013/Scripts/blob/14f55c382e175702e65fe0bc2141c7b108c43e2a/12306.js
@Updated   2027-01-02 @wanghao6736
@Version   0.1.0
*/

// Request-stage reply for the 12306 ad-list endpoint only. The compatibility
// values below follow @ddgksf2013's placement-specific response format.
(() => {
  'use strict';

  const endpoint = /^(?:https:\/\/ad\.12306\.cn(?::443)?|http:\/\/ad\.12306\.cn(?::80)?)\/ad\/ser\/getAdList(?:\?[^\s#]*)?$/;

  function adList(placement) {
    switch (placement) {
      case '0007':
        // A non-URL placeholder, not a host or an asset to fetch.
        return {
          code: '00',
          materialsList: [{ billMaterialsId: '6491', filePath: 'ddgksf2013', creativeType: 1 }],
          advertParam: { skipTime: 1 },
        };
      case 'G0054':
        return { code: '00', materialsList: [{}] };
      default:
        return { code: '00', message: '无广告返回' };
    }
  }

  function placementOf(request) {
    // QX analyze-echo is terminal. On this one endpoint, never rely on an
    // empty callback to forward a malformed request to the upstream server.
    try {
      const text = request.body;
      if (typeof text !== 'string' || !text || text.length > 65536) return;
      const data = JSON.parse(text);
      if (data && typeof data === 'object' && !Array.isArray(data)) return data.placementNo;
    } catch (_) {
      // Invalid or unavailable body: use the generic no-ad response.
    }
  }

  function reply(request) {
    if (!request || typeof request.url !== 'string' || !endpoint.test(request.url)) return {};
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    const env = typeof $environment === 'object' && $environment || {};
    const qx = typeof $loon === 'undefined' && !env['surge-version'] &&
      (typeof $task !== 'undefined' || env.executor === 'rewrite-analyze-echo-response');
    const response = { status: qx ? 'HTTP/1.1 200 OK' : 200, headers };
    if (request.method !== 'HEAD') response.body = JSON.stringify(adList(placementOf(request)));
    return qx ? response : { response };
  }

  let output = {};
  try {
    if (typeof $request !== 'undefined' && typeof $response === 'undefined') output = reply($request);
  } catch (_) {
    // Unexpected host context: no fabricated result outside the scoped entry.
  }
  $done(output);
})();
