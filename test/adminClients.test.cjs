const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const app = readFileSync('src/App.tsx', 'utf8');
const shell = readFileSync('src/components/AppShell/AppShell.tsx', 'utf8');
const page = readFileSync('src/components/AdminClients/AdminClients.tsx', 'utf8');
const api = readFileSync('src/api/client.ts', 'utf8');
test('admin menu and page are gated by admin role', () => {
  assert.match(app, /if \(userRole === 'admin'\) navigation.push\(\{/);
  assert.match(app, /page === 'admin-clients' && userRole === 'admin'/);
  assert.match(shell, /'Панель адміністратора'/);
  assert.match(page, /enabled: isAdmin/);
});
test('password reset input does not show or persist existing passwords', () => {
  assert.match(page, /type="password" autoComplete="new-password"/);
  assert.match(page, /enabled: client.enabled, password: ''/);
  assert.match(page, /authenticated: true, forceRefresh: true/);
  assert.doesNotMatch(page, /password_hash|localStorage|sessionStorage/);
});
test('revoked authenticated sessions trigger logout on next online response', () => {
  assert.match(api, /response.status === 403 && messageFromPayload === 'Обліковий запис вимкнено або сесію відкликано\.'/);
  assert.match(api, /soda:session-expired/);
});
