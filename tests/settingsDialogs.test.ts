import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { confirmAction, showMessage } from '../src/lib/settingsDialogs';

test('browser initialization proceeds only when the user confirms', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const prompts: string[] = [];
  let accept = true;
  const messages: string[] = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      confirm(message: string) { prompts.push(message); return accept; },
      alert(message: string) { messages.push(message); },
    },
  });
  try {
    let uploads = 0;
    const initialize = async () => {
      if (await confirmAction('Initialize empty server?', 'Upload this device to PostgreSQL?', 'Initialize')) uploads++;
    };
    await initialize();
    assert.equal(uploads, 1);
    assert.match(prompts[0], /PostgreSQL/);
    accept = false;
    await initialize();
    assert.equal(uploads, 1);
    assert.equal(await confirmAction('Replace local copy?', 'Download server data?', 'Use server data', true), false);
    showMessage('Initialize server failed', 'Unable to synchronize');
    assert.deepEqual(messages, ['Initialize server failed\n\nUnable to synchronize']);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('settings use platform-specific dialogs for server initialization and adoption', () => {
  const settings = readFileSync('src/app/settings.tsx', 'utf8');
  assert.match(settings, /import \{ confirmAction, showMessage \} from '@\/lib\/settingsDialogs'/);
  assert.match(settings, /await confirmAction\('Initialize empty server\?'/);
  assert.match(settings, /await sync\('initialize'\)/);
  assert.match(settings, /await confirmAction\('Replace this device’s local copy\?'/);
  assert.match(settings, /await sync\('download'\)/);
  assert.doesNotMatch(settings, /Alert\.alert/);
  assert.match(readFileSync('src/lib/settingsDialogs.native.ts', 'utf8'), /Alert\.alert/);
});
