const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const native = fs.readFileSync('mobile/android/SodaUpdatePlugin.java','utf8');
const shell = fs.readFileSync('src/components/AppShell/AppShell.tsx','utf8');
const workflow = fs.readFileSync('.github/workflows/soda-go.yml','utf8');
test('GO uses native updates, not web service worker refresh',()=>{
 assert.match(shell, /sodaUpdate\.check\(\)/);
 assert.match(shell, /sodaUpdate\.install\(\)/);
 assert.match(shell, /!android && updateAvailable/);
 assert.match(native, /m\.getLong\("versionCode"\) > code\(installed\(\)\)/);
});
test('native installer rejects corrupt, different package, signature and older APK',()=>{
 assert.match(native, /size \|\| !m\.getString\("sha256"\)\.equals/);
 assert.match(native, /current\.packageName\.equals\(incoming\.packageName\)/);
 assert.match(native, /Arrays\.equals\(incoming\.signatures, current\.signatures\)/);
 assert.match(native, /m\.getLong\("versionCode"\) <= code\(current\)/);
 assert.match(native, /canRequestPackageInstalls\(\)/);
 assert.match(native, /FLAG_GRANT_READ_URI_PERMISSION/);
 assert.match(workflow,/REQUEST_INSTALL_PACKAGES/);
});
