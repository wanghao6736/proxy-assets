import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createArtifacts, parseBuildOptions, renderConfig } from '../build.mjs';
import { checkQuantumultX } from '../qx-check.mjs';
import { modules as registeredModules, releaseVersion } from '../modules.mjs';

const googleScript = readFileSync(new URL('../js/google-captcha.js', import.meta.url), 'utf8');
const cmccScript = readFileSync(new URL('../js/china-mobile-ad-clean.js', import.meta.url), 'utf8');
const unicomScript = readFileSync(new URL('../js/china-unicom-ad-clean.js', import.meta.url), 'utf8');
const license = readFileSync(new URL('../../LICENSE', import.meta.url), 'utf8');
const outputs = [
  'LICENSE',
  'assets/china-unicom-ad-clean/tab_kefu_sel.png',
  'assets/china-unicom-ad-clean/tab_kefu_unsel.png',
  'assets/china-unicom-ad-clean/tab_sign_sel.png',
  'assets/china-unicom-ad-clean/tab_sign_unsel.png',
  'js/china-mobile-ad-clean.js',
  'js/china-unicom-ad-clean.js',
  'js/google-captcha.js',
  'js/railway-12306-ad-clean.js',
  'loon/plugins/china-mobile-ad-clean.plugin',
  'loon/plugins/china-unicom-ad-clean.plugin',
  'loon/plugins/google-captcha.plugin',
  'loon/plugins/railway-12306-ad-clean.plugin',
  'quantumult-x/rewrite/china-mobile-ad-clean.snippet',
  'quantumult-x/rewrite/china-unicom-ad-clean.snippet',
  'quantumult-x/rewrite/google-captcha.snippet',
  'quantumult-x/rewrite/railway-12306-ad-clean.snippet',
  'quantumult-x/rewrite/safari-search.snippet',
  'surge/modules/china-mobile-ad-clean.sgmodule',
  'surge/modules/china-unicom-ad-clean.sgmodule',
  'surge/modules/google-captcha.sgmodule',
  'surge/modules/railway-12306-ad-clean.sgmodule',
];
const references = text => text.split('\n').filter(line => !/^\s*(?:#|;|\/\/)/.test(line))
  .flatMap(line => [...line.matchAll(/(?:script-path\s*=\s*|url\s+script-[a-z-]+\s+)([^,\s]+)/g)])
  .map(match => match[1]);

for (const mode of ['local', 'release']) {
  test(`${mode} package contains only the allowlisted files and preserves JS and license`, async () => {
    const { files } = await createArtifacts(mode);
    assert.ok(files instanceof Map);
    assert.deepEqual([...files.keys()].sort(), outputs);
    assert.equal(files.get('js/google-captcha.js'), googleScript);
    assert.equal(files.get('js/china-mobile-ad-clean.js'), cmccScript);
    assert.equal(files.get('quantumult-x/rewrite/safari-search.snippet'),
      readFileSync(new URL('../configs/quantumult-x/safari-search.conf', import.meta.url), 'utf8'));
    const expectedUnicom = unicomScript.replaceAll(
      '__ASSET_BASE__',
      mode === 'release'
        ? `https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v${releaseVersion}/assets`
        : 'https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/rewrites/assets',
    );
    assert.equal(files.get('js/china-unicom-ad-clean.js'), expectedUnicom);
    assert.ok(!files.get('js/china-unicom-ad-clean.js').includes('__ASSET_BASE__'));
    assert.equal(files.get('LICENSE'), license);
    for (const name of ['tab_kefu_sel.png', 'tab_kefu_unsel.png', 'tab_sign_sel.png', 'tab_sign_unsel.png']) {
      const sourceAsset = readFileSync(new URL(`../assets/china-unicom-ad-clean/${name}`, import.meta.url));
      assert.ok(Buffer.isBuffer(files.get(`assets/china-unicom-ad-clean/${name}`)));
      assert.ok(sourceAsset.equals(files.get(`assets/china-unicom-ad-clean/${name}`)));
    }
  });
}

test('local package uses each module local script name or native null reference across all configurations', async () => {
  const { files, modules } = await createArtifacts('local');
  assert.equal(Object.keys(modules).length, registeredModules.length);
  assert.equal(modules['google-captcha'].script_reference, 'google-captcha.js');
  assert.equal(modules['china-mobile-ad-clean'].script_reference, 'china-mobile-ad-clean.js');
  assert.equal(modules['china-unicom-ad-clean'].script_reference, 'china-unicom-ad-clean.js');
  assert.deepEqual(modules['china-unicom-ad-clean'].runtime, { adapter: 'none', dependencies: [] });
  assert.deepEqual(modules['china-unicom-ad-clean'].assets, [
    'assets/china-unicom-ad-clean/tab_sign_unsel.png',
    'assets/china-unicom-ad-clean/tab_sign_sel.png',
    'assets/china-unicom-ad-clean/tab_kefu_unsel.png',
    'assets/china-unicom-ad-clean/tab_kefu_sel.png',
  ]);
  for (const mod of registeredModules) {
    const expected = mod.js ? [mod.js.split('/').pop()] : [];
    for (const [, output] of mod.configurations) {
      const found = references(files.get(output));
      if (mod.js) {
        assert.ok(found.length >= 1, output);
        assert.ok(found.every(reference => reference === expected[0]), output);
      } else {
        assert.deepEqual(found, [], output);
      }
    }
  }
});

test('release package pins all executable references to the package version and preserves provenance', async () => {
  const { files, version, tag, modules } = await createArtifacts('release');
  assert.equal(version, releaseVersion);
  assert.equal(tag, `rewrites-v${releaseVersion}`);
  for (const mod of registeredModules) {
    const headerSource = readFileSync(new URL(`../../${mod.js ?? mod.configurations[0][0]}`, import.meta.url), 'utf8');
    const sourceVersion = headerSource.match(/^(?:@Version\s+|#!version=)([^\r\n]+)$/m)?.[1];
    const sourceURL = headerSource.match(/^(?:@Source\s+|# @Source: )([^\r\n]+)$/m)?.[1];
    assert.ok(sourceVersion, `${mod.id} metadata must define the version`);
    assert.ok(sourceURL, `${mod.id} metadata must keep the pinned upstream source`);
    assert.equal(modules[mod.id].version, sourceVersion);
    const scriptName = mod.js ? mod.js.split('/').pop() : null;
    const scriptURL = scriptName && `https://raw.githubusercontent.com/wanghao6736/proxy-assets/${tag}/js/${scriptName}`;
    assert.equal(modules[mod.id].script_reference, scriptURL);
    for (const [, name] of mod.configurations) {
      const config = files.get(name);
      const found = references(config);
      if (scriptURL) {
        assert.ok(found.length >= 1, name);
        assert.ok(found.every(reference => reference === scriptURL), name);
      } else {
        assert.deepEqual(found, [], name);
      }
      assert.ok(config.includes(sourceURL), `${name} lost upstream attribution`);
      assert.doesNotMatch(config, /\{\{[^}]+\}\}/, name);
      assert.match(config, new RegExp(`^#!version=${sourceVersion.replaceAll('.', '\\.')}\\r?$`, 'm'), name);
    }
  }
});

const fixtureVersion = '1.2.3';
const fixtureSource = 'https://example.com/source.js';
const fixture = `#!name=Fixture
#!version=${fixtureVersion}
#!desc=Shared script fixture.
# @Source: ${fixtureSource}
# @Updated: 2026-12-30 @tester
# Example: url script-response-body other.js
^https://example\\.com/ url script-response-body shared.js
hostname = example.com
`;
const target = 'https://raw.githubusercontent.com/example/repo/rewrites-v4.0.0/js/shared.js';

test('reference replacement leaves provenance and executable-looking comments untouched', () => {
  const result = renderConfig(fixture, 'shared.js', target, fixtureVersion);
  assert.deepEqual(references(result), [target]);
  assert.ok(result.includes(`# @Source: ${fixtureSource}`));
  assert.ok(result.includes('# @Updated: 2026-12-30 @tester'));
  assert.ok(result.includes('# Example: url script-response-body other.js'));
  assert.ok(result.endsWith('hostname = example.com\n'));
});

test('configuration version drift or missing version blocks packaging', () => {
  assert.throws(() => renderConfig(fixture, 'shared.js', target, '9.9.9'), /version/);
  assert.throws(() => renderConfig(fixture.replace(`#!version=${fixtureVersion}\n`, ''), 'shared.js', target, fixtureVersion), /version/);
});

test('missing or foreign script references block packaging, while repeated shared references are supported', () => {
  const rule = '^https://example\\.com/ url script-response-body shared.js\n';
  assert.throws(() => renderConfig(fixture.replace(rule, ''), 'shared.js', target, fixtureVersion), /Missing shared/);
  assert.throws(() => renderConfig(fixture.replace('url script-response-body shared.js', 'url script-response-body another.js'), 'shared.js', target, fixtureVersion), /Unexpected/);
  const result = renderConfig(fixture + rule.replace('response-body', 'request-header'), 'shared.js', target, fixtureVersion);
  assert.deepEqual(references(result), [target, target]);
});

test('native configurations reject scripts and unresolved executable placeholders', () => {
  for (const line of ['test = type=http-request,script-path=other.js', '^https://example.com url script-request-body other.js']) {
    assert.throws(() => renderConfig(`#!version=1.0.0\n${line}\n`, null, null, '1.0.0'), /Unexpected/);
  }
  assert.throws(() => renderConfig('#!version=1.0.0\n^https://example.com {{ACTION}}\n', null, null, '1.0.0'), /placeholder/);
});

async function moduleFixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'rewrite-build-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = {
    LICENSE: 'Test license\n',
    'rewrites/js/shared.js': `/*\n@Name      Fixture\n@Source    ${fixtureSource}\n@Updated   2026-12-30 @tester\n@Version   ${fixtureVersion}\n*/\n$done({});\n`,
    'rewrites/configs/quantumult-x/shared.conf': fixture,
    'rewrites/configs/surge/native.sgmodule': '#!name=Native\n#!version=2.0.0\n#!desc=Native fixture.\n# @Updated: 2026-12-30 @tester\n[URL Rewrite]\n^https://example\\.com/ads - reject\n[MITM]\nhostname = %APPEND% example.com\n',
    'rewrites/configs/quantumult-x/native.conf': '#!name=Native\n#!version=2.0.0\n#!desc=Native fixture.\n# @Updated: 2026-12-30 @tester\n^https://example\\.com/ads url reject\nhostname = example.com\n',
  };
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return {
    root,
    files,
    definition: {
      releaseVersion: '4.0.0',
      modules: [
        { id: 'shared', js: 'rewrites/js/shared.js', configurations: [
          ['rewrites/configs/quantumult-x/shared.conf', 'quantumult-x/rewrite/shared.snippet'],
        ] },
        { id: 'native', configurations: [
          ['rewrites/configs/surge/native.sgmodule', 'surge/modules/native.sgmodule'],
          ['rewrites/configs/quantumult-x/native.conf', 'quantumult-x/rewrite/native.snippet'],
        ] },
      ],
    },
  };
}

for (const mode of ['local', 'release']) {
  test(`${mode} package supports mixed module versions and native modules without adding JS`, async t => {
    const { root, files: originals, definition } = await moduleFixture(t);
    const { files, version, tag, modules } = await createArtifacts(mode, definition, root);
    assert.equal(version, '4.0.0');
    assert.equal(tag, 'rewrites-v4.0.0');
    assert.equal(modules.shared.version, '1.2.3');
    assert.equal(modules.native.version, '2.0.0');
    assert.equal(modules.native.script_reference, null);
    assert.deepEqual(modules.native.runtime, { adapter: 'native', dependencies: [] });
    assert.deepEqual([...files.keys()].sort(), ['LICENSE', 'js/shared.js', 'quantumult-x/rewrite/native.snippet', 'quantumult-x/rewrite/shared.snippet', 'surge/modules/native.sgmodule']);
    assert.equal(files.get('surge/modules/native.sgmodule'), originals['rewrites/configs/surge/native.sgmodule']);
    assert.equal(files.get('quantumult-x/rewrite/native.snippet'), originals['rewrites/configs/quantumult-x/native.conf']);
    assert.deepEqual(references(files.get('quantumult-x/rewrite/shared.snippet')), [mode === 'local' ? 'shared.js' : 'https://raw.githubusercontent.com/wanghao6736/proxy-assets/rewrites-v4.0.0/js/shared.js']);
  });
}

test('a native-only package requires neither JS metadata nor a source URL', async t => {
  const { root, definition } = await moduleFixture(t);
  definition.modules.shift();
  const { files, modules } = await createArtifacts('release', definition, root);
  assert.equal(files.size, 3);
  assert.deepEqual(Object.keys(modules), ['native']);
  assert.ok([...files.keys()].every(path => !path.endsWith('.js')));
});

test('native configuration metadata drift blocks packaging', async t => {
  const { root, files, definition } = await moduleFixture(t);
  const path = 'rewrites/configs/quantumult-x/native.conf';
  for (const changed of [files[path].replace('2.0.0', '2.0.1'), files[path].replace('Native', 'Other')]) {
    await writeFile(join(root, path), changed);
    await assert.rejects(createArtifacts('local', definition, root), /Header differs/);
  }
});

test('comments or blank lines cannot split the leading client metadata block', async t => {
  const { root, files, definition } = await moduleFixture(t);
  for (const path of ['rewrites/configs/quantumult-x/shared.conf', 'rewrites/configs/surge/native.sgmodule']) {
    for (const changed of [
      files[path].replace('\n#!version=', '\n# @Source: https://example.com/source.js\n#!version='),
      files[path].replace('\n#!version=', '\n\n#!version='),
      `# Introductory comment\n${files[path]}`,
      `${files[path]}#!input = LATE_INPUT\n`,
    ]) {
      await writeFile(join(root, path), changed);
      await assert.rejects(createArtifacts('release', definition, root), /contiguous #! block/);
    }
    await writeFile(join(root, path), files[path]);
  }
});

test('duplicate modules or output paths cannot silently overwrite a package file', async t => {
  const { root, definition } = await moduleFixture(t);
  definition.modules.push(definition.modules[0]);
  await assert.rejects(createArtifacts('local', definition, root), /duplicate module ID/);
  definition.modules.pop();
  definition.modules[1].configurations[0][1] = 'js/shared.js';
  await assert.rejects(createArtifacts('local', definition, root), /duplicate output path/);
});

test('default builds need no Surge CLI; only --check-surge opts into the integration', () => {
  assert.deepEqual(parseBuildOptions([]), { modes: ['local', 'release'], surge: false });
  assert.deepEqual(parseBuildOptions(['release']), { modes: ['release'], surge: false });
  assert.deepEqual(parseBuildOptions(['--check-surge', 'local']), { modes: ['local'], surge: true });
  assert.deepEqual(parseBuildOptions(['--check-surge']), { modes: ['local', 'release'], surge: true });
  for (const args of [['--skip-qx'], ['local', 'release'], ['--check-surge', '--check-surge']]) {
    assert.throws(() => parseBuildOptions(args), /Usage/);
  }
});

for (const mode of ['local', 'release']) {
  test(`QX ${mode}: check all registered snippets before delivery`, async () => {
    const candidate = await createArtifacts(mode);
    assert.deepEqual(checkQuantumultX(candidate), {
      status: 'passed', snippets: 5, url_rules: 92, hostnames: 7, filters: 3,
    });
  });
}

test('QX rejects truncated, unscoped and unsafe outputs instead of treating them as valid', async t => {
  const { root, definition } = await moduleFixture(t);
  const pkg = await createArtifacts('release', definition, root);
  const path = 'quantumult-x/rewrite/native.snippet';
  const valid = pkg.files.get(path);
  assert.equal(checkQuantumultX(pkg).snippets, 2);
  for (const changed of [
    'hostname = example.com\n', valid.replace('hostname = example.com', ''),
    valid + 'hostname = *.example.com\n', valid.replace('hostname = example.com', 'hostname = *'),
    valid.replace('^https:', 'https:'), valid.replace('^https:', '^('),
    valid.replace('url reject', 'url invalid'), valid.replace('url reject', 'url 302 http://example.com/'),
    valid + '[mitm]\n', valid + 'host, example.com, direct\n',
  ]) {
    pkg.files.set(path, changed);
    assert.throws(() => checkQuantumultX(pkg), /QX/);
  }
  pkg.files.set(path, valid);
  pkg.files.delete('js/shared.js');
  assert.throws(() => checkQuantumultX(pkg), /mismatched script/);
});

test('unknown build modes and malformed package versions are rejected', async () => {
  await assert.rejects(createArtifacts('publish'), /Mode/);
  await assert.rejects(createArtifacts('local', { releaseVersion: 'latest', modules: [] }), /package version/);
});
