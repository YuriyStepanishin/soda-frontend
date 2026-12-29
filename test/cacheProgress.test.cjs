const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const exportsObj={};
new Function('exports',ts.transpileModule(fs.readFileSync('src/utils/goCacheProgress.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exportsObj);
const p=exportsObj.cacheProgressPercent;
test('manual and automatic cache progress advances using completed work',()=>{
 for(const manual of [true,false]){
  const phases=manual?['check','pack','prepare','history','verify']:['check','prepare','history','verify'];
  const values=phases.flatMap(phase=>[p(phase,manual,0,10),p(phase,manual,4,10),p(phase,manual,10,10)]);
  assert.ok(values.every((v,i)=>v<100&&v>=0&&(i===0||v>=values[i-1])));
  assert.ok(p('history',manual,6,10)>p('history',manual,3,10));
 }
});
test('verification must finish before the UI can show 100 percent',()=>{
 assert.equal(p('verify',true,1,1),99);
 assert.equal(p('history',true,1000,100),80);
 assert.equal(p('check',false),0);
});
