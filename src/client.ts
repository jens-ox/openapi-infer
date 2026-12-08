import axios, { AxiosHeaders, type AxiosRequestConfig, type RawAxiosHeaders } from 'axios'
import { type StreamOptions, streamEvents } from './stream.js'
import type { ApiClient, ClientOptions, OpenAPISpec, ResponseStyle } from './types.js'

const methods = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'])
const reserved = new Set([
  'types',
  'enums',
  'instance',
  'setConfig',
  'getConfig',
  'constructor',
  '__proto__',
  'prototype'
])
const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const enumName = (value: string | number) => {
  const name =
    String(value)
      .replace(/[^a-zA-Z0-9_]/g, '_')
      .toUpperCase() || '_'
  return /^\d/.test(name) ? `_${name}` : name
}

function enums(spec: OpenAPISpec): Record<string, unknown> {
  const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  for (const [name, schema] of Object.entries(spec.components?.schemas ?? {})) {
    if (!record(schema) || !Array.isArray(schema.enum)) continue
    const values: unknown[] = schema.enum
    if (!values.every((value): value is string | number => typeof value === 'string' || typeof value === 'number'))
      continue
    const names: unknown = schema['x-enum-varnames']
    if (
      names !== undefined &&
      (!Array.isArray(names) || names.length !== values.length || !names.every((value) => typeof value === 'string'))
    ) {
      throw new Error(`Enum ${name} has invalid x-enum-varnames`)
    }
    const entries = values.map(
      (value, i) => [enumName(Array.isArray(names) ? String(names[i]) : value), value] as const
    )
    if (new Set(entries.map(([key]) => key)).size !== entries.length)
      throw new Error(`Enum ${name} has duplicate member names`)
    result[name] = Object.freeze(Object.fromEntries(entries))
  }
  return Object.freeze(result)
}

interface Parameter {
  name: string
  in: string
  required?: boolean
  style?: string
  explode?: boolean
}

function resolveReference(
  value: unknown,
  spec: OpenAPISpec,
  kind: 'parameters' | 'requestBodies' | 'responses'
): unknown {
  const prefix = `#/components/${kind}/`
  const seen = new Set<string>()
  while (record(value) && Object.hasOwn(value, '$ref')) {
    const ref = value.$ref
    if (typeof ref !== 'string' || !ref.startsWith(prefix))
      throw new Error(`Unsupported ${kind} reference: ${String(ref)}`)
    if (seen.has(ref)) throw new Error(`Circular ${kind} reference: ${ref}`)
    seen.add(ref)
    const components = spec.components?.[kind]
    const name = ref.slice(prefix.length)
    if (!components || !Object.hasOwn(components, name) || !record(components[name]) || Array.isArray(components[name]))
      throw new Error(`Unresolved ${kind} reference: ${ref}`)
    value = components[name]
  }
  return value
}

function scalar(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  throw new TypeError('Parameter values must be strings, numbers, or booleans')
}
type RequestOptions = Omit<AxiosRequestConfig, 'url' | 'method' | 'data' | 'params' | 'signal'> &
  StreamOptions & {
    signal?: AbortSignal
    path?: Record<string, unknown>
    query?: Record<string, unknown>
    body?: unknown
    credentials?: Request['credentials']
  }

function parameters(
  spec: OpenAPISpec,
  pathItem: Record<string, unknown>,
  operation: Record<string, unknown>
): Parameter[] {
  const merged = new Map<string, Parameter>()
  for (const item of [pathItem.parameters, operation.parameters]) {
    if (!Array.isArray(item)) continue
    for (const entry of item as unknown[]) {
      const value = resolveReference(entry, spec, 'parameters')
      if (!record(value) || typeof value.name !== 'string' || typeof value.in !== 'string') continue
      merged.set(`${value.in}:${value.name}`, value as unknown as Parameter)
    }
  }
  return [...merged.values()]
}

