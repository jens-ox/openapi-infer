import { type AxiosAdapter, AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'
import { Client } from '../src/index.ts'
import spec from './fixtures/example.openapi.ts'
import recursiveSpec from './recursive.openapi.ts'
import referenceSpec from './references.openapi.ts'

function transport(data: unknown = [], status = 200) {
  const requests: InternalAxiosRequestConfig[] = []
  const adapter: AxiosAdapter = (config) => {
    requests.push(config)
    return Promise.resolve({ data, status, statusText: 'OK', headers: new AxiosHeaders(), config })
  }
  return { adapter, requests }
}

describe('OpenAPI client', () => {
  it('uses tags, operation IDs, encoded path parameters, and Axios configuration', async () => {
    const { adapter, requests } = transport([{ id: 'response' }])
    const client = new Client(spec, {
      adapter,
      baseURL: 'https://example.test/base/',
      withCredentials: true,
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
      url: '/api/projects/a%2Fb/messages',
      baseURL: 'https://example.test/base/',
      method: 'post',
      withCredentials: true,
      signal
    })
    expect(JSON.parse(requests[0].data as string)).toEqual(body)
    expect(requests[0].headers.get('content-type')).toBe('application/json')
    expect(requests[0].headers.get('x-client')).toBe('example')
    expect(requests[0].headers.get('x-request')).toBe('test')
  })

  it('serializes queries and leaves GET bodies empty', async () => {
    const { adapter, requests } = transport()
    const client = new Client(spec, { adapter })
    await client.web.getMessages({ path: { project_id: 'project' }, query: { source: 'web' } })
    expect(requests[0].url).toBe('/api/projects/project/messages?source=web')
    expect(requests[0].data).toBeUndefined()
  })

  it('supports Axios responses, interceptors, and configuration updates', async () => {
    const { adapter, requests } = transport('healthy')
    const client = new Client(spec, { adapter, responseStyle: 'response', baseURL: 'https://example.test' })
    client.instance.interceptors.request.use((config) => {
      config.headers.set('x-interceptor', 'yes')
      return config
    })
    client.setConfig({ headers: { 'x-frontend': 'web' }, withCredentials: true })
    const result = await client.api.getHealth()
    expect(result.data).toBe('healthy')
    expect(result.status).toBe(200)
    expect(requests[0].headers.get('x-interceptor')).toBe('yes')
    expect(client.instance.defaults.headers['x-frontend']).toBe('web')
    expect(client.getConfig()).toMatchObject({ baseURL: 'https://example.test', withCredentials: true })
  })

  it('preserves Axios errors and response interceptors', async () => {
    const client = new Client(spec, {
      adapter: (config) =>
        Promise.reject(
          new AxiosError('Conflict', 'ERR_BAD_REQUEST', config, undefined, {
            config,
            data: { detail: 'conflict' },
            status: 409,
            statusText: 'Conflict',
            headers: new AxiosHeaders()
          })
        )
    })
    let status: number | undefined
    client.instance.interceptors.response.use(undefined, (error: AxiosError) => {
      status = error.response?.status
      return Promise.reject(error)
    })
    await expect(client.api.getHealth()).rejects.toMatchObject({
      response: { status: 409, data: { detail: 'conflict' } }
    })
    expect(status).toBe(409)
  })

  it('passes response data through without inserting defaults or rejecting added fields', async () => {
    const data = [{ id: 'message', new_backend_field: 'preserved' }]
    const { adapter } = transport(data)
    const client = new Client(spec, { adapter })
    expect(await client.web.getMessages({ path: { project_id: 'project' } })).toBe(data)
  })

  it('uses FormData for uploads and Blob response types for images', async () => {
    const { adapter, requests } = transport()
    const client = new Client(spec, { adapter })
    const file = new File(['image'], 'photo.jpg', { type: 'image/jpeg' })
    await client.web.uploadFile({
      path: { folder_id: 'folder' },
      query: { project_id: 'project' },
      body: { file }
    })
    expect(requests[0].data).toBeInstanceOf(FormData)
    expect((requests[0].data as FormData).get('file')).toBe(file)
    await client.web.getFilePreview({ path: { project_id: 'project', file_id: 'file' } })
    expect(requests[1].responseType).toBe('blob')
  })

  it('returns no payload for empty responses', async () => {
    const { adapter } = transport('', 204)
    const client = new Client(recursiveSpec, { adapter })
    expect(await client.tree.deleteTree({ path: { id: 'id' } })).toBeUndefined()
  })

  it('rejects missing path values before sending a request', async () => {
    const { adapter, requests } = transport()
    const client = new Client(recursiveSpec, { adapter })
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
    const { adapter, requests } = transport(data)
    const client = new Client(referenceSpec, { adapter })
    expect(
      await client.api.getMessage({
        path: { id: 'a/b' },
        query: { labels: ['one', 'two'] },
        headers: { 'X-Tenant': 'tenant' }
      })
    ).toBe(data)
    expect(requests[0].url).toBe('/messages/a%2Fb?labels=one%7Ctwo')
    expect(requests[0].headers.get('X-Tenant')).toBe('tenant')
    expect(requests[0].responseType).toBe('json')
  })

  it('enforces required referenced parameters and bodies before sending requests', async () => {
    const { adapter, requests } = transport()
    const client = new Client(referenceSpec, { adapter })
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

  it('serializes referenced JSON bodies and preserves Axios response mode', async () => {
    const data = { id: 'message', text: 'hello' }
    const { adapter, requests } = transport(data, 201)
    const client = new Client(referenceSpec, { adapter, responseStyle: 'response' })
    const response = await client.api.postMessage({ path: { id: 'id' }, body: { text: 'hello' } })
    expect(response.data).toBe(data)
    expect(response.status).toBe(201)
    expect(JSON.parse(requests[0].data as string)).toEqual({ text: 'hello' })
    expect(requests[0].headers.getContentType()).toBe('application/json')
  })

  it('allows optional referenced bodies and returns no payload for empty responses', async () => {
    const { adapter, requests } = transport('ignored', 204)
    const client = new Client(referenceSpec, { adapter })
    expect(await client.api.optionalBody()).toBeUndefined()
    expect(requests[0].data).toBeUndefined()
    expect(await client.api.optionalBody({ body: { text: 'optional' } })).toBeUndefined()
    expect(JSON.parse(requests[1].data as string)).toEqual({ text: 'optional' })
  })

  it('uses referenced media types for form encoding and text responses', async () => {
    const { adapter, requests } = transport('accepted')
    const client = new Client(referenceSpec, { adapter })
    expect(await client.api.submitForm({ body: { text: 'hello world' } })).toBe('accepted')
    expect(requests[0].data).toBe('text=hello+world')
    expect(requests[0].headers.getContentType()).toBe('application/x-www-form-urlencoded')
    expect(requests[0].responseType).toBe('text')
  })

  it('uses referenced media types for multipart uploads and binary responses', async () => {
    const image = new Blob(['image'], { type: 'image/png' })
    const { adapter, requests } = transport(image)
    const client = new Client(referenceSpec, { adapter })
    const file = new File(['upload'], 'image.png')
    expect(await client.api.uploadFile({ body: { file } })).toBe(image)
    expect(requests[0].data).toBeInstanceOf(FormData)
    expect((requests[0].data as FormData).get('file')).toBe(file)
    expect(requests[0].responseType).toBe('blob')
  })

  it('applies operation-level overrides after resolving parameter references', async () => {
    const { adapter, requests } = transport('', 204)
    const client = new Client(referenceSpec, { adapter })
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
