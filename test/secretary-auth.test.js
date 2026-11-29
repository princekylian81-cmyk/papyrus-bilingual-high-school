import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const [loginPage, dashboardScript] = await Promise.all([
  readFile(new URL('../app/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../app/app.js', import.meta.url), 'utf8')
]);

test('secretary dashboard supports email/password and Google OAuth', () => {
  assert.match(loginPage, /id="admin-email" type="email"/);
  assert.match(loginPage, /id="admin-password" type="password"/);
  assert.match(loginPage, /id="google-login"[^>]*>Continuer avec Google</);
  assert.match(dashboardScript, /signInWithPassword/);
  assert.match(dashboardScript, /signInWithOAuth/);
  assert.match(dashboardScript, /provider: 'google'/);
});
