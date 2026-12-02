import { QueryClient } from '@tanstack/react-query';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      // One retry is enough on a phone; errors then reach the screen with their reference.
      // networkMode 'always': when the phone goes offline, requests fail and the screen says so,
      // instead of pausing on "Loading…" and silently sending answers later (M4 spec: no queueing).
      queries: { retry: 1, staleTime: 30_000, networkMode: 'always' },
      mutations: { networkMode: 'always' },
    },
  });
}
