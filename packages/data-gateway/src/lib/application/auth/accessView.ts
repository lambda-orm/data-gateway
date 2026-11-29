import { KNOWN_PERMISSIONS, Permission } from '../../domain/auth/permission'
import { AuthenticationConfig, DataGatewayConfig } from '../../domain/config/dataGatewayConfig'

/** An authentication as the administration shows it (docs/DATA_GATEWAY_AUTHORIZATION.md §8.1): what it takes, never a secret */
export interface DescribedAuthentication {
	adapter: AuthenticationConfig['adapter']
	type?: AuthenticationConfig['type']
	header?: string
	/** a method jwt: its issuer, the claims of the name, the views and the roles, and those of the context */
	jwt?: { issuer: string, audience: string[], name: string, views: string, roles: string, context: Record<string, string> }
	methods?: DescribedAuthentication[]
}

/** Where an authentication applies: the global one, the one of a transport, the one of a schema (the most specific wins) */
export interface PlacedAuthentication extends DescribedAuthentication {
	where: { level: 'global' } | { level: 'transport', transport: string } | { level: 'schema', schema: string }
}

export interface AccessDescription {
	/** every permission there is, for a role to name */
	permissions: readonly Permission[]
	authentications: PlacedAuthentication[]
}

const described = (a: AuthenticationConfig): DescribedAuthentication => ({
	adapter: a.adapter,
	...(a.type ? { type: a.type } : {}),
	...(a.header ? { header: a.header } : {}),
	...(a.jwt
		? {
				jwt: {
					issuer: a.jwt.issuer,
					audience: [...a.jwt.audience],
					name: a.jwt.principal.name,
					views: a.jwt.principal.views,
					roles: a.jwt.principal.roles,
					context: { ...a.jwt.context }
				}
			}
		: {}),
	...(a.methods ? { methods: a.methods.map(described) } : {})
})

/**
 * Who may come in, as the configuration says it (docs/DATA_GATEWAY_AUTHORIZATION.md §8.1): the authentications of every
 * level. It never says a secret (the secret of a jwt); the keys and the passwords are of the users.
 */
export const describeAccess = (config: Pick<DataGatewayConfig, 'authentication' | 'transports' | 'orm'>): AccessDescription => ({
	permissions: KNOWN_PERMISSIONS,
	authentications: [
		{ where: { level: 'global' }, ...described(config.authentication) },
		...Object.entries(config.transports)
			.map(([transport, t]) => [transport, (t as { authentication?: AuthenticationConfig } | undefined)?.authentication] as const)
			.filter((entry): entry is readonly [string, AuthenticationConfig] => entry[1] !== undefined)
			.map(([transport, a]) => ({ where: { level: 'transport' as const, transport }, ...described(a) })),
		...config.orm.schemas
			.filter(s => s.authentication)
			.map(s => ({ where: { level: 'schema' as const, schema: s.path }, ...described(s.authentication!) }))
	]
})
