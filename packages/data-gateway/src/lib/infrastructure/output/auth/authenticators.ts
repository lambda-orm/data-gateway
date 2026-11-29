import { AuthenticatorPort, CredentialScheme, Headers } from '../../../application/ports/output/supportPorts'
import { UserConfig } from '../../../domain/config/dataGatewayConfig'
import { ANONYMOUS, AuthenticationResult, Principal } from '../../../domain/auth/principal'
import { UserLookupPort } from '../../../application/auth/authorizationCatalog'

export { secretEquals } from './secrets'

const header = (headers: Headers, name: string): string => {
	const value = headers[name.toLowerCase()]
	return Array.isArray(value) ? value[0] ?? '' : value ?? ''
}

/**
 * Who a user is (docs/DATA_GATEWAY_AUTHORIZATION.md §4): its name, its views and roles, its context; before a schema,
 * the actions of its roles of the administration (each schema adds those of its roles there)
 */
export const principalOfUser = (name: string, user: UserConfig, users: UserLookupPort, via: Principal['via'], key?: string): Principal => ({
	name,
	permissions: new Set(users.adminActionsOf(user.roles)),
	roles: [...user.roles],
	views: [...user.views],
	via,
	...(key ? { key } : {}),
	...(user.context ? { context: { ...user.context } } : {})
})

/** recognized: the request brought a credential of its kind (another method of authentication.methods may take it if not) */
const ofKey = (users: UserLookupPort, value: string, via: 'apikey' | 'bearer', reason: string): AuthenticationResult => {
	const found = users.byKey(value)
	return found ? { valid: true, principal: principalOfUser(found.name, found.user, users, via, found.key) } : { valid: false, reason, recognized: value !== '' }
}

/** adapter: none — open access, every permission. */
export class NoneAuthenticator implements AuthenticatorPort {
	public async authenticate (): Promise<AuthenticationResult> {
		return { valid: true, principal: ANONYMOUS }
	}

	public scheme (): CredentialScheme { return { type: 'none' } }
}

/** Authorization: Bearer <the API key of a user> */
export class BearerAuthenticator implements AuthenticatorPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly users: UserLookupPort) {}

	public async authenticate (headers: Headers): Promise<AuthenticationResult> {
		const authorization = header(headers, 'authorization')
		const token = authorization.startsWith('Bearer ') ? authorization.substring(7) : ''
		return ofKey(this.users, token, 'bearer', 'a valid key is required (Authorization: Bearer <key>)')
	}

	public scheme (): CredentialScheme { return { type: 'bearer' } }
}

/** <header>: <the API key of a user> (default X-Api-Key) */
export class ApiKeyAuthenticator implements AuthenticatorPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly users: UserLookupPort, private readonly headerName = 'x-api-key') {}

	public async authenticate (headers: Headers): Promise<AuthenticationResult> {
		return ofKey(this.users, header(headers, this.headerName), 'apikey', `a valid API key is required (${this.headerName})`)
	}

	public scheme (): CredentialScheme { return { type: 'apikey', header: this.headerName } }
}

/** Authorization: Basic base64(username:password) of a user */
export class BasicAuthenticator implements AuthenticatorPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly users: UserLookupPort) {}

	public async authenticate (headers: Headers): Promise<AuthenticationResult> {
		const authorization = header(headers, 'authorization')
		const decoded = authorization.startsWith('Basic ') ? Buffer.from(authorization.substring(6), 'base64').toString('utf8') : ''
		const separator = decoded.indexOf(':')
		const username = separator >= 0 ? decoded.substring(0, separator) : ''
		const password = separator >= 0 ? decoded.substring(separator + 1) : ''
		const found = authorization.startsWith('Basic ') ? this.users.byPassword(username, password) : undefined
		if (found) return { valid: true, principal: principalOfUser(found.name, found.user, this.users, 'basic') }
		return { valid: false, reason: 'a valid user and password are required (Authorization: Basic)', recognized: authorization.startsWith('Basic ') }
	}

	public scheme (): CredentialScheme { return { type: 'basic' } }
}

/**
 * authentication.methods (docs/JWT.md): several, in order. The first whose kind of credential the request brings decides
 * (valid or not: a wrong API key is not tried as a token); with none, the reasons of all of them.
 */
export class MethodsAuthenticator implements AuthenticatorPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly methods: AuthenticatorPort[]) {}

	public async authenticate (headers: Headers): Promise<AuthenticationResult> {
		const reasons: string[] = []
		let challenge: string | undefined
		for (const method of this.methods) {
			const result = await method.authenticate(headers)
			if (result.valid || result.recognized !== false) return result
			if (result.reason) reasons.push(result.reason)
			challenge ??= result.challenge
		}
		return { valid: false, recognized: false, reason: reasons.join('; or ') || 'a valid credential is required', ...(challenge ? { challenge } : {}) }
	}

	/** how the first method takes the credential (what Swagger's Authorize offers) */
	public scheme (): CredentialScheme { return this.methods[0]?.scheme?.() ?? { type: 'none' } }
}
