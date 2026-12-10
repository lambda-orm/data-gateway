// The fingerprint of a workspace (orm.watch): the lambdaORM.yaml and the files of its projects (λORM ≥ 6) reload its
// schema when they change; another file of the workspace doesn't.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { FileWorkspaceFiles } from '../../src/lib/infrastructure/output/discovery/workspaceWatch'

describe('the fingerprint of a workspace', () => {
	let dir: string
	beforeEach(() => {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fingerprint-'))
		fs.mkdirSync(path.join(dir, 'projects'))
		fs.writeFileSync(path.join(dir, 'lambdaORM.yaml'), 'domain: { entities: [] }\napplication:\n  projects:\n    - { name: Crm, file: projects/crm.yaml }\n')
		fs.writeFileSync(path.join(dir, 'projects', 'crm.yaml'), 'name: Crm\ncontent: []\n')
	})
	afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

	test('a change of a file of a project changes the schema; another file does not', () => {
		const files = new FileWorkspaceFiles()
		const before = files.fingerprint(dir)
		fs.writeFileSync(path.join(dir, 'notes.txt'), 'not of the schema')
		expect(files.fingerprint(dir)).toEqual(before)
		fs.writeFileSync(path.join(dir, 'projects', 'crm.yaml'), 'name: Crm\ncontent: [{ name: all, type: query, body: Customers }]\n')
		const after = files.fingerprint(dir)
		expect(after.schema).not.toBe(before.schema)
		expect(after.env).toBe(before.env)
	})
	test('a project without its file yet, or a lambdaORM.yaml that does not parse, still has a fingerprint', () => {
		const files = new FileWorkspaceFiles()
		fs.rmSync(path.join(dir, 'projects', 'crm.yaml'))
		expect(files.fingerprint(dir).schema).not.toBe('')
		fs.writeFileSync(path.join(dir, 'lambdaORM.yaml'), 'domain: [')
		expect(files.fingerprint(dir).schema).not.toBe('')
	})
})
