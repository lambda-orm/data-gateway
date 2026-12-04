// The commands of a workspace as jobs, without a database (docs/DATA_GATEWAY_ADMIN_PLAN.md §4): the preview that a
// command which changes the databases needs, one job at a time per schema, the permissions and what a job keeps.
import { CommandService, rowsPerEntity } from '../../src/lib/application/admin/commandService'
import { principal } from '../../src/lib/domain/auth/principal'
import { ConsoleLogger } from '../../src/lib/infrastructure/output/logger/loggers'
import { FixedClock } from '../helpers/fakes'
import { YamlAdapter } from '../../src/lib/infrastructure/output/admin/yamlAdapter'

const SCHEMA = 'domain:\n  entities:\n    # sold\n    - name: A\n      properties: [{name: id}]\n'
const files = new Map<string, string>([['/w/shop/lambdaORM.yaml', SCHEMA]])
const store: any = {
	read: async (ws: string, file: string) => files.has(`${ws}/${file}`) ? { text: files.get(`${ws}/${file}`), version: files.get(`${ws}/${file}`), modified: 'now' } : undefined,
	write: async (ws: string, file: string, text: string, expected?: string) => {
		if (expected !== undefined && files.get(`${ws}/${file}`) !== expected) throw Object.assign(new Error('changed'), { name: 'VersionConflict' })
		files.set(`${ws}/${file}`, text)
		return text
	},
	withLock: async (_ws: string, task: () => Promise<unknown>) => task()
}

const setup = () => {
	const calls: string[] = []
	let release: () => void = () => undefined
	const schema: any = {
		path: 'shop',
		workspace: '/w/shop',
		gateway: { version: async () => ({ version: '3.2.0' }) },
		commands: async (ctx: any, op: string, args: unknown[]) => {
			calls.push(`${op} ${JSON.stringify(args)} as ${ctx.principal.name}:${[...ctx.principal.permissions].join(',')}`)
			if (op === 'stages') return ['default', 'test']
			if (op === 'pushSentences') {
				return [{ source: 'main', sentences: ['CREATE TABLE A (id INT)', 'ALTER TABLE B ALTER COLUMN name TYPE VARCHAR(40)'], destructive: [{ sentence: 'ALTER TABLE B ALTER COLUMN name TYPE VARCHAR(40)', reason: 'B.name: length 80 → 40' }] }]
			}
			if (op === 'migrateSentences') return [{ source: 'main', version: '261125100000', sentences: ['DROP TABLE A'], destructive: [{ sentence: 'DROP TABLE A', reason: 'drops A' }] }]
			if (op === 'seedFiles') return ['data/countries.json']
			if (op === 'test') return [{ function: 'Crm.fullName', dialect: 'PostgreSQL', passed: true, date: '2026-12-02', tests: [] }]
			if (op === 'push') await new Promise<void>(resolve => { release = resolve })
			if (op === 'export') return { entities: [{ entity: 'A', rows: [{ id: 1 }] }] }
			const withB = { domain: { entities: [{ name: 'A', properties: [{ name: 'id' }] }, { name: 'B', properties: [{ name: 'id' }] }] } }
			if (op === 'pullSchema' || op === 'pull') return withB
			if (op === 'introspectSchema') {
				return { schema: withB, data: { entities: [{ entity: 'B', rows: [{ id: 1 }, { id: 2 }] }] }, entities: ['B'], sentences: [{ source: 'main', sentences: ['CREATE TABLE B (id INT)'], entities: ['B'] }] }
			}
			if (op === 'functionTests') return [{ function: 'Crm.fullName', dialect: 'PostgreSQL', passed: true, date: 'now', tests: [] }]
			if (op === 'sourceStructure') return { source: args[1], dialect: 'PostgreSQL', mapping: 'default', entities: [{ name: 'B', mapping: 'b', properties: [{ name: 'id', mapping: 'id', type: 'integer', dbType: 'integer' }] }] }
			return []
		}
	}
	let since = 'one'
	const service = new CommandService({
		anonymousAdmin: false, timeoutMs: 1000, previewTtlMs: 60000, keepJobs: 10,
		since: () => since,
		reloaded: async (_path, before) => { if (before === since) since = 'two' }
	}, () => [schema], store, new YamlAdapter(), new FixedClock(), new ConsoleLogger('error'))
	return { service, calls, release: () => release() }
}
const admin = principal('admin', ['read', 'ddl', 'stage.import', 'stage.export', 'workbench.write'])
const reader = principal('reader', ['read'])
const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const ended = async (service: CommandService, who: any, id: string) => { for (let i = 0; i < 100 && service.job(who, 'shop', id).status === 'running'; i++) await tick(); return service.job(who, 'shop', id) }

