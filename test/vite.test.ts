import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { expect, it } from 'vitest'

it('bundles and runs a client with Vite', async () => {
  const result = await build({
    configFile: false,
    root: fileURLToPath(new URL('./', import.meta.url)),
    logLevel: 'silent',
    build: { write: false, minify: false, lib: { entry: 'bundle-entry.ts', formats: ['es'] } }
  })
  const outputs = Array.isArray(result) ? result : [result]
  const chunk = outputs
    .flatMap((output) => ('output' in output ? output.output : []))
    .find((output) => output.type === 'chunk')
  if (!chunk) throw new Error('The build did not produce JavaScript')
  const built = (await import(
    /* @vite-ignore */ `data:text/javascript,${encodeURIComponent(chunk.code)}`
  )) as typeof import('./bundle-entry.ts')
  expect(built.color).toBe('r')
  const tree = { label: 'root', children: [] }
  expect(await built.getTree({ path: { id: 'root' }, fetch: async () => Response.json(tree) })).toEqual(tree)
})
