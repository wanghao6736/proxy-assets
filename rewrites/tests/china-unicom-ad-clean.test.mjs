import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('../js/china-unicom-ad-clean.js', import.meta.url), 'utf8');
const surgeConfig = readFileSync(new URL('../configs/surge/china-unicom-ad-clean.sgmodule', import.meta.url), 'utf8');
const qxConfig = readFileSync(new URL('../configs/quantumult-x/china-unicom-ad-clean.conf', import.meta.url), 'utf8');
const loonConfig = readFileSync(new URL('../configs/loon/china-unicom-ad-clean.plugin', import.meta.url), 'utf8');

const platforms = ['surge', 'quantumult-x', 'loon'];
const plain = value => JSON.parse(JSON.stringify(value));

function runHost(platform, { request = {}, response = {} } = {}) {
  const done = [];
  const statusField = platform === 'quantumult-x' ? 'statusCode' : 'status';
  const sandbox = {
    $request: {
      url: 'https://m.client.10010.com/mobileService/customer/getclientconfig.htm',
      method: 'GET',
      headers: {},
      ...request,
    },
    $response: {
      [statusField]: 200,
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'Content-Length': '2048',
        'Content-Encoding': 'gzip',
      },
      body: '',
      ...response,
    },
    $done: (value = {}) => done.push(plain(value)),
  };
  vm.runInNewContext(source, sandbox, { filename: 'china-unicom-ad-clean.js', timeout: 1000 });
  assert.equal(done.length, 1, `${platform}: $done must be called exactly once`);
  return done[0];
}

function runEcho(url) {
  const done = [];
  const sandbox = {
    $request: { url, method: 'GET', headers: {} },
    $done: (value = {}) => done.push(value),
  };
  vm.runInNewContext(source, sandbox, { filename: 'china-unicom-ad-clean.js', timeout: 1000 });
  assert.equal(done.length, 1, 'echo: $done must be called exactly once');
  return done[0];
}

for (const platform of platforms) {
  test(`${platform}: getclientconfig.htm disables ads/telemetry and preserves unrelated skin fields`, () => {
    const rawDto = {
      tencentAdvertFlag: '1',
      adMaxTime: '5',
      homePopUpUrl: 'https://img.client.10010.com/homepopup/index.html',
      dailyLotteryIsShow: '1',
      woKouLingOpen: '1',
      logupload: '1',
      clientClickLogUpload: '1',
      isOpenClickCount: '1',
      marketHide: '0',
      caiFuHide: '0',
      serviceIcon: 'https://img/svc.png',
      marketIcon: 'https://img/mall.png',
      wealthIcon: 'https://img/wealth.png',
      addressUrl: 'https://img.client.10010.com/u_dizhiguanli/index.html#/',
    };
    const result = runHost(platform, {
      request: { url: 'https://m.client.10010.com/mobileService/customer/getclientconfig.htm?version=iphone_c@13.0300' },
      response: { body: JSON.stringify({ code: '0', DTO: JSON.stringify(rawDto) }) },
    });

    assert.deepEqual(Object.keys(result), ['body']);
    const parsed = JSON.parse(result.body);
    const dto = JSON.parse(parsed.DTO);
    assert.equal(dto.tencentAdvertFlag, '0');
    assert.equal(dto.adMaxTime, '0');
    assert.equal(dto.homePopUpUrl, '');
    assert.equal(dto.logupload, '0');
    assert.equal(dto.marketHide, '0');
    assert.equal(dto.caiFuHide, '0');
    assert.equal(dto.serviceIcon, 'https://img/svc.png');
    assert.equal(dto.marketIcon, 'https://img/mall.png');
    assert.equal(dto.wealthIcon, 'https://img/wealth.png');
    assert.equal(dto.addressUrl, 'https://img.client.10010.com/u_dizhiguanli/index.html#/');

    const second = runHost(platform, {
      request: { url: 'https://m.client.10010.com/mobileService/customer/getclientconfig.htm?version=iphone_c@13.0300' },
      response: { body: result.body },
    });
    assert.deepEqual(second, {});
  });

  test(`${platform}: HTML container injection strips framing/cache validators without setting Content-Length`, () => {
    for (const [page, marker] of [
      ['homejingxuan12', 'id="pa-unicom-home"'],
      ['myinfo12', 'id="pa-unicom-my"'],
    ]) {
      const html = '<!DOCTYPE html><html><head><title>联通</title></head><body><div id="app"></div></body></html>';
      const result = runHost(platform, {
        request: { url: `https://img.client.10010.com/${page}/index.html?cdncachetime=1` },
        response: {
          headers: {
            'Content-Type': 'text/html',
            'Content-Length': '9424',
            'Content-Encoding': 'gzip',
            'Transfer-Encoding': 'chunked',
            ETag: 'W/"6b3272ef"',
            'Last-Modified': 'Mon, 28 Dec 2026 14:32:15 GMT',
            'Cache-Control': '600',
            Server: 'openresty',
          },
          body: html,
        },
      });
      assert.ok(result.body.includes(marker), `${page} missing style marker`);
      assert.ok(result.body.indexOf(marker) < result.body.indexOf('</head>'));
      assert.equal('Content-Length' in result.headers, false);
      assert.equal('Content-Encoding' in result.headers, false);
      assert.equal('Transfer-Encoding' in result.headers, false);
      assert.equal('ETag' in result.headers, false);
      assert.equal('Last-Modified' in result.headers, false);
      assert.equal(result.headers['Cache-Control'], 'no-cache, no-store, must-revalidate');
      assert.equal(result.headers.Server, 'openresty');

      const second = runHost(platform, {
        request: { url: `https://img.client.10010.com/${page}/index.html?cdncachetime=1` },
        response: { body: result.body },
      });
      assert.deepEqual(second, {});
    }
  });
}

