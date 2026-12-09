import { afterEach, describe, expect, it, vi } from 'vitest'
import { Client, HttpError } from '../src/index.ts'
import spec from './fixtures/example.openapi.ts'
import recursiveSpec from './recursive.openapi.ts'
import referenceSpec from './references.openapi.ts'

function transport(
  data: unknown = [],
  status = 200,
  contentType = data instanceof Blob ? data.type || 'application/octet-stream' : 'application/json'
) {
  const requests: (RequestInit & { url: string; headers: Headers })[] = []
  const fetch: typeof globalThis.fetch = async (url, init) => {
    requests.push({ ...init, url: String(url), headers: new Headers(init?.headers) })
    const body =
      status === 204 || status === 205
        ? null
        : data instanceof Blob
          ? data
          : contentType === 'application/json'
            ? JSON.stringify(data)
            : String(data)
    return new Response(body, { status, headers: { 'content-type': contentType, 'x-response': 'test' } })
  }
  return { fetch, requests }
}

afterEach(() => vi.unstubAllGlobals())

describe('OpenAPI client', () => {
  it('uses tags, operation IDs, encoded path parameters, and fetch configuration', async () => {
    const { fetch, requests } = transport([{ id: 'response' }])
    const client = new Client(spec, {
      fetch,
      baseURL: 'https://example.test/base/',
      credentials: 'include',
      headers: { 'x-client': 'example' }
    })
    const signal = new AbortController().signal
    const body = { kind: 'text', message_id: 'message', content: 'hello' } as const
    const result = await client.web.postMessage({
      path: { project_id: 'a/b' },
      body,
      signal,
      headers: { 'x-request': 'test' }
    })
    expect(result).toEqual([{ id: 'response' }])
    expect(requests[0]).toMatchObject({
      url: 'https://example.test/base/api/projects/a%2Fb/messages',
      method: 'POST',
      credentials: 'include',
      signal
    })
    expect(JSON.parse(requests[0].body as string)).toEqual(body)
    expect(requests[0].headers.get('content-type')).toBe('application/json')
    expect(requests[0].headers.get('x-client')).toBe('example')
    expect(requests[0].headers.get('x-request')).toBe('test')
  })

  it('serializes queries and leaves GET bodies empty', async () => {
    const { fetch, requests } = transport()
    const client = new Client(spec, { fetch })
    await client.web.getMessages({ path: { project_id: 'project' }, query: { source: 'web' } })
    expect(requests[0].url).toBe('/api/projects/project/messages?source=web')
    expect(requests[0].body).toBeUndefined()
  })

  it('supports response metadata, wrapped fetch, and configuration updates', async () => {
    const { fetch, requests } = transport('healthy')
    const wrapped: typeof fetch = (url, init) => {
      const headers = new Headers(init?.headers)
      headers.set('x-wrapper', 'yes')
      return fetch(url, { ...init, headers })
    }
    const client = new Client(spec, {
      fetch: wrapped,
      responseStyle: 'response',
      baseURL: 'https://example.test',
      headers: { 'x-client': 'test' }
    })
    client.setConfig({ headers: { 'x-frontend': 'web' }, credentials: 'include' })
    const result = await client.api.getHealth()
    expect(result.data).toBe('healthy')
    expect(result.status).toBe(200)
    expect(result.headers.get('x-response')).toBe('test')
    expect(requests[0].headers.get('x-wrapper')).toBe('yes')
    expect(requests[0].headers.get('x-client')).toBe('test')
    expect(requests[0].headers.get('x-frontend')).toBe('web')
    expect(client.getConfig()).toMatchObject({ baseURL: 'https://example.test', credentials: 'include' })
    const headers = client.getConfig().headers as Headers
    headers.set('x-client', 'changed')
    expect(new Headers(client.getConfig().headers as Headers).get('x-client')).toBe('test')
  })

  it('throws HttpError with the parsed error body and request metadata', async () => {
    const { fetch } = transport({ detail: 'conflict' }, 409)
    const client = new Client(spec, { fetch, baseURL: 'https://example.test' })
    const error = await client.api.getHealth().catch((error: unknown) => error)
    expect(error).toBeInstanceOf(HttpError)
    expect(error).toMatchObject({
      name: 'HttpError',
      response: { status: 409, data: { detail: 'conflict' } },
      request: { url: 'https://example.test/api/health', method: 'GET' }
    })
  })

  it('uses global fetch by default and supports per-request overrides', async () => {
    const defaults = transport('default')
    const override = transport('override')
    vi.stubGlobal('fetch', defaults.fetch)
    const client = new Client(spec, { baseURL: '/app/', credentials: 'include' })
    expect(await client.api.getHealth()).toBe('default')
    expect(await client.api.getHealth({ fetch: override.fetch, baseURL: '/other', credentials: 'omit' })).toBe(
      'override'
    )
    expect(defaults.requests[0].url).toBe('/app/api/health')
    expect(override.requests[0]).toMatchObject({ url: '/other/api/health', credentials: 'omit' })
    expect(await client.api.getHealth()).toBe('default')
  })

  it('passes native request options to fetch', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => Response.json([]))
    const client = new Client(spec, { fetch, baseURL: 'https://example.test', cache: 'no-store' })
    const signal = new AbortController().signal
    await client.web.getMessages({
      path: { project_id: 'project' },
      query: { source: 'web' },
      headers: [['x-request', 'yes']],
      signal,
      redirect: 'error'
    })
    expect(fetch).toHaveBeenCalledWith(
      'https://example.test/api/projects/project/messages?source=web',
      expect.objectContaining({
        method: 'GET',
        cache: 'no-store',
        redirect: 'error',
        signal,
        headers: new Headers({ 'x-request': 'yes' })
      })
    )
  })

  it('allows callers to accept HTTP failures explicitly', async () => {
    const { fetch } = transport({ detail: 'unauthorized' }, 401)
    const client = new Client(spec, { fetch, responseStyle: 'response' })
    await expect(client.api.getHealth()).rejects.toBeInstanceOf(HttpError)
    const response = await client.api.getHealth({ validateStatus: () => true })
    expect(response.status).toBe(401)
    expect(response.data).toEqual({ detail: 'unauthorized' })
    client.setConfig({ validateStatus: () => true })
    expect((await client.api.getHealth()).status).toBe(401)
    await expect(client.api.getHealth({ validateStatus: (status) => status === 200 })).rejects.toBeInstanceOf(HttpError)
  })

  it.each([
    ['application/problem+json; charset=utf-8', '{"detail":"invalid"}', { detail: 'invalid' }],
    ['application/json', 'invalid JSON', 'invalid JSON'],
    ['application/json', '', undefined],
    ['text/html', '<p>Unavailable</p>', '<p>Unavailable</p>']
  ])('preserves HTTP failures with a %s body', async (contentType, body, data) => {
    const client = new Client(spec, {
      fetch: async () =>
        new Response(body as string, { status: 503, headers: { 'content-type': contentType as string } })
    })
    await expect(client.api.getHealth()).rejects.toMatchObject({ response: { status: 503, data } })
  })

  it('preserves network errors from fetch', async () => {
    const failure = new TypeError('Network failed')
    const client = new Client(spec, {
      fetch: async () => {
        throw failure
      }
    })
    await expect(client.api.getHealth()).rejects.toBe(failure)
  })

  it('preserves JSON null and HTTP 202 response metadata', async () => {
    const { fetch } = transport(null, 202)
    const client = new Client(referenceSpec, { fetch, responseStyle: 'response' })
    const response = await client.api.maybeMessage()
    expect(response.data).toBeNull()
    expect(response.status).toBe(202)
  })

  it('uses the declared JSON media type when the content-type header is absent', async () => {
    const client = new Client(referenceSpec, {
      fetch: async () => new Response(new TextEncoder().encode('{"id":"message","text":"hello"}'))
    })
    expect(await client.api.maybeMessage()).toEqual({ id: 'message', text: 'hello' })
  })

  it('rejects malformed successful JSON responses', async () => {
    const client = new Client(referenceSpec, {
      fetch: async () => new Response('invalid', { headers: { 'content-type': 'application/json' } })
    })
    await expect(client.api.maybeMessage()).rejects.toBeInstanceOf(SyntaxError)
  })

  it('merges case-insensitive headers without mutating defaults', async () => {
    const { fetch, requests } = transport({ id: 'message', text: 'hello' })
    const headers = new Headers({ 'X-Tenant': 'default', 'X-Client': 'test' })
    const client = new Client(referenceSpec, { fetch, headers })
    headers.set('X-Client', 'changed')
    await client.api.getMessage({ path: { id: 'id' }, query: { labels: [] }, headers: { 'X-Tenant': 'override' } })
    expect(requests[0].headers.get('x-tenant')).toBe('override')
    expect(requests[0].headers.get('x-client')).toBe('test')
  })

  it('passes response data through without inserting defaults or rejecting added fields', async () => {
    const data = [{ id: 'message', new_backend_field: 'preserved' }]
    const { fetch } = transport(data)
    const client = new Client(spec, { fetch })
    expect(await client.web.getMessages({ path: { project_id: 'project' } })).toEqual(data)
  })

  it('serializes multipart uploads', async () => {
    const { fetch, requests } = transport()
    const client = new Client(spec, { fetch })
    const file = new File(['image'], 'photo.jpg', { type: 'image/jpeg' })
    await client.web.uploadFile({
      path: { folder_id: 'folder' },
      query: { project_id: 'project' },
      body: { file }
    })
    expect(requests[0].body).toBeInstanceOf(FormData)
    expect((requests[0].body as FormData).get('file')).toBe(file)
  })

  it('returns no payload for empty responses', async () => {
    const { fetch } = transport('', 204)
    const client = new Client(recursiveSpec, { fetch })
    expect(await client.tree.deleteTree({ path: { id: 'id' } })).toBeUndefined()
  })

  it('rejects missing path values before sending a request', async () => {
    const { fetch, requests } = transport()
    const client = new Client(recursiveSpec, { fetch })
    // @ts-expect-error Exercise runtime callers that bypass static checks.
    await expect(client.tree.getTree({ path: {} })).rejects.toThrow('Missing path parameter: id')
    expect(requests).toHaveLength(0)
  })

  it('exposes tag aliases, enum values, and model types without a runtime model registry', () => {
    const client = new Client(recursiveSpec)
    expect(client.tree.getTree).toBe(client.read.getTree)
    expect(client.enums.Color).toEqual({ RED: 'r', GREEN: 'g' })
    expect(Object.isFrozen(client.enums.Color)).toBe(true)
    expect(() => client.types).toThrow('available only in TypeScript type queries')
    const actual = new Client(spec)
    expect(actual.enums.Language.DE_DE).toBe('de-DE')
    expect(actual.enums.Category.COFFEE).toBe('café')
    expect(actual['job-admin'].jobAdminResetJob).toBeTypeOf('function')
  })

  it('rejects reserved tags, ambiguous operations, and enum name collisions', () => {
    expect(() => new Client({ paths: { '/a': { get: { operationId: 'read', tags: ['types'] } } } })).toThrow(
      'Reserved API tag'
    )
    expect(
      () =>
        new Client({
          paths: {
            '/a': { get: { operationId: 'get_value' } },
            '/b': { get: { operationId: 'getValue' } }
          }
        })
    ).toThrow('Duplicate API operation')
    expect(() => new Client({ paths: {}, components: { schemas: { E: { enum: ['a-b', 'a_b'] } } } })).toThrow(
      'duplicate member names'
    )
  })
})

