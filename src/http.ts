export type RequestHeaders =
  | HeadersInit
  | Record<string, string | number | boolean | readonly string[] | null | undefined>

export interface RequestConfig extends Omit<RequestInit, 'method' | 'body' | 'headers'> {
  baseURL?: string
  headers?: RequestHeaders
  fetch?: typeof globalThis.fetch
  /** Executes ordinary HTTP requests; SSE continues to use fetch. */
  request?: RequestFn
  /** Fetch defaults to HTTP 200–299; custom request hooks own status handling. */
  validateStatus?: (status: number) => boolean
}

export interface ApiResponse<T> {
  data: T
  status: number
  statusText: string
  headers: Headers
}

export interface HttpRequest extends Omit<RequestInit, 'headers'> {
  url: string
  method: string
  headers: Headers
  responseMediaTypes: readonly string[]
  validateStatus?: (status: number) => boolean
}

/** Receives a serialized request. Owns response decoding and HTTP status handling; errors pass through. */
export type RequestFn = (request: HttpRequest) => Promise<ApiResponse<unknown>>

export class HttpError extends Error {
  constructor(
    readonly response: ApiResponse<unknown>,
    readonly request: Pick<Request, 'url' | 'method'>
  ) {
    super(`HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}`)
    this.name = 'HttpError'
  }
}

export function mergeHeaders(...sources: (RequestHeaders | undefined)[]): Headers {
  const headers = new Headers()
  for (const source of sources) {
    const entries =
      source instanceof Headers || Array.isArray(source) ? new Headers(source).entries() : Object.entries(source ?? {})
    for (const [name, value] of entries) {
      if (value !== undefined && value !== null)
        headers.set(name, Array.isArray(value) ? value.join(', ') : String(value))
    }
  }
  return headers
}

export function mergeConfig(current: RequestConfig, update: RequestConfig): RequestConfig & { headers: Headers } {
  return { ...current, ...update, headers: mergeHeaders(current.headers, update.headers) }
}

export function requestUrl(baseURL: string | undefined, path: string): string {
  return baseURL ? `${baseURL.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}` : path
}

export function acceptsStatus(response: Response, validateStatus?: RequestConfig['validateStatus']): boolean {
  return validateStatus ? validateStatus(response.status) : response.ok
}

export async function responseData(response: Response, media?: readonly string[], method = 'GET'): Promise<unknown> {
  if (method === 'HEAD' || response.status === 204 || response.status === 205 || media?.length === 0) {
    await response.body?.cancel()
    return undefined
  }
  const actualType = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  const contentType = media
    ? actualType && media.includes(actualType)
      ? actualType
      : (media.find((type) => type === 'application/json') ?? media[0])
    : (actualType ?? 'text/plain')
  if (contentType === 'application/json' || (media === undefined && contentType.endsWith('+json'))) {
    const text = await response.text()
    if (!text) return undefined
    try {
      return JSON.parse(text) as unknown
    } catch (error) {
      // An invalid error body must not hide the HTTP status.
      if (media === undefined) return text
      throw error
    }
  }
  return contentType.startsWith('text/') ? response.text() : response.blob()
}

export function apiResponse<T>(response: Response, data: T): ApiResponse<T> {
  return { data, status: response.status, statusText: response.statusText, headers: response.headers }
}

export async function httpError(response: Response, request: Pick<Request, 'url' | 'method'>): Promise<HttpError> {
  return new HttpError(apiResponse(response, await responseData(response, undefined, request.method)), request)
}
