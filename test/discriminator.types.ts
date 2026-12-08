import type { Models } from '../src/index.ts'
import spec from './discriminator.openapi.ts'

type M = Models<typeof spec>

// Union tags are required, but the component's own optional fields stay optional.
export const standalone: M['Leaf'] = { value: 1 }
export const mapped: M['Node'] = { kind: 'leaf', value: 1 }
export const alias: M['Node'] = { kind: 'value', value: 2 }
export const recursive: M['Node'] = {
  kind: 'branch',
  children: [{ kind: 'branch', children: [{ kind: 'leaf', value: 1 }] }]
}
// @ts-expect-error A discriminated union requires its tag.
export const missingTag: M['Node'] = { value: 1 }
// @ts-expect-error The branch tag requires children, not value.
export const wrongVariant: M['Node'] = { kind: 'branch', value: 1 }
// @ts-expect-error Recursive members still require their tags.
export const missingNestedTag: M['Node'] = { kind: 'branch', children: [{ value: 1 }] }
// @ts-expect-error An explicit mapping replaces the implicit schema name.
export const unmappedName: M['Node'] = { kind: 'Leaf', value: 1 }

export const implicit: M['ImplicitNode'] = { kind: 'Leaf', value: 1 }
export const partialMapping: M['PartialMapping'] = { kind: 'Branch', children: [] }
export const nestedUnion: M['Container'] = { selection: { kind: 'Leaf', value: 1 } }
// @ts-expect-error A union nested in a property also requires its tag.
export const missingPropertyTag: M['Container'] = { selection: { value: 1 } }

export const literal: M['Literal'] = { discriminator: { propertyName: 'data' }, oneOf: [{}] }

export function narrowed(node: M['Node']) {
  if (node.kind === 'branch') return node.children
  const value: number = node.value
  return value
}