function queryString(query: Record<string, unknown>, params: Parameter[]): string {
  const result = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue
    const parameter = params.find((p) => p.in === 'query' && p.name === key)
    const serialization = parameter?.style ?? 'form'
    const explode = parameter?.explode ?? serialization === 'form'
    if (record(value) && !Array.isArray(value)) {
      if (serialization === 'deepObject')
        for (const [name, item] of Object.entries(value)) result.append(`${key}[${name}]`, String(item))
      else if (serialization === 'form' && explode)
        for (const [name, item] of Object.entries(value)) result.append(name, String(item))
      else if (serialization === 'form')
        result.append(
          key,
          Object.entries(value)
            .flatMap(([name, item]) => [name, String(item)])
            .join(',')
        )
      else throw new Error(`Unsupported query parameter style: ${serialization}`)
    } else if (Array.isArray(value)) {
      const items = (value as unknown[]).map(String)
      if (serialization === 'form' && explode) for (const item of items) result.append(key, item)
      else if (['form', 'spaceDelimited', 'pipeDelimited'].includes(serialization))
        result.append(
          key,
          items.join(serialization === 'spaceDelimited' ? ' ' : serialization === 'pipeDelimited' ? '|' : ',')
        )
      else throw new Error(`Unsupported query parameter style: ${serialization}`)
    } else result.append(key, scalar(value))
  }
  return result.size ? `?${result}` : ''
}

function requestBody(body: unknown, content: Record<string, unknown> | undefined, headers: AxiosHeaders): unknown {
  if (body === undefined) return undefined
  if (content?.['application/json']) {
    headers.setContentType('application/json')
    return body
  }
  if (content?.['application/x-www-form-urlencoded'] && record(body)) {
    headers.setContentType('application/x-www-form-urlencoded')
    return queryString(body, []).slice(1)
  }
  if (content?.['multipart/form-data'] && record(body)) {
    const form = new FormData()
    for (const [name, value] of Object.entries(body)) {
      for (const item of Array.isArray(value) ? (value as unknown[]) : [value]) {
        if (item === undefined || item === null) continue
        form.append(name, item instanceof Blob ? item : scalar(item))
      }
    }
    headers.delete('content-type')
    return form
  }
  throw new Error('Unsupported request body media type')
}

class RuntimeClient {
  readonly enums: Record<string, unknown>
  readonly instance
  private config: AxiosRequestConfig

  get types(): never {
    throw new Error('client.types is available only in TypeScript type queries, such as typeof client.types.Message')
  }

