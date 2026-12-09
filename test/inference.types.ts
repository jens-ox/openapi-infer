import { type ApiResponse, Client, HttpError, type Model, type Models, type RequestConfig } from '../src/index.ts'
import spec from './fixtures/example.openapi.ts'
import recursiveSpec from './recursive.openapi.ts'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Assert<T extends true> = T
type IsAny<T> = 0 extends 1 & T ? true : false
type AtDepth<T, N extends number, Count extends 1[] = []> = Count['length'] extends N
  ? T
  : T extends { children: (infer Child)[] }
    ? AtDepth<Child, N, [...Count, 1]>
    : never

type M = Models<typeof recursiveSpec>
type Node = M['Node']
export type RecursiveLabelIsString = Assert<Equal<AtDepth<Node, 40>['label'], string>>
export type RecursiveNodeIsNotAny = Assert<Equal<IsAny<AtDepth<Node, 40>>, false>>
export type NamedModelMatchesMap = Assert<Equal<Model<typeof recursiveSpec, 'Node'>, Node>>

export const tree: Node = { label: 'root', children: [{ label: 'leaf', children: [] }] }
// @ts-expect-error The schema requires children.
export const missingChildren: Node = { label: 'root' }
// @ts-expect-error A child has the same required fields as its parent.
export const incompleteChild: Node = { label: 'root', children: [{ children: [] }] }
export const mutual: M['A'] = { name: 'a', b: { value: 1, a: { name: 'b', b: { value: 2 } } } }
// @ts-expect-error The mutual reference preserves B.value as number.
export const invalidMutual: M['A'] = { name: 'a', b: { value: 1, a: { name: 'b', b: { value: 'bad' } } } }
export const pair: M['Pair'] = [1, 'one']
// @ts-expect-error prefixItems gives the second item a string type.
export const wrongPair: M['Pair'] = [1, 2]

type ExampleModels = Models<typeof spec>
export const serialized: ExampleModels['JsonValue'] = { list: [1, null, { list: [true, 'hello'] }] }
// @ts-expect-error Recursive JSON values cannot contain functions.
export const invalidSerialized: ExampleModels['JsonValue'] = { list: [1, null, { list: [() => 1] }] }
export const section: ExampleModels['DocumentNode'] = {
  kind: 'section',
  path: '/',
  children: [{ kind: 'section', path: '/nested', children: [] }]
}
export const invalidNode: ExampleModels['DocumentNode'] = {
  kind: 'section',
  path: '/',
  // @ts-expect-error The recursive node keeps its discriminator and required fields.
  children: [{ kind: 'section', path: '/nested' }]
}
export type ExampleModelIsNotAny = Assert<Equal<IsAny<ExampleModels['JsonValue']>, false>>

const client = new Client(spec)
const recursiveClient = new Client(recursiveSpec)

export type ClientMessageMatchesModel = Assert<Equal<typeof client.types.Message, ExampleModels['Message']>>
export type RecursiveClientModelMatchesModel = Assert<Equal<typeof recursiveClient.types.Node, Node>>
// @ts-expect-error Unknown model names are rejected in type queries.
export type UnknownClientModel = typeof client.types.UnknownModel

export const exactEnum: 'café' = client.enums.Category.COFFEE
// @ts-expect-error Unknown enum members do not exist.
void client.enums.Category.UNKNOWN_CATEGORY
export const language: 'de-DE' = client.enums.Language.DE_DE
// @ts-expect-error Unknown component schemas do not exist.
export type UnknownModel = Model<typeof spec, 'UnknownModel'>

export async function endpointTypes() {
  const messages = await client.web.postMessage({
    path: { project_id: 'project' },
    body: { kind: 'text', message_id: 'id', content: 'hello' }
  })
  const messageId: string = messages[0].id
  // @ts-expect-error Unknown response properties are rejected.
  void messages[0].doesNotExist
  // @ts-expect-error A required path parameter is missing.
  await client.web.getMessages({ path: {} })
  // @ts-expect-error source is restricted to web or null.
  await client.web.getMessages({ path: { project_id: 'id' }, query: { source: 'other' } })
  await client.web.postMessage({
    path: { project_id: 'id' },
    // @ts-expect-error The discriminated request body requires content.
    body: { kind: 'text', message_id: 'id' }
  })
  await client.web.postMessage({
    path: { project_id: 'id' },
    // @ts-expect-error The union requires its tag even when the component has a default.
    body: { message_id: 'id', content: 'hello' }
  })
  // @ts-expect-error This operation does not exist.
  await client.web.nonexistent()
  await client.api.getHealth()

  const result = await recursiveClient.tree.getTree({ path: { id: 'id' }, query: { expand: true } })
  await recursiveClient.read.getTree({ path: { id: 'id' } })
  // @ts-expect-error Only the GET operation has the read tag.
  await recursiveClient.read.postTree({ body: tree })
  const label: string = result.children[0].children[0].label
  // @ts-expect-error Recursive endpoint results preserve label as string.
  const number: number = result.children[0].children[0].label
  // @ts-expect-error Path-level parameters are required too.
  await recursiveClient.tree.getTree()
  // @ts-expect-error The query parameter is boolean.
  await recursiveClient.tree.getTree({ path: { id: 'id' }, query: { expand: 'yes' } })
  const created: Node = await recursiveClient.tree.postTree({ body: tree })
  const deleted: void = await recursiveClient.tree.deleteTree({ path: { id: 'id' } })
  return { messageId, label, number, created, deleted }
}

const responses = new Client(spec, { responseStyle: 'response' })
export type FetchResponseIsInferred = Assert<
  Equal<Awaited<ReturnType<typeof responses.api.getHealth>>, ApiResponse<string>>
>
export const fetchConfig: RequestConfig = {
  credentials: 'include',
  headers: new Headers({ 'X-Client': 'test' }),
  cache: 'no-store',
  fetch: globalThis.fetch
}
new Client(spec, fetchConfig)

export async function fetchRequestTypes() {
  await client.api.getHealth({
    credentials: 'omit',
    headers: [['X-Client', 'test']],
    signal: AbortSignal.timeout(1000)
  })
  // @ts-expect-error The HTTP method comes from the operation.
  await client.api.getHealth({ method: 'POST' })
  try {
    await client.api.getHealth()
  } catch (error) {
    if (error instanceof HttpError) {
      const data: unknown = error.response.data
      const status: number = error.response.status
      const header: string | null = error.response.headers.get('X-Request-ID')
      // @ts-expect-error Error bodies need narrowing before their fields can be read.
      void error.response.data.detail
      return { data, status, header }
    }
    throw error
  }
}

export async function uploadAndStreamTypes() {
  const uploaded = await responses.web.uploadFile({
    path: { folder_id: 'folder' },
    query: { project_id: 'project' },
    body: { file: new Blob(['image']) }
  })
  const fileId: string = uploaded.data.file_id
  const { stream } = await client.jobs.jobEvents({ query: { job_id: 'job' } })
  for await (const event of stream) {
    if (event.event_type === 'log') {
      const text: string = event.entries[0].text
      void text
    }
  }
  return fileId
}

type UntypedModels = {
  [K in keyof ExampleModels]: IsAny<ExampleModels[K]> extends true ? K : never
}[keyof ExampleModels]
export type AllModelsAreTyped = Assert<Equal<UntypedModels, never>>

export const emptyLabels: NonNullable<ExampleModels['MetadataResponse']['labels']> = {}