describe('reusable OpenAPI components', () => {
  it('resolves path, query, header, and response references, including chains', async () => {
    const data = { id: 'message', text: 'hello' }
    const { fetch, requests } = transport(data)
    const client = new Client(referenceSpec, { fetch })
    expect(
      await client.api.getMessage({
        path: { id: 'a/b' },
        query: { labels: ['one', 'two'] },
        headers: { 'X-Tenant': 'tenant' }
      })
    ).toEqual(data)
    expect(requests[0].url).toBe('/messages/a%2Fb?labels=one%7Ctwo')
    expect(requests[0].headers.get('X-Tenant')).toBe('tenant')
  })

  it('enforces required referenced parameters and bodies before sending requests', async () => {
    const { fetch, requests } = transport()
    const client = new Client(referenceSpec, { fetch })
    // @ts-expect-error Exercise runtime validation of a referenced path parameter.
    await expect(client.api.getMessage({ query: { labels: [] }, headers: { 'X-Tenant': 'tenant' } })).rejects.toThrow(
      'Missing path parameter: id'
    )
    // @ts-expect-error Exercise runtime validation of a referenced query parameter.
    await expect(client.api.getMessage({ path: { id: 'id' }, headers: { 'X-Tenant': 'tenant' } })).rejects.toThrow(
      'Missing query parameter: labels'
    )
    // @ts-expect-error Exercise runtime validation of a referenced header parameter.
    await expect(client.api.getMessage({ path: { id: 'id' }, query: { labels: [] } })).rejects.toThrow(
      'Missing header parameter: X-Tenant'
    )
    // @ts-expect-error Exercise runtime validation of a required referenced body.
    await expect(client.api.postMessage({ path: { id: 'id' } })).rejects.toThrow('Missing request body: post_message')
    expect(requests).toHaveLength(0)
  })

  it('serializes referenced JSON bodies and preserves response mode', async () => {
    const data = { id: 'message', text: 'hello' }
    const { fetch, requests } = transport(data, 201)
    const client = new Client(referenceSpec, { fetch, responseStyle: 'response' })
    const response = await client.api.postMessage({ path: { id: 'id' }, body: { text: 'hello' } })
    expect(response.data).toEqual(data)
    expect(response.status).toBe(201)
    expect(JSON.parse(requests[0].body as string)).toEqual({ text: 'hello' })
    expect(requests[0].headers.get('content-type')).toBe('application/json')
  })

  it('allows optional referenced bodies and returns no payload for empty responses', async () => {
    const { fetch, requests } = transport('ignored', 204)
    const client = new Client(referenceSpec, { fetch })
    expect(await client.api.optionalBody()).toBeUndefined()
    expect(requests[0].body).toBeUndefined()
    expect(await client.api.optionalBody({ body: { text: 'optional' } })).toBeUndefined()
    expect(JSON.parse(requests[1].body as string)).toEqual({ text: 'optional' })
  })

  it('uses referenced media types for form encoding and text responses', async () => {
    const { fetch, requests } = transport('accepted', 200, 'text/plain')
    const client = new Client(referenceSpec, { fetch })
    expect(await client.api.submitForm({ body: { text: 'hello world' } })).toBe('accepted')
    expect(requests[0].body).toBe('text=hello+world')
    expect(requests[0].headers.get('content-type')).toBe('application/x-www-form-urlencoded')
  })

  it('uses referenced media types for multipart uploads and binary responses', async () => {
    const image = new Blob(['image'], { type: 'image/png' })
    const { fetch, requests } = transport(image)
    const client = new Client(referenceSpec, { fetch })
    const file = new File(['upload'], 'image.png')
    expect(await client.api.uploadFile({ body: { file } })).toEqual(image)
    expect(requests[0].body).toBeInstanceOf(FormData)
    expect((requests[0].body as FormData).get('file')).toBe(file)
  })

  it('applies operation-level overrides after resolving parameter references', async () => {
    const { fetch, requests } = transport('', 204)
    const client = new Client(referenceSpec, { fetch })
    await client.api.optionalLimit()
    await client.api.optionalLimit({ query: { limit: 'recent' } })
    // @ts-expect-error Exercise the referenced operation parameter's runtime requiredness.
    await expect(client.api.requiredLimit()).rejects.toThrow('Missing query parameter: limit')
    await client.api.requiredLimit({ query: { limit: 42 } })
    expect(requests.map((request) => request.url)).toEqual([
      '/override',
      '/override?limit=recent',
      '/override-required?limit=42'
    ])
  })

  it.each(['parameters', 'requestBodies', 'responses'] as const)(
    'rejects invalid %s references at construction',
    (kind) => {
      const create = (ref: string, entries: Record<string, unknown> = {}) =>
        new Client({
          paths: {
            '/invalid': {
              post: {
                operationId: 'invalid',
                parameters: kind === 'parameters' ? [{ $ref: ref }] : [],
                requestBody: kind === 'requestBodies' ? { $ref: ref } : undefined,
                responses: { '200': kind === 'responses' ? { $ref: ref } : { description: 'ok' } }
              }
            }
          },
          components: { ...referenceSpec.components, [kind]: entries }
        })
      const ref = `#/components/${kind}/Missing`
      expect(() => create(ref)).toThrow(`Unresolved ${kind} reference: ${ref}`)
      expect(() => create(ref, { Missing: null })).toThrow(`Unresolved ${kind} reference: ${ref}`)
      expect(() => create(`#/components/${kind}/toString`)).toThrow('Unresolved')
      expect(() => create(`./components.json#/${kind}/Shared`)).toThrow(`Unsupported ${kind} reference`)
      const first = `#/components/${kind}/First`
      const second = `#/components/${kind}/Second`
      expect(() => create(first, { First: { $ref: second }, Second: { $ref: first } })).toThrow(
        `Circular ${kind} reference: ${first}`
      )
    }
  )
})
