/*
@Name      ChinaUnicomAdClean
@Source    https://github.com/Tag36/Surge/blob/3f388a8ba9ecadb51369b31468f3f50cc654199a/unicom-ad-clean.js
@Updated   2026-12-31 @wanghao6736
@Version   0.1.1
*/

// Derived from Tag36/Surge unicom-ad-clean.js (3f388a8ba9ecadb51369b31468f3f50cc654199a)
// and ddgksf2013/Rewrite ChinaUnicomAds.conf (dc7fc6667117c0ed0922f7f2c2cbb746b9376844).
// Rewritten as a stateless, framework-free response-body script for Surge, Quantumult X,
// and Loon with non-reinstall splash cache overwrite. The native five-tab bar is preserved;
// its Mall and Benefit slots are replaced with official Sign-in and TongTong Customer Service.

(() => {
  'use strict';

  const HTML_TARGET = /^https?:\/\/img\.client\.10010\.com(?::(?:80|443))?\/(homejingxuan12|myinfo12)\/index\.html(?:\?|$)/;
  const API_TARGET = /^https?:\/\/m\.client\.10010\.com(?::(?:80|443))?\/([^?#]+)(?:\?([^#]*))?$/;
  const MY_PAGE_API = /^clientMyPage\/v\d+\/api\/(getMyUnicomDate|newUserInfo|precisionKeyAndActivity|myPoints|aggregateFloorConfig|getDeviceInfo|myColorfulRingtone|myRecommend|copywritingAdvertisement|myWallet)$/;
  const STRIP_HTML_HEADERS = /^(?:content-length|content-encoding|transfer-encoding|etag|last-modified|cache-control)$/i;
  const TOP_MENU_BLOCK = new Set(['', '通通', '签到', '客服', 'vowifi']);
  const SIGNIN_TAB_URL = 'https://img.client.10010.com/SigininApp/index.html?cdncachetime=cdncachetime&channel=shouye&webViewNavIsHidden=webViewNavIsHidden#/';
  const KEFU_MINI_URL = 'https://edop_unicom?appid=edop_unicom_3652df63&publishType=2&path=index.html';
  const TAB_ICON_BASE = 'https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v0.2.1/assets/china-unicom-ad-clean/';

  const HOME_HTML_MARKER = 'id="pa-unicom-home"';
  const HOME_HTML_SNIPPET =
    '<style id="pa-unicom-home">' +
    '#loadmon,#app{display:none!important;height:0!important;overflow:hidden!important}' +
    'html,body{margin:0!important;padding:0!important;height:0!important;min-height:0!important;max-height:0!important;overflow:hidden!important;background:transparent!important}' +
    '</style>';

  const MY_HTML_MARKER = 'id="pa-unicom-my"';
  const MY_HTML_SNIPPET =
    '<style id="pa-unicom-my">' +
    '#myPackage .screenTypeDiv,#myPackage .new12-box>:not(.box-left){display:none!important}' +
    '#myPackage .new12-box .box-left{max-width:100%!important;width:100%!important;flex:1!important}' +
    '#myPackage .detail-box .detail-top-box{width:100%!important;margin-right:0!important}' +
    '.mypage>:not(.allbox):not([data-pa-keep]){display:none!important}' +
    '</style>' +
    '<script>(function(){' +
    'var PROMO=/^(流量套餐|领话费|领会员|领福利|送会员|送话费|话费券|优惠券|特惠套餐)>?$/;' +
    'function sweep(){' +
    'var root=document.querySelector(".mypage");if(!root)return;' +
    'var kids=root.children;' +
    'for(var i=0;i<kids.length;i++){' +
    'var el=kids[i];if(!el||el.id==="myPackage"||(el.classList&&el.classList.contains("allbox")))continue;' +
    'if((el.textContent||"").indexOf("我的订单")!==-1){' +
    'if(el.getAttribute("data-pa-keep")!=="1")el.setAttribute("data-pa-keep","1");' +
    'var nodes=el.querySelectorAll("div,span,a,p");' +
    'for(var j=0;j<nodes.length;j++){' +
    'var n=nodes[j],t=(n.textContent||"").replace(/\\s+/g,"");' +
    'if(PROMO.test(t)&&n.children.length<=2)n.style.setProperty("display","none","important");' +
    '}' +
    '}else if(el.hasAttribute("data-pa-keep")){el.removeAttribute("data-pa-keep");}' +
    '}' +
    '}' +
    'var obs=new MutationObserver(sweep);' +
    'function boot(){sweep();if(document.documentElement)obs.observe(document.documentElement,{childList:true,subtree:true});}' +
    'if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",boot);}else{boot();}' +
    'setTimeout(sweep,300);' +
    '})();</script>';

  const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

  function parseJson(raw) {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function setField(target, key, value) {
    if (target[key] === value) return false;
    target[key] = value;
    return true;
  }

  function setIfOwn(target, key, value) {
    if (!hasOwn(target, key) || target[key] === value) return false;
    target[key] = value;
    return true;
  }

  function clearArray(target, key) {
    if (!Array.isArray(target[key]) || target[key].length === 0) return false;
    target[key] = [];
    return true;
  }

  function clearPlainObject(target, key) {
    if (!isPlainObject(target[key]) || Object.keys(target[key]).length === 0) return false;
    target[key] = {};
    return true;
  }

  function buildNoCacheHeaders(origHeaders) {
    const headers = {};
    if (isPlainObject(origHeaders)) {
      for (const [key, value] of Object.entries(origHeaders)) {
        if (!STRIP_HTML_HEADERS.test(key)) headers[key] = value;
      }
    }
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
    return headers;
  }

  function injectHtml(html, marker, snippet) {
    if (typeof html !== 'string' || html.includes(marker)) return null;
    if (!/<(?:!doctype|html|head|body)\b/i.test(html)) return null;
    if (/<\/head>/i.test(html)) {
      return html.replace(/<\/head>/i, () => `${snippet}</head>`);
    }
    return snippet + html;
  }

  function cleanAccountListData(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.adv) || !isPlainObject(obj.adv.startup_adv)) return false;
    const startup = obj.adv.startup_adv;
    let changed = clearArray(startup, 'advCntList');
    if (startup.qkActId) {
      startup.qkActId = '';
      changed = true;
    }
    return changed;
  }

  function cleanClientConfig(obj) {
    if (!isPlainObject(obj) || typeof obj.DTO !== 'string') return false;
    const dto = parseJson(obj.DTO);
    if (!isPlainObject(dto)) return false;
    let changed = false;
    for (const [key, value] of [
      ['tencentAdvertFlag', '0'],
      ['adMaxTime', '0'],
      ['homePopUpUrl', ''],
      ['dailyLotteryIsShow', '0'],
      ['woKouLingOpen', '0'],
      ['logupload', '0'],
      ['clientClickLogUpload', '0'],
      ['isOpenClickCount', '0'],
    ]) {
      if (setField(dto, key, value)) changed = true;
    }
    if (!changed) return false;
    obj.DTO = JSON.stringify(dto);
    return true;
  }

  function cleanHomePopUp(obj) {
    if (!isPlainObject(obj)) return false;
    let changed = false;
    if (setField(obj, 'status', '9999')) changed = true;
    if (setField(obj, 'msg', '')) changed = true;
    if (setField(obj, 'data', null)) changed = true;
    return changed;
  }

  function cleanQueryIndexCfig(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
    const d = obj.data;
    let changed = setField(obj, 'cacheTime', '0');
    for (const [key, value] of [
      ['h5CDNCacheTime', 1],
      ['kaiPingShowFlag', '0'],
      ['blackBarOpenFlag', false],
      ['blackBarUrl', ''],
      ['badgeText', ''],
      ['esimPadSwitchFlag', '0'],
      ['esimIphoneTitle', ''],
      ['esimIphoneJumpUrl', ''],
      ['esimPadTitle', ''],
      ['esimPadJumpUrl', ''],
      ['satisfiedSwitch', '0'],
      ['userGuidSwitch', '0'],
      ['guidPageOpenFlag', false],
      ['signImg', ''],
      ['signedImg', ''],
      ['signDiffImg', ''],
      ['signUrl', ''],
      ['indexHeadTabOpenFlag', false],
      ['indexSelectedTabOpenFlag', false],
      ['myDeviceSwitchFlag', '0'],
      ['myDeviceProgramUrls', ''],
    ]) {
      if (setField(d, key, value)) changed = true;
    }
    if (isPlainObject(d.indexHeadTab)) {
      if (setField(d.indexHeadTab, 'img', '')) changed = true;
      if (Array.isArray(d.indexHeadTab.tabCfgArray)) {
        const kept = d.indexHeadTab.tabCfgArray.filter(item => isPlainObject(item) && item.title === '首页');
        if (kept.length !== d.indexHeadTab.tabCfgArray.length) {
          d.indexHeadTab.tabCfgArray = kept;
          changed = true;
        }
      }
    }
    if (isPlainObject(d.indexSelectedTab) && clearArray(d.indexSelectedTab, 'tabCfgArray')) {
      changed = true;
    }
    return changed;
  }

  function makeTabOverride({ linkUrl, miniProgramUrl, pageType, iconPrefix, title }) {
    return {
      bottomStartTime: '2025-01-01 00:00:00',
      bottomEndTime: '2035-12-31 23:59:59',
      isLoad: '1',
      linkUrl,
      miniProgramUrl,
      pageType,
      bottomPicInfoVo: [
        {
          arrangementType: '0',
          iconUrl: `${TAB_ICON_BASE}${iconPrefix}_unsel.png`,
          indexType: '0',
          title,
          typeName: '点击前',
        },
        {
          arrangementType: '0',
          iconUrl: `${TAB_ICON_BASE}${iconPrefix}_sel.png`,
          indexType: '1',
          title,
          typeName: '点击后',
        },
      ],
    };
  }

  function cleanFuInter(obj) {
    if (!isPlainObject(obj)) return false;
    let changed = false;
    if (isPlainObject(obj['HomeFusion.backGroundQuery']) && clearArray(obj['HomeFusion.backGroundQuery'], 'result')) {
      changed = true;
    }
    if (isPlainObject(obj['HomeFusion.fuchuangAdv_A8']) && clearArray(obj['HomeFusion.fuchuangAdv_A8'], 'advCntList')) {
      changed = true;
    }
    if (!isPlainObject(obj['HomeFusion.bottomLabel'])) {
      obj['HomeFusion.bottomLabel'] = {};
      changed = true;
    }
    const label = obj['HomeFusion.bottomLabel'];
    const signInTab = makeTabOverride({
      linkUrl: SIGNIN_TAB_URL,
      miniProgramUrl: '',
      pageType: '1',
      iconPrefix: 'tab_sign',
      title: '签到',
    });
    const customerServiceTab = makeTabOverride({
      linkUrl: KEFU_MINI_URL,
      miniProgramUrl: KEFU_MINI_URL,
      pageType: '2',
      iconPrefix: 'tab_kefu',
      title: '通通客服',
    });
    for (const [key, tab] of [
      ['bottomMallKey', signInTab],
      ['bottomWealthKey', customerServiceTab],
    ]) {
      if (JSON.stringify(label[key]) !== JSON.stringify(tab)) {
        label[key] = tab;
        changed = true;
      }
    }
    if (clearPlainObject(label, 'bottomTongtongKey')) changed = true;
    return changed;
  }

  function cleanNavHome(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.datas)) return false;
    let changed = false;
    if (Array.isArray(obj.datas.homeTopMenuItems)) {
      const kept = obj.datas.homeTopMenuItems.filter(item => {
        if (!isPlainObject(item)) return false;
        const name = String(item.menuName || '').trim();
        return !TOP_MENU_BLOCK.has(name) && !TOP_MENU_BLOCK.has(name.toLowerCase());
      });
      if (kept.length !== obj.datas.homeTopMenuItems.length) {
        obj.datas.homeTopMenuItems = kept;
        changed = true;
      }
    }
    if (Array.isArray(obj.datas.homeMenuItems)) {
      for (const item of obj.datas.homeMenuItems) {
        if (!isPlainObject(item)) continue;
        if (setIfOwn(item, 'isShowRedPoint', 'NO')) changed = true;
        if (setIfOwn(item, 'showLace', 'NO')) changed = true;
        if (setIfOwn(item, 'laceText', '')) changed = true;
        if (setIfOwn(item, 'laceImgUrl', '')) changed = true;
      }
    }
    return changed;
  }

  function cleanQueryPushMessage(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.data) || !isPlainObject(obj.data.respBody)) {
      return false;
    }
    let changed = clearArray(obj.data.respBody, 'messages');
    if (clearArray(obj.data.respBody, 'announcementData')) changed = true;
    return changed;
  }

  function cleanNineQueryCfig(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
    const d = obj.data;
    let changed = setField(obj, 'cacheTime', '0');
    for (const [key, value] of [
      ['signImg', ''],
      ['signedImg', ''],
      ['signUrl', ''],
      ['pageListItem', null],
    ]) {
      if (setIfOwn(d, key, value)) changed = true;
    }
    if (isPlainObject(d.wifiVo)) {
      if (setField(d.wifiVo, 'indexOpenFlag', false)) changed = true;
      if (setField(d.wifiVo, 'indexIcon', '')) changed = true;
      if (setField(d.wifiVo, 'indexLink', '')) changed = true;
    }
    return changed;
  }

  function cleanTopAdGet(obj) {
    return isPlainObject(obj) && clearArray(obj, 'data');
  }

  function cleanSearchWords(obj) {
    if (!isPlainObject(obj)) return false;
    let changed = false;
    for (const key of Object.keys(obj)) {
      if (clearArray(obj, key)) changed = true;
    }
    return changed;
  }

  function cleanQuery517Active(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
    const d = obj.data;
    let changed = false;
    for (const key of ['carouselFlag', 'fallbackShowFlag', 'homeShowFlag', 'myShowFlag', 'searchShowFlag']) {
      if (setField(d, key, false)) changed = true;
    }
    if (clearArray(d, 'central')) changed = true;
    if (clearArray(d, 'top')) changed = true;
    return changed;
  }

  function cleanNullPayload(obj) {
    if (!isPlainObject(obj)) return false;
    let changed = false;
    if (setField(obj, 'cacheTime', '0')) changed = true;
    if (setField(obj, 'respCode', '9999')) changed = true;
    if (setField(obj, 'respMessage', '')) changed = true;
    if (setField(obj, 'data', null)) changed = true;
    return changed;
  }

  function cleanQueryOMO(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
    const d = obj.data;
    let changed = setField(obj, 'cacheTime', '0');
    if (setField(d, 'omoOpenFlag', '0')) changed = true;
    for (const key of ['omoStarRateOpenFlag', 'useNewGoodsFlag', 'queryOMOHotRecommendDataFlag', 'deviceBlackShowFlag']) {
      if (setField(d, key, false)) changed = true;
    }
    if (clearArray(d, 'listOMOInfo')) changed = true;
    return changed;
  }

  function cleanServiceReminder(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
    const isRealUsageNotice = obj.data.messageType === '2' && Boolean(obj.data.flowNum);
    if (isRealUsageNotice) return false;
    obj.data = null;
    return true;
  }

  function cleanSmartService(obj) {
    return isPlainObject(obj) && clearPlainObject(obj, 'data');
  }

  function cleanServiceMarketingBits(obj) {
    if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
    const d = obj.data;
    let changed = setIfOwn(obj, 'cacheTime', '0');
    if (setField(d, 'hiddenTop', true)) changed = true;
    if (setField(d, 'hiddenBottom', true)) changed = true;
    if (clearArray(d, 'topList')) changed = true;
    if (clearArray(d, 'bottomList')) changed = true;
    return changed;
  }

  const MY_PAGE_HANDLERS = {
    getMyUnicomDate(obj) {
      if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
      let changed = false;
      for (const key of ['tagTitle', 'tagLinkUrl', 'tagMaterialId', 'tagQkActId']) {
        if (obj.data[key]) {
          obj.data[key] = '';
          changed = true;
        }
      }
      return changed;
    },
    newUserInfo(obj) {
      if (!isPlainObject(obj) || !isPlainObject(obj.data) || !isPlainObject(obj.data.userInfoData)) {
        return false;
      }
      if (!obj.data.userInfoData.trafficVo) return false;
      obj.data.userInfoData.trafficVo = null;
      return true;
    },
    precisionKeyAndActivity(obj) {
      return isPlainObject(obj) && isPlainObject(obj.data) && clearArray(obj.data, 'goods');
    },
    myPoints(obj) {
      if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
      let changed = clearArray(obj.data, 'goodsList');
      if (setField(obj.data, 'myPointsRedShowFlag', false)) changed = true;
      if (setField(obj.data, 'myPointsShowFlag', false)) changed = true;
      return changed;
    },
    aggregateFloorConfig(obj) {
      if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
      const d = obj.data;
      let changed = false;
      if (setField(d, 'isCarousel', 0)) changed = true;
      if (setField(d, 'aggregateFloorMore', null)) changed = true;
      if (isPlainObject(d.myOrder)) {
        if (setField(d.myOrder, 'redDotSwitch', false)) changed = true;
        if (clearPlainObject(d.myOrder, 'cornerMarkData')) changed = true;
      }
      for (const key of ['myPacks', 'shoppingCart', 'couponCollectionCenter', 'browsingHistory']) {
        if (isPlainObject(d[key])) {
          if (setField(d[key], 'configFlag', false)) changed = true;
          if (setField(d[key], 'dataFlag', false)) changed = true;
          if (setField(d[key], 'redDotSwitch', false)) changed = true;
          if (clearPlainObject(d[key], 'cornerMarkData')) changed = true;
        }
      }
      return changed;
    },
    getDeviceInfo(obj) {
      if (!isPlainObject(obj)) return false;
      let changed = setField(obj, 'code', '9999');
      if (setField(obj, 'data', null)) changed = true;
      return changed;
    },
    myColorfulRingtone(obj) {
      if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
      let changed = setField(obj.data, 'showFlag', false);
      if (clearArray(obj.data, 'goodsList')) changed = true;
      return changed;
    },
    myRecommend(obj) {
      if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
      let changed = setField(obj.data, 'myRecommendShowFlag', false);
      if (clearArray(obj.data, 'pageList')) changed = true;
      return changed;
    },
    copywritingAdvertisement(obj) {
      return isPlainObject(obj) && isPlainObject(obj.data) && clearArray(obj.data, 'pageList');
    },
    myWallet(obj) {
      if (!isPlainObject(obj) || !isPlainObject(obj.data)) return false;
      let changed = setField(obj.data, 'redDataSize', 0);
      if (setField(obj.data, 'payShowFlag', false)) changed = true;
      return changed;
    },
  };

  function rewrite() {
    if (typeof $request === 'undefined' || typeof $response === 'undefined') return null;
    if (String($request.method || 'GET').toUpperCase() === 'HEAD') return null;
    const status = Number($response.statusCode ?? $response.status ?? 200);
    if (status !== 200) return null;

    const url = String($request.url || '');
    const body = typeof $response.body === 'string' ? $response.body : '';
    if (!url || !body) return null;

    const htmlMatch = HTML_TARGET.exec(url);
    if (htmlMatch) {
      const page = htmlMatch[1];
      const out = page === 'homejingxuan12'
        ? injectHtml(body, HOME_HTML_MARKER, HOME_HTML_SNIPPET)
        : injectHtml(body, MY_HTML_MARKER, MY_HTML_SNIPPET);
      if (!out) return null;
      return { body: out, headers: buildNoCacheHeaders($response.headers) };
    }

    const apiMatch = API_TARGET.exec(url);
    if (!apiMatch) return null;
    const path = apiMatch[1];
    const query = apiMatch[2] || '';

    const obj = parseJson(body);
    if (!isPlainObject(obj)) return null;

    let changed = false;
    if (path === 'mobileService/customer/accountListData.htm') {
      changed = cleanAccountListData(obj);
    } else if (path === 'mobileService/customer/getclientconfig.htm') {
      changed = cleanClientConfig(obj);
    } else if (path === 'mobileService/activity/homePopUpActivityNew.htm') {
      changed = cleanHomePopUp(obj);
    } else if (path.startsWith('clientIndex/api/v1/index/queryIndexCfig/')) {
      changed = cleanQueryIndexCfig(obj);
    } else if (path.startsWith('clientIndex/api/v1/index/queryIndexExclusiveOffers/') || path.startsWith('clientIndex/api/v1/index/queryIndexWaterfall/')) {
      changed = cleanNullPayload(obj);
    } else if (path.startsWith('clientIndex/api/v1/index/queryOMO/')) {
      changed = cleanQueryOMO(obj);
    } else if (path === 'clientIndex/homefusion/fuInter') {
      changed = cleanFuInter(obj);
    } else if (path === 'clientIndex/v1/api/navHome') {
      changed = cleanNavHome(obj);
    } else if (path === 'clientIndex/v1/api/query517Active') {
      changed = cleanQuery517Active(obj);
    } else if (path === 'clientIndex/v1/api/queryPushMessage') {
      changed = cleanQueryPushMessage(obj);
    } else if (path === 'clientIndex/v1/api/serviceReminder') {
      changed = cleanServiceReminder(obj);
    } else if (path === 'mobileserviceNine/api/v1/index/queryCfig') {
      changed = cleanNineQueryCfig(obj);
    } else if (path === 'mobileserviceNine/api/v1/homeService/getServiceHomeMarketingBits') {
      changed = cleanServiceMarketingBits(obj);
    } else if (path === 'mobileserviceimportant/customer/querySmartServicekhd.htm') {
      changed = cleanSmartService(obj);
    } else if (path === 'getDataFromService' && /(?:^|&)methodType=topAdGet(?:&|$)/.test(query)) {
      changed = cleanTopAdGet(obj);
    } else if (path === 'search_service/search/searchScrollWord' || path === 'search_service/tyfbSearch/searchDiscoverListExpress') {
      changed = cleanSearchWords(obj);
    } else {
      const myMatch = MY_PAGE_API.exec(path);
      if (myMatch && hasOwn(MY_PAGE_HANDLERS, myMatch[1])) {
        changed = MY_PAGE_HANDLERS[myMatch[1]](obj);
      }
    }

    if (!changed) return null;
    return { body: JSON.stringify(obj) };
  }

  let finished = false;
  function finish(payload) {
    if (finished) return;
    finished = true;
    $done(payload || {});
  }

  try {
    finish(rewrite());
  } catch {
    finish({});
  }
})();
