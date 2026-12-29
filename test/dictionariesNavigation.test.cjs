const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');

const { resolve } = require('node:path');
const readSource = file => readFileSync(resolve(__dirname, '../src', file), 'utf8');

test('home and general menu use the same dictionary landing instead of opening products', () => {
  const home = readSource('components/HomePage/HomePage.tsx');
  const app = readSource('App.tsx');
  const shell = readSource('components/AppShell/AppShell.tsx');
  assert.match(home, /key:\s*'dictionaries',[\s\S]*?onClick:\s*onOpenDictionaries/);
  assert.match(home, /<button onClick=\{onOpenDictionaries\}>/);
  assert.match(app, /onOpenDictionaries=\{\(\) =>\s*runProtectedAction\(\(\) =>\s*window\.dispatchEvent\(\s*new CustomEvent\('soda:open-section', \{ detail: 'Довідники' \}\)/);
  assert.match(shell, /label: 'Довідники', icon: 'dictionaries', direct: false/);
  assert.match(shell, /showSectionLanding\(\(event as CustomEvent<string>\)\.detail\)/);
  assert.match(shell, /onClick=\{\(\) => openSection\(section\)\}/);
  assert.match(shell, /const openSection = [\s\S]*?showSectionLanding\(label\);/);
  assert.match(shell, /const landingItems = items\.filter\(item => item\.group === sectionLanding\)/);
});

test('a selected dictionary opens its content with no second menu', () => {
  const app = readSource('App.tsx');
  const editor = readSource('components/DictionaryEditor/DictionaryEditor.tsx');
  assert.doesNotMatch(app, /onSelect=\{setDictionarySection\}/);
  assert.doesNotMatch(editor, /styles\.tabs|aria-label="Довідники ЛАСКА"/);
  assert.match(editor, /kind === 'equipment' && <EquipmentPage/);
  assert.match(editor, /kind === 'price' && <PriceDirectory/);
  assert.match(editor, /kind === 'products' \|\| kind === 'routes'\) && <DictionaryEditor/);
});
