import test from 'node:test';
import assert from 'node:assert/strict';
import { selectCalendarRoute, calendarSettingsKey } from '../src/domain/calendarSelection.ts';

const agents = [{ id: '04', departments: ['A'] }, { id: '05', departments: ['B'] }];
test('a changed department selects the first available agent in that department', () => {
  assert.equal(selectCalendarRoute(agents, 'manager', 'B', '04').selectedAgent, '05');
  assert.equal(selectCalendarRoute(agents, 'admin', 'A', '05').selectedAgent, '04');
});

test('a supervisor ignores stored department and an agent cannot select another agent', () => {
  assert.equal(selectCalendarRoute(agents, 'supervisor', 'B', '04').selectedAgent, '04');
  assert.equal(selectCalendarRoute(agents, 'agent', 'B', '05').selectedAgent, '');
  assert.equal(selectCalendarRoute([], 'admin', 'B', '05').selectedAgent, '');
  assert.equal(calendarSettingsKey(' User@Example.org ', 'agent'), '["laska-calendar-settings","user@example.org","agent"]');
});
