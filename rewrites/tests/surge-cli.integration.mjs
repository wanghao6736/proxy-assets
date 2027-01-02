// Real macOS integration only. Selected by build.mjs --check-surge.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSurge } from '../build.mjs';

test('Surge CLI accepts a native module and rejects invalid rules', async () => {
  const path = 'surge/modules/native.sgmodule';
  const valid = '#!name=Native\n[URL Rewrite]\n^https://example\\.com/ads - reject\n[MITM]\nhostname = %APPEND% example.com\n';
  const files = new Map([[path, valid]]);
  await checkSurge([{ files }]);
  files.set(path, '#!name=Invalid\n[Rule]\nINVALID-RULE,example.com,DIRECT\n');
  await assert.rejects(checkSurge([{ files }]), error => Number.isInteger(error.status) && error.status !== 0);
});