describe('commands as jobs', () => {
	test('push runs only its preview, once, on the stage it showed; one job at a time', async () => {
		const { service, calls, release } = setup()
		await expect(service.run(admin, 'shop', 'push', {})).rejects.toMatchObject({ status: 409, name: 'PreviewRequiredError' })
		await expect(service.preview(reader, 'shop', 'push', {})).rejects.toMatchObject({ status: 403 })
		const preview = await service.preview(admin, 'shop', 'push', { stage: 'test' })
		expect(preview).toMatchObject({ stage: 'test', sentences: [{ source: 'main', sentences: ['CREATE TABLE A (id INT)', expect.any(String)] }] })
		const job = await service.run(admin, 'shop', 'push', { previewId: preview.previewId, force: true }) as any
		expect(job).toMatchObject({ command: 'push', stage: 'test', status: 'running', credential: 'admin' })
		expect(calls.at(-1)).toBe('push ["test",true,false] as admin:read,ddl,stage.import,stage.export,workbench.write')
		await expect(service.run(admin, 'shop', 'fetch', {})).rejects.toMatchObject({ status: 409, name: 'BusyError' })
		release()
		await tick()
		await tick()
		expect(service.job(admin, 'shop', job.id)).toMatchObject({ status: 'done', finishedAt: expect.any(String) })
		await expect(service.run(admin, 'shop', 'push', { previewId: preview.previewId })).rejects.toMatchObject({ name: 'PreviewRequiredError' })
	})

	test('push: its preview says what can lose data; it runs that only with allowDestructive', async () => {
		const { service, calls, release } = setup()
		const preview = await service.preview(admin, 'shop', 'push', {})
		expect(preview.destructive).toEqual([{ source: 'main', sentence: 'ALTER TABLE B ALTER COLUMN name TYPE VARCHAR(40)', reason: 'B.name: length 80 → 40' }])
		const job = await service.run(admin, 'shop', 'push', { previewId: preview.previewId, allowDestructive: true }) as any
		expect(calls.at(-1)).toMatch(/^push \["default",false,true\]/)
		release()
		await ended(service, admin, job.id)
		const again = await service.preview(admin, 'shop', 'push', {})
		await service.run(admin, 'shop', 'push', { previewId: again.previewId })
		expect(calls.at(-1)).toMatch(/^push \["default",false,false\]/)
		release()
	})

	test('migrations lists; migrate goes back to the version of its preview, with its undo; seed shows its files', async () => {
		const { service, calls } = setup()
		const list = await service.run(reader, 'shop', 'migrations', {}) as any
		expect(calls.at(-1)).toMatch(/^migrations \[null,false\] as reader/)
		await ended(service, reader, list.id)
		await expect(service.preview(admin, 'shop', 'migrate', {})).rejects.toMatchObject({ status: 400 })
		await expect(service.preview(reader, 'shop', 'migrate', { version: '261125100000' })).rejects.toMatchObject({ status: 403 })
		const migrate = await service.preview(admin, 'shop', 'migrate', { version: '261124090000' })
		expect(migrate).toMatchObject({ version: '261124090000', destructive: [{ source: 'main', sentence: 'DROP TABLE A', reason: 'drops A' }] })
		const job = await service.run(admin, 'shop', 'migrate', { previewId: migrate.previewId, version: '000000000000', allowDestructive: true } as any) as any
		// the version is the one of the preview, not one sent after it
		expect(calls.at(-1)).toMatch(/^migrate \["default","261124090000",true\]/)
		await ended(service, admin, job.id)
		const seed = await service.preview(admin, 'shop', 'seed', { stage: 'test' })
		expect(seed).toMatchObject({ stage: 'test', files: ['data/countries.json'] })
		await service.run(admin, 'shop', 'seed', { previewId: seed.previewId })
		expect(calls.at(-1)).toMatch(/^seed \["test",false\]/)
	})

	test('a preview of another lambdaORM.yaml is not run', async () => {
		const { service } = setup()
		const preview = await service.preview(admin, 'shop', 'drop', {})
		files.set('/w/shop/lambdaORM.yaml', SCHEMA + '# changed\n')
		await expect(service.run(admin, 'shop', 'drop', { previewId: preview.previewId })).rejects.toMatchObject({ message: expect.stringMatching(/changed since the preview/) })
		files.set('/w/shop/lambdaORM.yaml', SCHEMA)
	})

	test('export needs stage.export (every row of the stage), saved in data/ workbench.write; the result only in the job alone', async () => {
		const { service } = setup()
		await expect(service.run(reader, 'shop', 'export', {})).rejects.toMatchObject({ status: 403 })
		await expect(service.run(principal('exporter', ['read', 'stage.export']), 'shop', 'export', { save: true })).rejects.toMatchObject({ status: 403 })
		const job = await service.run(admin, 'shop', 'export', { save: true }) as any
		await tick()
		await tick()
		expect(service.job(admin, 'shop', job.id)).toMatchObject({ status: 'done', file: expect.stringMatching(/^data\/default-/), result: { entities: [{ entity: 'A' }] } })
		expect(service.jobsOf(reader, 'shop')[0].result).toBeUndefined()
		expect([...files.keys()].some(f => f.startsWith('/w/shop/orm_state/jobs/'))).toBe(true)
	})

	test('import shows the rows of each entity; the panel says what may be run', async () => {
		const { service } = setup()
		expect(rowsPerEntity({ entities: [{ entity: 'A', rows: [{}, {}] }, { entity: 'B', rows: [] }] })).toEqual({ A: 2, B: 0 })
		await expect(service.preview(admin, 'shop', 'import', {})).rejects.toMatchObject({ status: 400 })
		expect(await service.summary(reader, 'shop')).toMatchObject({ stages: ['default', 'test'], can: { fetch: true, push: false, import: false } })
		await expect(service.run(admin, 'shop', 'nope', {})).rejects.toMatchObject({ status: 404 })
		expect(await service.run(reader, 'shop', 'version', {})).toEqual({ version: '3.2.0', schema: 'shop' })
	})
})

