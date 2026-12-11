import type { AxiosInstance } from 'axios'
import type { RequestFn } from './http.js'

/** Use an Axios instance for ordinary HTTP requests, preserving its interceptors and errors. */
export function axiosTransport(instance: Pick<AxiosInstance, 'request'>): RequestFn {
  return async ({ url, method, headers, body, signal, credentials, responseMediaTypes, validateStatus }) => {
    if (credentials === 'omit') throw new TypeError('The Axios adapter does not support credentials: omit')
    const requestHeaders: Record<string, string | undefined> = Object.fromEntries(headers)
    // Override an instance's JSON default so Axios can supply the multipart boundary.
    if (body instanceof FormData) requestHeaders['content-type'] = undefined
    const responseType =
      !responseMediaTypes.length || responseMediaTypes.includes('application/json')
        ? 'json'
        : responseMediaTypes.some((media) => media.startsWith('text/'))
          ? 'text'
          : 'arraybuffer'
    const response = await instance.request<unknown>({
      url,
      method,
      headers: requestHeaders,
      data: body,
      signal: signal ?? undefined,
      responseType,
      ...(credentials === undefined ? {} : { withCredentials: credentials === 'include' }),
      ...(validateStatus === undefined ? {} : { validateStatus })
    })
    const responseHeaders = new Headers()
    for (const [name, value] of Object.entries(response.headers)) {
      if (value === undefined || value === null || value === false) continue
      for (const item of Array.isArray(value) ? value : [value]) responseHeaders.append(name, String(item))
    }
    let data = response.data
    if (
      method === 'HEAD' ||
      response.status === 204 ||
      response.status === 205 ||
      (response.status >= 200 && response.status < 300 && !responseMediaTypes.length)
    ) {
      data = undefined
    } else if (responseType === 'arraybuffer') {
      const bytes =
        data instanceof ArrayBuffer
          ? data
          : ArrayBuffer.isView(data)
            ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
            : undefined
      if (bytes === undefined) throw new TypeError('Expected a binary Axios response')
      data = new Blob([bytes], { type: responseHeaders.get('content-type') ?? '' })
    }
    return { data, status: response.status, statusText: response.statusText, headers: responseHeaders }
  }
}
