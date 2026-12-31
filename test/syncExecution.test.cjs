const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const code = ts.transpileModule(fs.readFileSync('src/api/syncExecution.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText;

function fixture() {
  const disk = new Map([['previous', 30]]);
  const settings = new Map();
  const events = [];
  const dependencies = {
    './androidSales': { serial: task => task(), sqlite: {
      save: async entries => entries.forEach(entry => disk.set(entry.key, entry.data.latest)),
    } },
    './executionPack': require('../src/api/executionPack.ts'),
    './client': { apiGet: async path => ({
      options: [{ code: '04' }, { code: '05' }], facts: [], selected: path.endsWith('05') ? '05' : '04',
      latest: '2026-12-31',
    }) },
    './salesOffline': {
      readSalesSettings: key => settings.get(key), saveSalesSettings: (key, value) => settings.set(key, value),
      salesOfflineScope: () => 'scope', snapshotKey: (scope, path) => scope + path,
    },
  };
  const module = { exports: {} };
  new Function('require', 'module', 'exports', 'window', code)(
    name => dependencies[name], module, module.exports, { dispatchEvent: event => events.push(event.type) });
  const controller = new AbortController();
  const run = check => module.exports.syncExecution('scope', controller.signal, 'v1', check, false);
  return { disk, settings, events, run, controller, dependencies };
}

test('a concurrent import, cancellation or SQLite error preserves the old checkpoint', async () => {
  for (const failure of ['import', 'cancel', 'storage']) {
    const { disk, settings, events, run, controller, dependencies } = fixture();
    if (failure === 'storage') dependencies['./androidSales'].sqlite.save = async () => { throw Error('full'); };
    await assert.rejects(run(async () => {
      if (failure === 'cancel') controller.abort();
      return failure === 'import' ? 'v2' : 'v1';
    }));
    assert.deepEqual([...disk], [['previous', 30]]);
    assert.equal(settings.size, 0);
    assert.deepEqual(events, []);
  }
});

test('04 and 05 are stored before notifying the UI and an unchanged version is skipped', async () => {
  const { disk, events, run } = fixture();
  await run(async () => 'v1');
  assert.equal(disk.get('scope/api/laska/plan-targets/execution?key=05'), '2026-12-31');
  assert.equal(disk.size, 4);
  await run(async () => assert.fail('unchanged revision'));
  assert.deepEqual(events, ['go:execution-updated']);
});
