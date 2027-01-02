import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const config = readFileSync(new URL('../configs/quantumult-x/safari-search.conf', import.meta.url), 'utf8');
const lines = config.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
const rules = lines.filter(line => !line.startsWith('hostname')).map(line => {
  const match = line.match(/^(\S+)\s+url\s+302\s+(\S+)$/);
  assert.ok(match, `Expected a native redirect: ${line}`);
  return { pattern: new RegExp(match[1]), target: match[2] };
});

// Model first-match URL replacement only. Never decode or visit a destination.
function redirect(url) {
  const rule = rules.find(({ pattern }) => pattern.test(url));
  return rule && url.replace(rule.pattern, rule.target);
}

const base = 'https://duckduckgo.com/?q=';
const google = q => `https://www.google.com/search?q=${q}`;
function check(query, expected) {
  assert.equal(redirect(base + query), expected, `q=${query}`);
}

// Independent expected destinations for the pinned command map, including the two HTTPS upgrades.
const engines = {
  yd: q => `https://dict.youdao.com/search?q=${q}`,
  trc: q => `https://translate.google.com/#view=home&op=translate&sl=auto&tl=zh-CN&text=${q}`,
  tre: q => `https://translate.google.com/#view=home&op=translate&sl=auto&tl=en&text=${q}`,
  trj: q => `https://translate.google.com/#view=home&op=translate&sl=auto&tl=ja&text=${q}`,
  tt: q => `https://so.toutiao.com/search?keyword=${q}`,
  db: q => `https://m.douban.com/search?query=${q}`,
  zh: q => `https://www.zhihu.com/search?q=${q}`,
  wb: q => `https://s.weibo.com/weibo/${q}`,
  wx: q => `https://weixin.sogou.com/weixinwap?query=${q}`,
  up: q => `https://unsplash.com/s/photos/${q}`,
  sspai: q => `https://sspai.com/search/post/${q}`,
  ssp: q => `https://www.google.com/search?as_q=${q}&as_sitesearch=sspai.com`,
  tw: q => `https://twitter.com/search?q=${q}`,
  gh: q => `https://github.com/search?q=${q}`,
  gu: q => `https://github.com/search?q=${q}&type=users`,
  gc: q => `https://github.com/search?o=desc&q=${q}&s=indexed&type=Code`,
  so: q => `https://stackoverflow.com/search?q=${q}`,
  se: q => `https://stackexchange.com/search?q=${q}`,
  wa: q => `https://www.wolframalpha.com/input/?i=${q}`,
  rd: q => `https://www.reddit.com/search?q=${q}`,
  zdm: q => `https://search.m.smzdm.com/?v=b&s=${q}`,
  jd: q => `openapp.jdmobile://virtual?params={"des":"productList","keyWord":"${q}","from":"search","category":"jump"}`,
  tb: q => `taobao://s.taobao.com?q=${q}`,
  yt: q => `https://www.youtube.com/results?search_query=${q}`,
  bli: q => `https://m.bilibili.com/search?keyword=${q}`,
  gd: q => `https://www.google.com/search?q=%22Google+Drive%22+${q}`,
  tgd: q => `https://t.me/s/gdurl?q=${q}`,
  ph: q => `https://cn.pornhub.com/video/search?search=${q}`,
  af: q => `https://www.acfun.cn/search?keyword=${q}`,
  ys: q => `https://soupian.icu/search?key=${q}`,
  bd: q => `https://www.baidu.com/s?wd=${q}%20-adclear`,
  wk: q => `https://zh.wikipedia.org/wiki/${q}`,
  wz: q => `https://www.wuzhuiso.com/s?q=${q}`,
  yh: q => `https://greasyfork.org/zh-CN/scripts?q=${q}`,
  gi: q => `https://www.google.com/search?&tbm=isch&q=${q}`,
  by: q => `https://www.bing.com/search?q=${q}`,
  ios: q => `https://www.qimai.cn/search/index/search/${q}`,
};

