import type { AxiosInstance, AxiosRequestConfig, AxiosResponse, RawAxiosRequestHeaders } from 'axios'
import type { InferSchema } from './inference.js'
import type { StreamOptions, StreamResult } from './stream.js'

type Read<T, K> = T extends unknown ? (K extends keyof T ? T[K] : never) : never
type Items<T> = T extends readonly (infer I)[] ? I : never
type Values<T> = T[keyof T]
type Simplify<T> = { [K in keyof T]: T[K] }

export type OpenAPISpec = {
  readonly paths: Readonly<Record<string, unknown>>
  readonly components?: {
    readonly schemas?: Readonly<Record<string, unknown>>
    readonly parameters?: Readonly<Record<string, unknown>>
    readonly requestBodies?: Readonly<Record<string, unknown>>
    readonly responses?: Readonly<Record<string, unknown>>
  }
}

type Schemas<S> = Read<Read<S, 'components'>, 'schemas'>
type Empty = Record<never, never>
type Resolve<T, S> = T extends { readonly $ref: `#/components/schemas/${infer K}` } ? Read<Schemas<S>, K> : T
type ResolveReference<
  T,
  S,
  Kind extends 'parameters' | 'requestBodies' | 'responses',
  Seen extends string = never
> = T extends { readonly $ref: infer Ref extends string }
  ? Ref extends Seen
    ? never
    : Ref extends `#/components/${Kind}/${infer Name}`
      ? ResolveReference<Read<Read<Read<S, 'components'>, Kind>, Name>, S, Kind, Seen | Ref>
      : never
  : T

type ParameterIdentity<P> = P extends { readonly name: infer Name; readonly in: infer Location }
  ? { readonly name: Name; readonly in: Location }
  : never
type OperationParameters<P, O, S, Own = ResolveReference<Items<Read<O, 'parameters'>>, S, 'parameters'>> =
  | Exclude<ResolveReference<Items<Read<P, 'parameters'>>, S, 'parameters'>, ParameterIdentity<Own>>
  | Own

export type Models<S extends OpenAPISpec> = {
  [K in keyof Schemas<S>]: InferSchema<Schemas<S>[K], S>
}

export type Model<S extends OpenAPISpec, Name extends keyof Models<S>> = Models<S>[Name]

type HttpMethod = 'get' | 'put' | 'post' | 'delete' | 'options' | 'head' | 'patch' | 'trace'
type Camel<S extends string> = S extends `${infer A}_${infer B}` ? `${A}${Capitalize<Camel<B>>}` : S
type Operation = { path: string; method: HttpMethod; operation: unknown; parameters: unknown }
type Operations<S extends OpenAPISpec> = Values<{
  [P in keyof S['paths'] & string]: Values<{
    [M in keyof S['paths'][P] & HttpMethod]: {
      path: P
      method: M
      operation: S['paths'][P][M]
      parameters: OperationParameters<S['paths'][P], S['paths'][P][M], S>
    }
  }>
}>

type Group<O extends Operation> = O extends unknown
  ? [Extract<Items<Read<O['operation'], 'tags'>>, string>] extends [never]
    ? 'api'
    : Extract<Items<Read<O['operation'], 'tags'>>, string>
  : never

type ParametersAt<O extends Operation, Location extends string> = Extract<O['parameters'], { readonly in: Location }>
type ParameterValues<P, S> = Simplify<
  {
    [V in P as V extends { readonly name: infer N extends string; readonly required: true } ? N : never]: InferSchema<
      Read<V, 'schema'>,
      S
    >
  } & {
    [V in P as V extends { readonly name: infer N extends string }
      ? V extends { readonly required: true }
        ? never
        : N
      : never]?: InferSchema<Read<V, 'schema'>, S>
  }
>
type ParameterGroup<
  O extends Operation,
  S,
  Location extends string,
  Key extends string,
  P = ParametersAt<O, Location>
> = [P] extends [never]
  ? Empty
  : [Extract<P, { readonly required: true }>] extends [never]
    ? { [K in Key]?: ParameterValues<P, S> }
    : { [K in Key]: ParameterValues<P, S> }

type JsonSchema<C> = Read<Read<C, 'application/json'>, 'schema'>
type MediaSchema<C> = Read<Values<C>, 'schema'>
type FormValue<T, S, R = Resolve<T, S>> = R extends
  | { readonly format: 'binary' }
  | { readonly contentMediaType: 'application/octet-stream' }
  ? Blob
  : R extends { readonly type: 'array'; readonly items: infer I }
    ? FormValue<I, S>[]
    : InferSchema<R, S>
type FormBody<T, S, R = Resolve<T, S>, P = Read<R, 'properties'>, Base = InferSchema<R, S>> = {
  [K in keyof Base]: K extends keyof P ? FormValue<P[K], S> : Base[K]
}
type BodyValue<C, S> = C extends { readonly 'application/json': unknown }
  ? InferSchema<JsonSchema<C>, S>
  : FormBody<MediaSchema<C>, S>
type BodyOptions<
  O extends Operation,
  S,
  B = ResolveReference<Read<O['operation'], 'requestBody'>, S, 'requestBodies'>
