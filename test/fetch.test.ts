import { createServer } from 'node:http'
import { expect, it } from 'vitest'
import { Client, HttpError } from '../src/index.ts'
import spec from './references.openapi.ts'

it('sends JSON and multipart requests and reads responses through native fetch', async () => {
  const requests: { contentType?: string; body: string }[] = []
  const server = createServer((request, response) => {
    void (async () => {
      const chunks: Buffer[] = []
      for await (const chunk of request) chunks.push(Buffer.from(chunk))
      const body = Buffer.concat(chunks).toString()
      requests.push({ contentType: request.headers['content-type'], body })
      if (request.url === '/base/messages/a%2Fb') {
        response.writeHead(201, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ id: 'a/b', ...JSON.parse(body) }))
      } else if (request.url === '/base/upload') {
        response.writeHead(200, { 'content-type': 'image/png' })
        response.end('image bytes')
      } else if (request.url === '/base/events') {
        response.writeHead(200, { 'content-type': 'text/event-stream' })
        response.end('data: {"id":"message","text":"hello"}\n\n')
      } else {
        response.writeHead(422, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ detail: 'invalid' }))
      }
    })().catch(() => {
      response.writeHead(500)
      response.end()
    })
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a TCP server address')
    const client = new Client(spec, {
      baseURL: `http://127.0.0.1:${address.port}/base/`,
      responseStyle: 'response',
      headers: { 'content-type': 'application/json' }
    })
    const message = await client.api.postMessage({ path: { id: 'a/b' }, body: { text: 'hello' } })
    expect(message.data).toEqual({ id: 'a/b', text: 'hello' })
    expect(message.status).toBe(201)
    expect(requests[0].contentType).toBe('application/json')

    const image = await client.api.uploadFile({ body: { file: new File(['upload bytes'], 'photo.png') } })
    expect(image.data).toBeInstanceOf(Blob)
    expect(await image.data.text()).toBe('image bytes')
    expect(requests[1].contentType).toMatch(/^multipart\/form-data; boundary=/)
    expect(requests[1].body).toContain('filename="photo.png"')
    expect(requests[1].body).toContain('upload bytes')

    const { stream } = await client.api.events()
    const events = []
    for await (const event of stream) events.push(event)
    expect(events).toEqual([{ id: 'message', text: 'hello' }])
    const error = await client.api.maybeMessage().catch((error: unknown) => error)
    expect(error).toBeInstanceOf(HttpError)
    expect(error).toMatchObject({ response: { status: 422, data: { detail: 'invalid' } } })
    await expect(client.api.maybeMessage({ signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' })
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  }
})
