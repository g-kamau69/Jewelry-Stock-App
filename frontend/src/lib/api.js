// Talks to the server. The web version is on the same address as the API. A
// phone app is not, so it is built with the API's full address.
const SERVER = (import.meta.env?.VITE_API_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  /** status 0 means the server could not be reached at all. */
  constructor(status, detail) {
    super(detail)
    this.status = status
  }
}

export const isNetwork = (error) => error instanceof ApiError && error.status === 0

function explain(body, status) {
  if (typeof body?.detail === 'string') return body.detail
  if (Array.isArray(body?.detail)) return body.detail[0]?.msg ?? 'Something is not filled in right'
  return status >= 500 ? 'The server has a problem. Try again soon' : `The server said no (${status})`
}

export function makeCall(getToken) {
  return async function call(method, path, body, { blob = false } = {}) {
    const headers = {}
    const token = getToken()
    if (token) headers.Authorization = `Bearer ${token}`
    const file = body instanceof Blob
    if (body !== undefined) headers['Content-Type'] = file ? 'application/octet-stream' : 'application/json'
    let answer
    // The free server sleeps when nobody uses it, and needs about a minute to wake.
    try {
      answer = await fetch(`${SERVER}/api/v1${path}`, {
        method,
        headers,
        body: body === undefined || file ? body : JSON.stringify(body),
        signal: AbortSignal.timeout(blob || file ? 120_000 : 90_000),
      })
      if (answer.ok) {
        if (answer.status === 204) return null
        return blob ? await answer.blob() : await answer.json()
      }
    } catch {
      throw new ApiError(0, 'No connection')
    }
    throw new ApiError(answer.status, explain(await answer.json().catch(() => null), answer.status))
  }
}
