// Offline guard for this catalog's rendered Quantumult X snippets, not a QX emulator.
import { basename } from 'node:path';

const domain = /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]+$/i;
const scriptAction = /^script-(?:(?:request|response)-(?:header|body)|(?:analyze-)?echo-response)$/;
const appRedirect = /^(?:openapp\.jdmobile:\/\/virtual\?|taobao:\/\/s\.taobao\.com\?)/;
function validRedirect(value) {
  if (!value || /\s/.test(value)) return false;
  if (appRedirect.test(value)) return true;
  if (!value.startsWith('https://') || !URL.canParse(value)) return false;
  const target = new URL(value);
  return domain.test(target.hostname) && !target.username && !target.password;
}

export function checkQuantumultX({ files, modules }) {
  const summary = { status: 'passed', snippets: 0, url_rules: 0, hostnames: 0, filters: 0 };
  for (const mod of Object.values(modules)) {
    for (const path of mod.configurations.filter(name => name.startsWith('quantumult-x/'))) {
      if (!/^quantumult-x\/rewrite\/[\w-]+\.snippet$/.test(path) || !files.has(path)) {
        throw new Error(`Invalid QX output: ${path}`);
      }
      let names = 0, rules = 0, scripts = 0;
      for (const [index, raw] of files.get(path).split(/\r?\n/).entries()) {
        const row = raw.trim();
        if (!row || /^(?:#|;|\/\/)/.test(row)) continue;
        const fail = reason => { throw new Error(`QX ${path}:${index + 1}: ${reason}`); };
        const hosts = row.match(/^hostname\s*=\s*(.*)$/i);
        if (hosts) {
          const items = hosts[1].toLowerCase().split(',').map(name => name.trim());
          if (names || items.some(name => !domain.test(name)) || new Set(items).size !== items.length) {
            fail('expected one hostname list of distinct exact domains');
          }
          names = items.length;
          continue;
        }
        const filter = row.match(/^host(?:-suffix)?,\s*([^,\s]+),\s*reject$/);
        if (filter && domain.test(filter[1])) {
          summary.filters++;
          continue;
        }
        const rule = row.match(/^(\^\S+)\s+url\s+(\S+)(?:\s+(.+))?$/);
        if (!rule) fail('expected an anchored URL rule, hostname or supported filter');
        const [, pattern, action, value] = rule;
        try { new RegExp(pattern); } catch { fail('invalid URL pattern'); }
        if (scriptAction.test(action)) {
          if (!value || value !== mod.script_reference || !files.has(`js/${basename(value)}`)) {
            fail('missing or mismatched script');
          }
          scripts++;
        } else if (action === '302' || action === '307') {
          if (!validRedirect(value)) fail('unsafe or missing redirect target');
        } else if (/^(?:request|response)-header$/.test(action)) {
          const parts = value?.split(` ${action} `);
          if (parts?.length !== 2 || !parts[0] || !parts[1]) fail('invalid header rewrite');
          try { new RegExp(parts[0]); } catch { fail('invalid header pattern'); }
        } else if (!/^reject(?:-200|-img|-dict|-array)?$/.test(action) || value !== undefined) {
          fail('unsupported action or unexpected arguments');
        }
        rules++;
      }
      if (!rules || !names || (mod.script_reference && !scripts)) {
        throw new Error(`Incomplete QX snippet: ${path}`);
      }
      summary.snippets++;
      summary.hostnames += names;
      summary.url_rules += rules;
    }
  }
  if (!summary.snippets) throw new Error('No QX snippets registered');
  return summary;
}
