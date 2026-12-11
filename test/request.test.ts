import { expect, expectTypeOf, it, vi } from 'vitest'
import { Client, type RequestFn } from '../src/index.ts'
import spec from './references.openapi.ts'

const response = (data: unknown) => ({
  data,
  status: 201,
  statusText: 'Created',
  headers: new Headers({ 'x-id': '1' })
})

it('passes prepared requests to the hook and preserves response inference and metadata', async () => {
  const request = vi.fn<RequestFn>(async () => response({ id: 'a/b', text: 'hello' }))
  const fetch = vi.fn<typeof globalThis.fetch>()
  const signal = new AbortController().signal
  const validateStatus = (status: number) => status === 201
  const client = new Client(spec, {
    request,
    fetch,
    baseURL: 'https://example.test/base',
    headers: { 'x-client': 'default' },
    credentials: 'include',
    responseStyle: 'response'
  })
  const result = await client.api.postMessage({
    path: { id: 'a/b' },
    body: { text: 'hello' },
    headers: { 'x-call': 'override' },
    signal,
    validateStatus
  })
  expect(result).toEqual(response({ id: 'a/b', text: 'hello' }))
  expectTypeOf(result.data).toEqualTypeOf<{ id: string; text: string }>()
  expect(request).toHaveBeenCalledWith({
    url: 'https://example.test/base/messages/a%2Fb',
    method: 'POST',
    headers: new Headers({ 'x-client': 'default', 'x-call': 'override', 'content-type': 'application/json' }),
    body: '{"text":"hello"}',
    signal,
    credentials: 'include',
    responseMediaTypes: ['application/json'],
    validateStatus
  })
  expect(fetch).not.toHaveBeenCalled()
})

it('supports call overrides, setConfig, data-only results, and returning to fetch', async () => {
  const first = vi.fn<RequestFn>(async () => response({ id: 'first', text: 'first' }))
  const second = vi.fn<RequestFn>(async () => response({ id: 'second', text: 'second' }))
  const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json({ id: 'fetch', text: 'fetch' }))
  const client = new Client(spec, { request: first, fetch })
  expect(await client.api.maybeMessage()).toEqual({ id: 'first', text: 'first' })
  expect(await client.api.maybeMessage({ request: second })).toEqual({ id: 'second', text: 'second' })
  expect(client.getConfig().request).toBe(first)
  client.setConfig({ request: second })
  expect(await client.api.maybeMessage()).toEqual({ id: 'second', text: 'second' })
  expect(await client.api.maybeMessage({ request: undefined })).toEqual({ id: 'fetch', text: 'fetch' })
  expect(fetch.mock.calls[0][1]).not.toHaveProperty('request')
})

it('lets the hook own status handling and passes its errors through unchanged', async () => {
  const error = new Error('transport failed')
  const client = new Client(spec, {
    request: async () => {
      throw error
    }
  })
  await expect(client.api.maybeMessage()).rejects.toBe(error)
  client.setConfig({ request: async () => ({ ...response({ id: 'accepted', text: 'accepted' }), status: 409 }) })
  expect(await client.api.maybeMessage()).toEqual({ id: 'accepted', text: 'accepted' })
})

it('keeps SSE on fetch even when a request hook is configured', async () => {
  const request = vi.fn<RequestFn>()
  const fetch = vi.fn<typeof globalThis.fetch>(async (_url, init) => {
    expect(init).not.toHaveProperty('request')
    expect(init).not.toHaveProperty('responseMediaTypes')
    return new Response('data: {"id":"event","text":"hello"}\n\n', {
      headers: { 'content-type': 'text/event-stream' }
    })
  })
  const client = new Client(spec, { request, fetch })
  const { stream } = await client.api.events()
  const values = []
  for await (const value of stream) values.push(value)
  expect(values).toEqual([{ id: 'event', text: 'hello' }])
  expect(fetch).toHaveBeenCalledOnce()
  expect(request).not.toHaveBeenCalled()
})
