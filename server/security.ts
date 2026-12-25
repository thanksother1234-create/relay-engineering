import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createClerkClient } from '@clerk/backend'

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export function required(key: string) {
  const value = process.env[key]
  if (!value) throw new HttpError(503, 'Connected workspace configuration is incomplete.')
  return value
}
export function origin() {
  const url = new URL(required('APP_ORIGIN'))
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === 'localhost')) throw new Error('Invalid app origin')
  return url.origin
}
export const nonce = () => randomBytes(32).toString('base64url')
export const sha = (value: string) => createHash('sha256').update(value).digest('base64url')
export function tokenKey() {
  const key = Buffer.from(required('GITHUB_TOKEN_ENCRYPTION_KEY'), 'base64')
  if (key.length !== 32) throw new Error('Invalid key length')
  return key
}
export function seal(value: string, associated: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', tokenKey(), iv)
  cipher.setAAD(Buffer.from(associated))
  return [iv, Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]), cipher.getAuthTag()].map(part => part.toString('base64url')).join('.')
}
export function unseal(value: string, associated: string) {
  const [iv, payload, tag] = value.split('.').map(part => Buffer.from(part, 'base64url'))
  const decipher = createDecipheriv('aes-256-gcm', tokenKey(), iv)
  decipher.setAAD(Buffer.from(associated))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(payload), decipher.final()]).toString()
}
export function validSignature(secret: string, body: Uint8Array, header: string) {
  if (!/^sha256=[a-f0-9]{64}$/.test(header)) return false
  const expected = createHmac('sha256', secret).update(body).digest()
  return timingSafeEqual(expected, Buffer.from(header.slice(7), 'hex'))
}
export async function principal(request: Request) {
  if (!request.headers.get('authorization')?.startsWith('Bearer ')) throw new HttpError(401, 'Sign in to continue.')
  const clerk = createClerkClient({ secretKey: required('CLERK_SECRET_KEY'), publishableKey: process.env.VITE_CLERK_PUBLISHABLE_KEY || required('NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY') })
  const session = await clerk.authenticateRequest(request, { authorizedParties: [origin()] })
  const auth = session.toAuth()
  if (!auth?.userId || !auth.sessionId) throw new HttpError(401, 'Sign in to continue.')
  return { user: auth.userId, session: auth.sessionId }
}
export async function readBounded(request: Request, limit: number) {
  if (!request.body) return Buffer.alloc(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) { await reader.cancel(); throw new HttpError(413, 'Request is too large.') }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}
export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } })
}
export function errorResponse(error: unknown) {
  return error instanceof HttpError ? json({ error: error.message }, error.status) : json({ error: 'The workspace service could not complete the request. Try again.' }, 503)
}


export function readCookie(request: Request, name: 'relay_oauth' | 'relay_finish') {
  return request.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${name}=([\\w-]{43})(?:;|$)`))?.[1]
}
