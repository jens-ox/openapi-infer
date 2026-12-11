import { createServer } from 'node:http'
import axios, { AxiosError, CanceledError } from 'axios'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { axiosTransport } from '../src/axios.ts'
import { Client } from '../src/index.ts'
import spec from './references.openapi.ts'

let baseURL: string
const server = createServer((request, response) => {
  void (async () => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    const body = Buffer.concat(chunks).toString()
    if (request.url?.startsWith('/messages/')) {
      response.writeHead(201, {
        'content-type': 'application/json',
        'x-id': 'server',
        'set-cookie': ['one=1', 'two=2']
      })
      response.end(JSON.stringify({ id: request.headers['x-tenant'], ...JSON.parse(body) }))
    } else if (request.url === '/upload') {
      if (
        !request.headers['content-type']?.startsWith('multipart/form-data; boundary=') ||
        !body.includes('upload bytes')
      ) {
        response.writeHead(400).end()
        return
      }
      response.writeHead(200, { 'content-type': 'image/png' })
      response.end(Buffer.from([0, 1, 128, 255]))
    } else if (request.url === '/form') {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.end(body)
    } else if (request.url === '/optional') {
      response.writeHead(204).end()
    } else {
      response.writeHead(422, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ detail: 'invalid' }))
    }
  })().catch(() => response.writeHead(500).end())
})

beforeAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a TCP server address')
  baseURL = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  server.closeAllConnections()
  await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
})

it('uses instance defaults and interceptors and returns normalized response metadata', async () => {
  const instance = axios.create({ baseURL, headers: { 'x-tenant': 'tenant' }, withCredentials: true })
  instance.interceptors.request.use((config) => {
    expect(config.withCredentials).toBe(true)
    config.headers.set('x-tenant', 'intercepted')
    return config
  })
  instance.interceptors.response.use((response) => {
    response.data.text += '!'
    return response
  })
  const fetch = vi.fn<typeof globalThis.fetch>()
  const client = new Client(spec, { request: axiosTransport(instance), fetch, responseStyle: 'response' })
  const result = await client.api.postMessage({ path: { id: 'a/b' }, body: { text: 'hello' } })
  expect(result.data).toEqual({ id: 'intercepted', text: 'hello!' })
  expect(result.status).toBe(201)
  expect(result.headers).toBeInstanceOf(Headers)
  expect(result.headers.get('x-id')).toBe('server')
  expect(result.headers.getSetCookie()).toEqual(['one=1', 'two=2'])
  expect(fetch).not.toHaveBeenCalled()
})

it('supports multipart and binary responses even with an instance JSON header default', async () => {
  const instance = axios.create({ baseURL, headers: { 'content-type': 'application/json' } })
  const client = new Client(spec, { request: axiosTransport(instance) })
  const image = await client.api.uploadFile({ body: { file: new File(['upload bytes'], 'photo.png') } })
  expect(image).toBeInstanceOf(Blob)
  expect(image.type).toBe('image/png')
  expect([...new Uint8Array(await image.arrayBuffer())]).toEqual([0, 1, 128, 255])
})

it('handles URL-encoded bodies, text responses, and no-content responses', async () => {
  const client = new Client(spec, { request: axiosTransport(axios.create({ baseURL })) })
  expect(await client.api.submitForm({ body: { text: 'hello world' } })).toBe('text=hello+world')
  expect(await client.api.optionalBody()).toBeUndefined()
})

it('preserves Axios errors and supports validateStatus overrides', async () => {
  const instance = axios.create({ baseURL })
  const intercepted: unknown[] = []
  instance.interceptors.response.use(undefined, (error: unknown) => {
    intercepted.push(error)
    throw error
  })
  const client = new Client(spec, { request: axiosTransport(instance), responseStyle: 'response' })
  const error = await client.api.maybeMessage().catch((error: unknown) => error)
  expect(error).toBeInstanceOf(AxiosError)
  expect(error).toBe(intercepted[0])
  expect(error).toMatchObject({ response: { status: 422, data: { detail: 'invalid' } } })
  const result = await client.api.maybeMessage({ validateStatus: (status) => status === 422 })
  expect(result.status).toBe(422)
  expect(result.data).toEqual({ detail: 'invalid' })
})

it('preserves instance status policy and maps credentials and cancellation', async () => {
  const instance = axios.create({ baseURL, validateStatus: () => true })
  const credentials: unknown[] = []
  instance.interceptors.request.use((config) => {
    credentials.push(config.withCredentials)
    return config
  })
  const client = new Client(spec, { request: axiosTransport(instance), credentials: 'include' })
  expect(await client.api.maybeMessage()).toEqual({ detail: 'invalid' })
  expect(credentials).toEqual([true])
  await client.api.maybeMessage({ credentials: 'same-origin' })
  expect(credentials).toEqual([true, false])
  await expect(client.api.maybeMessage({ signal: AbortSignal.abort() })).rejects.toBeInstanceOf(CanceledError)
  await expect(client.api.maybeMessage({ credentials: 'omit' })).rejects.toThrow('does not support credentials: omit')
})