describe('commands that change the schema', () => {
	const owner = principal('owner', ['read', 'ddl', 'stage.import', 'config.write'])

	test('pull: the diff of the lambdaORM.yaml first; then written keeping its comments, with the state of the stage', async () => {
		const { service, calls } = setup()
		await expect(service.preview(admin, 'shop', 'pull', {})).rejects.toMatchObject({ status: 403 })
		const preview = await service.preview(owner, 'shop', 'pull', {}) as any
		expect(preview.diff).toMatchObject({ added: 3, removed: 0 })
		expect(preview.diff.hunks[0].lines.filter((l: any) => l.op === '+').map((l: any) => l.text.trim())).toEqual(['- name: B', 'properties:', '- name: id'])
		const job = await service.run(owner, 'shop', 'pull', { previewId: preview.previewId }) as any
		expect(await ended(service, owner, job.id)).toMatchObject({ status: 'done', result: { file: 'lambdaORM.yaml', added: 3 } })
		// as its preview: what the database doesn't have any more is also taken out of the schema
		expect(calls.some(c => c.startsWith('pull ["default"]'))).toBe(true)
		expect(files.get('/w/shop/lambdaORM.yaml')).toContain('# sold')
		expect(files.get('/w/shop/lambdaORM.yaml')).toContain('- name: B')
		files.set('/w/shop/lambdaORM.yaml', SCHEMA)
	})

	test('incorporate: the diff and the rows; written, then (reloaded) pushed and imported', async () => {
		const { service, calls, release } = setup()
		await expect(service.preview(principal('w', ['read', 'config.write']), 'shop', 'incorporate', { data: [{ id: 1 }], name: 'B' })).rejects.toMatchObject({ status: 403 })
		const preview = await service.preview(owner, 'shop', 'incorporate', { data: [{ id: 1 }, { id: 2 }], name: 'B' }) as any
		expect(preview).toMatchObject({ rows: { B: 2 }, diff: { added: 3 } })
		const job = await service.run(owner, 'shop', 'incorporate', { previewId: preview.previewId }) as any
		// the push of the fake waits to be let go
		for (let i = 0; i < 20 && !calls.some(c => c.startsWith('push ')); i++) await tick()
		release()
		expect(await ended(service, owner, job.id)).toMatchObject({ status: 'done', result: { imported: { B: 2 } } })
		expect(calls.filter(c => /^(push|import) /.test(c)).map(c => c.split(' ')[0])).toEqual(['push', 'import'])
		// the push is only of the entities incorporate creates or changes (λORM's introspect, S8)
		expect(calls.find(c => c.startsWith('push '))).toMatch(/^push \["default",false,false,\{"entities":\["B"\]\}\]/)
		files.set('/w/shop/lambdaORM.yaml', SCHEMA)
	})

	test('introspect: its preview also shows the sentences of its push, on the stage asked', async () => {
		const { service, calls } = setup()
		const preview = await service.preview(owner, 'shop', 'introspect', { stage: 'test', data: [{ id: 1 }], name: 'B' }) as any
		expect(preview).toMatchObject({ stage: 'test', rows: { B: 2 }, sentences: [{ source: 'main', sentences: ['CREATE TABLE B (id INT)'] }] })
		expect(calls.at(-1)).toMatch(/^introspectSchema \["test",\[\{"id":1\}\],"B"\]/)
	})
})

