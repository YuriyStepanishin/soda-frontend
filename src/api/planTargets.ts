export const planTargetsPath = '/api/laska/plan-targets';
const executionEndpoint = planTargetsPath + '/execution';

export function territoryKey(agent: { code: string | null; name: string }) {
  return agent.code || agent.name;
}

export function executionPath(territory = '') {
  return executionEndpoint + '?key=' + encodeURIComponent(territory);
}

export function outletExecutionPath(territory: string) {
  return executionEndpoint + '?outlets=1&key=' + encodeURIComponent(territory);
}