test('startup, home, service, and all 10 My page JSON endpoints rewrite cleanly and are idempotent', () => {
  const cases = [
    [
      'https://m.client.10010.com/mobileService/customer/accountListData.htm',
      {
        accountList: [{ mobile: '18600000000' }],
        adv: { startup_adv: { advCntList: [{ id: 'splash-1' }], qkActId: 'act-1' } },
      },
      obj => {
        assert.equal(obj.accountList.length, 1);
        assert.deepEqual(obj.adv.startup_adv.advCntList, []);
        assert.equal(obj.adv.startup_adv.qkActId, '');
      },
    ],
    [
      'https://m.client.10010.com/mobileService/activity/homePopUpActivityNew.htm',
      { status: '0000', msg: 'ok', data: { img: 'https://img/pop.png' } },
      obj => {
        assert.equal(obj.status, '9999');
        assert.equal(obj.msg, '');
        assert.equal(obj.data, null);
      },
    ],
    [
      'https://m.client.10010.com/clientIndex/api/v1/index/queryIndexCfig/011/110?adCode=110114',
      {
        cacheTime: '2147483647',
        data: {
          h5CDNCacheTime: 10,
          kaiPingShowFlag: '1',
          blackBarOpenFlag: true,
          blackBarUrl: 'https://edop_unicom?appid=1',
          badgeText: '0.01元起',
          esimPadSwitchFlag: '2',
          esimIphoneTitle: 'eSIM',
          esimIphoneJumpUrl: 'https://u.10010.cn/e',
          indexHeadTabOpenFlag: true,
          indexHeadTab: {
            img: 'https://m1.img.10010.com/head.png',
            tabCfgArray: [{ title: '首页', url: '' }, { title: '附近', url: 'https://img.client.10010.com/homeYYT/' }],
          },
          indexSelectedTabOpenFlag: true,
          indexSelectedTab: { tabCfgArray: [{ title: '精选' }] },
          myDeviceSwitchFlag: '1',
          myDeviceProgramUrls: 'https://edop_unicom/dev',
        },
      },
      obj => {
        assert.equal(obj.cacheTime, '0');
        assert.equal(obj.data.kaiPingShowFlag, '0');
        assert.equal(obj.data.blackBarOpenFlag, false);
        assert.equal(obj.data.indexHeadTabOpenFlag, false);
        assert.deepEqual(obj.data.indexHeadTab.tabCfgArray, [{ title: '首页', url: '' }]);
        assert.equal(obj.data.indexSelectedTabOpenFlag, false);
        assert.deepEqual(obj.data.indexSelectedTab.tabCfgArray, []);
        assert.equal(obj.data.myDeviceSwitchFlag, '0');
      },
    ],
    [
      'https://m.client.10010.com/clientIndex/homefusion/fuInter?login_type=1&clientVersion=iphone_c@13.0300',
      {
        'HomeFusion.backGroundQuery': { result: [{ bg: '1.png' }] },
        'HomeFusion.fuchuangAdv_A8': { advCntList: [{ title: '通通' }] },
        'HomeFusion.bottomLabel': {
          bottomMallKey: { title: '商城', isLoad: '1' },
          bottomWealthKey: { title: '权益', isLoad: '1', isReservedFallback: '1' },
          bottomTongtongKey: { title: '通通' },
        },
      },
      obj => {
        assert.deepEqual(obj['HomeFusion.backGroundQuery'].result, []);
        assert.deepEqual(obj['HomeFusion.fuchuangAdv_A8'].advCntList, []);
        const label = obj['HomeFusion.bottomLabel'];
        assert.equal(label.bottomMallKey.isLoad, '1');
        assert.equal(label.bottomMallKey.linkUrl, 'https://img.client.10010.com/SigininApp/index.html?cdncachetime=cdncachetime&channel=shouye&webViewNavIsHidden=webViewNavIsHidden#/');
        assert.equal(label.bottomMallKey.miniProgramUrl, '');
        assert.equal(label.bottomMallKey.pageType, '1');
        assert.deepEqual(label.bottomMallKey.bottomPicInfoVo.map(item => [item.title, item.iconUrl]), [
          ['签到', 'https://img.client.10010.com/unicompure/tab_sign_unsel.png'],
          ['签到', 'https://img.client.10010.com/unicompure/tab_sign_sel.png'],
        ]);
        assert.equal(label.bottomWealthKey.isLoad, '1');
        assert.equal(label.bottomWealthKey.linkUrl, 'https://edop_unicom?appid=edop_unicom_3652df63&publishType=2&path=index.html');
        assert.equal(label.bottomWealthKey.miniProgramUrl, label.bottomWealthKey.linkUrl);
        assert.equal(label.bottomWealthKey.pageType, '2');
        assert.deepEqual(label.bottomWealthKey.bottomPicInfoVo.map(item => [item.title, item.iconUrl]), [
          ['通通客服', 'https://img.client.10010.com/unicompure/tab_kefu_unsel.png'],
          ['通通客服', 'https://img.client.10010.com/unicompure/tab_kefu_sel.png'],
        ]);
        assert.equal('bottomServiceKey' in obj['HomeFusion.bottomLabel'], false);
        assert.deepEqual(label.bottomTongtongKey, {});
      },
    ],
    [
      'https://m.client.10010.com/clientIndex/v1/api/navHome',
      {
        datas: {
          homeMenuItems: [{ menuName: '交话费', isShowRedPoint: 'YES', showLace: 'YES', laceText: '惠' }, { menuName: '充流量' }],
          homeTopMenuItems: [{ menuName: '通通' }, { menuName: '签到' }, { menuName: '' }, { menuName: 'VoWiFi' }, { menuName: '扫一扫' }],
        },
      },
      obj => {
        assert.equal(obj.datas.homeMenuItems.length, 2);
        assert.equal(obj.datas.homeMenuItems[0].isShowRedPoint, 'NO');
        assert.equal(obj.datas.homeMenuItems[0].showLace, 'NO');
        assert.equal(obj.datas.homeMenuItems[0].laceText, '');
        assert.deepEqual(obj.datas.homeTopMenuItems, [{ menuName: '扫一扫' }]);
      },
    ],
    [
      'https://m.client.10010.com/clientIndex/v1/api/queryPushMessage',
      {
        code: '0000',
        data: {
          respBody: {
            announcementData: [{ id: 'a1' }],
            messages: [{ title: '10GB大流量', content: '推广' }],
          },
        },
      },
      obj => {
        assert.deepEqual(obj.data.respBody.announcementData, []);
        assert.deepEqual(obj.data.respBody.messages, []);
      },
    ],
    [
      'https://m.client.10010.com/mobileserviceNine/api/v1/index/queryCfig?version=13.0300',
      {
        cacheTime: '2147483647',
        data: {
          signImg: 'https://m1.img.10010.com/sign.gif',
          signedImg: 'https://m1.img.10010.com/signed.gif',
          signUrl: 'https://act.10010.com/SigninApp',
          pageListItem: { actId: '263374' },
          wifiVo: { indexOpenFlag: true, indexIcon: 'https://img/wifi.png', indexLink: 'https://link' },
        },
      },
      obj => {
        assert.equal(obj.cacheTime, '0');
        assert.equal(obj.data.signImg, '');
        assert.equal(obj.data.pageListItem, null);
        assert.equal(obj.data.wifiVo.indexOpenFlag, false);
        assert.equal(obj.data.wifiVo.indexIcon, '');
      },
    ],
    [
      'https://m.client.10010.com/getDataFromService?version=13.0300&methodType=topAdGet',
      { code: '0000', data: [{ id: 1 }] },
      obj => assert.deepEqual(obj.data, []),
    ],
    [
      'https://m.client.10010.com/search_service/search/searchScrollWord',
      { code: '0000', '113000004': ['热词1', '热词2'] },
      obj => assert.deepEqual(obj['113000004'], []),
    ],
    [
      'https://m.client.10010.com/search_service/tyfbSearch/searchDiscoverListExpress',
      { code: '0000', data: ['热搜A'] },
      obj => assert.deepEqual(obj.data, []),
    ],
    [
      'https://m.client.10010.com/clientIndex/v1/api/query517Active',
      { data: { carouselFlag: true, fallbackShowFlag: true, homeShowFlag: true, myShowFlag: true, searchShowFlag: true, central: [1], top: [2] } },
      obj => {
        assert.equal(obj.data.carouselFlag, false);
        assert.equal(obj.data.homeShowFlag, false);
        assert.deepEqual(obj.data.central, []);
        assert.deepEqual(obj.data.top, []);
      },
    ],
    [
      'https://m.client.10010.com/clientIndex/api/v1/index/queryIndexExclusiveOffers/011/110',
      { cacheTime: '600', respCode: '0000', respMessage: 'ok', data: { list: [1] } },
      obj => {
        assert.equal(obj.cacheTime, '0');
        assert.equal(obj.respCode, '9999');
        assert.equal(obj.data, null);
      },
    ],
    [
      'https://m.client.10010.com/clientIndex/api/v1/index/queryIndexWaterfall/011/110',
      { cacheTime: '600', respCode: '0000', respMessage: 'ok', data: { cards: [1] } },
      obj => {
        assert.equal(obj.respCode, '9999');
        assert.equal(obj.data, null);
      },
    ],
    [
      'https://m.client.10010.com/clientIndex/api/v1/index/queryOMO/081/810?pushCount=0',
      {
        cacheTime: '2147483647',
        data: {
          omoOpenFlag: '1',
          omoStarRateOpenFlag: true,
          useNewGoodsFlag: true,
          queryOMOHotRecommendDataFlag: true,
          deviceBlackShowFlag: true,
          listOMOInfo: [{ id: 'omo1' }],
        },
      },
      obj => {
        assert.equal(obj.cacheTime, '0');
        assert.equal(obj.data.omoOpenFlag, '0');
        assert.equal(obj.data.useNewGoodsFlag, false);
        assert.deepEqual(obj.data.listOMOInfo, []);
      },
    ],
    [
      'https://m.client.10010.com/clientIndex/v1/api/serviceReminder',
      { code: '0000', data: { messageType: '1', title: '办卡优惠提醒' } },
      obj => assert.equal(obj.data, null),
    ],
    [
      'https://m.client.10010.com/mobileserviceimportant/customer/querySmartServicekhd.htm',
      { code: '0000', data: { card: 'ad' } },
      obj => assert.deepEqual(obj.data, {}),
    ],
    [
      'https://m.client.10010.com/mobileserviceNine/api/v1/homeService/getServiceHomeMarketingBits',
      { cacheTime: '600', data: { hiddenTop: false, hiddenBottom: false, topList: [1], bottomList: [2] } },
      obj => {
        assert.equal(obj.cacheTime, '0');
        assert.equal(obj.data.hiddenTop, true);
        assert.equal(obj.data.hiddenBottom, true);
        assert.deepEqual(obj.data.topList, []);
        assert.deepEqual(obj.data.bottomList, []);
      },
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/getMyUnicomDate',
      { data: { days: '3650', tagTitle: '领福利', tagLinkUrl: 'https://ad', tagMaterialId: 'm1', tagQkActId: 'q1' } },
      obj => {
        assert.equal(obj.data.days, '3650');
        assert.equal(obj.data.tagTitle, '');
        assert.equal(obj.data.tagLinkUrl, '');
      },
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/newUserInfo',
      { data: { userInfoData: { nickName: '用户', trafficVo: { banner: '套餐升级' } } } },
      obj => {
        assert.equal(obj.data.userInfoData.nickName, '用户');
        assert.equal(obj.data.userInfoData.trafficVo, null);
      },
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/precisionKeyAndActivity',
      { data: { goods: [{ name: '装宽带' }] } },
      obj => assert.deepEqual(obj.data.goods, []),
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/myPoints',
      { data: { points: '1200', goodsList: [{ id: 1 }], myPointsRedShowFlag: true, myPointsShowFlag: true } },
      obj => {
        assert.equal(obj.data.points, '1200');
        assert.deepEqual(obj.data.goodsList, []);
        assert.equal(obj.data.myPointsRedShowFlag, false);
        assert.equal(obj.data.myPointsShowFlag, false);
      },
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/aggregateFloorConfig',
      {
        data: {
          isCarousel: 1,
          aggregateFloorMore: { url: 'https://ad' },
          myOrder: { redDotSwitch: true, cornerMarkData: { text: '惠' }, jumpUrl: 'https://order' },
          myPacks: { configFlag: true, dataFlag: true, redDotSwitch: true, cornerMarkData: { a: 1 } },
          shoppingCart: { configFlag: true, dataFlag: true, redDotSwitch: true, cornerMarkData: { a: 1 } },
          couponCollectionCenter: { configFlag: true, dataFlag: true, redDotSwitch: true, cornerMarkData: { a: 1 } },
          browsingHistory: { configFlag: true, dataFlag: true, redDotSwitch: true, cornerMarkData: { a: 1 } },
        },
      },
      obj => {
        assert.equal(obj.data.isCarousel, 0);
        assert.equal(obj.data.aggregateFloorMore, null);
        assert.equal(obj.data.myOrder.redDotSwitch, false);
        assert.deepEqual(obj.data.myOrder.cornerMarkData, {});
        assert.equal(obj.data.myOrder.jumpUrl, 'https://order');
        assert.equal(obj.data.myPacks.configFlag, false);
        assert.equal(obj.data.shoppingCart.dataFlag, false);
      },
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/getDeviceInfo',
      { code: '0000', data: { phone: 'iPhone' } },
      obj => {
        assert.equal(obj.code, '9999');
        assert.equal(obj.data, null);
      },
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/myColorfulRingtone',
      { data: { showFlag: true, goodsList: [{ id: 1 }] } },
      obj => {
        assert.equal(obj.data.showFlag, false);
        assert.deepEqual(obj.data.goodsList, []);
      },
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/myRecommend',
      { data: { myRecommendShowFlag: true, pageList: [{ id: 1 }] } },
      obj => {
        assert.equal(obj.data.myRecommendShowFlag, false);
        assert.deepEqual(obj.data.pageList, []);
      },
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/copywritingAdvertisement',
      { data: { pageList: [{ id: 1 }] } },
      obj => assert.deepEqual(obj.data.pageList, []),
    ],
    [
      'https://m.client.10010.com/clientMyPage/v1/api/myWallet',
      { data: { redDataSize: 3, payShowFlag: true, balance: '12.71' } },
      obj => {
        assert.equal(obj.data.redDataSize, 0);
        assert.equal(obj.data.payShowFlag, false);
        assert.equal(obj.data.balance, '12.71');
      },
    ],
  ];

  for (const [url, input, verify] of cases) {
    const first = runHost('surge', {
      request: { url },
      response: { body: JSON.stringify(input) },
    });
    assert.equal(typeof first.body, 'string', `expected modified body for ${url}`);
    verify(JSON.parse(first.body));

    const second = runHost('quantumult-x', {
      request: { url },
      response: { body: first.body },
    });
    assert.deepEqual(second, {}, `expected idempotent second run for ${url}`);
  }
});

