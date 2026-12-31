/*
@Name      ChinaUnicomAdClean
@Source    https://github.com/Tag36/Surge/blob/3f388a8ba9ecadb51369b31468f3f50cc654199a/unicom-ad-clean.js
@Updated   2026-12-31 @wanghao6736
@Version   0.1.0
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
  const TAB_ICON_BASE = 'https://img.client.10010.com/unicompure/';
  const TAB_ICONS = {
    'tab_sign_unsel.png': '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',
    'tab_sign_sel.png': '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',
    'tab_kefu_unsel.png': 'iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAYAAADimHc4AAAOwElEQVR42u1dfYyc5XH/zcy754+ez2cS2zkT73n3FkOvqpvWGEppulBiTNNKbtU4adKqEQiSfqEIValaRVHa0lRtafpFRBoSqNoUqcWVQquU4HwUjAQxn1UoMsa3d+/e4Q+wA3vYMfbdvs9M/7jnuXt9XnPfe7fHO9Lq4LT3+pn5zcwzM8+88wAZZZRRRhlllFFGGWWU0TuNqMXWyQBQLpcbrnv//v3m/9NSn4xmSQwgAiBzeIaUy+XwDMosYBpCL5fLvH//fjdJe2Xr1q3rRkdHe0VEzGybma0jIgMAMyNmrqvq08ycAKiMjIz84MiRI2fTDy+Xy5G3EpcBMElTvcA1/KJUKvUCuNrM3m9mVwPYRESdRGNLDj8DmU3gpapvEdEPADxnZo+b2RNxHD+fEjx5C9PFdlO0BAQ/LoTu7u4roij6JTP7FQBXM7ME4XoBq/9/bcgMEQdLIqJxkPzfvwTgv4no6/39/U9ebA3vFADIf9Rr+05V/T0Au0RkhaoGoTnvZjit7GMytUYA0CS+zMyMiISIiJnhn/2kmd23atWqfz148OBoas/RdwIAElxBoVDYycyfJqKd3nXAzBIvSAagXoA8WavfzgV58MwDGJ5lZqZEJMxM/nsvqurfxnH8NQD1xbAGWgyt37x586a2trYvENGvecGnBR0EFTEziAiqCgBvqupRInrNzAYBDE56ficRbQPQDuAyIupkZphZANZ50AKwYGbxVvGUc+5T1Wr1qWZbQ7MAGGeop6fnViL6PIANOiZZS1uF11A45xyAp83sW0T0eBRFLxw+fLg2nQgmn8+vE5ESEV0L4HoA1zFzhwd73BI8ECoikZklqvrFOI7/IGUNbjkAIABcqVTqUNUvMPOtXisTIoqCmxGRsOG+COCfiejhSqVy8CJgUqNkbP/+/dooASuVSu9V1Z1E9FEAO71VhagruB0SEVLVJ8zs5oGBgb5mgEDNEH6xWLyMiB5g5h1esxkAmZlLuYHvALibiPZVKpWRsL5yuSw+dtfUJjwdvrhcLpMHZdyd9PT0XGNmtxLRLR6I9HoSbw1vOOc+Vq1W9/lkMGlFACIASaFQ2MHMjxDRJc65oPUGwESEVfWwmf3FwMDAP01KmHQe/XAAcjzBKxaLNxDRHzHzDX6PUA+E81ETkiT5RLVa/YpfT9JKAAgA54W/D8A6VXXe744zqKp3A/jswMDAm0ELmxCFhNKG8xZxO4DPE9GalIIoAGNmCSAslCVIM4TvIxAxM+d9/evOuZvjOP7rWq02Ui6Xo8HBQdek8M9SGz/VarWnLrnkkn0ArhKRS/3eJN4lqYjs7ujoODY8PPysB2FeoyNegGjH5fP5Qlr4AMT7VzGzZ8zsmmq1+qAvlNFCmfcU5ABouVyO+vv7n4+iqKyq90dRFJlZEvYRVXW5XO7eQqHwIQCJX/OSdEEEgDdu3Liyvb39MSK60jkXND9sbs/U6/VdQ0NDtYX0q3NJDovF4r0icluSJOPuyOcPb5pZeWBg4P/mM0+Q+WZiw4YNXxaRXwz+1Lud84QPQLzLWSoUyh1cq9X+q7Oz89IoinZ4SxAzU2ZeDeBn29ra/uXMmTPJfAptPv3+LVEUfS69mXm382xK+ItSc5kmCAAgHoT3isiVYf9S1UREukSka3h4+KFUBXfRXRADsGKxuJ6IDgNYY2aUqtcM1+v17UNDQ3Gzsst5KplYsVj8HjNf7TN2BpCISJQkyY1xHH97PvjheVqwmdkXmXmtzzDJh5ukqp8YGhqK/ea11IV/XqInIh8zsze8IpnflJWIvlQsFtf639FiAiAAXE9Pz3UisidsugCciESqek8cx/8BYCltuNMhLZfL0tfXN+Cc+21fJNQAgIj0mNkd4XeLCYD5AtfnUpqjRMTOuf5cLveHLeJ20KCulJTL5aharT6oqnv9Xhb2AyWi373iiiveFepIiwGAANBisfjzInKddz3iM0hS1T99+eWXTwcXhRYkXw4hAJ9xzo2GAx9VNRF598jIyO2pCGpx9gAz+/2UNThm5iRJHqtWqw94QBK0LumePXt4YGCgT1XvEhH2pWxWVSOi31q/fn37XKyA5wCcKxaLlzHz9SntB43RXa3odhrR3r17DQBFUfT3zrkzzMzeCpSZN7a3t+8GYOVyWZoGQLlcDn/3y8y8ypcb1BevXhodHX10Ccf7M7YCAFypVE6a2V5/nKmpI9FfT7mr5gDg/zE2s181MxARedMEgPuOHDly1oO03DrT7vFla/L8g4iuzefzXbN1QzxL0LRQKJSI6Cd9ewITkTjnRs3sG3PRiCVKDmMnZi+oasW7IVNVJyIdURTd6D2DLDgAwf0Q0c+ISJvPEpWZycyeq1arfcvI/aT5lkqlMmJmDxFROMAJnXnXA8CGDRtswQEI/4iZlScCITPfMvKIT2J4mbme8cZfZv6mdz3soyEQ0U9v3749t3fv3hkr3WxCJ+ru7l4hIt8noq2hS823gHygv7//0VZNvqZTctm0adO7Vq5ceYiI3p3qDquLyPv6+vpemqn182wWkcvl1gDoGv/lmCa8RUQvpiKH5UYGgI8dO/aGmfWFnMwnnm2q2j0bpeZZuCw2sx9j5h8J2u994hCAUxg7tuNlCACXSqWc5/eg5zn0GMHMdmCsHX5BARC/4Z5N/W0wwxOVSqXuM1+HhTlvXiwSAOrbZQzAqw0qAg6AO3r0qMzUpcxkES6fzxdzudxniejjPgMO8X5CRBUze8I5d9/g4OCB1POtxYUf+P5NAL9gZtsArAzu1udBz6rq7b69cdp800wWUSgUbhGRvwGQrvsjtReMN8065/4ujuM7WhyE8/gmorWhc3uyAfgSzIz5lukuYsuWLbdFUfRVM1vpza1Rpmu+0wxRFF3T2dl5aa1W+wZasyJ6Ad/OueRtFFnNzGbKt0xTA3ZGUfRgEG4qzGRKkdcEAUCqOprL5a7q6OjA8PBwCE2txTT/PL5DQ28DvsPBzIz5nsoFMQAqFAoHRGS7z3rTNf+zAM7555A/kkybpZrZaL1eL73yyivHWsgSmsY3T1Xz6enpeR8z/1Sq5Kx+EfcT0eXnzp27bHR0tCeKopKq3uHfaFGvDSYiq3K53IdnWytZJOE3jW95u9rH4OCgdnZ2flREbvK9ncbM4pz7bhzHH6rVaqdOnz599tSpU2dff/31t2q12oHOzk4RkevC2yk+SRsdHh7+t8HBwSVvAc3mezp5wLpUrGs+yvkfANTb29uGiTaOCIAw8yMN3FtnC0ZCTeF7SgCIqNHOvwKArV+/Pv1ChAFwZraqwfdb7liyWXxPCUBosmpQF7nYwnWein6LW/hpEt/LsWbTWgWmTAQZABkAGWUAZABklAGQAZDREgQgTKWabpIx0wRmCWfCTeF7SgBUNTf5QX5x5s8/BYD09vaGc4BG6XfUagA0i+8pARCRqkc9VPgMwEfy+fw6f0jtADg/+MiY+XcmlMKMiIyIXgGAPXv2tExJoll8XxSh0NtJRI+q6jkiasNYS4oy849GUfTdYrF4J8ZaUWBmTES3MvOHUwcYzjPxMACcOHFiyQPQbL6nEkg4mnsoiqLdqZeXxw+hfZte2nTD8VzoFnj19OnTW0+ePHmmhfaDpvE9lQsyb4KfVtUaM4+/xm9mqqrO/1RVdanRLxoWa2afOnny5A/R+BB/qVLT+J4KAAVA/hWdXQBqIhJhrP6dnt9j485vbOYbh0kjcRzvRev1il6U75SFsP+EwR6z4lumqQ0yPDx8pKOj41vM/BPMnGdmDh3C4RMIwKBz7pPVavVraN1G3XG+16xZ820R2UZE+UZu209knBXfM+6MA0ClUukDZvZBANtCNwAzG4AhAI9FUfR1/4bkcuiSDjxIqVS6QVU/Q0Tv99YO/8rYkwC+QkQPVSqVUzPhe6ZRyUxar5dTi3pw1VooFL4jIjf4fQBRFEmSJL8Rx/EDmJjI62b64Bn5RkwMxeZJH/GhLWF5vR9AALS7u/smL3wdM3oObflPY6Ir3M30wRlNQ0m7urpWrlq16gUi6gmvJ/lWlW/GcfzB2Vp8Voyb2o0aAF29evU9fkZECDnhpz7+VVYNXQCXk5ruIsVi8V5m/rhvzhUzq4uIqOoD/f39j81lv8tc0IXyGB+vUCgUtjLz/UR0rS+2RRgbxyCqGre1te04dOhQDXO4rYNaWFBTxfAzeVbwBA4Aent720ZGRj4J4E4iWpsew+N/1szsxoGBgWcxx1dyuUU11Kb4cAPeKCXs9NUm4UYNVygUNvb09Nw2MjLyHBH9g5mt9aNpxMwSf59BTVV3eeEL5vhCIrWY8M1HJKvb2tra/EYYxqMZAIiI+UGwkxWsoaD8TOsdAD5CRLuJaIOfbe1SF0I4Xw86rqq74zh+BvM0yLWVblGyzZs3b8rlcn9CRDeaWftF1p8w8/eSJPnz1Dh6dHV1rc7lciuI6D25XG6zc24HgO1EdBUzX+rBDIInTMy2jvw0931Jktw8NDR0fD6TTGoR4SOfz78nl8sdYOZ86mWIC52/GUQEPmJ50oeNAFAiojUA1oSrUcL3zeyC+wuYOfJl5xMA/qy/v//uhcjwW+GokAG4KIruZOZ8kiQj/pDkopQkSbgA4ufSgk5ruRd42BfGjxuJiP1Q8dfM7B9V9UtxHL+WUlY379q11F3P5ZdfvqZerx8moo1ekNNZt03y+3S+oYwDwBOvegFmdgjAv6cEv6B1rZY4LD979mwURdGKWYCXFjo3un8mdcPSAQD/SUSPpO4vCMmYW1D/2gLlAC0UCg+LyE1+eF7bFH8TTqbCGLVwUcMpM/shM/cBeMHMvm9mB/P5/POTxmo27TKfVgCAMTad8Uoiesp3KLxt7B3OR5xzf0xEjzOzjI6OHjWzV+v1+sjx48ffugjQwDK+RWnOe8GWLVt2ichdAH588jVWkzbbowD+MhW5XABqmGmUuh7lHXWR26wtAQAXCoXtzNze8EvMjpn/NzWzND1UxGZRqsiogZuY7+8u2aLWUl3zdLo5Mi3PKKOMMsooo4wyyiijxvT/cX9gz+0tWvMAAAAASUVORK5CYII=',
    'tab_kefu_sel.png': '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',
  };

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

  const B64_MAP = (() => {
    const map = {};
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    for (let i = 0; i < alphabet.length; i++) map[alphabet[i]] = i;
    map['='] = 0;
    return map;
  })();

  function decodeBase64(text) {
    const clean = text.replace(/\s+/g, '');
    const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
    const out = new Uint8Array((clean.length / 4) * 3 - padding);
    let p = 0;
    for (let i = 0; i < clean.length; i += 4) {
      const c0 = B64_MAP[clean[i]];
      const c1 = B64_MAP[clean[i + 1]];
      const c2 = B64_MAP[clean[i + 2]];
      const c3 = B64_MAP[clean[i + 3]];
      if (c0 === undefined || c1 === undefined || c2 === undefined || c3 === undefined) return null;
      out[p++] = (c0 << 2) | (c1 >> 4);
      if (p < out.length) out[p++] = ((c1 & 15) << 4) | (c2 >> 2);
      if (p < out.length) out[p++] = ((c2 & 3) << 6) | c3;
    }
    return out;
  }

  const TAB_ICON_TARGET = /^https?:\/\/img\.client\.10010\.com\/(?:unicompure)\/(tab_(?:sign|kefu)_(?:unsel|sel)\.png)(?:\?.*)?$/i;

  function tabIconResponse(url) {
    const match = TAB_ICON_TARGET.exec(String(url || ''));
    if (!match || !hasOwn(TAB_ICONS, match[1].toLowerCase())) return null;
    const bytes = decodeBase64(TAB_ICONS[match[1].toLowerCase()]);
    if (!bytes) return null;
    return {
      status: 'HTTP/1.1 200 OK',
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-cache',
      },
      bodyBytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    };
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
    const requestUrl = typeof $request === 'object' && $request ? String($request.url || '') : '';
    finish(tabIconResponse(requestUrl) || rewrite());
  } catch {
    finish({});
  }
})();
