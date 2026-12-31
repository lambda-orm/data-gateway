import { forbiddenTarget, unreachable, viaProxy } from './proxy'
import { Credential, Kind } from './shared'

/** A connection to a data-gateway, as this browser keeps it */
export interface IdeConnection {
	id: string
	name: string
	protocol: 'http' | 'https'
	/** host, port and base path of its management, as the backend of the IDE reaches it: data-gateway:9292 */
	address: string
	kind: Kind
	header: string
	user: string
	/** kept only when remember */
	secret?: string
	remember: boolean
	/** the URLs of its REST, WebSocket and MCP when the backend of the IDE doesn't reach them at the ports the gateway
	 * tells, on its host (a proxy in front, another network) */
	restUrl?: string
	webSocketUrl?: string
	mcpUrl?: string
	/** OpenID Connect (kind oidc, docs/OIDC_LOGIN.md): its identity provider and its public client */
	issuer?: string
	clientId?: string
	scopes?: string
}

export const urlOf = (c: Pick<IdeConnection, 'protocol' | 'address'>) => `${c.protocol}://${c.address.trim().replace(/^[a-z]+:\/\//i, '').replace(/\/+$/, '')}`
export const credentialOf = (c: IdeConnection, secrets: Record<string, string>): Credential => ({ kind: c.kind, header: c.header, user: c.user, secret: c.secret ?? secrets[c.id] ?? '' })
/** Its management, through the backend of the IDE */
export const apiOf = (c: Pick<IdeConnection, 'protocol' | 'address'>) => viaProxy(urlOf(c))
/** What failed, said to the person: a target the IDE may not reach, a credential refused, a gateway not reached */
export const problemOf = (e: any, t: { invalid: string, unreachable: string }): string =>
	forbiddenTarget(e) ? e.message : e?.status === 401 || e?.status === 403 ? t.invalid : unreachable(e) ? `${t.unreachable} ${e?.message ?? ''}`.trim() : (e?.message ?? String(e))
