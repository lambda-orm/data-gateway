/**
 * What a credential may do (docs/DATA_GATEWAY.md §6.2, docs/DATA_GATEWAY_AUTHORIZATION.md):
 * - read, write: never given by the gateway; a principal has them when its role of λORM reads (or writes) some entity.
 *   read: schema, plan, metadata, model, parameters, constraints, stage exists, what is saved in the workspaces
 *   (workbench/); a query is checked entity by entity (domain/auth/access.ts), and by λORM
 *
 * The actions of a role (RoleConfig.actions), what is not reading or writing an entity:
 * - script: executeScript (a 3xpr script can do anything inside: it is not classified)
 * - queue: executeQueued (plus write when the query writes)
 * - stageExport: export the data of a stage (every row: it is not of a role of λORM)
 * - stageImport: import data into a stage
 *
 * The administration of the workspaces (transports.management, docs/DATA_GATEWAY_ADMIN_PLAN.md): never given by default, only
 * when a credential lists them:
 * - schemaRead: the lambdaORM.yaml of each workspace (without secrets) and its validation
 * - schemaWrite: change the lambdaORM.yaml
 * - schemaAdmin: create and remove workspaces
 * - workbenchWrite: save queries, scripts and diagrams in the workspaces (without touching the schema)
 * - ddl: change the structure of the databases of a stage (push, drop)
 * - build: generate the code of the domain (model and repositories) in src/ of the workspace
 * - sessionAdmin: list every session of management and revoke those of other credentials
 *   (docs/DATA_GATEWAY_SESSIONS_PLAN.md); without it, a credential sees and closes only its own
 * - approve: approve or reject the writes that wait for a person (docs/MUTATION_APPROVAL.md), never its own
 * - destructive: with ddl, a push or a migration that loses data (allowDestructive; docs/DATA_GATEWAY_AUTHORIZATION.md)
 * - roles: see and change the roles kept in the state of the gateway (docs/DATA_GATEWAY_AUTHORIZATION.md)
 * - observability: see and change the observability of the gateway (its metrics, logs and traces, where they go and
 *   where they are seen); a change restarts the edge and the workers whose SDK changes (docs/DATA_GATEWAY.md §8.2)
 * - persist: see and change where the gateway keeps its state and the mapping of its tables; a change copies the state
 *   there and restarts the gateway (docs/GATEWAY_STATE.md §2)
 */
export type DataPermission = 'read' | 'write' | 'script' | 'queue' | 'stageExport' | 'stageImport'
export type AdminPermission = 'schemaRead' | 'schemaWrite' | 'schemaAdmin' | 'workbenchWrite' | 'ddl' | 'build' | 'sessionAdmin' | 'approve' | 'destructive' | 'roles' | 'observability' | 'persist'
export type Permission = DataPermission | AdminPermission

/** What a credential without a list of permissions gets: every permission of the data, none of the administration */
export const ALL_PERMISSIONS: readonly Permission[] = ['read', 'write', 'script', 'queue', 'stageExport', 'stageImport']

export const ADMIN_PERMISSIONS: readonly AdminPermission[] = ['schemaRead', 'schemaWrite', 'schemaAdmin', 'workbenchWrite', 'ddl', 'build', 'sessionAdmin', 'approve', 'destructive', 'roles', 'observability', 'persist']

export const KNOWN_PERMISSIONS: readonly Permission[] = [...ALL_PERMISSIONS, ...ADMIN_PERMISSIONS]

export const isPermission = (value: unknown): value is Permission =>
	typeof value === 'string' && (KNOWN_PERMISSIONS as readonly string[]).includes(value)

/** The actions of a role of the administration: of the gateway, not of a schema */
export const GATEWAY_ACTIONS: readonly Permission[] = ['roles', 'observability', 'persist', 'schemaAdmin', 'sessionAdmin']

/** The actions of a role of a schema: every permission but read and write (they come from its role of λORM) and those of the gateway */
export const SCHEMA_ACTIONS: readonly Permission[] = KNOWN_PERMISSIONS.filter(p => p !== 'read' && p !== 'write' && !GATEWAY_ACTIONS.includes(p))
