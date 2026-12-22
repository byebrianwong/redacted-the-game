/**
 * Runs one fetch at a time, with two ways to ask for one.
 *
 * - `poll` is the regular check. If a fetch is already running, it does nothing.
 * - `refresh` is for when something has just changed. If a fetch is already
 *   running, that fetch may have started before the change, so its answer may be
 *   out of date. `refresh` then runs one more fetch right after it.
 *
 * `fetchOnce` must handle its own errors.
 */
export function createRefresher(fetchOnce: () => Promise<void>) {
  let busy = false
  let again = false

  const poll = async () => {
    if (busy) return
    busy = true
    try {
      do {
        again = false
        await fetchOnce()
      } while (again)
    } finally {
      busy = false
    }
  }

  const refresh = async () => {
    if (busy) {
      again = true
      return
    }
    await poll()
  }

  return { poll, refresh }
}
