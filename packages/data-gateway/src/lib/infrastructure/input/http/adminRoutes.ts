import express from 'express'
import { AdminService } from '../../../application/admin/adminService'
import { CommandService, isTestedElement, testedNameOf } from '../../../application/admin/commandService'
import { Principal } from '../../../domain/auth/principal'
import { toHttpError } from './httpErrors'
import { zipOf } from '../../shared/zip'
import { notFound } from '../../../domain/errors/gatewayError'
import { SchemaDirectoryPort } from '../../../application/ports/input/schemaDirectoryPort'
import { AccessAdmin } from '../../../application/auth/accessAdmin'
import { qualify } from '../../../domain/auth/names'
import { ObservabilityAdmin } from '../../../application/observability/observabilityAdmin'
import { PersistAdmin } from '../../build/persist'

/** A route in a URL path segment: iot%2Fv1, and ~ for the schema at the root */
export const schemaParam = (raw: string | string[]): string => { const value = Array.isArray(raw) ? raw.join("/") : raw; return value === "~" ? "" : value }

/**
 * The administration of the workspaces over REST (docs/DATA_GATEWAY_ADMIN_PLAN.md §2.2), under {basePath}/admin, with
 * the authentication of the http transport. A workspace is named by its route, encoded in one segment (iot%2Fv1; ~ is
 * the root). Every read answers its version (ETag), every write says the one it changes (If-Match).
 */