test('serviceReminder preserves genuine data-usage warning and fails open on unsafe inputs', () => {
  const realUsage = JSON.stringify({
    code: '0000',
    data: { messageType: '2', flowNum: '512MB', content: '流量余量提醒' },
  });
  assert.deepEqual(
    runHost('loon', {
      request: { url: 'https://m.client.10010.com/clientIndex/v1/api/serviceReminder' },
      response: { body: realUsage },
    }),
    {},
  );

  const passThroughCases = [
    { request: { url: 'https://evil.example/mobileService/customer/getclientconfig.htm' }, response: { body: '{"DTO":"{}"}' } },
    { request: { url: 'https://m.client.10010.com:8443/mobileService/customer/getclientconfig.htm' }, response: { body: '{"DTO":"{}"}' } },
    { request: { url: 'https://m.client.10010.com/getDataFromService?methodType=queryBalance' }, response: { body: '{"data":[1]}' } },
    { request: { url: 'https://m.client.10010.com/mobileserviceimportant/home/queryUserInfoSeven' }, response: { body: '{"data":{"fee":"12.71"}}' } },
    { request: { url: 'https://m.client.10010.com/clientIndex/v1/api/navHome', method: 'HEAD' }, response: { body: '{"datas":{}}' } },
    { request: { url: 'https://m.client.10010.com/clientIndex/v1/api/navHome' }, response: { status: 500, body: '{"datas":{}}' } },
    { request: { url: 'https://m.client.10010.com/clientIndex/v1/api/navHome' }, response: { body: 'not-json' } },
    { request: { url: 'https://img.client.10010.com/homejingxuan12/index.html' }, response: { body: 'plain text error' } },
  ];

  for (const testCase of passThroughCases) {
    assert.deepEqual(runHost('surge', testCase), {});
  }
});

