const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const sales=fs.readFileSync('src/components/HomePage/AnimatedSales.tsx','utf8');
const home=fs.readFileSync('src/components/HomePage/HomePage.tsx','utf8');
const cache=fs.readFileSync('src/components/HomePage/OfflinePanel.tsx','utf8');
const css=fs.readFileSync('src/components/HomePage/HomePage.module.css','utf8');
test('motion only decorates the actual dashboard turnover and preserves accessible exact values',()=>{
 assert.match(home,/<AnimatedSales\s+key=\{salesKey\}\s+value=\{total\('turnover'\)\}/);
 assert.match(sales,/aria-label=\{format\(value\)\}/);
 assert.match(sales,/current.current=value/);
 assert.match(sales,/if\(value==null\)return <strong>—/);
 assert.match(sales,/cancelAnimationFrame/);
 assert.match(sales,/prefers-reduced-motion: reduce/);
});
test('cache check appears only for completed cache and respects reduced motion',()=>{
 assert.match(cache,/:done\?<span className=\{styles.cacheComplete\}/);
 assert.doesNotMatch(cache,/<b>100%<\/b>/);
 assert.match(css,/@media \(prefers-reduced-motion: no-preference\)/);
 assert.match(css,/@media \(prefers-reduced-motion: reduce\)/);
});
