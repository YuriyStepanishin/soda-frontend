export type RouteAgent = { id: string; name: string; departments: string[] };

export function calendarSettingsKey(email: string, role: string | null | undefined) {
  return JSON.stringify(['laska-calendar-settings', email.trim().toLowerCase(), role]);
}

export function calendarPermissions(role: string | null | undefined) {
  const canSelectDepartment = role === 'admin' || role === 'manager';
  return { canSelectDepartment, canSelectAgent: canSelectDepartment || role === 'supervisor' };
}

export function selectCalendarRoute(agents: RouteAgent[], role: string | null | undefined,
  savedDepartment = '', requestedAgent = '') {
  const { canSelectDepartment, canSelectAgent } = calendarPermissions(role);
  const departments = [...new Set(agents.flatMap(agent => agent.departments))]
    .sort((left, right) => left.localeCompare(right, 'uk'));
  const department = canSelectDepartment && departments.includes(savedDepartment) ? savedDepartment : '';
  const availableAgents = department ? agents.filter(agent => agent.departments.includes(department)) : agents;
  const selectedAgent = canSelectAgent
    ? availableAgents.find(agent => agent.id === requestedAgent)?.id ?? availableAgents[0]?.id ?? ''
    : '';
  return { departments, department, availableAgents, selectedAgent };
}
