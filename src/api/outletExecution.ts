import { apiGet } from './client';
import { outletExecutionPath } from './planTargets';
import type { Outlet } from '../domain/outlet';

export type OutletExecution = { outlets: Outlet[]; categories: string[] };

export function fetchOutletExecution(territory: string, signal: AbortSignal) {
  return apiGet<OutletExecution>(outletExecutionPath(territory), { authenticated: true, signal });
}
