import assert from 'node:assert/strict'
import { type ApiResponse, Client, HttpError, type Model, type RequestConfig, type StreamResult } from 'openapi-infer'
import recursiveSpec from './recursive.openapi.js'
import spec from './references.openapi.js'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Assert<T extends true> = T

const body = { text: 'hello' }
const data = { id: 'message', ...body }
const client = new Client(spec, {
  responseStyle: 'response',
  fetch: async (url, init) => {
    assert.equal(url, '/messages/a%2Fb')
    assert.equal(init?.method, 'POST')
    assert.deepEqual(JSON.parse(init?.body as string), body)
    assert.equal(new Headers(init?.headers).get('content-type'), 'application/json')
    return Response.json(data, { status: 201, statusText: 'Created' })
  }
})
const response = await client.api.postMessage({ path: { id: 'a/b' }, body })
assert.equal(response.status, 201)
assert.deepEqual(response.data, data)

export type ResponseIsInferred = Assert<Equal<typeof response.data, { id: string; text: string }>>
export type ResponseEnvelopeIsExported = Assert<Equal<typeof response, ApiResponse<typeof data>>>
export type ModelsAreExported = Assert<Equal<Model<typeof spec, 'Message'>, typeof response.data>>
export type StreamIsInferred = Assert<
  Equal<Awaited<ReturnType<typeof client.api.events>>, StreamResult<typeof response.data>>
>

const config: RequestConfig = { fetch: async () => Response.json({ detail: 'conflict' }, { status: 409 }) }
client.setConfig(config)
await assert.rejects(client.api.postMessage({ path: { id: 'id' }, body }), (error: unknown) => {
  assert.ok(error instanceof HttpError)
  assert.equal(error.response.status, 409)
  assert.deepEqual(error.response.data, { detail: 'conflict' })
  return true
})

const recursive = new Client(recursiveSpec)
assert.deepEqual(recursive.enums.Color, { RED: 'r', GREEN: 'g' })
export type EnumIsLiteral = Assert<Equal<typeof recursive.enums.Color.RED, 'r'>>
type Tree = typeof recursive.types.Node
export const tree: Tree = { label: 'root', children: [{ label: 'leaf', children: [] }] }
export type RecursiveModelIsInferred = Assert<Equal<Tree['children'][number]['label'], string>>

// These calls are checked by the consumer's compiler, but never executed.
function invalidUsage() {
  // @ts-expect-error Unknown operations must not turn into callable any values.
  void client.api.missing()
  // @ts-expect-error Referenced request bodies retain their field types.
  void client.api.postMessage({ path: { id: 'id' }, body: { text: 42 } })
  // @ts-expect-error Referenced path parameters are required.
  void client.api.postMessage({ body })
  // @ts-expect-error Response fields retain their inferred types.
  const invalid: number = response.data.text
  // @ts-expect-error Recursive models retain required fields.
  const incomplete: Tree = { label: 'root', children: [{ children: [] }] }
  return { invalid, incomplete }
}
void invalidUsage