> = [B] extends [never]
  ? Empty
  : B extends { readonly required: true }
    ? { body: BodyValue<Read<B, 'content'>, S> }
    : { body?: BodyValue<Read<B, 'content'>, S> }

type RequestOptions<O extends Operation, S> = Simplify<
  ParameterGroup<O, S, 'path', 'path'> &
    ParameterGroup<O, S, 'query', 'query'> &
    ParameterGroup<O, S, 'header', 'headers'> &
    BodyOptions<O, S> & {
      signal?: AbortSignal
      headers?: RawAxiosRequestHeaders
      credentials?: Request['credentials']
    } & Omit<AxiosRequestConfig, 'url' | 'method' | 'data' | 'params' | 'headers' | 'signal'> &
    (IsStream<O, S> extends true ? StreamOptions<StreamValue<O, S>> : Empty)
>
type Successes<O extends Operation, S, R = Read<O['operation'], 'responses'>> = ResolveReference<
  Values<{
    [K in keyof R as K extends string | number ? (`${K}` extends `2${string}` ? K : never) : never]: R[K]
  }>,
  S,
  'responses'
>
type ResponseValue<R, S> = R extends { readonly content: infer C }
  ? C extends { readonly 'application/json': unknown }
    ? InferSchema<JsonSchema<C>, S>
    : C extends { readonly 'text/plain': unknown }
      ? string
      : Blob
  : void
type StreamMedia<O extends Operation, S> = Read<Read<Successes<O, S>, 'content'>, 'text/event-stream'>
type IsStream<O extends Operation, S> = [StreamMedia<O, S>] extends [never] ? false : true
type StreamSchema<
  O extends Operation,
  S,
  M = StreamMedia<O, S>,
  D = Read<Read<Resolve<Read<M, 'itemSchema'>, S>, 'properties'>, 'data'>
> = [Read<D, 'contentSchema'>] extends [never] ? Read<M, 'schema'> : Read<D, 'contentSchema'>
type StreamValue<O extends Operation, S> = InferSchema<StreamSchema<O, S>, S>
export type ResponseStyle = 'data' | 'response'
type Result<O extends Operation, S, R extends ResponseStyle> =
  IsStream<O, S> extends true
    ? StreamResult<StreamValue<O, S>>
    : R extends 'response'
      ? AxiosResponse<ResponseValue<Successes<O, S>, S>>
      : ResponseValue<Successes<O, S>, S>
type Endpoint<O extends Operation, S, R extends ResponseStyle, Options = RequestOptions<O, S>> = Empty extends Options
  ? (options?: Options) => Promise<Result<O, S, R>>
  : (options: Options) => Promise<Result<O, S, R>>

type Digit = '0' | '1' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9'
type Letter =
  | 'a'
  | 'b'
  | 'c'
  | 'd'
  | 'e'
  | 'f'
  | 'g'
  | 'h'
  | 'i'
  | 'j'
  | 'k'
  | 'l'
  | 'm'
  | 'n'
  | 'o'
  | 'p'
  | 'q'
  | 'r'
  | 's'
  | 't'
  | 'u'
  | 'v'
  | 'w'
  | 'x'
  | 'y'
  | 'z'
type EnumChars<T extends string> = T extends `${infer C}${infer Rest}`
  ? `${Lowercase<C> extends Letter | Digit | '_' ? Uppercase<C> : '_'}${EnumChars<Rest>}`
  : ''
type EnumName<T extends string | number, N extends string = EnumChars<`${T}`>> = N extends `${Digit}${string}`
  ? `_${N}`
  : N extends ''
    ? '_'
    : N

type EnumObject<S> = S extends {
  readonly enum: infer E extends readonly (string | number)[]
  readonly 'x-enum-varnames': infer N extends readonly string[]
}
  ? {
      [I in Exclude<keyof N, keyof (readonly unknown[])> as N[I] extends string
        ? EnumName<N[I]>
        : never]: I extends keyof E ? E[I] : never
    }
  : S extends { readonly enum: readonly (infer E extends string | number)[] }
    ? { [V in E as EnumName<V>]: V }
    : never

export type Enums<S extends OpenAPISpec> = {
  [K in keyof Schemas<S> as Schemas<S>[K] extends { readonly enum: readonly (string | number)[] }
    ? K
    : never]: EnumObject<Schemas<S>[K]>
}

export type ApiClient<S extends OpenAPISpec, R extends ResponseStyle = 'data'> = {
  [K in Group<Operations<S>> & string]: {
    [O in Operations<S> as K extends Group<O> ? Camel<Read<O['operation'], 'operationId'> & string> : never]: Endpoint<
      O,
      S,
      R
    >
  }
} & {
  readonly enums: Enums<S>
  /** Available in type queries such as `typeof client.types.Message`. */
  readonly types: Models<S>
  readonly instance: AxiosInstance
  setConfig(config: AxiosRequestConfig): void
  getConfig(): AxiosRequestConfig
}

export interface ClientOptions<R extends ResponseStyle = ResponseStyle>
  extends Omit<AxiosRequestConfig, 'url' | 'method' | 'data'> {
  responseStyle?: R
}
