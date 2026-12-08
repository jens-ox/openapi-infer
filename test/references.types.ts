import type { AxiosResponse } from 'axios'
import { Client } from '../src/index.ts'
import type { StreamResult } from '../src/stream.ts'
import spec from './references.openapi.ts'

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Assert<T extends true> = T

const client = new Client(spec)
type Message = { id: string; text: string }
type GetOptions = Parameters<typeof client.api.getMessage>[0]
export type ReferencedPath = Assert<Equal<GetOptions['path'], { id: string }>>
export type ReferencedQuery = Assert<Equal<GetOptions['query'], { labels: string[] }>>
export type ReferencedHeader = Assert<Equal<GetOptions['headers']['X-Tenant'], string>>
export type ReferencedJsonBody = Assert<Equal<Parameters<typeof client.api.postMessage>[0]['body'], { text: string }>>
export type ReferencedResponse = Assert<Equal<Awaited<ReturnType<typeof client.api.getMessage>>, Message>>
export type MixedResponses = Assert<Equal<Awaited<ReturnType<typeof client.api.maybeMessage>>, Message | void>>
export type TextResponse = Assert<Equal<Awaited<ReturnType<typeof client.api.submitForm>>, string>>
export type BlobResponse = Assert<Equal<Awaited<ReturnType<typeof client.api.uploadFile>>, Blob>>
export type EmptyResponse = Assert<Equal<Awaited<ReturnType<typeof client.api.optionalBody>>, void>>
export type ReferencedStream = Assert<Equal<Awaited<ReturnType<typeof client.api.events>>, StreamResult<Message>>>

const responses = new Client(spec, { responseStyle: 'response' })
export type WrappedResponse = Assert<
  Equal<Awaited<ReturnType<typeof responses.api.postMessage>>, AxiosResponse<Message>>
>
export type WrappedStream = Assert<Equal<Awaited<ReturnType<typeof responses.api.events>>, StreamResult<Message>>>

export async function referencedRequestTypes() {
  await client.api.getMessage({ path: { id: 'id' }, query: { labels: ['one'] }, headers: { 'X-Tenant': 'tenant' } })
  // @ts-expect-error A referenced path parameter is required.
  await client.api.getMessage({ query: { labels: ['one'] }, headers: { 'X-Tenant': 'tenant' } })
  // @ts-expect-error A referenced query parameter is required.
  await client.api.getMessage({ path: { id: 'id' }, headers: { 'X-Tenant': 'tenant' } })
  // @ts-expect-error A referenced header parameter is required.
  await client.api.getMessage({ path: { id: 'id' }, query: { labels: ['one'] } })
  // @ts-expect-error A referenced query schema keeps its element type.
  await client.api.getMessage({ path: { id: 'id' }, query: { labels: [42] }, headers: { 'X-Tenant': 'tenant' } })
  await client.api.postMessage({ path: { id: 'id' }, body: { text: 'hello' } })
  // @ts-expect-error Requiredness comes from the referenced request body.
  await client.api.postMessage({ path: { id: 'id' } })
  // @ts-expect-error Schema references inside reusable request bodies are resolved too.
  await client.api.postMessage({ path: { id: 'id' }, body: { text: 42 } })
  await client.api.optionalBody()
  await client.api.optionalBody({ body: { text: 'optional' } })
  // @ts-expect-error An optional body still has a schema.
  await client.api.optionalBody({ body: { text: false } })
  await client.api.submitForm({ body: { text: 'hello' } })
  // @ts-expect-error URL-encoded bodies retain their field types.
  await client.api.submitForm({ body: { text: 42 } })
  await client.api.uploadFile({ body: { file: new Blob(['image']) } })
  // @ts-expect-error Binary multipart fields require Blob values.
  await client.api.uploadFile({ body: { file: 'image' } })
  await client.api.optionalLimit()
  await client.api.optionalLimit({ query: { limit: 'recent' } })
  // @ts-expect-error The inline operation parameter overrides the referenced numeric parameter.
  await client.api.optionalLimit({ query: { limit: 42 } })
  await client.api.requiredLimit({ query: { limit: 42 } })
  // @ts-expect-error The referenced operation parameter overrides the optional path-level parameter.
  await client.api.requiredLimit()
  // @ts-expect-error The override also replaces the schema.
  await client.api.requiredLimit({ query: { limit: 'recent' } })
  await client.api.events({
    onSseEvent(event) {
      const text: string = event.data.text
      // @ts-expect-error Stream callbacks preserve the referenced payload type.
      const invalid: number = event.data.text
      void [text, invalid]
    }
  })
}
