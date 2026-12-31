import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../js/china-mobile-ad-clean.js', import.meta.url), 'utf8');
const surgeConfig = readFileSync(new URL('../configs/surge/china-mobile-ad-clean.sgmodule', import.meta.url), 'utf8');
const qxConfig = readFileSync(new URL('../configs/quantumult-x/china-mobile-ad-clean.conf', import.meta.url), 'utf8');
const loonConfig = readFileSync(new URL('../configs/loon/china-mobile-ad-clean.plugin', import.meta.url), 'utf8');

const platforms = ['surge', 'quantumult-x', 'loon'];
const keyPairs = {
  '14': [
    Buffer.from('52595630684356316c5632354b59564a', 'hex'),
    Buffer.from('566a465351315a74566b517852546c51', 'hex'),
  ],
  '2': [
    Buffer.from('47533756656c6b4a6c35495431757751', 'hex'),
    Buffer.from('39373931303237333431373131383139', 'hex'),
  ],
};

const ENDPOINTS = [
  'DN/init/startInit',
  'DN/init/getNavigation',
  'DN/bottomNavigationService/getNavigationInfo',
  'DN/homePage/getTopAreaList',
  'DN/homePage/getPopupInfo',
  'DN/homepagePopup/getSortInfo',
  'DN/multipleInterfaces/aggregationData',
  'DN/myPageNew/getMyPageNew',
  'DN/mypage/getMyPageWaterFall',
  'SHS/codeTable/getHomeCodeTableList',
  'SHS/codeTable/getPointConfiqUration',
  'DH/toast/august/getToast',
  'DH/message_query/index/getLatestPushMsg',
  'DH/msg/ph/unReadTotal',
  'DN/searchWord/getSearchWordInfo',
];

function encryptEnvelope(payload, pen = '14') {
  const [key, iv] = keyPairs[String(pen)];
  const cipher = createCipheriv('aes-128-cbc', key, iv);
  return Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]).toString('base64');
}

function decryptEnvelope(ciphertext, pen = '14') {
  const [key, iv] = keyPairs[String(pen)];
  const decipher = createDecipheriv('aes-128-cbc', key, iv);
  const plain = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64')), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
}

const md5Hex = text => createHash('md5').update(text, 'utf8').digest('hex');
const plain = value => JSON.parse(JSON.stringify(value));

function runHost(platform, { request = {}, response = {} } = {}) {
  const done = [];
  const statusField = platform === 'quantumult-x' ? 'statusCode' : 'status';
  const sandbox = {
    $request: {
      url: 'https://client.app.coc.10086.cn/biz-orange/DN/init/startInit',
      method: 'POST',
      headers: { 'x-nonce': '38362041' },
      ...request,
    },
    $response: {
      [statusField]: 200,
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'x-pen': '14',
        'r-token': 'stale-token',
        'Content-Length': '9999',
        'Content-Encoding': 'deflate',
      },
      body: '',
      ...response,
    },
    $done: (value = {}) => done.push(plain(value)),
  };
  vm.runInNewContext(source, sandbox, { filename: 'china-mobile-ad-clean.js', timeout: 1000 });
  assert.equal(done.length, 1, `${platform}: $done must be called exactly once`);
  return done[0];
}

