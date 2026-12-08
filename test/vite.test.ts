import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { expect, it } from 'vitest'

it('bundles the TypeScript specification without plugins or inference dependencies', async () => {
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
  expect(chunk).toBeDefined()
  if (!chunk) throw new Error('The build did not produce JavaScript')
  expect(chunk.code).not.toContain('arktype')
  const built = (await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(chunk.code)}`)) as {
    default: { label: { type: string } }
    color: string
    getTree: unknown
  }
  expect(built.default.label.type).toBe('string')
  expect(built.color).toBe('r')
  expect(typeof built.getTree).toBe('function')
})
