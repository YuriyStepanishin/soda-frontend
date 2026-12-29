const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),ts=require('typescript');
const exp={};
new Function('exports',ts.transpileModule(fs.readFileSync('src/utils/dashboardGroups.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exp);
const {summarizeDashboardGroups:summary}=exp;
test('sum only selected reps, use group codes from dashboard snapshot and reconcile totals',()=>{
 const a={turnover:100,salesGroups:[{group:'Риба та морепродукти',amount:75},{group:'Напівфабрикати',amount:25}]};
 const b={turnover:200,salesGroups:[{group:'Риба та морепродукти',amount:25},{group:'Напівфабрикати',amount:175}]};
 assert.deepEqual(summary([a,b],300).groups.map(({group,amount})=>[group,amount]),[['Напівфабрикати',200],['Риба та морепродукти',100]]);
 assert.equal(summary([a],100).groups[0].share,75);
 assert.equal(summary([a,{turnover:300}],400),null);
 assert.equal(summary([a],99),null);
 assert.equal(summary([{turnover:100,salesGroups:[{group:'Риба',amount:99}]}],100),null);
});
test('negative net groups are shown separately; missing dictionary entries are not lost',()=>{
 const result=summary([{turnover:90,salesGroups:[{group:'Ignore',amount:100},{group:'Риба',amount:-10}]}],90);
 assert.equal(result.hasReturns,true);
 assert.equal(result.positiveTotal,100);
 assert.equal(result.groups[0].group,'Без групи');
 assert.equal(result.groups[0].share,100);
 assert.equal(result.groups[1].share,0);
});
test('home has one KPI row and cache status lives in the header',()=>{
 const home=fs.readFileSync('src/components/HomePage/HomePage.tsx','utf8');
 const shell=fs.readFileSync('src/components/AppShell/AppShell.tsx','utf8');
 const panel=fs.readFileSync('src/components/HomePage/OfflinePanel.tsx','utf8');
 assert.match(home,/<SalesGroupsChart reps=\{reps\} turnover=\{total\('turnover'\)\}/);
 assert.doesNotMatch(home,/Тоннаж, кг|>АКБ <b>|<OfflinePanel/);
 assert.match(shell,/isHome && <OfflinePanel/);
 assert.match(panel,/:done\?<span className=\{styles.cacheComplete\}/);
 assert.doesNotMatch(panel,/<b>100%<\/b>/);
});