describe('commands of one source (docs/SOURCE.md §7)', () => {
	const owner = principal('owner', ['read', 'ddl', 'stage.import', 'config.write', 'infrastructure.read'])

	test('push: its preview and its run only on the source and the entities of the preview', async () => {
		const { service, calls, release } = setup()
		const preview = await service.preview(owner, 'shop', 'push', { stage: 'test', source: 'main', entities: ['A'] })
		expect(preview).toMatchObject({ stage: 'test', source: 'main', entities: ['A'] })
		expect(calls.at(-1)).toMatch(/^pushSentences \["test",\{"sources":\["main"\],"entities":\["A"\]\}\]/)
		// what the run sends is not what runs: the scope of the preview is
		await service.run(owner, 'shop', 'push', { previewId: preview.previewId, source: 'other' } as any)
		expect(calls.at(-1)).toMatch(/^push \["test",false,false,\{"sources":\["main"\],"entities":\["A"\]\}\]/)
		release()
	})

	test('drop, fetch and pull on one source', async () => {
		const { service, calls } = setup()
		const drop = await service.preview(owner, 'shop', 'drop', { source: 'main' })
		expect(calls.at(-1)).toMatch(/^dropSentences \["default",\{"sources":\["main"\]\}\]/)
		const dropped = await service.run(owner, 'shop', 'drop', { previewId: drop.previewId }) as any
		expect(calls.at(-1)).toMatch(/^drop \["default",false,\{"sources":\["main"\]\}\]/)
		await ended(service, owner, dropped.id)
		const fetched = await service.run(owner, 'shop', 'fetch', { source: 'main', entities: ['A'] }) as any
		expect(calls.at(-1)).toMatch(/^fetch \[null,\{"sources":\["main"\],"entities":\["A"\]\}\]/)
		expect(fetched).toMatchObject({ command: 'fetch', source: 'main', entities: ['A'] })
		await ended(service, owner, fetched.id)
		const pull = await service.preview(owner, 'shop', 'pull', { source: 'main' }) as any
		expect(calls.at(-1)).toMatch(/^pullSchema \["default",\{"sources":\["main"\]\}\]/)
		const pulled = await service.run(owner, 'shop', 'pull', { previewId: pull.previewId }) as any
		await ended(service, owner, pulled.id)
		expect(calls.some(c => c.startsWith('pull ["default",{"sources":["main"]}]'))).toBe(true)
		files.set('/w/shop/lambdaORM.yaml', SCHEMA)
	})

	test('a source is a name and the entities a list of names', async () => {
		const { service } = setup()
		await expect(service.preview(owner, 'shop', 'push', { source: 3 })).rejects.toMatchObject({ status: 400 })
		await expect(service.preview(owner, 'shop', 'push', { entities: 'A' })).rejects.toMatchObject({ status: 400 })
		await expect(service.run(owner, 'shop', 'fetch', { entities: [''] })).rejects.toMatchObject({ status: 400 })
		await expect(service.preview(owner, 'shop', 'migrate', { version: '261124090000', source: 'main' })).rejects.toMatchObject({ status: 400 })
	})

	test('the tests of the functions of the projects: application.write, on the stage asked (the first one, else)', async () => {
		const { service, calls } = setup()
		await expect(service.functionTests(principal('reader', ['read', 'application.read']), 'shop', {})).rejects.toMatchObject({ status: 403 })
		const reports = await service.functionTests(principal('dev', ['read', 'application.write']), 'shop', { functions: ['Crm.fullName'], stage: 'test' })
		expect(calls.at(-1)).toMatch(/^functionTests \["test",\["Crm.fullName"\]\]/)
		expect(reports).toEqual([expect.objectContaining({ function: 'Crm.fullName', passed: true })])
	})

	test('the structure of the database of a source: infrastructure.read', async () => {
		const { service, calls } = setup()
		await expect(service.structure(principal('reader', ['read']), 'shop', 'main', undefined)).rejects.toMatchObject({ status: 403 })
		const structure = await service.structure(owner, 'shop', 'main', 'test')
		expect(calls.at(-1)).toMatch(/^sourceStructure \["test","main"\]/)
		expect(structure).toMatchObject({ source: 'main', stage: 'test', dialect: 'PostgreSQL', readAt: expect.any(String), entities: [{ name: 'B', properties: [{ dbType: 'integer' }] }] })
		await expect(service.structure(owner, 'shop', 'main', 'nope')).rejects.toMatchObject({ status: 400 })
	})
})

