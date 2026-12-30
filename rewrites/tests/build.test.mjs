import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { checkSurge, createArtifacts, renderConfig } from '../build.mjs';
import { releaseVersion } from '../modules.mjs';

const script = readFileSync(new URL('../js/google-captcha.js', import.meta.url), 'utf8');
const license = readFileSync(new URL('../../LICENSE', import.meta.url), 'utf8');
const outputs = [
  'LICENSE',
  'js/google-captcha.js',
  'loon/plugins/google-captcha.plugin',
  'quantumult-x/rewrite/google-captcha.snippet',
  'surge/modules/google-captcha.sgmodule',
];
const references = text => text.split('\n').filter(line => !/^\s*(?:#|;|\/\/)/.test(line))
  .flatMap(line => [...line.matchAll(/(?:script-path\s*=\s*|url\s+script-[a-z-]+\s+)([^,\s]+)/g)])
  .map(match => match[1]);
const configs = files => [...files].filter(([name]) => /\.(?:sgmodule|snippet|plugin)$/.test(name));

for (const mode of ['local', 'release']) {
  test(`${mode} package contains only the five intended files and preserves JS and license`, async () => {
    const { files } = await createArtifacts(mode);
    assert.ok(files instanceof Map);
    assert.deepEqual([...files.keys()].sort(), outputs);
    assert.equal(files.get('js/google-captcha.js'), script);
    assert.equal(files.get('LICENSE'), license);
  });
}

test('local package uses the same local script name in all three native configurations', async () => {
  const { files, modules } = await createArtifacts('local');
  assert.equal(modules['google-captcha'].script_reference, 'google-captcha.js');
  assert.equal(configs(files).length, 3);
  for (const [name, config] of configs(files)) {
    assert.deepEqual(references(config), ['google-captcha.js'], name);
  }
});

test('release package pins all executable references to the package version and preserves provenance', async () => {
  const { files, version, tag, modules } = await createArtifacts('release');
  const sourceVersion = script.match(/^@Version\s+([^\r\n]+)$/m)?.[1];
  const sourceURL = script.match(/https:\/\/github\.com\/NobyDa\/Script\/blob\/[a-f0-9]{40}\/Surge\/JS\/Google_CAPTCHA\.js/)?.[0];
  assert.ok(sourceVersion, 'JS metadata must define the version');
  assert.ok(sourceURL, 'JS metadata must keep the pinned upstream source');
  assert.equal(version, releaseVersion);
  assert.equal(modules['google-captcha'].version, sourceVersion);
  assert.equal(tag, `rewrites-v${releaseVersion}`);
  const scriptURL = `https://raw.githubusercontent.com/wanghao6736/proxy-assets/${tag}/js/google-captcha.js`;
  assert.equal(modules['google-captcha'].script_reference, scriptURL);
  for (const [name, config] of configs(files)) {
    assert.deepEqual(references(config), [scriptURL], name);
    assert.ok(config.includes(sourceURL), `${name} lost upstream attribution`);
    assert.doesNotMatch(config, /\{\{[^}]+\}\}/, name);
    assert.match(config, new RegExp(`^#!version=${sourceVersion.replaceAll('.', '\\.')}\\r?$`, 'm'), name);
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

test('Surge CLI checks native module content and rejects invalid rules', async t => {
  const { root, definition } = await moduleFixture(t);
  const candidate = await createArtifacts('local', definition, root);
  await checkSurge([candidate]);
  candidate.files.set('surge/modules/native.sgmodule', '#!name=Invalid\n[Rule]\nINVALID-RULE,example.com,DIRECT\n');
  await assert.rejects(checkSurge([candidate]));
});

test('unknown build modes and malformed package versions are rejected', async () => {
  await assert.rejects(createArtifacts('publish'), /Mode/);
  await assert.rejects(createArtifacts('local', { releaseVersion: 'latest', modules: [] }), /package version/);
});
