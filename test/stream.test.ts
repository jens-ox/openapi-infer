import { describe, expect, it } from 'vitest'
import { Client } from '../src/index.ts'
import { streamEvents } from '../src/stream.ts'
import spec from './fixtures/example.openapi.ts'
import referenceSpec from './references.openapi.ts'

async function collect<T>(stream: AsyncIterable<T>) {
  const values: T[] = []
  for await (const value of stream) values.push(value)
  return values
}

const eventResponse = (chunks: Uint8Array[]) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk)
        controller.close()
      }
    }),
    { headers: { 'content-type': 'text/event-stream' } }
  )
const bytes = (text: string) => new TextEncoder().encode(text)

describe('server-sent events', () => {
  it('detects referenced event responses and streams their payloads', async () => {
    const client = new Client(referenceSpec, { baseURL: 'https://example.test' })
    const events: unknown[] = []
    const { stream } = await client.api.events({
      fetch: (url) => {
        expect(url).toBe('https://example.test/events')
        return Promise.resolve(eventResponse([bytes('data: {"id":"message","text":"hello"}\n\n')]))
      },
      onSseEvent: (event) => events.push(event.data)
    })
    expect(await collect(stream)).toEqual([{ id: 'message', text: 'hello' }])
    expect(events).toEqual([{ id: 'message', text: 'hello' }])
  })

  it('handles UTF-8, CRLF boundaries, multiline data, comments, IDs, and retries', async () => {
    const source = bytes(
      ': keepalive\r\nid: 7\r\nretry: 12\r\nevent: update\r\ndata: {"value":\r\ndata: "café"}\r\n\r\ndata: {"value":2}\n\n'
    )
    const events: unknown[] = []
    const { stream } = streamEvents({
      url: 'https://example.test/events',
      fetch: () => Promise.resolve(eventResponse(Array.from(source, (byte) => Uint8Array.of(byte)))),
      onSseEvent: (event) => events.push(event)
    })
    expect(await collect(stream)).toEqual([{ value: 'café' }, { value: 2 }])
    expect(events[0]).toEqual({ data: { value: 'café' }, event: 'update', id: '7', retry: 12 })
  })

  it('infers job event payloads and forwards the configured URL, headers, and credentials', async () => {
    let request: { url: unknown; init?: RequestInit } | undefined
    const client = new Client(spec, {
      baseURL: 'https://example.test/base/',
      withCredentials: true,
      headers: { 'x-client': 'jobs' }
    })
    const signal = new AbortController().signal
    const { stream } = await client.jobs.jobEvents({
      query: { job_id: 'a/b' },
      signal,
      fetch: (url, init) => {
        request = { url, init }
        return Promise.resolve(eventResponse([bytes('data: {"event_type":"status","status":"running"}\n\n')]))
      }
    })
    expect(await collect(stream)).toEqual([{ event_type: 'status', status: 'running' }])
    expect(request?.url).toBe('https://example.test/base/api/jobs/events?job_id=a%2Fb')
    expect(request?.init).toMatchObject({ method: 'GET', signal, credentials: 'include' })
    expect(new Headers(request?.init?.headers).get('x-client')).toBe('jobs')
  })

  it('reconnects after transport errors and resumes with Last-Event-ID', async () => {
    let attempts = 0
    const delays: number[] = []
    const errors: unknown[] = []
    const { stream } = streamEvents({
      url: 'https://example.test/events',
      sseMaxRetryAttempts: 2,
      sseSleepFn: (delay) => {
        delays.push(delay)
        return Promise.resolve()
      },
      onSseError: (error) => errors.push(error),
      fetch: (_url, init) => {
        attempts++
        if (attempts === 1) {
          let reads = 0
          return Promise.resolve(
            new Response(
              new ReadableStream({
                pull(controller) {
                  if (reads++ === 0) controller.enqueue(bytes('id: 42\nretry: 5\ndata: 1\n\n'))
                  else controller.error(new Error('Disconnected'))
                }
              }),
              { headers: { 'content-type': 'text/event-stream' } }
            )
          )
        }
        expect(new Headers(init?.headers).get('last-event-id')).toBe('42')
        return Promise.resolve(eventResponse([bytes('data: 2\n\n')]))
      }
    })
    expect(await collect(stream)).toEqual([1, 2])
    expect(delays).toEqual([5])
    expect(errors).toHaveLength(1)
  })

  it('bounds retries and reports HTTP failures', async () => {
    const errors: unknown[] = []
    const delays: number[] = []
    const { stream } = streamEvents({
      url: 'https://example.test/events',
      sseMaxRetryAttempts: 3,
      sseDefaultRetryDelay: 10,
      sseMaxRetryDelay: 15,
      sseSleepFn: (delay) => {
        delays.push(delay)
        return Promise.resolve()
      },
      onSseError: (error) => errors.push(error),
      fetch: () => Promise.resolve(new Response(null, { status: 503 }))
    })
    expect(await collect(stream)).toEqual([])
    expect(errors).toHaveLength(3)
    expect(String(errors[0])).toContain('HTTP 503')
    expect(delays).toEqual([10, 15])
  })

  it('cancels a pending read when aborted', async () => {
    const controller = new AbortController()
    let canceled = false
    const { stream } = streamEvents({
      url: 'https://example.test/events',
      signal: controller.signal,
      fetch: () =>
        Promise.resolve(
          new Response(
            new ReadableStream({
              start(stream) {
                stream.enqueue(bytes(': connected\n'))
              },
              cancel() {
                canceled = true
              }
            }),
            { headers: { 'content-type': 'text/event-stream' } }
          )
        )
    })
    const pending = stream.next()
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    expect(await pending).toEqual({ done: true, value: undefined })
    expect(canceled).toBe(true)
  })
})
