/**
 * dsh-crew-trusted-network: sign in a browser on the trusted network without
 * the launch-token link. It registers one more credential verifier beside the
 * stock token provider. A request whose socket address is loopback, private
 * LAN or Tailscale, and whose X-Forwarded-For hops (if a proxy added any) are
 * all on those networks too, speaks as the owner, as a signed-in browser does.
 * Anything else falls through to the token provider unchanged.
 *
 * The root page is the one place DSH authenticates without the socket (its
 * remote-connection route checks again from the Fetch request alone), so this
 * plugin answers GET / itself for an admitted trusted-network browser, serving
 * the Web app's index.html as that route does after a successful sign-in.
 *
 * DSH's Host/Origin fence still runs before authentication, so a page from
 * another site cannot drive DSH through a browser on the LAN. The network is
 * the trust boundary, as it is for crew-board's pages.
 */

import { Readable } from 'node:stream'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import type { Context } from '@deepseek-ai/cordis'
import type { ConnectionTrustRequest } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { DEFAULT_NETWORKS, fromTrustedNetwork, trustedNetworks } from './trust.ts'

export const name = 'dsh-crew-trusted-network'
export const inject = ['connection', 'connection.authentication']

export interface Config {
  /** CIDR blocks whose browsers are admitted; defaults to loopback, private LAN and Tailscale. */
  networks?: string[]
}

export function apply(ctx: Context, config: Config | undefined): void {
  const trusted = trustedNetworks(config?.networks ?? DEFAULT_NETWORKS)
  const peer = ctx.connection.createPeer({ principal: { kind: 'owner' } })
  const admits = (request: ConnectionTrustRequest): boolean => {
    const socket = request.socket as { readonly remoteAddress?: string } | undefined
    return fromTrustedNetwork(trusted, socket?.remoteAddress, header(request.headers, 'x-forwarded-for'))
  }
  ctx.connection.authentication.register({
    authenticate: request => admits(request) ? peer : undefined,
  })
  ctx.inject(['webServer'], (webCtx) => {
    webCtx.on('webserver/request', async (request, response, next) => {
      const url = new URL(request.url ?? '/', 'http://dsh.invalid')
      // Only the plain root page; the token and QR-login exchanges keep their own handling.
      if ((request.method !== 'GET' && request.method !== 'HEAD') || url.pathname !== '/' || url.search !== '') {
        await next()
        return
      }
      const facts: ConnectionTrustRequest = { headers: request.headers, method: request.method, url: url.href, socket: request.socket }
      if (!admits(facts)) { await next(); return }
      // The Host/Origin fence and providers, exactly as any other route.
      const admission = webCtx.connection.admit(facts)
      if (!('peer' in admission)) { await next(); return }
      const page = await webCtx.webServer.readResource(new Request(new URL('/index.html', `http://${request.headers.host ?? 'dsh.invalid'}`), { method: request.method, headers: headersOf(request.headers) }), admission.peer)
      response.writeHead(page.status, Object.fromEntries(page.headers))
      if (page.body === null || request.method === 'HEAD') { response.end(); return }
      Readable.fromWeb(page.body as WebReadableStream<Uint8Array>).pipe(response)
    })
  })
}

function headersOf(headers: Readonly<Record<string, string | string[] | undefined>>): Headers {
  const out = new Headers()
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) continue
    for (const one of Array.isArray(value) ? value : [value]) out.append(key, one)
  }
  return out
}

function header(headers: ConnectionTrustRequest['headers'], key: string): string | readonly string[] | null | undefined {
  if (typeof (headers as Headers).get === 'function') return (headers as Headers).get(key)
  return (headers as Readonly<Record<string, string | readonly string[] | undefined>>)[key]
}
