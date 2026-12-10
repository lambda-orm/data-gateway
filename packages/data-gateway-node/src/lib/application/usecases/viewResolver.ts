import { GatewayError } from '../../domain/errors/gatewayError'
import { Principal } from '../../domain/auth/principal'
import { isOwner } from '../../domain/auth/names'

/**
 * The role of λORM of a request, its options.view (docs/DATA_GATEWAY_AUTHORIZATION.md §4): the one of its principal in
 * this schema (its role there: view.role, a view without roles), else the one of the schema (orm.schemas[].view), else
 * none (default, the domain). Never the client's (R2). A role the schema doesn't have is refused (403): a mistake in the
 * configuration never shows the whole domain.
 */
export class ViewResolver {
	// eslint-disable-next-line no-useless-constructor
	/**
	 * available: every role of λORM a query may name; viewNames: the views of the schema (λORM ≥ 5, getSchemaViewRoles),
	 * an entry for a view is one of them (without them, a view is the prefix of one of its roles)
	 */
	constructor (private readonly available: () => string[], private readonly schemaView?: string, private readonly viewNames?: () => string[]) {}

	/** the view, or undefined for the domain (default) */
	public of (principal: Principal): string | undefined {
		return this.check(principal.view ?? this.schemaView, principal.name)
	}

	/** a role of λORM of the schema (undefined or default: the domain); else 403 */
	public check (view: string | undefined, who: string): string | undefined {
		if (view === undefined || isOwner(view)) return undefined
		if (!this.available().includes(view)) {
			throw new GatewayError(403, 'ViewError', `the role "${view}" of "${who}" is not in the schema (${this.available().join(', ')})`)
		}
		return view
	}

	/**
	 * the roles of λORM the configuration names that the schema doesn't have: said when it loads. An entry for a view
	 * (crm) is there when the view has roles (crm.company)
	 */
	public missing (named: string[]): string[] {
		const available = this.available()
		return [...new Set([...named, ...(this.schemaView ? [this.schemaView] : [])])]
			.filter(v => !isOwner(v) && !available.includes(v) && !(this.viewNames ? this.viewNames().includes(v) : available.some(a => a.startsWith(`${v}.`))))
	}
}

/** No view: every request sees the domain (tests, a schema without views) */
export const NO_VIEWS = new ViewResolver(() => [], undefined)
