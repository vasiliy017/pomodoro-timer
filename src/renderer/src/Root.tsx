import type { RitualView } from '@shared/ritual'
import { App } from './App'
import { InvitationScreen } from './screens/InvitationScreen'
import { SunsetScreen } from './screens/SunsetScreen'

/** Picks what this window shows: a ritual screen when its URL names one, the timer otherwise. */
export function Root({ view }: { view: RitualView | null }) {
  switch (view) {
    case 'invitation':
      return <InvitationScreen />
    case 'sunset':
      return <SunsetScreen />
    case null:
      return <App />
  }
}
