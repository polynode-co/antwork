/**
 * The shape of one `/api/v1` endpoint's spec.
 *
 * Every file in this directory except this one exports plain objects and
 * nothing else: `scripts/generate-openapi.mjs` imports them with Node's own
 * type stripping, before `npm ci`, so a spec may not import a value from
 * anywhere (a type import is erased and is fine). Endpoints are named
 * `export const <operationId>: EndpointSpec`; shared response bodies live in
 * `schemas.ts` and are referenced by name.
 *
 * `api-v1-spec.test.ts` holds these to the routes: one spec per route+method
 * on disk and no spec without a route, every literal error code a route file
 * emits is in its spec, and every spec code is documented on `/docs/api/errors`.
 */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** A JSON Schema fragment, as OpenAPI 3.1 takes it. `$ref: 'Post'` names an entry in `schemas.ts`. */
export type JsonSchema = { [key: string]: unknown }

export interface ParamSpec {
  name: string
  in: 'path' | 'query' | 'header'
  required?: boolean
  description: string
  schema: JsonSchema
}

export interface ResponseSpec {
  description: string
  schema?: JsonSchema
}

export interface EndpointSpec {
  method: HttpMethod
  /** OpenAPI form, `{postId}` where the directory says `[postId]`. */
  path: string
  summary: string
  description?: string
  /** The scope the key needs, or null when any valid key will do. */
  scope: 'read' | 'write' | 'publish' | 'media' | null
  /** When the scope depends on the request (a draft needs `write`, a send `publish`). */
  scopeNote?: string
  /** The docs page, relative to the site root. */
  docs: string
  params?: readonly ParamSpec[]
  body?: { required: boolean; schema: JsonSchema }
  /** Success answers only; the error answers are built from `codes`. */
  responses: { [status: string]: ResponseSpec }
  /**
   * Error codes this endpoint can answer with, beyond the ones every endpoint
   * shares (authentication, subscription, rate limit, internal error, and
   * `insufficient_scope` when `scope` is set).
   */
  codes: readonly string[]
  /** The status of a code when the generator's default (400; 404 for a resource in the path) is wrong. */
  statuses?: { [code: string]: number }
  /** Mutating endpoints that honour `Idempotency-Key`. */
  idempotent?: boolean
}
