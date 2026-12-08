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

const client = new Client(spec, { baseURL: 'https://api.example.com' })

// For the "users" tag and "get_user" operationId:
const user = await client.users.getUser({ path: { id: '123' } })

// Access component schemas in type queries:
type User = typeof client.types.User
```

Methods are grouped by tags and named after camel-cased operation IDs.
Untagged operations live under `client.api`.
Calls return response data and accept Axios request options, including headers and cancellation signals.

Supports local references to schemas, parameters, request bodies, and responses, including recursive models.
Responses are not validated at runtime. External references are unsupported.