export const adminRouter = (admin: AdminService, authenticate: express.RequestHandler, commands?: CommandService, directory?: SchemaDirectoryPort, roles?: AccessAdmin, observability?: ObservabilityAdmin, persist?: PersistAdmin): express.Router => {
	const router = express.Router()
	router.use(authenticate)
	const principal = (res: express.Response) => res.locals.principal as Principal
	const handle = (action: (req: express.Request, res: express.Response) => Promise<unknown>) =>
		async (req: express.Request, res: express.Response) => {
			try {
				const result = await action(req, res)
				// a new workspace, project or element: 201; a command started: 202
				const added = req.method === 'POST' && (req.path === '/workspaces' || /^\/workspaces\/[^/]+\/(projects|project-elements)$/.test(req.path))
				const created = added || (req.method === 'POST' && (result as any)?.status === 'running' && /\/commands\/[a-z]+$/.test(req.path))
				if (!res.headersSent) res.status(created ? (added ? 201 : 202) : 200).json(result)
			} catch (error: any) {
				const httpError = toHttpError(error)
				res.status(httpError.status).json(httpError.body)
			}
		}

	// the users, the roles and the permissions (docs/DATA_GATEWAY_AUTHORIZATION.md §8): those of the YAML and of the state
	if (roles) {
		const reasonOf = (req: express.Request) => (typeof req.body?.reason === 'string' ? req.body.reason : typeof req.query.reason === 'string' ? req.query.reason : undefined)
		const bodyOf = (req: express.Request) => req.body?.config ?? req.body
		// who asks and what its roles give it (any credential, about itself)
		router.get('/me', handle(async (_req, res) => roles.me(principal(res))))
		// where the gateway keeps its state, and its schema (without secrets)
		router.get('/state', handle(async (_req, res) => roles.state(principal(res))))
		// who may come in: the methods of authentication (never a secret), and the actions there are
		router.get('/access', handle(async (_req, res) => roles.access(principal(res))))
		// what each schema has, for its roles and permissions: its views, its stages, its entities
		router.get('/scopes', handle(async (_req, res) => { roles.require(principal(res)); return admin.scopes() }))
		router.get('/changes', handle(async (req, res) => roles.changes(principal(res), Number(req.query.limit ?? 100))))

		router.get('/users', handle(async (_req, res) => roles.users(principal(res))))
		router.put('/users/:name', handle(async (req, res) => roles.putUser(principal(res), String(req.params.name), bodyOf(req), reasonOf(req))))
		router.post('/users/:name/keys', handle(async (req, res) => roles.createKey(principal(res), String(req.params.name), req.body?.name, reasonOf(req))))
		router.delete('/users/:name', handle(async (req, res) => { await roles.remove(principal(res), 'user', String(req.params.name), reasonOf(req)); return { removed: String(req.params.name) } }))
		router.post('/users/:name/revert', handle(async (req, res) => { await roles.revert(principal(res), 'user', String(req.params.name), reasonOf(req)); return { reverted: String(req.params.name) } }))

		// the roles of the administration
		router.get('/roles', handle(async (_req, res) => roles.roles(principal(res), undefined).filter(r => r.schema === undefined)))
		router.put('/roles/:name', handle(async (req, res) => roles.putRole(principal(res), String(req.params.name), bodyOf(req), reasonOf(req))))
		router.delete('/roles/:name', handle(async (req, res) => { await roles.remove(principal(res), 'role', String(req.params.name), reasonOf(req)); return { removed: String(req.params.name) } }))
		router.post('/roles/:name/revert', handle(async (req, res) => { await roles.revert(principal(res), 'role', String(req.params.name), reasonOf(req)); return { reverted: String(req.params.name) } }))

		// what the gateway adds to the roles of λORM of a schema (its route in one segment: iot%2Fv1, ~ the root; the name, view.role)
		const named = (req: express.Request) => qualify(schemaParam(String(req.params.schema)), String(req.params.name))
		router.get('/schemas/:schema/roles', handle(async (req, res) => roles.roles(principal(res), schemaParam(String(req.params.schema)))))
		router.put('/schemas/:schema/roles/:name', handle(async (req, res) => roles.putRole(principal(res), named(req), bodyOf(req), reasonOf(req))))
		router.delete('/schemas/:schema/roles/:name', handle(async (req, res) => { await roles.remove(principal(res), 'role', named(req), reasonOf(req)); return { removed: named(req) } }))
		router.post('/schemas/:schema/roles/:name/revert', handle(async (req, res) => { await roles.revert(principal(res), 'role', named(req), reasonOf(req)); return { reverted: named(req) } }))
	}

	// the observability of the gateway, over the YAML (docs/DATA_GATEWAY.md §8.2): saved, the gateway applies it
	if (observability) {
		router.get('/observability', handle(async (_req, res) => observability.get(principal(res))))
		router.put('/observability', handle(async (req, res) => observability.put(principal(res), req.body?.config ?? req.body, req.body?.reason)))
		router.delete('/observability', handle(async (req, res) => observability.remove(principal(res), typeof req.query.reason === 'string' ? req.query.reason : undefined)))
	}

	// where the state is kept (docs/GATEWAY_STATE.md §2): another database or another mapping, copied there with λORM
	if (persist) {
		const reasonOf = (req: express.Request) => (typeof req.body?.reason === 'string' ? req.body.reason : typeof req.query.reason === 'string' ? req.query.reason : undefined)
		router.put('/persist/connection', handle(async (req, res) => persist.connection(principal(res), req.body, reasonOf(req))))
		router.put('/persist/schema', handle(async (req, res) => persist.schema(principal(res), req.body?.text, reasonOf(req))))
		router.delete('/persist', handle(async (req, res) => persist.reset(principal(res), reasonOf(req))))
	}

	// what this credential may do here: the UI shows the actions with it
	router.get('/', handle(async (_req, res) => ({ enabled: true, can: admin.can(principal(res)) })))
	router.get('/workspaces', handle(async (_req, res) => admin.workspaces(principal(res))))
	router.post('/workspaces', handle(async (req, res) => admin.create(principal(res), req.body ?? {})))
	router.delete('/workspaces/:schema', handle(async (req, res) => admin.remove(principal(res), schemaParam(req.params.schema), req.query.confirm)))
	// the history of the schema (docs/OBSERVABILITY.md §5.3): ?since=&target=&kind=&limit=&cursor=, the newest first
	router.get('/workspaces/:schema/history', handle(async (req, res) =>
		admin.changes(principal(res), schemaParam(req.params.schema), req.query as Record<string, unknown>)))
	router.get('/workspaces/:schema/schema', handle(async (req, res) => {
		const file = await admin.readSchema(principal(res), schemaParam(req.params.schema))
		res.setHeader('ETag', `"${file.version}"`)
		return file
	}))
	router.put('/workspaces/:schema/schema', handle(async (req, res) => {
		const ifMatch = (req.header('if-match') ?? '').replace(/^W\//, '').replace(/^"|"$/g, '') || req.body?.version
		const result = await admin.writeSchema(principal(res), schemaParam(req.params.schema), req.body?.text, ifMatch)
		res.setHeader('ETag', `"${result.version}"`)
		return result
	}))
	// a project of the application in its own file, and an element of a project (λORM ≥ 6)
	router.post('/workspaces/:schema/projects', handle(async (req, res) => admin.createProject(principal(res), schemaParam(req.params.schema), req.body ?? {})))
	// a function or a script is saved only if its tests pass (the commands: the schema reloaded with it, its tests run, put back if not)
	const saveElement = (op: 'add' | 'set') => handle(async (req, res) => {
		const who = principal(res)
		const path = schemaParam(req.params.schema)
		const body = req.body ?? {}
		if (!commands || !isTestedElement(body.element)) return op === 'add' ? admin.addProjectElement(who, path, body) : admin.updateProjectElement(who, path, body)
		return commands.savedTested(who, path, testedNameOf(body.project, body.element), () => admin.saveProjectElement(who, path, body, op),
			(file, text, version) => admin.restoreProjectFile(who, path, file, text, version))
	})
	router.post('/workspaces/:schema/project-elements', saveElement('add'))
	router.put('/workspaces/:schema/project-elements', saveElement('set'))
	// an element renamed (its signature and the calls of its tests too) or removed: put back when the schema doesn't start
	// with the change; a function or a script renamed, also when its tests fail (by its new name)
	const changeElement = (op: 'rename' | 'remove') => handle(async (req, res) => {
		const who = principal(res)
		const path = schemaParam(req.params.schema)
		const body = req.body ?? {}
		const change = () => admin.changeProjectElement(who, path, body, op)
		// the element as it is now: its name, and the name it is called by
		const answer = (done: Record<string, any>) => ({ project: done.project, file: done.file, version: done.version, element: done.element?.name, ...(done.called ? { called: done.called } : {}), ...(done.tests ? { tests: done.tests } : {}) })
		if (!commands) return answer(await change())
		const label = op === 'rename' ? `${String(body.name)} (to ${String(body.to)})` : String(body.name)
		// of a function or a script renamed, its tests run by its new name: known once it is renamed (read after the change)
		let tested: string | undefined
		const done = await commands.changedChecked(who, path, { label, done: op === 'rename' ? 'renamed' : 'removed', get tested () { return tested } }, async () => {
			const changed = await change()
			if (op === 'rename' && isTestedElement(changed.element)) tested = testedNameOf(changed.project, changed.element)
			return changed
		}, (file, text, version) => admin.restoreProjectFile(who, path, file, text, version))
		return answer(done)
	})
	router.post('/workspaces/:schema/project-elements/rename', changeElement('rename'))
	router.delete('/workspaces/:schema/project-elements', changeElement('remove'))
	// the file of a project of the application (λORM ≥ 6): ?file=projects/crm.yaml, as application.projects[].file says it
	router.get('/workspaces/:schema/project-file', handle(async (req, res) => {
		const file = await admin.readProjectFile(principal(res), schemaParam(req.params.schema), req.query.file)
		res.setHeader('ETag', `"${file.version}"`)
		return file
	}))
	router.put('/workspaces/:schema/project-file', handle(async (req, res) => {
		const ifMatch = (req.header('if-match') ?? '').replace(/^W\//, '').replace(/^"|"$/g, '') || req.body?.version
		const result = await admin.writeProjectFile(principal(res), schemaParam(req.params.schema), req.query.file ?? req.body?.file, req.body?.text, ifMatch)
		res.setHeader('ETag', `"${result.version}"`)
		return result
	}))
	// the projects of the application (λORM ≥ 6), each in its file next to the lambdaORM.yaml
	router.get('/workspaces/:schema/projects', handle(async (req, res) => admin.projects(principal(res), schemaParam(req.params.schema))))
	router.get('/workspaces/:schema/projects/:name', handle(async (req, res) => {
		const file = await admin.projectContent(principal(res), schemaParam(req.params.schema), String(req.params.name))
		res.setHeader('ETag', `"${file.version}"`)
		return file
	}))
	router.put('/workspaces/:schema/projects/:name', handle(async (req, res) => {
		const ifMatch = (req.header('if-match') ?? '').replace(/^W\//, '').replace(/^"|"$/g, '') || req.body?.version
		const result = await admin.writeProject(principal(res), schemaParam(req.params.schema), String(req.params.name), req.body?.text, ifMatch)
		res.setHeader('ETag', `"${result.version}"`)
		return result
	}))
	router.patch('/workspaces/:schema/schema', handle(async (req, res) => {
		const result = await admin.patchSchema(principal(res), schemaParam(req.params.schema), req.body ?? {})
		res.setHeader('ETag', `"${result.version}"`)
		return result
	}))
	router.post('/workspaces/:schema/references', handle(async (req, res) => admin.references(principal(res), schemaParam(req.params.schema), req.body?.at)))
	// the domain as the schema serves it (extends and relations completed), through the worker
	const domainOf = async (req: express.Request, res: express.Response) => {
		const served = directory?.schemas().find(s => s.path === schemaParam(req.params.schema))
		if (!served) throw notFound(`no schema "${schemaParam(req.params.schema)}"`)
		return served.gateway.domain({ principal: principal(res), transport: 'admin' })
	}
	router.post('/workspaces/:schema/build', handle(async (req, res) => {
		const result = await admin.build(principal(res), schemaParam(req.params.schema), req.body ?? {}, await domainOf(req, res))
		return { language: result.language, files: result.files.map(f => ({ path: f.path, written: f.written, bytes: Buffer.byteLength(f.content) })) }
	}))
	router.get('/workspaces/:schema/build.zip', handle(async (req, res) => {
		// model=false, repositories=false: only the other (as the -m and -r of the CLI)
		const result = await admin.build(principal(res), schemaParam(req.params.schema), { language: req.query.language ?? 'node', model: req.query.model !== 'false', repositories: req.query.repositories !== 'false' }, await domainOf(req, res))
		res.status(200).type('application/zip').setHeader('Content-Disposition', `attachment; filename="${(schemaParam(req.params.schema) || 'root').replace(/\//g, '_')}-${result.language}.zip"`)
		res.send(zipOf(result.files.map(f => ({ path: f.path, content: f.content }))))
		return undefined
	}))
	router.delete('/workspaces/:schema/files', handle(async (req, res) => admin.removeCode(principal(res), schemaParam(req.params.schema), req.query.dir)))
	router.get('/workspaces/:schema/files.zip', handle(async (req, res) => {
		const folder = await admin.folderFiles(principal(res), schemaParam(req.params.schema), req.query.dir)
		res.status(200).type('application/zip').setHeader('Content-Disposition', `attachment; filename="${(schemaParam(req.params.schema) || 'root').replace(/\//g, '_')}-${folder.name}.zip"`)
		res.send(zipOf(folder.files))
		return undefined
	}))
	router.get('/workspaces/:schema/files', handle(async (req, res) => admin.files(principal(res), schemaParam(req.params.schema), req.query.dir)))
	router.get('/workspaces/:schema/files/content', handle(async (req, res) => admin.fileContent(principal(res), schemaParam(req.params.schema), req.query.path)))
	router.get('/workspaces/:schema/stages/:stage/routing', handle(async (req, res) => admin.stageRouting(principal(res), schemaParam(req.params.schema), String(req.params.stage))))
	router.get('/workspaces/:schema/variables', handle(async (req, res) => admin.variables(principal(res), schemaParam(req.params.schema))))
	router.put('/workspaces/:schema/variables', handle(async (req, res) => admin.setVariables(principal(res), schemaParam(req.params.schema), req.body ?? {})))
	router.post('/validate', handle(async (req, res) => admin.validate(principal(res), req.body?.text)))
	router.get('/session', handle(async (_req, res) => admin.session(principal(res))))
	router.put('/session', handle(async (req, res) => admin.saveSession(principal(res), req.body ?? {})))
	router.get('/expressions', handle(async (_req, res) => admin.expressionLanguage(principal(res))))
	router.post('/expressions/check', handle(async (req, res) => admin.checkExpression(principal(res), req.body ?? {})))
	router.get('/workbench', handle(async (req, res) => {
		const schema = typeof req.query.schema === 'string' ? schemaParam(req.query.schema) : undefined
		const result = await admin.workbench(principal(res), schema)
		const etag = `"${result.version}"`
		res.setHeader('ETag', etag)
		if (req.header('if-none-match') === etag) {
			res.status(304).end()
			return undefined
		}
		return result
	}))
	router.put('/workbench', handle(async (req, res) => admin.putItems(principal(res), req.body ?? {})))
	router.post('/workbench/remove', handle(async (req, res) => admin.removeItems(principal(res), req.body ?? {})))
	if (commands) {
		// the commands of a workspace (§4): their panel, the preview of the ones that change the databases, the jobs
		router.get('/workspaces/:schema/commands', handle(async (req, res) => commands.summary(principal(res), schemaParam(req.params.schema))))
		// the outbox of a schema (docs/OUTBOX_DISPATCHER.md §5): its dead events, and one back to pending
		router.get('/workspaces/:schema/outbox', handle(async (req, res) => commands.outbox(principal(res), schemaParam(req.params.schema), req.query.status, req.query.limit)))
		// the writes that wait for a person (docs/MUTATION_APPROVAL.md §4)
		router.get('/workspaces/:schema/approvals', handle(async (req, res) => commands.approvals(principal(res), schemaParam(req.params.schema), req.query.status, req.query.limit)))
		router.post('/workspaces/:schema/approvals/:id/approve', handle(async (req, res) => commands.decide(principal(res), schemaParam(req.params.schema), String(req.params.id), 'approve')))
		router.post('/workspaces/:schema/approvals/:id/reject', handle(async (req, res) => commands.decide(principal(res), schemaParam(req.params.schema), String(req.params.id), 'reject', req.body?.reason)))
		router.post('/workspaces/:schema/outbox/:id/retry', handle(async (req, res) => commands.retryOutbox(principal(res), schemaParam(req.params.schema), String(req.params.id))))
		// the tests of functions of the projects (λORM ≥ 6): { functions?, stage? }, their results
		router.post('/workspaces/:schema/function-tests', handle(async (req, res) => commands.functionTests(principal(res), schemaParam(req.params.schema), req.body ?? {})))
		// the database of a source as it is (docs/SOURCE.md §8.1)
		router.get('/workspaces/:schema/sources/:source/structure', handle(async (req, res) => commands.structure(principal(res), schemaParam(req.params.schema), String(req.params.source), req.query.stage)))
		router.post('/workspaces/:schema/commands/:command/preview', handle(async (req, res) => commands.preview(principal(res), schemaParam(req.params.schema), String(req.params.command), req.body ?? {})))
		router.post('/workspaces/:schema/commands/:command', handle(async (req, res) => commands.run(principal(res), schemaParam(req.params.schema), String(req.params.command), req.body ?? {})))
		router.get('/workspaces/:schema/jobs', handle(async (req, res) => commands.jobsOf(principal(res), schemaParam(req.params.schema))))
		router.get('/workspaces/:schema/jobs/:id', handle(async (req, res) => commands.job(principal(res), schemaParam(req.params.schema), String(req.params.id))))
	}
	return router
}
