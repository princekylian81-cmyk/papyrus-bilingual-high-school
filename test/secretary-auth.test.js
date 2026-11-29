import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const [loginPage, dashboardScript] = await Promise.all([
  readFile(new URL('../app/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../app/app.js', import.meta.url), 'utf8')
]);

test('secretary sign-in uses an email and password without OAuth', () => {
  assert.match(loginPage, /id="admin-email" type="email" autocomplete="username"/);
  assert.match(loginPage, /id="admin-password" type="password" autocomplete="current-password"/);
  assert.doesNotMatch(loginPage, /google-login|Continuer avec Google/i);
  assert.match(dashboardScript, /signInWithPassword/);
  assert.doesNotMatch(dashboardScript, /signInWithOAuth|googleLoginButton|Google/i);
});