  constructor(spec: OpenAPISpec, options: ClientOptions = {}) {
    const { responseStyle = 'data', ...config } = options
    this.config = config
    this.instance = axios.create(config)
    this.enums = enums(spec)
    const namespaces: Record<string, Record<string, unknown>> = Object.create(null) as Record<
      string,
      Record<string, unknown>
    >
    for (const [path, pathItem] of Object.entries(spec.paths)) {
      if (!record(pathItem)) continue
      for (const [method, operation] of Object.entries(pathItem)) {
        if (!methods.has(method) || !record(operation)) continue
        const operationId = operation.operationId
        if (typeof operationId !== 'string' || !operationId)
          throw new Error(`Missing operationId: ${method.toUpperCase()} ${path}`)
        const tags: unknown = operation.tags
        if (tags !== undefined && (!Array.isArray(tags) || !tags.every((tag) => typeof tag === 'string' && tag.length)))
          throw new Error(`Invalid tags: ${operationId}`)
        const groups = Array.isArray(tags) && tags.length ? [...new Set(tags as string[])] : ['api']
        const name = operationId.replace(/_+(.)?/g, (_match, next: string | undefined) => next?.toUpperCase() ?? '')
        const params = parameters(spec, pathItem, operation)
        const body = resolveReference(operation.requestBody, spec, 'requestBodies')
        const request = record(body) ? body : undefined
        const content = record(request?.content) ? request.content : undefined
        const responses = record(operation.responses) ? operation.responses : {}
        const success = Object.entries(responses)
          .filter(([status]) => status.startsWith('2'))
          .map(([, response]) => resolveReference(response, spec, 'responses'))
        const media = success.flatMap((response) =>
          record(response) && record(response.content) ? Object.keys(response.content) : []
        )
        const streaming = media.includes('text/event-stream')
        const responseType = media.includes('application/json')
          ? 'json'
          : media.some((type) => type.startsWith('text/'))
            ? 'text'
            : media.length
              ? 'blob'
              : undefined
        const endpoint = async (options: RequestOptions = {}) => {
          for (const parameter of params) {
            const values =
              parameter.in === 'path'
                ? options.path
                : parameter.in === 'query'
                  ? options.query
                  : parameter.in === 'header'
                    ? options.headers
                    : undefined
            if (
              parameter.required &&
              (values === undefined ||
                !Object.keys(values).some(
                  (key) =>
                    (parameter.in === 'header'
                      ? key.toLowerCase() === parameter.name.toLowerCase()
                      : key === parameter.name) && values[key as keyof typeof values] !== undefined
                ))
            )
              throw new Error(`Missing ${parameter.in} parameter: ${parameter.name}`)
          }
          if (request?.required && options.body === undefined) throw new Error(`Missing request body: ${operationId}`)
          const url =
            path.replace(/\{([^}]+)\}/g, (_match, key: string) => {
              const value = options.path?.[key]
              if (value === undefined || value === null) throw new Error(`Missing path parameter: ${key}`)
              return encodeURIComponent(scalar(value))
            }) + queryString(options.query ?? {}, params)
          const { path: _path, query: _query, body, credentials, ...rest } = options
          const headers = AxiosHeaders.from(this.config.headers as RawAxiosHeaders | undefined).concat(
            options.headers as RawAxiosHeaders | undefined
          )
          const data = requestBody(body, content, headers)
          if (streaming) {
            const streamHeaders = Object.fromEntries(
              Object.entries(headers.toJSON()).filter(
                (entry): entry is [string, string] => typeof entry[1] === 'string'
              )
            )
            const streamBody =
              content?.['application/json'] && data !== undefined
                ? JSON.stringify(data)
                : (data as NonNullable<Parameters<typeof globalThis.fetch>[1]>['body'])
            return streamEvents({
              ...options,
              url: this.instance.getUri({ url }),
              method: method.toUpperCase(),
              body: streamBody,
              headers: streamHeaders,
              credentials: credentials ?? (this.config.withCredentials ? 'include' : undefined)
            })
          }
          const response = await this.instance.request({
            ...rest,
            url,
            method,
            data,
            headers,
            responseType: options.responseType ?? responseType,
            withCredentials: credentials === undefined ? this.config.withCredentials : credentials === 'include'
          })
          if (response.status === 204 || response.status === 205 || !media.length) response.data = undefined
          return responseStyle === 'response' ? response : (response.data as unknown)
        }
        for (const group of groups) {
          if (reserved.has(group)) throw new Error(`Reserved API tag: ${group}`)
          const namespace = (namespaces[group] ??= Object.create(null) as Record<string, unknown>)
          if (name in namespace) throw new Error(`Duplicate API operation: ${group}.${name}`)
          namespace[name] = endpoint
        }
      }
    }
    for (const [name, endpoints] of Object.entries(namespaces))
      Object.defineProperty(this, name, { value: Object.freeze(endpoints), enumerable: true })
  }

  setConfig(config: AxiosRequestConfig): void {
    this.config = axios.mergeConfig(this.config, config)
    this.instance.defaults = axios.create(this.config).defaults
  }

  getConfig(): AxiosRequestConfig {
    return axios.mergeConfig({}, this.config)
  }
}

export const Client = RuntimeClient as unknown as {
  new <const S extends OpenAPISpec, const R extends ResponseStyle = 'data'>(
    spec: S,
    options?: ClientOptions<R>
  ): ApiClient<S, R>
}
