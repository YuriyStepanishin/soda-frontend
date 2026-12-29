const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const exported = {};
const code = ts.transpileModule(fs.readFileSync(require.resolve('../src/utils/backgroundSalesQueue.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function('exports', code)(exported);
const { refreshSalesQueue } = exported;
function fixture() {
  const reads = [];
  const args = {
    requests: [{ url: 'old', savedAt: 0 }, { url: 'fresh', savedAt: 9999999 }],
    read: async url => { reads.push(url); },
    signal: new AbortController().signal,
    isCurrent: () => true,
    yieldToForeground: async () => {},
    now: () => 10000000,
  };
  return { args, reads };
}
test('background refresh is sequential, skips fresh copies and requires no user action', async () => {
  const { args, reads } = fixture();
  let active = 0;
  args.requests.push({ url: 'next', savedAt: 0 });
  args.read = async url => { assert.equal(active++, 0); await Promise.resolve(); reads.push(url); active--; };
  await refreshSalesQueue(args);
  assert.deepEqual(reads, ['old', 'next']);
});
test('logout, tenant switch or hiding the app while yielding prevents the next read', async () => {
  const { args, reads } = fixture();
  let current = true;
  args.isCurrent = () => current;
  args.yieldToForeground = async () => { current = false; };
  await refreshSalesQueue(args);
  assert.deepEqual(reads, []);
});
test('aborted or offline background jobs do not fetch; an isolated error does not block other stores', async () => {
  const { args, reads } = fixture();
  const abort = new AbortController();
  abort.abort();
  await refreshSalesQueue({ ...args, signal: abort.signal });
  await refreshSalesQueue({ ...args, isCurrent: () => false });
  assert.deepEqual(reads, []);
  let attempts = 0;
  await refreshSalesQueue({ ...args, requests: [{ url: 'a', savedAt: 0 }, { url: 'b', savedAt: 0 }], read: async () => { attempts++; throw Error('network unavailable'); } });
  assert.equal(attempts, 2);
});
const historyExports = {};
new Function('exports', ts.transpileModule(fs.readFileSync(require.resolve('../src/utils/historyOfflineRequests.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText)(historyExports);
test('all store cards are scheduled without opening them, preserving period and access filters', () => {
  const list = new URL('https://soda.test/api/sales/route-history?period=4months&asOfDate=2026-11-09&ta=agent&department=region&view=stores&groupingFields=group');
  const urls = historyExports.historyDetailRequests(list.toString(), [{ code: 'TT1' }, { code: 'TT2' }]);
  assert.equal(urls.length, 2);
  for (const [index, value] of urls.entries()) {
    const url = new URL(value);
    assert.equal(url.searchParams.get('storeCode'), `TT${index + 1}`);
    assert.equal(url.searchParams.get('view'), 'details');
    for (const key of ['period', 'asOfDate', 'ta', 'department']) assert.equal(url.searchParams.get(key), list.searchParams.get(key));
    assert.equal(url.searchParams.get('groupingFields'), 'group,subgroup,tm,packing');
  }
});

test('batching keeps scope/period and reduces 100 requests to four bounded packages', () => {
  const make = period => historyExports.historyDetailRequests(
    'https://soda.test/api/sales/route-history?view=stores&asOfDate=2026-12-28&ta=route&department=D&period='+period,
    Array.from({length:50}, (_, index) => ({code:'TT'+index})));
  const batches = historyExports.historyDetailBatches([...make('4weeks'), ...make('4months')]);
  assert.equal(batches.length,4);
  for(const {url,details} of batches) {
    const request=new URL(url);
    assert.equal(request.pathname,'/api/sales/route-history/batch');
    assert.equal(request.searchParams.get('ta'),'route');
    assert.equal(request.searchParams.get('department'),'D');
    assert.equal(request.searchParams.get('storeCodes').split(',').length,25);
    for(const detail of details) assert.equal(new URL(detail).searchParams.get('period'),request.searchParams.get('period'));
  }
});
test('batch splits into exact existing offline responses, including empty and missing groups', () => {
  const detailUrls = historyExports.historyDetailRequests('https://soda.test/api/sales/route-history?period=4weeks&view=stores', [{code:'A'},{code:'B'}]);
  const g = {group:'G',subgroup:'S',tm:'T',packing:'P'};
  const batch = {success:true,periods:[{key:'2026-12-21'}],catalogItems:[{...g,quantity:0},{...g,group:'G2',quantity:0}],
    stores:[{code:'A',name:'A',hasHistory:true,items:[{...g,quantity:2}]},{code:'B',name:'B',hasHistory:false,items:[]}]};
  const split=historyExports.splitHistoryBatch(batch,detailUrls);
  assert.deepEqual(split.map(x=>x.url),detailUrls);
  assert.deepEqual(split[0].data.stores[0].items.map(x=>x.quantity),[2,0]);
  assert.equal(split[1].data.summary.withoutHistory,1);
  assert.equal(split[1].data.stores[0].items.length,2);
  assert.throws(()=>historyExports.splitHistoryBatch({...batch,stores:batch.stores.slice(0,1)},detailUrls),/немає торгової точки/);
});

test('compact history keeps only purchased rows, with exact catalog reconstruction', () => {
  const urls=historyExports.historyDetailRequests('https://soda.test/api/sales/route-history?period=4weeks&view=stores',[{code:'A'}]);
  const p={group:'A',subgroup:'x',tm:'x',packing:'x'};
  const batch={success:true,periods:['1'],catalogItems:[{...p,quantity:0},{...p,group:'B',quantity:0}],stores:[{code:'A',name:'A',hasHistory:true,items:[{...p,quantity:7}]}]};
  const compact=historyExports.splitHistoryBatch(batch,urls,true)[0].data.stores[0].items;
  const complete=historyExports.splitHistoryBatch(batch,urls)[0].data.stores[0].items;
  assert.equal(compact.length,1);
  assert.deepEqual(historyExports.withHistoryCatalog(compact,batch.catalogItems),complete);
});

test('cached LASKA historical windows survive the calendar day change only within the same reporting period', () => {
  const make=(period,date)=>'https://soda.test/api/sales/route-history?view=details&groupingFields=group,subgroup,tm,packing&ta=agent&storeCode=TT1&department=D&period='+period+'&asOfDate='+date;
  const weeks=historyExports.historyWindowUrls(make('4weeks','2026-12-29'));
  assert.equal(weeks.length,7);
  assert(weeks.some(u=>new URL(u).searchParams.get('asOfDate')==='2026-12-28'));
  assert(!weeks.some(u=>new URL(u).searchParams.get('asOfDate')==='2026-12-27'));
  assert(weeks.every(u=>new URL(u).searchParams.get('ta')==='agent'&&new URL(u).searchParams.get('storeCode')==='TT1'));
  const months=historyExports.historyWindowUrls(make('4months','2026-12-29'));
  assert.equal(months.length,31);
  assert(!months.some(u=>new URL(u).searchParams.get('asOfDate')==='2026-11-30'));
});
