const PAUSE = 500

/** Runs the work, but not twice for a double tap. The second tap would land on
 *  whatever the first one brought to the screen. */
export function createOnce(clock = () => performance.now()) {
  let freeAt = 0
  return async function once(work) {
    if (clock() < freeAt) return
    freeAt = Infinity
    try {
      await work()
    } finally {
      freeAt = clock() + PAUSE
    }
  }
}
