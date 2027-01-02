// Package version is independent of each module's header version.
export const releaseVersion = '0.3.0';

// Explicit source/output allowlist. Omit js and adapter for native-only modules.
export const modules = [
  {
    id: 'google-captcha',
    js: 'rewrites/js/google-captcha.js',
    adapter: 'NobyDa_Tools',
    configurations: [
      ['rewrites/configs/surge/google-captcha.sgmodule', 'surge/modules/google-captcha.sgmodule'],
      ['rewrites/configs/quantumult-x/google-captcha.conf', 'quantumult-x/rewrite/google-captcha.snippet'],
      ['rewrites/configs/loon/google-captcha.plugin', 'loon/plugins/google-captcha.plugin'],
    ],
    tests: ['rewrites/tests/google-captcha.test.mjs'],
  },
  {
    id: 'china-mobile-ad-clean',
    js: 'rewrites/js/china-mobile-ad-clean.js',
    configurations: [
      ['rewrites/configs/surge/china-mobile-ad-clean.sgmodule', 'surge/modules/china-mobile-ad-clean.sgmodule'],
      ['rewrites/configs/quantumult-x/china-mobile-ad-clean.conf', 'quantumult-x/rewrite/china-mobile-ad-clean.snippet'],
      ['rewrites/configs/loon/china-mobile-ad-clean.plugin', 'loon/plugins/china-mobile-ad-clean.plugin'],
    ],
    tests: ['rewrites/tests/china-mobile-ad-clean.test.mjs'],
  },
  {
    id: 'china-unicom-ad-clean',
    js: 'rewrites/js/china-unicom-ad-clean.js',
    configurations: [
      ['rewrites/configs/surge/china-unicom-ad-clean.sgmodule', 'surge/modules/china-unicom-ad-clean.sgmodule'],
      ['rewrites/configs/quantumult-x/china-unicom-ad-clean.conf', 'quantumult-x/rewrite/china-unicom-ad-clean.snippet'],
      ['rewrites/configs/loon/china-unicom-ad-clean.plugin', 'loon/plugins/china-unicom-ad-clean.plugin'],
    ],
    assets: [
      ['rewrites/assets/china-unicom-ad-clean/tab_sign_unsel.png', 'assets/china-unicom-ad-clean/tab_sign_unsel.png'],
      ['rewrites/assets/china-unicom-ad-clean/tab_sign_sel.png', 'assets/china-unicom-ad-clean/tab_sign_sel.png'],
      ['rewrites/assets/china-unicom-ad-clean/tab_kefu_unsel.png', 'assets/china-unicom-ad-clean/tab_kefu_unsel.png'],
      ['rewrites/assets/china-unicom-ad-clean/tab_kefu_sel.png', 'assets/china-unicom-ad-clean/tab_kefu_sel.png'],
    ],
    tests: ['rewrites/tests/china-unicom-ad-clean.test.mjs'],
  },
  {
    id: 'railway-12306-ad-clean',
    js: 'rewrites/js/railway-12306-ad-clean.js',
    configurations: [
      ['rewrites/configs/surge/railway-12306-ad-clean.sgmodule', 'surge/modules/railway-12306-ad-clean.sgmodule'],
      ['rewrites/configs/quantumult-x/railway-12306-ad-clean.conf', 'quantumult-x/rewrite/railway-12306-ad-clean.snippet'],
      ['rewrites/configs/loon/railway-12306-ad-clean.plugin', 'loon/plugins/railway-12306-ad-clean.plugin'],
    ],
    tests: ['rewrites/tests/railway-12306-ad-clean.test.mjs'],
  },
  {
    id: 'safari-search',
    configurations: [
      ['rewrites/configs/quantumult-x/safari-search.conf', 'quantumult-x/rewrite/safari-search.snippet'],
    ],
    tests: ['rewrites/tests/safari-search.test.mjs'],
  },
];
