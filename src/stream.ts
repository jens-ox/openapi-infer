/* oxlint-disable eslint/no-await-in-loop -- Stream reads and reconnect attempts run sequentially. */
export interface StreamEvent<T = unknown> {
  data: T
  event?: string
  id?: string
  retry?: number
}

export interface StreamOptions<T = unknown> {
  fetch?: typeof globalThis.fetch
  onSseError?: (error: unknown) => void
  onSseEvent?: (event: StreamEvent<T>) => void
  sseDefaultRetryDelay?: number
  sseMaxRetryAttempts?: number
  sseMaxRetryDelay?: number
  sseSleepFn?: (milliseconds: number) => Promise<void>
}

export interface StreamResult<T = unknown> {
  stream: AsyncGenerator<T, void, unknown>
}

interface StreamRequest extends StreamOptions {
  url: string
  method?: string
  body?: NonNullable<Parameters<typeof globalThis.fetch>[1]>['body']
  headers?: ConstructorParameters<typeof Headers>[0]
  signal?: AbortSignal
  credentials?: Request['credentials']
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve()
      return
    }
    const finish = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', finish)
      resolve()
    }
    const timer = setTimeout(finish, milliseconds)
    signal.addEventListener('abort', finish, { once: true })
  })
}

/** Streams JSON event data without inserting defaults or validating response models. */
export function streamEvents(options: StreamRequest): StreamResult {
  const stream = async function* (): AsyncGenerator<unknown, void, unknown> {
    const signal = options.signal ?? new AbortController().signal
    const aborted = () => signal.aborted
    let lastId: string | undefined
    let retry = options.sseDefaultRetryDelay ?? 3000
    let attempt = 0
    while (!aborted()) {
      attempt++
      try {
        const headers = new Headers(options.headers)
        headers.set('accept', 'text/event-stream')
        if (lastId) headers.set('last-event-id', lastId)
        const fetcher = options.fetch ?? globalThis.fetch
        const response = await fetcher(options.url, {
          method: options.method,
          body: options.body,
          headers,
          signal,
          credentials: options.credentials
        })
        if (!response.ok) throw new Error(`SSE request failed with HTTP ${response.status}`)
        if (response.headers.get('content-type')?.split(';')[0]?.trim() !== 'text/event-stream')
          throw new Error('SSE response has an invalid content type')
        if (!response.body) throw new Error('SSE response has no body')
        const reader = response.body.getReader()
        const cancel = () => {
          void reader.cancel().catch(() => undefined)
        }
        signal.addEventListener('abort', cancel, { once: true })
        const decoder = new TextDecoder()
        let buffer = ''
        let data: string[] = []
        let event: string | undefined
        try {
          while (!aborted()) {
            const chunk = await reader.read()
            buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
            let start = 0
            for (let i = 0; i < buffer.length; i++) {
              const char = buffer[i]
              if (char !== '\r' && char !== '\n') continue
              if (char === '\r' && i === buffer.length - 1 && !chunk.done) break
              const line = buffer.slice(start, i)
              if (char === '\r' && buffer[i + 1] === '\n') i++
              start = i + 1
              if (line === '') {
                if (data.length) {
                  const raw = data.join('\n')
                  let value: unknown
                  try {
                    value = JSON.parse(raw) as unknown
                  } catch {
                    value = raw
                  }
                  options.onSseEvent?.({ data: value, event, id: lastId, retry })
                  yield value
                }
                data = []
                event = undefined
                continue
              }
              if (line.startsWith(':')) continue
              const colon = line.indexOf(':')
              const field = colon < 0 ? line : line.slice(0, colon)
              let value = colon < 0 ? '' : line.slice(colon + 1)
              if (value.startsWith(' ')) value = value.slice(1)
              if (field === 'data') data.push(value)
              else if (field === 'event') event = value
              else if (field === 'id' && !value.includes('\0')) lastId = value
              else if (field === 'retry' && /^\d+$/.test(value) && Number.isFinite(Number(value))) retry = Number(value)
            }
            buffer = buffer.slice(start)
            if (chunk.done) return
          }
        } finally {
          signal.removeEventListener('abort', cancel)
          await reader.cancel().catch(() => undefined)
          reader.releaseLock()
        }
      } catch (error) {
        if (aborted()) return
        options.onSseError?.(error)
        if (options.sseMaxRetryAttempts !== undefined && attempt >= options.sseMaxRetryAttempts) return
        const milliseconds = Math.min(retry * 2 ** (attempt - 1), options.sseMaxRetryDelay ?? 30000)
        if (options.sseSleepFn) await options.sseSleepFn(milliseconds)
        else await delay(milliseconds, signal)
      }
    }
  }
  return { stream: stream() }
}