for (const platform of platforms) {
  test(`${platform}: non-reinstall DN/init/startInit clears nested 12.6.0 splash fields, keeps ssv, and updates r-token without framing headers`, () => {
    const nonce = 'nonce-中文-😀-' + 'x'.repeat(80);
    const bodyPayload = {
      retCode: '000000',
      retDesc: '成功',
      rspBody: {
        ssv: 'keep-ssv-token',
        riskSwitch: '1',
        startImgurl: 'https://img.example/splash.png',
        actionUrl: 'https://atv.example/promo',
        marketId: '1597509017',
        videoUrl: 'https://img.example/splash.mp4',
        videoMarketId: 'vid-01',
        sdkAdWaitTime: 5,
        adverList: [{ id: 1 }],
        startImgInfo: {
          startImgurl: 'https://img.example/nested.png',
          actionUrl: 'https://atv.example/nested',
          marketId: '1597509017',
          videoUrl: 'https://img.example/v.mp4',
          videoActionUrl: 'https://atv.example/v',
          videoJumpText: '立即查看',
          videoMarketId: 'vm-1',
          markTittle: '国漫全网营销活动',
          jumpText: '点击跳转',
          fullScreenJumpText: '全屏跳转',
          isOrFrequency: '1',
          showSeconds: '5',
          keepExtra: 'preserved',
          elementMap: {
            mobileImage: 'https://img.example/mobile.png',
            ipadImage: 'https://img.example/ipad.png',
            vLinkUrl: 'https://atv.example/link',
            imgId: 'img-1',
            activityName: '国漫全网营销活动',
            vSubject: '营销主题',
            activityJumpText: '去看看',
            showType: '2',
            keepElement: 42,
          },
        },
      },
    };
    const encrypted = encryptEnvelope(bodyPayload, '14');
    const result = runHost(platform, {
      request: {
        url: 'https://client.app.coc.10086.cn/biz-orange/DN/init/startInit',
        headers: { 'X-Nonce': nonce },
      },
      response: { body: encrypted },
    });

    assert.equal(typeof result.body, 'string');
    assert.equal(result.headers['r-token'], md5Hex(`${nonce}+${result.body}`));
    assert.equal('Content-Length' in result.headers, false);
    assert.equal('Content-Encoding' in result.headers, false);
    assert.equal(result.headers['Content-Type'], 'application/json;charset=UTF-8');

    const decoded = decryptEnvelope(result.body, '14').rspBody;
    assert.equal(decoded.ssv, 'keep-ssv-token');
    assert.equal(decoded.riskSwitch, '1');
    assert.equal(decoded.startImgurl, '');
    assert.equal(decoded.actionUrl, '');
    assert.equal(decoded.marketId, '');
    assert.equal(decoded.videoUrl, '');
    assert.equal(decoded.sdkAdWaitTime, 0);
    assert.deepEqual(decoded.adverList, []);
    assert.equal(decoded.startImgInfo.startImgurl, '');
    assert.equal(decoded.startImgInfo.markTittle, '');
    assert.equal(decoded.startImgInfo.isOrFrequency, '0');
    assert.equal(decoded.startImgInfo.showSeconds, '0');
    assert.equal(decoded.startImgInfo.keepExtra, 'preserved');
    assert.equal(decoded.startImgInfo.elementMap.mobileImage, '');
    assert.equal(decoded.startImgInfo.elementMap.activityName, '');
    assert.equal(decoded.startImgInfo.elementMap.showType, '0');
    assert.equal(decoded.startImgInfo.elementMap.keepElement, 42);

    // Idempotent second pass must pass through untouched.
    const second = runHost(platform, {
      request: {
        url: 'https://client.app.coc.10086.cn/biz-orange/DN/init/startInit',
        headers: { 'X-Nonce': nonce },
      },
      response: { body: result.body },
    });
    assert.deepEqual(second, {});
  });
}

test('startInit preserves string-typed sdkAdWaitTime and supports x-pen 2 without r-token', () => {
  const encrypted = encryptEnvelope({
    retCode: '000000',
    rspBody: { ssv: 'abc', startImgurl: 'https://img/1.png', sdkAdWaitTime: '3' },
  }, '2');
  const result = runHost('quantumult-x', {
    request: { url: 'https://client.app.coc.10086.cn/biz-orange/DN/init/startInit', headers: {} },
    response: { headers: { 'x-pen': '2', 'Content-Length': '500' }, body: encrypted },
  });
  assert.deepEqual(Object.keys(result), ['body']);
  const decoded = decryptEnvelope(result.body, '2').rspBody;
  assert.equal(decoded.sdkAdWaitTime, '0');
  assert.equal(decoded.ssv, 'abc');
});

