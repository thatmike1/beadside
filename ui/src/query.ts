// the one query client: main.tsx provides it to react, and the writes refresh it from outside any
// component, so a write started in one view shows in every other

import { QueryClient } from '@tanstack/react-query'

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } },
})

/** query keys, in one place so a write and a read never disagree on one */
export const keys = {
  board: ['board'] as const,
  bead: (id: string) => ['bead', id] as const,
  beads: ['bead'] as const,
  search: ['search'] as const,
  session: ['session'] as const,
  inboxState: (day: string) => ['inbox-state', day] as const,
  inboxStates: ['inbox-state'] as const,
}
