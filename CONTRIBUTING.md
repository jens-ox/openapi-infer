# Contributing

Use Node.js 22.12 or later and pnpm 11.15.1.

```sh
pnpm install --frozen-lockfile
pnpm run format:check
pnpm test
pnpm run test:package
```

`test:package` builds and installs a tarball in a temporary project, checks its types with NodeNext and Bundler
module resolution, and runs an ESM smoke test. It needs npm registry access.
Pass a tarball path to test an existing artifact: `pnpm run test:package ./openapi-infer-0.1.0.tgz`.
