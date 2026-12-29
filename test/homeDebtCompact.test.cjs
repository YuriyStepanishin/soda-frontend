const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const home = fs.readFileSync('src/components/HomePage/HomePage.tsx', 'utf8');
test('dashboard displays overdue and 21+ debt in one clickable row without adding the amounts', () => {
  const row = home.match(/<button className=\{\`\$\{styles.row\} \$\{styles.debtRow\}\`\}[\s\S]*?<\/button>/)?.[0];
  assert.ok(row);
  assert.match(row, /onClick=\{onOpenReceivables\}/);
  assert.match(row, /Борги 14\+/);
  assert.match(row, /money\(total\('overdue'\)\)/);
  assert.match(row, /\(21\+: \{money\(total\('penalty'\)\)\}\)/);
  assert.doesNotMatch(home, /\['overdue','penalty'\] as const\)\.map/);
});
