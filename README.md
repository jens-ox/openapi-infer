# openapi-infer

Typed HTTP clients inferred from OpenAPI 3.1 specifications.

```sh
npm install openapi-infer
```

Export your API's OpenAPI document as a TypeScript module with `as const` to preserve its literal types:

```ts
// openapi.ts — generated from your backend
export default {
  /* Your OpenAPI document */
} as const
```

> [!NOTE]
> As soon as TypeScript supports getting proper types from JSON imports, importing `openapi.json` files will work. Until then, we'll need to use this indirection.
> See also [this issue](https://github.com/microsoft/TypeScript/issues/32063) and [this PR](https://github.com/microsoft/TypeScript/pull/64301).

Import it to create a client:

```ts
import { Client } from 'openapi-infer'
import spec from './openapi.js'

const client = new Client(spec, {
  baseURL: 'https://api.example.com',
  credentials: 'include'
})

// For the "users" tag and "get_user" operationId:
const user = await client.users.getUser({
  path: { id: '123' },
  signal: AbortSignal.timeout(10_000)
})

// Access component schemas in type queries:
type User = typeof client.types.User
```

Methods are grouped by tags and named after camel-cased operation IDs.
Untagged operations live under `client.api`.
Calls return parsed data and accept fetch options such as `headers`, `credentials`, and `signal`.
Pass a custom `fetch` on the client or an individual call; it works for HTTP and SSE.
Use `client.setConfig(...)` to update defaults; headers merge across defaults and calls.

Supports local references to schemas, parameters, request bodies, and responses, including recursive models.
Responses are not validated at runtime. External references are unsupported.

## Custom HTTP transports

Fetch is the default transport. To send ordinary HTTP calls through an Axios instance instead:

```sh
npm install axios
```

```ts
import axios from 'axios'
import { Client } from 'openapi-infer'
import { axiosTransport } from 'openapi-infer/axios'
import spec from './openapi.js'

const http = axios.create({
  baseURL: 'https://api.example.com',
  withCredentials: true
})

const client = new Client(spec, { request: axiosTransport(http) })
const user = await client.users.getUser({ path: { id: '123' } })
```

The adapter uses the instance's defaults, transformations, and interceptors.
Request interceptors receive the already serialized body.
It selects the response type from the spec and returns the same data or `ApiResponse` shape as Fetch,
including `Headers` and `Blob` for binary responses. Axios is an optional peer dependency;
the core client does not import it.

Axios HTTP, network, and cancellation errors pass through unchanged.
The instance's `validateStatus` applies unless overridden on the client or call.
`credentials: 'include'` maps to `withCredentials: true`, and `'same-origin'` maps to `false`.
`'omit'` is unsupported because browser XHR cannot omit same-origin cookies.
Other Fetch-specific options, such as `cache` and `redirect`, are not translated;
configure Axios-specific behavior on the instance.

SSE always uses Fetch, even with a `request` hook. Configure the `fetch` option separately
for streaming authentication or instrumentation; Axios interceptors do not run for SSE.

For another transport, implement the exported `RequestFn` type. The hook receives an `HttpRequest`
with the prepared `url`, `method`, `headers`, serialized `body`, request options,
`responseMediaTypes`, and optional `validateStatus`. It returns an `ApiResponse<unknown>`
and owns response decoding and status handling. Hook errors pass through unchanged;
model inference and `responseStyle` still apply.

The hook can be configured at construction, with `setConfig`, or per call.
Pass `request: undefined` to use Fetch again.

## Response metadata and errors

```ts
const client = new Client(spec, { responseStyle: 'response' })
const { data, status, headers } = await client.users.getUser({ path: { id: '123' } })
const requestId = headers.get('X-Request-ID')
```

With the default Fetch transport, non-2xx responses throw `HttpError`;
network and cancellation errors pass through from fetch.

```ts
import { HttpError } from 'openapi-infer'

try {
  await client.users.getUser({ path: { id: '123' } })
} catch (error) {
  if (error instanceof HttpError) {
    console.error(error.response.status, error.response.data) // data is unknown
  }
  throw error
}
```
