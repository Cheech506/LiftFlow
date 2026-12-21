import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
const read = (path: string) => readFileSync(path, 'utf8');

test('hosts Expo web with same-origin API forwarding and loopback-only defaults', () => {
  assert.match(read('compose.yaml'), /LIFTFLOW_WEB_HOST:-127\.0\.0\.1/);
  assert.match(read('compose.yaml'), /dockerfile: Dockerfile\.web/);
  assert.match(read('Dockerfile.web'), /EXPO_PUBLIC_LIFTFLOW_HOSTED_WEB=1/);
  assert.match(read('web/nginx.conf'), /location \/api\//);
  assert.match(read('web/nginx.conf'), /http:\/\/api:8000/);
  assert.match(read('web/nginx.conf'), /try_files \$uri \$uri\/ \/index\.html/);
  assert.equal(JSON.parse(read('app.json')).expo.web.output, 'single');
});

test('browser workout cache supports large offline histories and retains legacy data', () => {
  const storage = read('src/storage/liftflowStorage.web.ts');
  assert.match(storage, /indexedDB\.open/);
  assert.match(storage, /LEGACY|legacyPrimary/);
  assert.match(storage, /SAFETY_STORAGE_KEY/);
});
