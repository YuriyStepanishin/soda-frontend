const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
const load=(file,requireFn)=>{const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports',code)(requireFn,m,m.exports);return m.exports;};
const history=load(require.resolve('../src/utils/historyOfflineRequests.ts'),require);
const {readHistoryCheckpoint,canReuseHistory,newestWindowStamp}=load(require.resolve('../src/utils/historyDelta.ts'),()=>history);
const url=code=>{const u=new URL('https://soda.test/api/sales/route-history?asOfDate=2026-12-29&period=4weeks&view=details&groupingFields=group%2Csubgroup%2Ctm%2Cpacking&storeCode='+code);u.searchParams.sort();return u.toString();};
test('keeps the completed cache on the same reporting window, reloads changed stores only',()=>{
  const checkpoint=readHistoryCheckpoint(JSON.stringify([JSON.stringify(['2026-12-28','','']),10]));
  const now=Date.parse('2026-12-29T20:00:00Z'),stamp=now-86400000;
  const delta={complete:true,codes:['b']};
  assert.equal(canReuseHistory(url('a'),stamp,checkpoint,delta,0,now),true);
  assert.equal(canReuseHistory(url('b'),stamp,checkpoint,delta,0,now),false);
  assert.equal(canReuseHistory(url('a'),stamp,checkpoint,{complete:false},0,now),false);
  assert.equal(canReuseHistory(url('a'),0,checkpoint,delta,0,now),false);
  assert.equal(canReuseHistory(url('a'),stamp,checkpoint,delta,stamp+1,now),false);
  assert.equal(canReuseHistory(url('a').replace('2026-12-29','2027-01-04'),stamp,checkpoint,delta,0,now),false);
  assert.equal(newestWindowStamp(url('a'),new Map([[url('a').replace('2026-12-29','2026-12-28'),stamp]])),stamp);
});
