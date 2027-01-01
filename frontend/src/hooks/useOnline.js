import { useShop } from '../shop.js'
import { say } from '../components/Toast.jsx'

/** Lists that only change online: saved on the server, then synced back. */
export function useOnline() {
  const { sync } = useShop()
  return async (work, done) => {
    try {
      const answer = await work()
      sync.run()
      say(done)
      return answer
    } catch (error) {
      say(error.status === 0 ? 'This needs a connection' : error.message)
      return null
    }
  }
}