test('all 14 remaining endpoints rewrite accurately and are idempotent on second run', () => {
  const cases = [
    [
      'DN/init/getNavigation',
      {
        bnavigationService: {
          navigationList: [
            { navigationId: 'CT00033', navigationTitle: '首页', navigationName: '首页', iconType: '1', navigationType: '3', imgSelected: 'https://img/home.png', bubble: '1', bubbleShow: '1', bubbleText1: '新', lingxiFlag: '1', lingxiPicture: 'https://img/lx-inline.webp' },
            { navigationId: 'CT00115', navigationTitle: '通信', navigationName: '通信', iconType: '2', navigationType: '3', navigationUrl: 'https://chinamobileapp/rn/common/call', bubble: '0', bubbleShow: '0' },
            { navigationId: 'qw2305190519', navigationTitle: '', navigationName: '灵犀', iconType: '3', navigationType: '3', lingxiFlag: '1', lingxiPicture: 'https://img/lx.png', lingxiPictureGlobal: 'https://img/lx-g.png', bubble: '0', bubbleShow: '0', bubbleText2: '角标' },
            { navigationId: 'CT00038', navigationTitle: '移动爱购', navigationName: '权益', iconType: '4', navigationType: '1', imgSelected: 'https://img/ad.png', bubble: '0', bubbleShow: '0' },
            { navigationId: 'ZF10001', navigationTitle: '我的', navigationName: '我的', iconType: '5', navigationType: '3', imgSelected: 'https://img/me.png', bubble: '0', bubbleShow: '0' },
            { navigationId: 'qw2305190519', iconType: '6', lingxiFlag: '1', lingxiPicture: 'https://img/lx6.png', lingxiPictureGlobal: 'https://img/lx6-g.png', bubble: '0', bubbleShow: '0', bubbleText2: '角标6' },
            { navigationId: 'CT00115', navigationTitle: '探索', iconType: '7' },
          ],
        },
        labelList: { topTabList: [{ id: 'recommend' }, { id: 'ai' }, { id: 'family' }] },
      },
      b => {
        assert.deepEqual(
          b.bnavigationService.navigationList.map(t => `${t.iconType}:${t.navigationId}`),
          ['1:CT00033', '2:CT00115', '3:qw2305190519', '5:ZF10001'],
        );
        const [home, communication, slot3, me] = b.bnavigationService.navigationList;
        assert.equal(home.imgSelected, 'https://img/home.png');
        assert.equal(home.bubble, '0');
        assert.equal(home.bubbleText1, '');
        assert.equal(communication.navigationTitle, '通信');
        assert.equal(communication.navigationUrl, 'https://chinamobileapp/rn/common/call');
        assert.equal(slot3.lingxiFlag, '1');
        assert.equal(slot3.lingxiPicture, 'https://img/lx.png');
        assert.equal(slot3.bubbleText2, '');
        assert.equal(me.imgSelected, 'https://img/me.png');
        assert.equal(b.labelList.topTabList.length, 1);
      },
    ],
    [
      'DN/bottomNavigationService/getNavigationInfo',
      {
        configProvinceList: [
          { navigationList: [{ navigationId: 'P6', iconType: '6' }, { navigationId: 'CT00113', navigationTitle: '通话', iconType: '2', navigationType: '3' }, { navigationId: 'ZF10001', navigationTitle: '我的', iconType: '5', navigationType: '3', bubble: '1', bubbleShow: '1' }] },
          { navigationList: [{ navigationId: 'P7', iconType: '7' }] },
        ],
      },
      b => {
        assert.equal(b.configProvinceList[0].navigationList.length, 2);
        assert.equal(b.configProvinceList[0].navigationList[0].navigationId, 'CT00113');
        assert.equal(b.configProvinceList[0].navigationList[0].bubble, '0');
        assert.equal(b.configProvinceList[0].navigationList[1].navigationId, 'ZF10001');
        assert.equal(b.configProvinceList[0].navigationList[1].bubble, '0');
        assert.deepEqual(b.configProvinceList[1].navigationList, []);
      },
    ],
    [
      'DN/homePage/getTopAreaList',
      {
        lastPage: false,
        lastAreaId: '20251125008',
        areaList: [
          { areaId: '20250829006', moduleList: [{ moduleId: 'XBMB01' }] },
          { areaId: '20250923002', moduleList: [{ moduleId: 'XBBAN01' }] },
          {
            areaId: '20250829008',
            moduleList: [{
              moduleId: 'XBZB01',
              adverList: [{ title: '充值', cornerIsShow: '1', cornerMark: '惠', vCornerMarkShow: '1', vCornerMark: '热' }],
            }],
          },
        ],
      },
      b => {
        assert.deepEqual(b.areaList.map(a => a.areaId), ['20250829006', '20250829008']);
        assert.equal(b.lastPage, true);
        assert.equal(b.lastAreaId, '20250829008');
        const icon = b.areaList[1].moduleList[0].adverList[0];
        assert.equal(icon.cornerIsShow, '2');
        assert.equal(icon.cornerMark, '');
        assert.equal(icon.vCornerMarkShow, '0');
        assert.equal(icon.vCornerMark, '');
      },
    ],
    [
      'DN/homepagePopup/getSortInfo',
      { popupSort: [{ popupType: '1' }, { popupType: '17' }], currentSystemTime: '2026-12-30' },
      b => {
        assert.deepEqual(b.popupSort, []);
        assert.equal(b.currentSystemTime, '2026-12-30');
      },
    ],
    [
      'DN/homePage/getPopupInfo',
      { popupInfo: { popupTitle: '【领AI豆福利】' } },
      b => assert.deepEqual(b, {}),
    ],
    [
      'DN/multipleInterfaces/aggregationData',
      {
        popUpList: [{ id: 1 }],
        drawerOpens: [{ id: 2 }],
        topPullSecond: { img: 'https://img/pull.png' },
        premiumPopup: { title: '尊享弹窗' },
        notSufficientFundsAdver: { title: '余额提醒广告' },
        uighurDrop: { title: '维语提示' },
        suspensionAdver: {
          pageList: [{ id: 1 }],
          suspensionList: [{ id: 2 }],
          floatingWindow: { show: true },
        },
        cardAdvers: { dataList: [{ id: 3 }] },
        provinceCodeChanage: { keep: true },
      },
      b => {
        assert.deepEqual(b.popUpList, []);
        assert.deepEqual(b.drawerOpens, []);
        assert.deepEqual(b.topPullSecond, {});
        assert.deepEqual(b.premiumPopup, {});
        assert.deepEqual(b.notSufficientFundsAdver, {});
        assert.deepEqual(b.uighurDrop, {});
        assert.deepEqual(b.suspensionAdver.pageList, []);
        assert.deepEqual(b.suspensionAdver.suspensionList, []);
        assert.deepEqual(b.suspensionAdver.floatingWindow, {});
        assert.deepEqual(b.cardAdvers.dataList, []);
        assert.deepEqual(b.provinceCodeChanage, { keep: true });
      },
    ],
    [
      'DN/myPageNew/getMyPageNew',
      {
        areaList: [
          { areaName: '我的服务', cornerIsShow: '1', cornerMark: '新' },
          { areaName: '标题栏服务入口' },
          { areaName: '专属推荐广告' },
        ],
        cubeList: [{ areaName: '我的服务', cornerIsShow: '1' }, { areaName: '福利中心' }],
      },
      b => {
        assert.deepEqual(b.areaList.map(a => a.areaName), ['我的服务', '标题栏服务入口']);
        assert.equal(b.areaList[0].cornerIsShow, '2');
        assert.deepEqual(b.cubeList.map(c => c.areaName), ['我的服务']);
      },
    ],
    [
      'DN/mypage/getMyPageWaterFall',
      [{ adId: 1 }, { adId: 2 }],
      b => assert.deepEqual(b, []),
    ],
    [
      'SHS/codeTable/getHomeCodeTableList',
      [{ id: 1, labe: '热门', labelState: '0' }, { id: 2, labe: null, labelState: '1' }],
      b => assert.equal(b[0].labe, null) || assert.equal(b[0].labelState, '1'),
    ],
    [
      'SHS/codeTable/getPointConfiqUration',
      { myPageDatas: [[{ showCornerMark: '1', cornerMark: '领券', cornerMarkType: '2' }]] },
      b => assert.equal(b.myPageDatas[0][0].showCornerMark, null),
    ],
    [
      'DH/toast/august/getToast',
      { activity: [{ id: 1 }], service: [{ id: 2 }] },
      b => assert.deepEqual(b, { activity: [], service: [] }),
    ],
    [
      'DH/message_query/index/getLatestPushMsg',
      { msgList: [{ id: 1 }] },
      b => assert.deepEqual(b.msgList, []),
    ],
    [
      'DH/msg/ph/unReadTotal',
      { msgunread: 3, actunread: 5 },
      b => assert.deepEqual(b, { msgunread: 0, actunread: 0 }),
    ],
    [
      'DN/searchWord/getSearchWordInfo',
      { searchWordList: ['流量包', '话费券'] },
      b => assert.deepEqual(b.searchWordList, []),
    ],
  ];

  for (const [endpoint, rspBody, verify] of cases) {
    const url = `https://client.app.coc.10086.cn/biz-orange/${endpoint}?v=12.6.0`;
    const first = runHost('surge', {
      request: { url, headers: { 'x-nonce': 'n-1' } },
      response: { body: encryptEnvelope({ retCode: '000000', rspBody }, '14') },
    });
    assert.equal(typeof first.body, 'string', `${endpoint}: first run should rewrite`);
    const decoded = decryptEnvelope(first.body, '14').rspBody;
    verify(decoded);

    const second = runHost('surge', {
      request: { url, headers: { 'x-nonce': 'n-2' } },
      response: { body: first.body },
    });
    assert.deepEqual(second, {}, `${endpoint}: second run must be idempotent`);
  }
});

