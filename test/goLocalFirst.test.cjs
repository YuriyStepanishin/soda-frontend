const test = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs'), ts=require('typescript');
const compiled=ts.transpileModule(fs.readFileSync(require.resolve('../src/api/backgroundSalesSync.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
test('automatic startup checks session and revision, without downloading history or pack',async()=>{
  const calls=[], settings=new Map([['history-batch-revision',{revision:11,since:0}]]);
  let start;
  const previous={window:global.window,document:global.document,navigator:Object.getOwnPropertyDescriptor(global,'navigator')};
  global.window={setTimeout(fn){start=fn;return 1},clearTimeout(){},setInterval(){return 2},clearInterval(){},addEventListener(){},removeEventListener(){},dispatchEvent(){}};
  global.document={addEventListener(){},removeEventListener(){},visibilityState:'visible'};
  Object.defineProperty(global,'navigator',{configurable:true,value:{onLine:true}});
  const sg={readSalesSettings:k=>settings.get(k),saveSalesSettings:(k,v)=>settings.set(k,v),salesOfflineScope:()=> 'scope',beginBulkSync:()=>{throw Error('bulk sync called automatically')},savedSalesRequests:()=>{throw Error('history enumerated automatically')}};
  const m={exports:{}};
  new Function('require','module','exports',compiled)((name)=>{
    if(name==='./salesOffline')return sg;
    if(name==='./auth')return {getAuthSession:()=>({user:{role:'supervisor',tenant:'laska'}})};
    if(name==='./client')return {apiGet:async path=>{calls.push(path);return path==='/api/sales/revision'?{success:true,revision:11}:{};}};
    if(name==='../utils/historyDelta')return {readHistoryCheckpoint:()=>undefined};
    if(name==='./offlinePack')return {preparePack:()=>{throw Error('pack called automatically')}};
    if(name==='./goCacheProgress')return {publishCacheProgress:()=>{throw Error('progress started automatically')},clearLiveCacheProgress(){}};
    return {};
  },m,m.exports);
  try{const stop=m.exports.startBackgroundSalesSync();start();await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(calls,['/api/auth/session','/api/sales/revision']);assert.equal(settings.get('go-ready'),undefined);stop();}finally{global.window=previous.window;global.document=previous.document;Object.defineProperty(global,'navigator',previous.navigator);}
});
