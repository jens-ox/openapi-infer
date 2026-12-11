import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const temporary = await mkdtemp(join(tmpdir(), 'openapi-infer-consumer-'))

function run(command, args, cwd) {
  execFileSync(command, args, { cwd, stdio: 'inherit', timeout: 180_000 })
}

try {
  if (process.argv.length > 3) throw new Error('Usage: pnpm run test:package [package.tgz]')
  const tarball = process.argv[2] ? await realpath(process.argv[2]) : join(temporary, 'package.tgz')
  if (!process.argv[2]) run('pnpm', ['pack', '--out', tarball], root)

  const consumer = join(temporary, 'consumer')
  await cp(join(root, 'test/package'), consumer, { recursive: true })
  for (const fixture of ['recursive.openapi.ts', 'references.openapi.ts']) {
    await cp(join(root, 'test', fixture), join(consumer, fixture))
  }
  await writeFile(
    join(consumer, 'package.json'),
    JSON.stringify({
      private: true,
      type: 'module',
      dependencies: {
        [manifest.name]: `file:${tarball}`,
        typescript: process.env.TYPESCRIPT_VERSION || require('typescript/package.json').version,
        '@types/node': require('@types/node/package.json').version
      }
    })
  )
  run(
    'npm',
    [
      'install',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--package-lock=false',
      '--cache',
      join(temporary, 'npm-cache')
    ],
    consumer
  )
  const installed = JSON.parse(await readFile(join(consumer, 'node_modules', manifest.name, 'package.json'), 'utf8'))
  assert.equal(installed.name, manifest.name)
  assert.equal(installed.version, manifest.version)
  await assert.rejects(readFile(join(consumer, 'node_modules/axios/package.json')), { code: 'ENOENT' })

  const compiler = join(consumer, 'node_modules/typescript/bin/tsc')
  run(process.execPath, [compiler, '--version'], consumer)
  run(process.execPath, [compiler, '--project', 'tsconfig.json'], consumer)
  run(process.execPath, [join(consumer, 'dist/consumer.js')], consumer)
  run(
    process.execPath,
    [compiler, '--project', 'tsconfig.json', '--module', 'ESNext', '--moduleResolution', 'Bundler', '--noEmit'],
    consumer
  )
  run(
    'npm',
    [
      'install',
      `axios@${process.env.AXIOS_VERSION || require('axios/package.json').version}`,
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--package-lock=false',
      '--cache',
      join(temporary, 'npm-cache')
    ],
    consumer
  )
  await cp(join(consumer, 'axios-consumer.fixture'), join(consumer, 'axios-consumer.ts'))
  run(process.execPath, [compiler, '--project', 'tsconfig.json'], consumer)
  run(process.execPath, [join(consumer, 'dist/axios-consumer.js')], consumer)
  run(
    process.execPath,
    [compiler, '--project', 'tsconfig.json', '--module', 'ESNext', '--moduleResolution', 'Bundler', '--noEmit'],
    consumer
  )
  console.log(`Tarball consumer passed for ${manifest.name}@${manifest.version}`)
} finally {
  await rm(temporary, { recursive: true, force: true })
}
