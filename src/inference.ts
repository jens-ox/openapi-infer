import type { fromJsonSchema } from 'arktype'

type SchemaMap<T> = { [K in keyof T]: OpenAPISchema<T[K]> }
type SchemaList<T, Parent> = { [K in keyof T]: UnionMember<T[K], Parent> }

type MappedTags<Mapping, Ref> = {
  [K in keyof Mapping & string]: Mapping[K] extends Ref ? K : never
}[keyof Mapping & string]

type Tags<Parent, Member> = Member extends { readonly $ref: infer Ref extends `#/components/schemas/${infer Name}` }
  ? Parent extends { readonly discriminator: { readonly mapping: infer Mapping } }
    ? [MappedTags<Mapping, Ref>] extends [never]
      ? Name
      : MappedTags<Mapping, Ref>
    : Name
  : never

// Match SDK union tags without changing the referenced component's optional fields.
type UnionMember<Member, Parent> = Parent extends {
  readonly discriminator: { readonly propertyName: infer Key extends string }
}
  ? {
      allOf: readonly [
        OpenAPISchema<Member>,
        {
          type: 'object'
          properties: { [K in Key]: [Tags<Parent, Member>] extends [never] ? true : { const: Tags<Parent, Member> } }
          required: readonly [Key]
        }
      ]
    }
  : OpenAPISchema<Member>

// Adapt schema keywords only; examples, defaults, and literal values stay untouched.
type OpenAPISchema<S> = {
  [K in keyof S]: K extends 'properties' | 'patternProperties' | '$defs'
    ? SchemaMap<S[K]>
    : K extends 'oneOf' | 'anyOf'
      ? SchemaList<S[K], S>
      : K extends 'allOf' | 'prefixItems'
        ? SchemaMap<S[K]>
        : K extends 'items' | 'additionalProperties' | 'not' | 'if' | 'then' | 'else'
          ? OpenAPISchema<S[K]>
          : S[K]
}

type Components<Root> = Root extends { readonly components: infer C }
  ? { [K in keyof C]: K extends 'schemas' ? SchemaMap<C[K]> : C[K] }
  : Record<never, never>

// Keep references relative to the OpenAPI document, including recursive references.
// ArkType stays behind this adapter and does not appear in the consumer API.
export type InferSchema<Schema, Root> = ReturnType<
  typeof fromJsonSchema<{
    components: Components<Root>
    allOf: readonly [OpenAPISchema<Schema>]
  }>
>['infer']