describe('what a credential sees of the jobs and the outbox of a schema', () => {
	test('its permissions in the schema (its roles there) list the jobs and retry an event', async () => {
		const { service, calls } = setup()
		const outsider = principal('outsider', [])
		service.actions = { inSchema: (who: any) => who.name === 'outsider' ? principal('outsider', ['read', 'infrastructure.read', 'ddl']) : who } as any
		expect(service.jobsOf(outsider, 'shop')).toEqual([])
		await service.retryOutbox(outsider, 'shop', 'e1')
		expect(calls.at(-1)).toMatch(/^outboxRetry \["e1"\] as outsider/)
	})

	test('test runs the tests of the functions of the projects: without a preview, with config.write', async () => {
		const { service, calls } = setup()
		await expect(service.run(admin, 'shop', 'test', { stage: 'test' })).rejects.toMatchObject({ status: 403 })
		const tester = principal('tester', ['read', 'config.write'])
		const job = await service.run(tester, 'shop', 'test', { stage: 'test', functions: ['Crm'] }) as any
		expect(job).toMatchObject({ command: 'test', stage: 'test', status: 'running' })
		const done = await ended(service, tester, job.id)
		expect(done).toMatchObject({ status: 'done', result: [{ function: 'Crm.fullName', dialect: 'PostgreSQL', passed: true }] })
		expect(calls.at(-1)).toMatch(/^test \["test",\["Crm"\]\] as tester:/)
	})
})