test('embedded tab icons echo as PNGs and match Surge/Loon map-local copies', () => {
  const expectedSizes = {
    'tab_sign_unsel.png': 3033,
    'tab_sign_sel.png': 2649,
    'tab_kefu_unsel.png': 3833,
    'tab_kefu_sel.png': 4062,
  };
  for (const [name, size] of Object.entries(expectedSizes)) {
    const embedded = source.match(new RegExp(`'${name}': '([^']+)'`))?.[1];
    assert.ok(embedded, `missing embedded icon ${name}`);
    const result = runEcho(`https://img.client.10010.com/unicompure/${name}?v=2`);
    assert.equal(result.status, 'HTTP/1.1 200 OK');
    assert.equal(result.headers['Content-Type'], 'image/png');
    assert.equal(result.headers['Cache-Control'], 'no-cache');
    const bytes = new Uint8Array(result.bodyBytes);
    assert.equal(bytes.length, size, name);
    assert.deepEqual([...bytes.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], name);
    assert.ok(surgeConfig.includes(`data="${embedded}"`), `Surge icon mismatch: ${name}`);
    assert.ok(loonConfig.includes(`data="${embedded}"`), `Loon icon mismatch: ${name}`);
  }
  assert.deepEqual(plain(runEcho('https://evil.example/unicompure/tab_sign_unsel.png')), {});
});

