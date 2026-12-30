import { inject, pageview } from '@vercel/analytics'
import { read, write } from './storage'

// The screens worth counting. Gem Finder is one page, so each is reported as
// a page view of its own.
type Screen = '/settings' | '/top' | '/place' | '/saved' | '/compare'

const seen = new Set<Screen>()

// Only the screen's name is sent. The address also holds the visitor's
// settings and open place, which stay in the browser.
export function withoutDetails(url: string) {
  const { origin, pathname } = new URL(url)
  return origin + pathname
}

// Opening the site with ?count=off stops counting this browser, and ?count=on
// starts again.
function counted() {
  const choice = new URLSearchParams(location.search).get('count')
  if (choice === 'off' || choice === 'on') write('count', choice)
  return (choice ?? read('count')) !== 'off'
}

export function startAnalytics() {
  if (!counted()) return
  inject({
    // Every settings change adds to the history, so views are sent by hand.
    disableAutoTrack: true,
    beforeSend: (event) => ({ ...event, url: withoutDetails(event.url) }),
  })
  const today = new Date().toDateString()
  const first = read('first-visit')
  if (!first) write('first-visit', today)
  pageview({ path: first && first !== today ? '/returning' : '/' })
}

// Counts a screen the first time it is opened in each visit.
export function viewed(screen: Screen) {
  if (seen.has(screen)) return
  seen.add(screen)
  pageview({ path: screen })
}
