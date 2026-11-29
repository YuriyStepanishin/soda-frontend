import { apiGet, apiPostJson } from './client';

type ReverseLocation = {
  locality: string;
  address: string;
};

export function reverseLocation(latitude: number, longitude: number, signal?: AbortSignal) {
  return apiGet<ReverseLocation>('/api/laska/photo-reports/reverse-location', {
    authenticated: true,
    query: { latitude, longitude },
    signal,
  });
}

export function getSettlement(latitude: number, longitude: number, signal: AbortSignal) {
  return apiPostJson<{ settlement: string }, { latitude: number; longitude: number }>(
    '/api/location/reverse',
    { latitude, longitude },
    { authenticated: true, signal },
  );
}