test('plaintext JSON popup fallback on apm host omits Content-Length and stays idempotent', () => {
  const raw = JSON.stringify({
    retCode: '000000',
    rspBody: { popupSort: [{ popupType: '1', popupTypeName: '【领AI豆福利】' }] },
  });
  const first = runHost('loon', {
    request: {
      url: 'https://apm.app.coc.10086.cn/biz-orange/DN/homepagePopup/getSortInfo?t=1',
      headers: {},
    },
    response: {
      headers: { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(raw)) },
      body: raw,
    },
  });
  assert.deepEqual(Object.keys(first), ['body']);
  assert.deepEqual(JSON.parse(first.body).rspBody.popupSort, []);

  const second = runHost('loon', {
    request: { url: 'https://apm.app.coc.10086.cn/biz-orange/DN/homepagePopup/getSortInfo?t=1', headers: {} },
    response: { headers: { 'Content-Type': 'application/json' }, body: first.body },
  });
  assert.deepEqual(second, {});
});

test('unsafe, malformed, or out-of-scope inputs pass through untouched', () => {
  const validBody = encryptEnvelope({ retCode: '000000', rspBody: { popupSort: [{ id: 1 }] } }, '14');
  const validUrl = 'https://client.app.coc.10086.cn/biz-orange/DN/homepagePopup/getSortInfo';

  const passThroughCases = [
    // Foreign host or port
    { request: { url: 'https://evil.example/biz-orange/DN/homepagePopup/getSortInfo' }, response: { body: validBody } },
    { request: { url: 'https://client.app.coc.10086.cn.evil.test/biz-orange/DN/homepagePopup/getSortInfo' }, response: { body: validBody } },
    { request: { url: 'https://client.app.coc.10086.cn:8443/biz-orange/DN/homepagePopup/getSortInfo' }, response: { body: validBody } },
    // Unknown endpoint
    { request: { url: 'https://client.app.coc.10086.cn/biz-orange/LN/uamrandcodelogin/autoLogin' }, response: { body: validBody } },
    // Non-200 or HEAD
    { request: { url: validUrl, method: 'HEAD' }, response: { body: validBody } },
    { request: { url: validUrl }, response: { status: 502, body: validBody } },
    // Missing x-nonce when r-token signature is required
    { request: { url: validUrl, headers: {} }, response: { body: validBody } },
    // xd bypass header or unsupported x-pen version
    { request: { url: validUrl }, response: { headers: { 'x-pen': '14', xd: '1', 'r-token': 't' }, body: validBody } },
    { request: { url: validUrl }, response: { headers: { 'x-pen': '99', 'r-token': 't' }, body: validBody } },
    // Non-000000 business code
    {
      request: { url: validUrl },
      response: { body: encryptEnvelope({ retCode: '500001', rspBody: { popupSort: [{ id: 1 }] } }, '14') },
    },
    // Home page without safe core modules must not blank out the screen
    {
      request: { url: 'https://client.app.coc.10086.cn/biz-orange/DN/homePage/getTopAreaList' },
      response: { body: encryptEnvelope({ retCode: '000000', rspBody: { areaList: [{ areaId: 'A1', moduleList: [{ moduleId: 'ONLY_AD' }] }] } }, '14') },
    },
    // Bottom navigation without recognizable core tabs must not wipe navigationList
    {
      request: { url: 'https://client.app.coc.10086.cn/biz-orange/DN/init/getNavigation' },
      response: { body: encryptEnvelope({ retCode: '000000', rspBody: { bnavigationService: { navigationList: [{ navigationId: 'UNKNOWN1', navigationName: '未知' }] } } }, '14') },
    },
    // Empty, malformed Base64, or corrupted ciphertext
    { request: { url: validUrl }, response: { body: '' } },
    { request: { url: validUrl }, response: { body: 'not-valid-base64!!!' } },
    { request: { url: validUrl }, response: { body: Buffer.alloc(32, 7).toString('base64') } },
  ];

  for (const testCase of passThroughCases) {
    assert.deepEqual(runHost('surge', testCase), {});
  }
});

