import { Actor } from '@lambdaorm/base'
import { ALL_PERMISSIONS, Permission } from './permission'
import { RoleGrant } from './roles'
import { AccessMap } from './access'

/** Who is calling: the name of the credential (never its secret) and what it may do. */
export interface Principal {
	readonly name: string
	readonly permissions: ReadonlySet<Permission>
	/**
	 * Who it is for λORM and the audit: the credential, and the session, the client and the IP when the transport knows
	 * them. Set by the gateway, never taken from the request.
	 */
	readonly actor?: Actor
	/**
	 * The context of λORM of who calls (docs/JWT.md): what the row filters of the views, the defaults and the conditions
	 * read. From the identity (the claims of a token), never from the request.
	 */
	readonly context?: Record<string, unknown>
	/** Its role of λORM in the schema of its request, the options.view (view.role; the facade of the schema puts it, from its role there) */
	readonly view?: string
	/** how it came in: an API key, user and password, a JWT (docs/DATA_GATEWAY_AUTHORIZATION.md §2) */
	readonly via?: 'apikey' | 'bearer' | 'basic' | 'jwt' | 'session'
	/** the key it came in with (its name, never its value) */
	readonly key?: string
	/**
	 * by entity, what it may do in the stage of its request (the facade of the schema puts it, once the stage is chosen):
	 * none, its permissions read and write say it for every entity
	 */
	readonly access?: AccessMap
	/** When its credential ends (the exp of a token, epoch ms): a session or a connection doesn't outlive it */
	readonly expiresAt?: number
	/** its writes wait for a person to approve them (docs/MUTATION_APPROVAL.md): of its roles */
	readonly approval?: 'writes'
	/** the names of its roles (one by schema, <schema>.<view>.<role>, and of the administration): of its user or of the claim of its token */
	readonly roles?: readonly string[]
	/**
	 * its role as it applies in the schema it calls (the edge fills it: it knows the schema); the facade of the schema
	 * chooses with it the stage, and its access and its permissions become those of its role
	 */
	readonly grants?: readonly RoleGrant[]
	/** of a session (the IDE): by schema, the role of λORM (view.role) and the stage it chose to work with */
	readonly choices?: Readonly<Record<string, { view?: string, stage?: string }>>
	/** what it chose in the schema it calls (the edge puts it, from its choices): used when the request doesn't say */
	readonly choice?: { view?: string, stage?: string }
	/** the stage of λORM of the request, once chosen */
	readonly stage?: string
	/** the most rows its request may ask for (options.maxRows), once chosen */
	readonly maxRows?: number
}

export const principal = (name: string, permissions: readonly Permission[], actor?: Actor): Principal =>
	actor ? { name, permissions: new Set(permissions), actor } : { name, permissions: new Set(permissions) }

/** The principal with its actor: the credential plus what the transport knows (session, client, IP) */
export const withActor = (who: Principal, actor: Omit<Actor, 'credential'>): Principal => {
	const known = Object.fromEntries(Object.entries(actor).filter(([, value]) => value !== undefined && value !== ''))
	return { ...who, actor: { ...who.actor, credential: who.name, ...known } }
}

/** The caller when authentication is `adapter: none`: open access, every permission. */
export const ANONYMOUS: Principal = principal('anonymous', ALL_PERMISSIONS)

export interface AuthenticationResult {
	valid: boolean
	principal?: Principal
	reason?: string
	/**
	 * false: there is no credential of this kind in the request (no header of its key, no token of its shape), so
	 * another method may take it (authentication.methods); undefined or true: it was its kind, valid or not
	 */
	recognized?: boolean
	/** the status of a refusal that is not 401: 503 when the issuer of the tokens can't be reached */
	status?: number
	/** WWW-Authenticate of the 401 (Bearer error="invalid_token") */
	challenge?: string
}

/** A refused authentication as every transport answers it: its status, the message and the WWW-Authenticate */
export const refusalOf = (result: AuthenticationResult): { status: number, message: string, challenge?: string } => ({
	status: result.status ?? 401,
	message: result.reason ?? 'a valid credential is required',
	...(result.challenge ? { challenge: result.challenge } : {})
})
