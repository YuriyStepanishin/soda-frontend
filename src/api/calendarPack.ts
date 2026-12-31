import { calendarPermissions, calendarSettingsKey, selectCalendarRoute, type RouteAgent } from '../domain/calendarSelection';

type Settings = { agent?: string; department?: string; seasonal?: boolean };
type CalendarRead = <T>(path: string) => Promise<T>;

export async function calendarParameters(email: string, role: string, read: CalendarRead) {
  let settings: Settings = {};
  try {
    settings = JSON.parse(localStorage.getItem(calendarSettingsKey(email, role)) ?? '{}') ?? {};
  } catch { /* Fall back to the first accessible route. */ }
  const params = new URLSearchParams({ includeSeasonal: String(settings.seasonal === true) });
  if (!calendarPermissions(role).canSelectAgent) return params;
  const { agents } = await read<{ agents: RouteAgent[] }>('/api/laska/calendar/filters?' + params);
  const { department, selectedAgent } = selectCalendarRoute(agents, role, settings.department, settings.agent);
  if (!selectedAgent) throw Error('Немає маршруту');
  params.set('agent', selectedAgent);
  if (department) params.set('department', department);
  return params;
}
