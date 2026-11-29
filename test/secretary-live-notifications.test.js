import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const [dashboard, dashboardScript, serverScript] = await Promise.all([
  readFile(new URL('../app/index.html', import.meta.url), 'utf8'),
  readFile(new URL('../app/app.js', import.meta.url), 'utf8'),
  readFile(new URL('../server.js', import.meta.url), 'utf8')
]);

test('secretary receives authenticated live alerts without automatic list polling', () => {
  assert.match(dashboard, /id="notification-status"[^>]*aria-live="polite"/);
  assert.match(dashboard, /id="enable-notifications"/);
  assert.match(dashboardScript, /api\/admin\/notifications/);
  assert.match(dashboardScript, /new-registration/);
  assert.match(dashboardScript, /refreshButton\.addEventListener\('click', \(\) => fetchApplications\(\)\)/);
  assert.doesNotMatch(dashboardScript, /scheduleNextPoll|pollInterval|visibilitychange|setInterval/);
  assert.match(serverScript, /app\.get\('\/api\/admin\/notifications', requireAdmin/);
  assert.match(serverScript, /await connection\.commit\(\);\s*adminNotificationHub\.publishRegistration\(applicationId\);/);
});