test('all three native configurations match exact 15 endpoints and minimal MITM hosts', () => {
  const surgePattern = surgeConfig.match(/pattern=([^,\s]+)/)?.[1];
  const qxPattern = qxConfig.match(/^(\^https\?:\S+)\s+url\s+script-response-body/m)?.[1];
  const loonPattern = loonConfig.match(/^http-response\s+(\S+)\s+script-path=/m)?.[1];

  assert.ok(surgePattern, 'Surge pattern missing');
  assert.equal(qxPattern, surgePattern);
  assert.equal(loonPattern, surgePattern);

  const regex = new RegExp(surgePattern);
  for (const endpoint of ENDPOINTS) {
    for (const host of ['client.app.coc.10086.cn', 'apm.app.coc.10086.cn']) {
      assert.ok(regex.test(`https://${host}/biz-orange/${endpoint}`), `${host}/${endpoint}`);
      assert.ok(regex.test(`https://${host}:443/biz-orange/${endpoint}?a=1`), `${host}:443/${endpoint}?a=1`);
      assert.ok(!regex.test(`https://${host}/biz-orange/${endpoint}Extra`), `over-matched ${endpoint}Extra`);
    }
    assert.ok(!regex.test(`https://res.app.coc.10086.cn/biz-orange/${endpoint}`));
    assert.ok(!regex.test(`https://evil.example/biz-orange/${endpoint}`));
  }

  for (const [label, text] of [['surge', surgeConfig], ['qx', qxConfig], ['loon', loonConfig]]) {
    const hostLine = text.match(/^hostname\s*=\s*(?:%APPEND%\s*)?(.+)$/m)?.[1];
    const hosts = hostLine?.split(',').map(item => item.trim());
    assert.deepEqual(hosts, ['client.app.coc.10086.cn', 'apm.app.coc.10086.cn'], `${label} MITM hosts`);
  }
});