test('all three client configurations keep identical rules, script pattern, and minimal MITM hosts', () => {
  assert.ok(surgeConfig.includes('DOMAIN-SUFFIX,ad.10010.com,REJECT'));
  assert.ok(surgeConfig.includes('DOMAIN,smartad.10010.com,REJECT'));
  assert.ok(surgeConfig.includes('DOMAIN,playback.newbuy.chinaunicom.cn,REJECT'));

  assert.ok(loonConfig.includes('DOMAIN-SUFFIX,ad.10010.com,REJECT'));
  assert.ok(loonConfig.includes('DOMAIN,smartad.10010.com,REJECT'));
  assert.ok(loonConfig.includes('DOMAIN,playback.newbuy.chinaunicom.cn,REJECT'));

  assert.ok(qxConfig.includes('host-suffix, ad.10010.com, reject'));
  assert.ok(qxConfig.includes('host, smartad.10010.com, reject'));
  assert.ok(qxConfig.includes('host, playback.newbuy.chinaunicom.cn, reject'));

  const expectedEmpty200 = [
    '^https?:\\/\\/m\\.client\\.10010\\.com\\/mobileService\\/(?:activity|customer)\\/(?:get_client_adv|get_startadv)',
    '^https?:\\/\\/m\\.client\\.10010\\.com\\/uniAdmsInterface\\/(?:getHomePageAd|getWelcomeAd)',
    '^https?:\\/\\/img\\.client\\.10010\\.com\\/homepopup\\/',
  ];
  for (const pattern of expectedEmpty200) {
    assert.ok(surgeConfig.includes(`${pattern} data-type=text data=""`), `Surge empty-200: ${pattern}`);
    assert.ok(qxConfig.includes(`${pattern} url reject-200`), `QX reject-200: ${pattern}`);
    assert.ok(loonConfig.includes(`${pattern} reject-200`), `Loon reject-200: ${pattern}`);
  }

  assert.ok(surgeConfig.includes('header-del If-None-Match'));
  assert.ok(qxConfig.includes('url request-header (\\r\\n)If-(?:None-Match|Modified-Since):'));
  assert.ok(loonConfig.includes('header-del If-None-Match'));

  const jsReject = '^https?:\\/\\/img\\.client\\.10010\\.com\\/homejingxuan12\\/js\\/(?:pubuliu|1homeView)';
  assert.ok(surgeConfig.includes(`${jsReject} _ reject`));
  assert.ok(qxConfig.includes(`${jsReject} url reject`));
  assert.ok(loonConfig.includes(`${jsReject} reject`));

  for (const name of ['tab_sign_unsel.png', 'tab_sign_sel.png', 'tab_kefu_unsel.png', 'tab_kefu_sel.png']) {
    const pattern = `^https?:\\/\\/img\\.client\\.10010\\.com\\/unicompure\\/${name.replace('.', '\\.')}(?:\\?.*)?$`;
    assert.ok(surgeConfig.includes(`${pattern} data-type=base64 data="`), `Surge icon rule: ${name}`);
    assert.ok(qxConfig.includes(`${pattern} url script-echo-response china-unicom-ad-clean.js`), `QX icon rule: ${name}`);
    assert.ok(loonConfig.includes(`${pattern} mock-response-body data-type=png data="`), `Loon icon rule: ${name}`);
  }

  const surgePattern = surgeConfig.match(/pattern=([^,\s]+)/)?.[1];
  const qxPattern = qxConfig.match(/^(\^https\?:\S+)\s+url\s+script-response-body\s+china-unicom-ad-clean\.js$/m)?.[1];
  const loonPattern = loonConfig.match(/^http-response\s+(\S+)\s+script-path=china-unicom-ad-clean\.js/m)?.[1];

  assert.ok(surgePattern, 'Surge script pattern missing');
  assert.equal(qxPattern, surgePattern);
  assert.equal(loonPattern, surgePattern);

  const regex = new RegExp(surgePattern);
  const matchedUrls = [
    'https://img.client.10010.com/homejingxuan12/index.html?cdncachetime=1',
    'https://img.client.10010.com/myinfo12/index.html',
    'https://m.client.10010.com/mobileService/customer/accountListData.htm',
    'https://m.client.10010.com/mobileService/customer/getclientconfig.htm?version=iphone_c@13.0300',
    'https://m.client.10010.com/mobileService/activity/homePopUpActivityNew.htm',
    'https://m.client.10010.com/clientIndex/api/v1/index/queryIndexCfig/011/110?adCode=110114',
    'https://m.client.10010.com/clientIndex/api/v1/index/queryIndexExclusiveOffers/011/110',
    'https://m.client.10010.com/clientIndex/api/v1/index/queryOMO/081/810?pushCount=0',
    'https://m.client.10010.com/clientIndex/api/v1/index/queryIndexWaterfall/011/110',
    'https://m.client.10010.com/clientIndex/homefusion/fuInter?login_type=1',
    'https://m.client.10010.com/clientIndex/v1/api/navHome',
    'https://m.client.10010.com/clientIndex/v1/api/query517Active',
    'https://m.client.10010.com/clientIndex/v1/api/queryPushMessage',
    'https://m.client.10010.com/clientIndex/v1/api/serviceReminder',
    'https://m.client.10010.com/mobileserviceNine/api/v1/index/queryCfig?version=13.0300',
    'https://m.client.10010.com/mobileserviceNine/api/v1/homeService/getServiceHomeMarketingBits',
    'https://m.client.10010.com/mobileserviceimportant/customer/querySmartServicekhd.htm',
    'https://m.client.10010.com/getDataFromService?a=1&methodType=topAdGet&b=2',
    'https://m.client.10010.com/search_service/search/searchScrollWord',
    'https://m.client.10010.com/search_service/tyfbSearch/searchDiscoverListExpress',
    'https://m.client.10010.com/clientMyPage/v1/api/getMyUnicomDate',
    'https://m.client.10010.com/clientMyPage/v1/api/newUserInfo',
    'https://m.client.10010.com/clientMyPage/v1/api/precisionKeyAndActivity',
    'https://m.client.10010.com/clientMyPage/v1/api/myPoints',
    'https://m.client.10010.com/clientMyPage/v1/api/aggregateFloorConfig',
    'https://m.client.10010.com/clientMyPage/v1/api/getDeviceInfo',
    'https://m.client.10010.com/clientMyPage/v1/api/myColorfulRingtone',
    'https://m.client.10010.com/clientMyPage/v1/api/myRecommend',
    'https://m.client.10010.com/clientMyPage/v1/api/copywritingAdvertisement',
    'https://m.client.10010.com/clientMyPage/v1/api/myWallet',
  ];
  for (const url of matchedUrls) {
    assert.ok(regex.test(url), `expected match: ${url}`);
  }

  for (const nonTarget of [
    'https://m.client.10010.com/mobileserviceimportant/home/queryUserInfoSeven',
    'https://m.client.10010.com/getDataFromService?methodType=queryBalance',
    'https://img.client.10010.com/u_dizhiguanli/index.html',
    'https://activity.10010.com/activityRecharge2026/pop/queryPopInfo',
    'https://evil.example/clientMyPage/v1/api/myWallet',
  ]) {
    assert.ok(!regex.test(nonTarget), `unexpected match: ${nonTarget}`);
  }

  for (const [label, text] of [['surge', surgeConfig], ['qx', qxConfig], ['loon', loonConfig]]) {
    const hostLine = text.match(/^hostname\s*=\s*(?:%APPEND%\s*)?(.+)$/m)?.[1];
    assert.deepEqual(
      hostLine?.split(',').map(item => item.trim()),
      ['m.client.10010.com', 'img.client.10010.com'],
      `${label} MITM hostnames`,
    );
  }
});
