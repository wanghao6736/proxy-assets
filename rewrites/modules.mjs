// Package version is independent of each module's header version.
export const releaseVersion = '0.1.1';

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
];
