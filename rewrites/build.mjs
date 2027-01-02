import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modules, releaseVersion } from './modules.mjs';
import { checkQuantumultX } from './qx-check.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const catalog = { modules, releaseVersion };
const scriptReference = /\b(script-path\s*=\s*|url\s+script-[a-z-]+\s+)([^\s,]+)/g;
const isComment = line => /^\s*(?:#|;|\/\/)/.test(line);
const sha256 = text => createHash('sha256').update(text).digest('hex');
const read = path => readFile(join(root, path)); // Hash original bytes, including binary assets.

export function renderConfig(text, scriptName, scriptURL, version) {
  if (text.match(/^#!version=(.+)$/m)?.[1] !== version) {
    throw new Error('Configuration version does not match the module version');
  }
  let count = 0;
  const rendered = text.split('\n').map(line => {
    if (isComment(line)) return line;
    return line.replace(scriptReference, (_, prefix, reference) => {
      if (!scriptName || reference !== scriptName) {
        throw new Error(`Unexpected script reference: ${reference}`);
      }
      count++;
      return prefix + scriptURL;
    });
  }).join('\n');
  if (scriptName && !count) throw new Error('Missing shared script reference');
  if (rendered.split('\n').some(line => !isComment(line) && /\{\{.*?\}\}/.test(line))) {
    throw new Error('Unresolved configuration placeholder');
  }
  return rendered;
}

function header(text, js) {
  if (!js) {
    const prefix = text.match(/^(?:#![^\n]*(?:\n|$))+/)?.[0] ?? '';
    if (!prefix || /^#!/m.test(text.slice(prefix.length))) {
      throw new Error('Client metadata must form a contiguous #! block at the start of the file');
    }
  }
  const field = (script, config) => text.match(new RegExp(`^${js ? script : config}(.+)$`, 'm'))?.[1];
  const value = {
    name: field('@Name\\s+', '#!name='),
    version: field('@Version\\s+', '#!version='),
    source: field('@Source\\s+', '# @Source: '),
    updated: field('@Updated\\s+', '# @Updated: '),
  };
  if (!value.name || !value.updated || !/^\d+\.\d+\.\d+$/.test(value.version)) {
    throw new Error('Incomplete module header or invalid semantic version');
  }
  return value;
}

export async function createArtifacts(mode, definition = catalog, sourceRoot = root) {
  if (!['local', 'release'].includes(mode)) throw new Error('Mode must be local or release');
  const { releaseVersion: version, modules: moduleList } = definition;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Invalid package version');
  const tag = `rewrites-v${version}`;
  const assetBase = mode === 'release'
    ? `https://raw.githubusercontent.com/wanghao6736/proxy-assets/${tag}/assets`
    : 'https://raw.githubusercontent.com/wanghao6736/proxy-assets/main/rewrites/assets';
  const renderAssets = text => text.replaceAll('__ASSET_BASE__', assetBase);
  const readSource = path => readFile(join(sourceRoot, path), 'utf8');
  const files = new Map([['LICENSE', await readSource('LICENSE')]]);
  const records = {};
  const add = (path, content) => {
    if (path.startsWith('/') || path.split('/').includes('..') || files.has(path) || path === 'MANIFEST.json') {
      throw new Error(`Invalid or duplicate output path: ${path}`);
    }
    files.set(path, content);
  };
  for (const module of moduleList) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(module.id) || Object.hasOwn(records, module.id)) {
      throw new Error(`Invalid or duplicate module ID: ${module.id}`);
    }
    if (!module.configurations.length) throw new Error(`Missing configurations: ${module.id}`);
    const source = module.js ? renderAssets(await readSource(module.js)) : null;
    const metadata = header(source ?? await readSource(module.configurations[0][0]), !!source);
    const scriptName = module.js ? basename(module.js) : null;
    const scriptURL = scriptName && (mode === 'release'
      ? `https://raw.githubusercontent.com/wanghao6736/proxy-assets/${tag}/js/${scriptName}`
      : scriptName);
    if (source !== null) add(`js/${scriptName}`, source);
    for (const [input, output] of module.configurations) {
      const config = await readSource(input);
      if (JSON.stringify(header(config, false)) !== JSON.stringify(metadata)) {
        throw new Error(`Header differs within module ${module.id}: ${input}`);
      }
      add(output, renderAssets(renderConfig(config, scriptName, scriptURL, metadata.version)));
    }
    const assets = [];
    for (const asset of module.assets ?? []) {
      if (!Array.isArray(asset) || asset.length !== 2) {
        throw new Error(`Invalid asset mapping in module ${module.id}`);
      }
      const [input, output] = asset;
      if (!output.startsWith(`assets/${module.id}/`)) {
        throw new Error(`Asset must be packaged under assets/${module.id}/: ${output}`);
      }
      add(output, await readFile(join(sourceRoot, input)));
      assets.push(output);
    }
    for (const [path, content] of files) {
      if (typeof content === 'string' && content.includes('__ASSET_BASE__')) {
        throw new Error(`Unresolved asset placeholder in ${path}`);
      }
    }
    records[module.id] = {
      version: metadata.version,
      script_reference: scriptURL,
      runtime: { adapter: module.js ? module.adapter ?? 'none' : 'native', dependencies: [] },
      configurations: module.configurations.map(([, output]) => output),
      assets,
    };
  }
  return { files, version, tag, modules: records };
}

// Module append/insert directives are applied to an otherwise empty test profile.
function surgeProfile(configurations) {
  const sections = new Map([['General', []], ['Rule', []]]);
  for (const config of configurations) {
    let section;
    for (const line of config.split('\n')) {
      const match = line.match(/^\[([^\]]+)\]\s*$/);
      if (match) {
        section = match[1];
        if (!sections.has(section)) sections.set(section, []);
      } else if (section) {
        sections.get(section).push(line.replace(/(=\s*)%(?:APPEND|INSERT)%\s*/, '$1'));
      } else if (line.trim() && !isComment(line)) {
        throw new Error('Surge module contains content outside a section');
      }
    }
  }
  sections.get('Rule').push('FINAL,DIRECT');
  return [...sections].map(([section, lines]) => `[${section}]\n${lines.join('\n')}\n`).join('\n');
}

export async function checkSurge(packages) {
  const bundled = '/Applications/Surge.app/Contents/Applications/surge-cli';
  const cli = process.env.SURGE_CLI || (existsSync(bundled) ? bundled : 'surge-cli');
  const temporary = await mkdtemp(join(tmpdir(), 'proxy-assets-rewrites-'));
  try {
    for (const [index, { files }] of packages.entries()) {
      const configs = [...files].filter(([path]) => path.startsWith('surge/modules/'));
      if (!configs.length) continue;
      const path = join(temporary, `package-${index}.conf`);
      await writeFile(path, surgeProfile(configs.map(([, content]) => content)));
      execFileSync(cli, ['--check', path], { cwd: root, encoding: 'utf8', stdio: 'pipe' });
    }
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

const usage = 'node rewrites/build.mjs [local|release] [--check-surge]';

export function parseBuildOptions(args) {
  const modes = args.filter(arg => arg !== '--check-surge');
  if (args.length - modes.length > 1 || modes.length > 1 ||
      (modes.length && !['local', 'release'].includes(modes[0]))) {
    throw new Error(`Usage: ${usage}`);
  }
  return { modes: modes.length ? modes : ['local', 'release'], surge: args.includes('--check-surge') };
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log(`${usage}\nChecks QX snippets and runs the offline suite. Surge CLI is optional; --check-surge requires it (override: SURGE_CLI). No upload or device changes.`);
    return;
  }
  const { modes, surge } = parseBuildOptions(args);
  // Validate and test before replacing any previous generated package.
  const packages = await Promise.all(modes.map(mode => createArtifacts(mode)));
  const qx = packages.map(checkQuantumultX);
  for (const [index, result] of qx.entries()) {
    console.log(`QX ${modes[index]}: ${result.snippets} snippets, ${result.url_rules} URL rules (offline)`);
  }
  const scripts = modules.flatMap(module => module.js ? [module.js] : []);
  const tests = [...new Set(['rewrites/tests/build.test.mjs', ...modules.flatMap(module => module.tests ?? [])])];
  if (surge) tests.push('rewrites/tests/surge-cli.integration.mjs');
  for (const path of scripts) execFileSync(process.execPath, ['--check', path], { cwd: root, stdio: 'inherit' });
  execFileSync(process.execPath, ['--test', ...tests], { cwd: root, stdio: 'inherit' });
  if (surge) await checkSurge(packages);
  else console.log('Surge CLI: not requested (use --check-surge to run).');

  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  const inputs = [...new Set([...scripts, ...modules.flatMap(module => module.configurations.map(([path]) => path)),
    ...modules.flatMap(module => (module.assets ?? []).map(([path]) => path)),
    'LICENSE', 'rewrites/build.mjs', 'rewrites/qx-check.mjs', 'rewrites/modules.mjs', ...tests])];
  const inputHashes = Object.fromEntries(await Promise.all(inputs.map(async path => [path, sha256(await read(path))])));
  const source = {
    commit: git(['rev-parse', 'HEAD']),
    dirty: !!git(['status', '--porcelain', '--untracked-files=all', '--', ...inputs]),
    sha256: inputHashes,
  };
  for (const [index, { files, version, tag, modules: records }] of packages.entries()) {
    const mode = modes[index];
    const output = join(root, 'dist-rewrites', mode);
    const manifest = {
      schema_version: 2,
      mode,
      version,
      release_tag: mode === 'release' ? tag : null,
      source,
      modules: records,
      validation: { node: process.version, syntax: 'passed', offline_tests: tests,
        quantumult_x_offline: qx[index],
        surge_cli: ![...files.keys()].some(path => path.startsWith('surge/modules/'))
          ? 'not applicable' : surge ? 'passed' : 'not requested',
        device_testing: 'not performed by this command' },
      files: Object.fromEntries([...files].map(([path, content]) => [path, sha256(content)])),
    };
    // Only this command's generated mode directory is replaced.
    await rm(output, { recursive: true, force: true });
    for (const [path, content] of files) {
      await mkdir(dirname(join(output, path)), { recursive: true });
      await writeFile(join(output, path), content);
    }
    await writeFile(join(output, 'MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
    console.log(`${mode}: ${output}`);
  }
  console.log('Packages prepared locally. No remote tag/branch was created and no device was changed.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
