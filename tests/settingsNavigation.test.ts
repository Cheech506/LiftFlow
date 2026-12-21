import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { leaveSettings } from '../src/lib/settingsNavigation';

test('Settings Back returns to the preceding tab when there is navigation history', () => {
  const calls: string[] = [];
  leaveSettings({
    canGoBack: () => true,
    back: () => { calls.push('back'); },
    replace: () => { calls.push('replace'); },
  });
  assert.deepEqual(calls, ['back']);
});

test('Settings Back goes Home when opened directly without navigation history', () => {
  const calls: string[] = [];
  leaveSettings({
    canGoBack: () => false,
    back: () => { calls.push('back'); },
    replace: (href) => { calls.push(String(href)); },
  });
  assert.deepEqual(calls, ['/(tabs)']);
});

test('Settings always renders its accessible Back control in the fixed stack header', () => {
  const layout = readFileSync('src/app/_layout.tsx', 'utf8');
  assert.match(layout, /name="settings"[\s\S]*?headerBackVisible: false,[\s\S]*?headerLeft: \(\) => <SettingsBackButton \/>/);
  assert.match(layout, /accessibilityRole="button"\s+accessibilityLabel="Back"/);
  assert.match(layout, /onPress=\{\(\) => leaveSettings\(router\)\}/);
});
