// The API base is supplied at build time. Never fall back to the page origin.
const deny = () => { throw new Error('FINANCIAL_TRANSPORT_HOLD') }
const post = /^\/api\/(?:auth\/financial\/(?:login|recover|refresh|logout|proof)|wallet\/topup\/payos\/session)$/
const get = /^\/api\/wallet\/topup\/payos\/status\?request_id=[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
export function createFinancialTransport(base, send) {
  return async (path, options) => {
    if (typeof base !== 'string' || typeof path !== 'string' ||
        typeof send !== 'function' || !/^https:\/\/[a-z0-9.-]+(?:\/api)?\/?$/.test(base)) deny()
    const {origin, hostname} = new URL(base)
    if (!hostname.includes('.') || hostname.split('.').some(part =>
      !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(part)) ||
      ![origin, origin+'/', origin+'/api', origin+'/api/'].includes(base)) deny()
    if (!(options?.method === 'POST' && post.test(path) ||
          options?.method === 'GET' && get.test(path))) deny()
    const response = await send(origin + path, {
      ...options, mode:'cors', credentials:'omit', redirect:'error',
      cache:'no-store', referrerPolicy:'no-referrer'
    })
    if (response.redirected || response.ok &&
        !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) deny()
    return response
  }
}
export const financialTransport = createFinancialTransport(
  import.meta.env?.VITE_API_BASE_URL, (...args) => globalThis.fetch(...args)
)