test('SafariSearch has one hostname, 83 native redirects and a final Google fallback', () => {
  assert.deepEqual(lines.filter(line => line.startsWith('hostname')), ['hostname = duckduckgo.com']);
  assert.equal(rules.length, 83);
  assert.equal(rules.filter(rule => rule.target.startsWith('https://')).length, 79);
  for (const app of [engines.jd, engines.tb]) {
    assert.equal(rules.filter(rule => rule.target === app('$1')).length, 2);
  }
  assert.equal(rules.at(-1).target, google('$1'));
  for (const { pattern } of rules) {
    assert.ok(pattern.source.startsWith(String.raw`^https:\/\/duckduckgo\.com\/\?q=`), pattern.source);
    assert.ok(pattern.source.endsWith('$'), pattern.source);
  }
});

test('all 37 shortcuts preserve raw terms in either position and stop at q boundaries', () => {
  const terms = ['x', 'apple', 'apple+pie', 'apple%20pie', '上海', '%E4%B8%8A%E6%B5%B7', 'C%2B%2B', 'a%26b%23c'];
  assert.equal(Object.keys(engines).length, 37);
  for (const [key, target] of Object.entries(engines)) {
    for (const sep of ['+', '%20']) {
      for (const term of terms) {
        for (const tail of ['', '&t=iphone', '&t=foo+yd&q=bar%20zh#tab']) {
          check(key + sep + term + tail, target(term));
          check(term + sep + key + tail, target(term));
        }
      }
    }
  }
});

test('each prefix wins over every suffix, including adjacent shortcuts', () => {
  for (const [prefix, target] of Object.entries(engines)) {
    for (const suffix of Object.keys(engines)) {
      check(`${prefix}+x%20${suffix}&t=iphone`, target(`x%20${suffix}`));
      check(`${prefix}%20${suffix}`, target(suffix));
    }
  }
});

test('each storefront requires a separate following parameter, not a bare region query', () => {
  const stores = { cn: 143465, hk: 143463, tw: 143470, us: 143441, jp: 143462, kr: 143466, tr: 143480, sg: 143464 };
  for (const [region, id] of Object.entries(stores)) {
    const cc = region === 'sg' ? 'tr' : region; // Match the pinned storefront URL exactly.
    const expected = `https://itunes.apple.com/WebObjects/MZStore.woa/wa/resetAndRedirect?dsf=${id}&mt=8`
      + `&url=/WebObjects/MZStore.woa/wa/viewSoftware?mt=8&id=1108187390&cc=${cc}&urlDesc=`;
    check(`${region}&t=iphone`, expected);
    check(`${region}&flag&x=apple+zh`, expected);
    for (const tail of ['', '&', '#tab', '&#tab', '&=value']) check(region + tail, google(region));
  }
});

test('ordinary searches and partial or encoded shortcuts keep the whole first q value', () => {
  const queries = [
    'hello', 'x', 'apple+pie', 'apple%20pie', '上海', '%E4%B8%8A%E6%B5%B7', 'C%2B%2B', 'a%26b%23c',
    'apple+zhihu', 'apple+zh+pie', 'apple%20sspai2', 'zhihu+apple', 'yd', 'yd+', '%20yd', '+zh',
    'zh%20', 'apple%2Bzh', 'yd%2bapple', 'us%26t%3Diphone',
  ];
  for (const q of queries) {
    for (const tail of ['', '&t=iphone', '&q=word+yd', '#tab%20zh']) check(q + tail, google(q));
  }
});

test('other origins, paths, query layouts and empty q are untouched', () => {
  for (const url of [
    'http://duckduckgo.com/?q=yd+apple', 'https://www.duckduckgo.com/?q=apple+zh',
    'https://duckduckgoXcom/?q=hello', 'https://duckduckgo.com.example.org/?q=us&t=iphone',
    'https://duckduckgo.com:443/?q=hello', 'https://example.org/?u=https://duckduckgo.com/?q=x',
    'https://duckduckgo.com/search?q=hello', 'https://duckduckgo.com/?t=iphone&q=apple+yd',
    'https://duckduckgo.com/?query=x', 'https://duckduckgo.com/?Q=x', base, `${base}&q=x`, `${base}#tab`,
  ]) assert.equal(redirect(url), undefined, url);
});
