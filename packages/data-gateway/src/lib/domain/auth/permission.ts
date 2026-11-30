/**
 * What a credential may do (docs/DATA_GATEWAY.md §6.2, docs/DATA_GATEWAY_AUTHORIZATION.md):
 * - read, write: never given by the gateway; a principal has them when its role of λORM reads (or writes) some entity.
 *   read: schema, plan, metadata, model, parameters, constraints, stage exists, what is saved in the workspaces
 *   (workbench/); a query is checked entity by entity (domain/auth/access.ts), and by λORM
 *
 * The actions of a role (RoleConfig.actions), what is not reading or writing an entity:
 * - script: executeScript (a 3xpr script can do anything inside: it is not classified)
 * - queue: executeQueued (plus write when the query writes)
 * - stage.export: export the data of a stage (every row: it is not of a role of λORM)
 * - stage.import: import data into a stage
 *
 * The administration of the workspaces (transports.management, docs/DATA_GATEWAY_ADMIN_PLAN.md): never given by default, only
 * when a credential lists them. The sections of a schema, each to read and to write (write gives read):
 * - config.read / config.write: the whole lambdaorm.yaml (its file, its history, its validation) and what the schema is
 *   (name, description, version); write also pull, introspect and incorporate (they rewrite the schema)
 * - domain.read / domain.write: its entities, abstracts and enums
 * - infrastructure.read / infrastructure.write: its mappings, sources, stages, views and their roles, the variables of
 *   its connections (.env)
 * - application.read / application.write: its application section
 * - state.read: the files of data/
 * - sourceCode.read / sourceCode.write: the files of src/; write also generates the code of the domain (build)
 * And:
 * - schema.admin: create and remove workspaces
 * - workbench.write: save queries, scripts and diagrams in the workspaces (without touching the schema)
 * - ddl: change the structure of the databases of a stage (push, drop)
 * - session.admin: list every session of management and revoke those of other credentials
 *   (docs/DATA_GATEWAY_SESSIONS_PLAN.md); without it, a credential sees and closes only its own
 * - approve: approve or reject the writes that wait for a person (docs/MUTATION_APPROVAL.md), never its own
 * - destructive: with ddl, a push or a migration that loses data (allowDestructive; docs/DATA_GATEWAY_AUTHORIZATION.md)
 * - roles: see and change the roles kept in the state of the gateway (docs/DATA_GATEWAY_AUTHORIZATION.md)
 * - observability: see and change the observability of the gateway (its metrics, logs and traces, where they go and
 *   where they are seen); a change restarts the edge and the workers whose SDK changes (docs/DATA_GATEWAY.md §8.2)
 * - persist: see and change where the gateway keeps its state and the mapping of its tables; a change copies the state
 *   there and restarts the gateway (docs/GATEWAY_STATE.md §2)
 */
export type DataPermission = 'read' | 'write' | 'script' | 'queue' | 'stage.export' | 'stage.import'
/** the sections of a schema, to read and to write (docs/DATA_GATEWAY_AUTHORIZATION.md §3.2) */
export type SectionPermission =
	| 'config.read' | 'config.write' | 'domain.read' | 'domain.write' | 'infrastructure.read' | 'infrastructure.write'
	| 'application.read' | 'application.write' | 'state.read' | 'sourceCode.read' | 'sourceCode.write'
export type AdminPermission = SectionPermission | 'schema.admin' | 'workbench.write' | 'ddl' | 'session.admin' | 'approve' | 'destructive' | 'roles' | 'observability' | 'persist'
export type Permission = DataPermission | AdminPermission

/** What a credential without a list of permissions gets: every permission of the data, none of the administration */
export const ALL_PERMISSIONS: readonly Permission[] = ['read', 'write', 'script', 'queue', 'stage.export', 'stage.import']

export const SECTION_PERMISSIONS: readonly SectionPermission[] = [
	'config.read', 'config.write', 'domain.read', 'domain.write', 'infrastructure.read', 'infrastructure.write',
	'application.read', 'application.write', 'state.read', 'sourceCode.read', 'sourceCode.write'
]

/** the reads of the sections: someone with one of them sees the schema in the administration */
export const SECTION_READS: readonly SectionPermission[] = SECTION_PERMISSIONS.filter(p => p.endsWith('.read'))

export const ADMIN_PERMISSIONS: readonly AdminPermission[] = [...SECTION_PERMISSIONS, 'schema.admin', 'workbench.write', 'ddl', 'session.admin', 'approve', 'destructive', 'roles', 'observability', 'persist']

/** The actions of before (5.x) and what they are now: a configuration that names them doesn't start */
export const OLD_ACTIONS: Record<string, string> = {
	schemaRead: 'config.read, domain.read, infrastructure.read, application.read, state.read or sourceCode.read',
	schemaWrite: 'config.write, domain.write, infrastructure.write or application.write',
	build: 'sourceCode.write',
	stageExport: 'stage.export',
	stageImport: 'stage.import',
	schemaAdmin: 'schema.admin',
	workbenchWrite: 'workbench.write',
	sessionAdmin: 'session.admin'
}

/** what some actions give: each one, and the read of each write of a section (infrastructure.write: infrastructure.read too) */
export const withImplied = (actions: Iterable<Permission>): Permission[] => {
	const all = new Set<Permission>(actions)
	for (const action of [...all]) if (action.endsWith('.write')) all.add(action.replace(/\.write$/, '.read') as Permission)
	return [...all]
}

export const KNOWN_PERMISSIONS: readonly Permission[] = [...ALL_PERMISSIONS, ...ADMIN_PERMISSIONS]

export const isPermission = (value: unknown): value is Permission =>
	typeof value === 'string' && (KNOWN_PERMISSIONS as readonly string[]).includes(value)

/** The actions of a role of the administration: of the gateway, not of a schema */
export const GATEWAY_ACTIONS: readonly Permission[] = ['roles', 'observability', 'persist', 'schema.admin', 'session.admin']

/** The actions of a role of a schema: every permission but read and write (they come from its role of λORM) and those of the gateway */
export const SCHEMA_ACTIONS: readonly Permission[] = KNOWN_PERMISSIONS.filter(p => p !== 'read' && p !== 'write' && !GATEWAY_ACTIONS.includes(p))
