// The backups of a source (docs/BACKUP.md): where they go in its connection, and the panel that starts, follows, stops,
// resumes, cancels, restores and deletes them.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ActionList } from '../src/components/ActionList'
import { BackupsOwner, useBackupActions } from '../src/components/BackupActions'
import { BackupDestination } from '../src/components/BackupDestination'
import { StorageFields } from '../src/components/StorageFields'
import { BackupsPanel } from '../src/components/BackupsPanel'
import { CommandsPanel } from '../src/components/CommandsPanel'
import { StageBackupsPanel } from '../src/components/StageBackupsPanel'
import { AdminApiPort, BackupsApiPort } from '../src/application/ports'
import { backupOf, BackupStatus, destinationOf, hasBackup, progressOf, SourceBackups, sourceTo, StageBackupStatus, writtenDestinationOf } from '../src/domain/backups'
import { formForDialect } from '../src/domain/connectionForm'
import { RestQueryApi } from '../src/infrastructure/restQueryApi'
import { WHO_ALL } from './fakes'

afterEach(cleanup)

const status = (patch: Partial<BackupStatus> = {}): BackupStatus => ({
	id: 'b1', kind: 'backup', source: 'main', dialect: 'PostgreSQL', state: 'completed', startedAt: '2026-12-28T10:00:00Z',
	objects: 4, objectsDone: 4, rows: 1200, estimatedRows: 1000, bytes: 2048, consistent: true, ...patch
})

describe('where the backups go', () => {
	test('each destination is read and written as λORM takes it', () => {
		for (const backup of [
			{ type: 'file', path: '/var/backups' },
			{ type: 'ftp', host: 'ftp.acme.com', port: 2121, user: 'u', password: '${FTP}', tls: true, path: 'shop' },
			{ type: 's3', bucket: 'b', region: 'eu-west-1', accessKeyId: 'a', secretAccessKey: '${S3}', endpoint: 'http://minio', pathStyle: true, other: 1 }
		]) expect(backupOf(destinationOf(backup)!)).toEqual(backup)
		expect(destinationOf('${BACKUP}')).toBeUndefined()
		expect(destinationOf({ type: 'azure' })).toBeUndefined()
		expect(hasBackup('PostgreSQL')).toBe(true)
		expect(hasBackup('Prometheus')).toBe(false)
	})

	test('another dialect keeps it', () => {
		const backup = { type: 'file', path: '/b' }
		expect(formForDialect('PostgreSQL', 'MySQL', { values: { host: 'h' }, extra: { backup, statement_timeout: 1 } }).extra).toEqual({ backup })
	})

	test('written in the source: the one of its connection (the gateway 9.45) leaves', () => {
		const file = { type: 'file', path: '/b' }
		const old = { name: 'main', connection: { host: 'db', backup: file } }
		expect(writtenDestinationOf(old)).toEqual(file)
		expect(writtenDestinationOf({ ...old, backup: '${ALL}' })).toBe('${ALL}')
		expect(writtenDestinationOf({ name: 'main', connection: '${CNX}' })).toBeUndefined()
		expect(sourceTo(old, { storage: 'disk', folder: 'a/ ' })).toEqual({ name: 'main', connection: { host: 'db' }, backup: { storage: 'disk', folder: 'a' } })
		expect(sourceTo(old, undefined)).toEqual({ name: 'main', connection: { host: 'db' } })
		expect(sourceTo({ name: 'main', connection: '${CNX}' }, { storage: 'disk', path: 'daily' })).toEqual({ name: 'main', connection: '${CNX}', backup: { storage: 'disk', path: 'daily' } })
	})
})

test('how much is done: an estimate that falls short is not the end', () => {
	expect(progressOf(status({ state: 'running' }))).toBe(0.99)
	expect(progressOf(status({ state: 'running', estimatedRows: 0, objectsDone: 1 }))).toBe(0.25)
	expect(progressOf(status({ state: 'running', estimatedRows: 0, objects: 0 }))).toBeUndefined()
	expect(progressOf(status())).toBe(1)
})

/** A gateway with one backup at a time: what is asked, and how it goes the next time it is asked */
const gatewayOf = (initial: Partial<SourceBackups> = {}) => {
	const list: SourceBackups = { source: 'main', destination: { type: 'file', place: '/var/backups' }, backups: [], restores: [], ...initial }
	const next = { status: status() }
	const backups = {
		list: vi.fn(async () => ({ ...list })),
		status: vi.fn(async () => { list.backups = [next.status]; return next.status }),
		start: vi.fn(async () => status({ state: 'running', objectsDone: 1, current: 'orders' })),
		stop: vi.fn(async () => status({ state: 'stopping' })),
		resume: vi.fn(async () => status({ state: 'running', consistent: false })),
		cancel: vi.fn(async () => status({ state: 'cancelling' })),
		restore: vi.fn(async (_schema: string, _source: string, id: string, request: any) => status({ id, kind: 'restore', source: request.target })),
		delete: vi.fn(async () => { list.backups = [] })
	}
	return { backups, next, list }
}

/** the lambdaORM.yaml of a schema, and what is written in it */
const adminOf = (sources: unknown[]) => ({
	readSchema: vi.fn(async () => ({ text: JSON.stringify({ infrastructure: { sources } }), version: '1' })),
	patchSchema: vi.fn(async () => ({ version: '2', references: [], added: 1, removed: 0 })),
	variables: vi.fn(async () => ({ variables: [] })),
	setVariables: vi.fn(async () => ({ variables: [] })),
	storages: vi.fn(async () => [{ name: 'disk', type: 'file', paths: ['daily', 'monthly'] }]),
	stageRouting: vi.fn(async () => ({ stage: 'default', sources: [{ name: 'main', dialect: 'PostgreSQL' }, { name: 'rates', dialect: 'Http' }, { name: 'other', dialect: 'MySQL' }] }) as any)
})

const show = (backups: BackupsApiPort, permissions = ['backup', 'restore', 'destructive'], admin = adminOf([]), pollMs = 5) => {
	render(<BackupsPanel api={{ whoami: async () => ({ ...WHO_ALL, permissions }) }} backups={backups} schema="shop" source="main" targets={['copy']} locale="en" admin={admin} pollMs={pollMs} />)
	return admin
}
const enabled = async (name: string | RegExp) => {
	await waitFor(() => expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(false))
	return screen.getByRole('button', { name })
}

describe('BackupsPanel', () => {
	test('started, followed until it ends, and deleted after it is confirmed', async () => {
		const { backups } = gatewayOf()
		show(backups)
		fireEvent.click(await enabled('Back up now'))
		expect(await screen.findByText('completed')).toBeTruthy()
		expect(backups.start).toHaveBeenCalledWith('shop', 'main')
		expect(backups.status).toHaveBeenCalledWith('shop', 'main', 'backup', 'b1')
		fireEvent.click(await enabled('Delete… b1'))
		expect(backups.delete).not.toHaveBeenCalled()
		fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
		expect(await screen.findByText('There are no backups yet.')).toBeTruthy()
	})

	test('one that runs is stopped or, confirmed, cancelled; a stopped one resumes', async () => {
		const running = gatewayOf({ backups: [status({ state: 'running' })] })
		running.next.status = status({ state: 'stopped', objectsDone: 2 })
		show(running.backups, undefined, undefined, 200)
		expect(((await screen.findByRole('button', { name: 'Back up now' })) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(await enabled('Cancel b1'))
		expect(running.backups.cancel).not.toHaveBeenCalled()
		fireEvent.click(screen.getByRole('button', { name: 'Close' }))
		fireEvent.click(await enabled('Stop b1'))
		expect(await screen.findByText('stopped')).toBeTruthy()
		fireEvent.click(await enabled('Resume b1'))
		await waitFor(() => expect(running.backups.resume).toHaveBeenCalledWith('shop', 'main', 'b1'))
	})

	test('restored in another source; what it answers wrong stays in the dialog', async () => {
		const { backups } = gatewayOf({ backups: [status()] })
		backups.restore.mockRejectedValueOnce(new Error('copy already has orders'))
		show(backups)
		fireEvent.click(await enabled('Restore… b1'))
		fireEvent.change(screen.getByLabelText('target'), { target: { value: 'copy' } })
		fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
		expect((await screen.findByRole('alert')).textContent).toContain('already has orders')
		fireEvent.click(screen.getByLabelText('replace'))
		expect(screen.getByText(/that copy has are dropped/)).toBeTruthy()
		fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
		expect(await screen.findByRole('table', { name: 'Restores' })).toBeTruthy()
		expect(backups.restore).toHaveBeenLastCalledWith('shop', 'main', 'b1', { target: 'copy', replace: true })
	})

	test('what the role lets: neither restored nor deleted without its permissions; nothing without backup', async () => {
		const { backups } = gatewayOf({ backups: [status()] })
		show(backups, ['backup'])
		expect((await screen.findByRole('button', { name: 'Delete… b1' }) as HTMLButtonElement).disabled).toBe(true)
		expect(screen.queryByRole('button', { name: 'Restore… b1' })).toBeNull()
		cleanup()
		backups.list.mockClear()
		show(backups, ['read'])
		expect(await screen.findByText(/needs the permission backup/)).toBeTruthy()
		expect(backups.list).not.toHaveBeenCalled()
	})

	test('its destination, from here: also with the connection in a variable', async () => {
		const source = { name: 'main', dialect: 'PostgreSQL', connection: '${CNX}' }
		const { backups } = gatewayOf({ destination: null })
		const admin = show(backups, ['backup', 'infrastructure.write'], adminOf([source]))
		expect(await screen.findByText(/doesn’t say where/)).toBeTruthy()
		expect((screen.getByRole('button', { name: 'Back up now' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(await enabled('Destination…'))
		await screen.findByRole('option', { name: 'disk' })
		await waitFor(() => expect((screen.getByLabelText('backup storage') as HTMLSelectElement).disabled).toBe(false))
		expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.change(screen.getByLabelText('backup storage'), { target: { value: 'disk' } })
		backups.list.mockClear()
		fireEvent.click(await enabled('Save'))
		await waitFor(() => expect(backups.list).toHaveBeenCalled())
		expect(admin.patchSchema).toHaveBeenCalledWith('shop', {
			op: 'set', at: ['infrastructure', 'sources', 'main'], expected: source, value: { ...source, backup: { storage: 'disk', path: 'daily' } }
		})
		expect(screen.queryByRole('dialog')).toBeNull()
	})

	test('who can’t change the schema doesn’t see the button; what the gateway refuses is said in the dialog', async () => {
		show(gatewayOf().backups)
		await enabled('Back up now')
		expect(screen.queryByRole('button', { name: 'Destination…' })).toBeNull()
		cleanup()
		const admin = adminOf([{ name: 'main', connection: '${C}', backup: { storage: 'disk', path: 'daily' } }])
		admin.patchSchema.mockRejectedValueOnce(new Error('it changed since it was read'))
		show(gatewayOf().backups, ['backup', 'infrastructure.write'], admin)
		fireEvent.click(await enabled('Destination…'))
		await waitFor(() => expect((screen.getByLabelText('backup path') as HTMLSelectElement).value).toBe('daily'))
		fireEvent.click(await enabled('Save'))
		expect((await screen.findByRole('alert')).textContent).toContain('it changed')
	})
})

describe('encrypted and signed', () => {
	const safe = (encryption: any = { encrypts: true, required: false }) => ({ destination: { type: 's3', place: 's3://b', encryption } })
	const KEY = 'AGE-SECRET-KEY-PQ-1TEST'

	test('marked by default, unmarked by who starts it; fixed when it is required or there are no keys', async () => {
		const { backups } = gatewayOf(safe())
		show(backups)
		fireEvent.click(await enabled('Back up now'))
		await waitFor(() => expect(backups.start).toHaveBeenLastCalledWith('shop', 'main', { encrypt: true }))
		await enabled('Back up now')
		fireEvent.click(screen.getByLabelText('encrypt'))
		fireEvent.click(await enabled('Back up now'))
		await waitFor(() => expect(backups.start).toHaveBeenLastCalledWith('shop', 'main', { encrypt: false }))
		cleanup()
		for (const [encryption, checked] of [[{ encrypts: true, required: true }, true], [null, false]] as const) {
			show(gatewayOf(safe(encryption)).backups)
			const check = await screen.findByLabelText('encrypt') as HTMLInputElement
			expect([check.checked, check.disabled]).toEqual([checked, true])
			cleanup()
		}
	})

	test('each one says its compression and the keys that open it, and another compression can be chosen', async () => {
		const key = 'SHA256:abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'
		const { backups } = gatewayOf({
			destination: { type: 's3', place: 's3://b', encryption: { encrypts: true, required: false, default: true }, compression: { algorithm: 'zstd', level: 3 } },
			backups: [status({ by: 'ana', elapsedMs: 83000, encrypted: true, signature: 'valid', compression: { algorithm: 'gzip', level: 9 }, encryption: { algorithm: 'age (X)', keys: [key] } })]
		})
		show(backups)
		await screen.findAllByText('gzip 9')
		expect(screen.getByRole('cell', { name: 'ana' })).toBeTruthy()
		expect(screen.getByRole('cell', { name: '1 min 23 s' })).toBeTruthy()
		expect(screen.getAllByText('SHA256:abcdefghijkl…').length).toBeGreaterThan(0)
		const select = screen.getByLabelText('compression') as HTMLSelectElement
		expect(select.selectedOptions[0].textContent).toBe('as the storage says (zstd 3)')
		fireEvent.click(screen.getAllByRole('button', { name: /^Restore… / })[0])
		// whole, to find it among one's own
		await screen.findByText(key)
		fireEvent.click(screen.getByRole('button', { name: 'Close' }))
		fireEvent.change(select, { target: { value: 'none' } })
		fireEvent.click(await enabled('Back up now'))
		await waitFor(() => expect(backups.start).toHaveBeenLastCalledWith('shop', 'main', { encrypt: true, compression: { algorithm: 'none' } }))
	})

	test('Destination: the compression of the path, or one of the source with its level', async () => {
		const source = { name: 'main', connection: '${C}', backup: { storage: 'disk', path: 'daily' } }
		const admin = adminOf([source])
		admin.storages.mockResolvedValue([{ name: 'disk', type: 'file', paths: ['daily'], pathCompression: { daily: { algorithm: 'zstd', level: 3 } } }] as any)
		show(gatewayOf(safe()).backups, ['backup', 'infrastructure.write'], admin)
		fireEvent.click(await enabled('Destination…'))
		await screen.findByRole('option', { name: 'as the storage says (zstd 3)' })
		fireEvent.change(screen.getByLabelText('backup compression'), { target: { value: 'gzip' } })
		const level = screen.getByLabelText('backup compression level')
		fireEvent.change(level, { target: { value: '12' } })
		expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.change(level, { target: { value: '9' } })
		fireEvent.click(await enabled('Save'))
		await waitFor(() => expect(admin.patchSchema).toHaveBeenCalledWith('shop', expect.objectContaining({ value: { ...source, backup: { storage: 'disk', path: 'daily', compression: { algorithm: 'gzip', level: 9 } } } })))
	})

	test('the source says it for its own backups, and each one can change it', async () => {
		const { backups } = gatewayOf(safe({ encrypts: true, required: false, default: false }))
		show(backups)
		expect((await screen.findByLabelText('encrypt') as HTMLInputElement).checked).toBe(false)
		fireEvent.click(await enabled('Back up now'))
		await waitFor(() => expect(backups.start).toHaveBeenLastCalledWith('shop', 'main', { encrypt: false }))
		await enabled('Back up now')
		fireEvent.click(screen.getByLabelText('encrypt'))
		fireEvent.click(await enabled('Back up now'))
		await waitFor(() => expect(backups.start).toHaveBeenLastCalledWith('shop', 'main', { encrypt: true }))
	})

	test('Destination: as the storage and its path say, or what the source chooses; what is required stays', async () => {
		const source = { name: 'main', connection: '${C}', backup: { storage: 'disk', path: 'daily' } }
		const admin = adminOf([source])
		const [on, always] = [{ encrypts: true, required: false }, { encrypts: true, required: true }]
		admin.storages.mockResolvedValue([{ name: 'disk', type: 'file', paths: ['daily', 'strict', 'open'], pathEncryption: { daily: on, strict: always, open: { encrypts: false, required: false } } }] as any)
		show(gatewayOf(safe()).backups, ['backup', 'infrastructure.write'], admin)
		fireEvent.click(await enabled('Destination…'))
		await screen.findByRole('option', { name: 'strict' })
		const select = () => screen.getByLabelText('backup encryption') as HTMLSelectElement
		await waitFor(() => expect(select().selectedOptions[0].textContent).toBe('as the storage says (encrypted)'))
		fireEvent.change(select(), { target: { value: 'false' } })
		for (const [path, text] of [['strict', 'encrypted'], ['open', 'not encrypted']]) {
			fireEvent.change(screen.getByLabelText('backup path'), { target: { value: path } })
			expect([select().disabled, select().selectedOptions[0].textContent]).toEqual([true, `as the storage says (${text})`])
		}
		fireEvent.change(screen.getByLabelText('backup path'), { target: { value: 'daily' } })
		fireEvent.change(select(), { target: { value: 'false' } })
		fireEvent.click(await enabled('Save'))
		await waitFor(() => expect(admin.patchSchema).toHaveBeenCalledWith('shop', expect.objectContaining({ value: { ...source, backup: { storage: 'disk', path: 'daily', encrypt: false } } })))
	})

	test('restored with its private key, that is not kept', async () => {
		const { backups } = gatewayOf({ ...safe(), backups: [status({ encrypted: true, signature: 'valid' })] })
		show(backups)
		expect(await screen.findByRole('img', { name: 'encrypted' })).toBeTruthy()
		fireEvent.click(await enabled('Restore… b1'))
		expect((screen.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(true)
		expect((screen.getByLabelText('private key') as HTMLInputElement).type).toBe('password')
		fireEvent.change(screen.getByLabelText('private key'), { target: { value: ` ${KEY} ` } })
		fireEvent.click(await enabled('Restore'))
		await waitFor(() => expect(backups.restore).toHaveBeenCalledWith('shop', 'main', 'b1', { target: 'main', replace: false, identity: KEY }))
		await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
		fireEvent.click(await enabled('Restore… b1'))
		expect((screen.getByLabelText('private key') as HTMLInputElement).value).toBe('')
	})

	test('one that somebody changed is not restored; one without signature, only when it is accepted', async () => {
		show(gatewayOf({ ...safe(), backups: [status({ signature: 'invalid' })] }).backups)
		expect(await screen.findByText(/Somebody changed it/)).toBeTruthy()
		fireEvent.click(await enabled('Restore… b1'))
		expect((screen.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(true)
		cleanup()
		const { backups } = gatewayOf({ ...safe(), backups: [status()] })
		show(backups)
		fireEvent.click(await enabled('Restore… b1'))
		expect((screen.getByRole('button', { name: 'Restore' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.click(screen.getByLabelText('unsigned'))
		fireEvent.click(await enabled('Restore'))
		await waitFor(() => expect(backups.restore).toHaveBeenCalledWith('shop', 'main', 'b1', { target: 'main', replace: false, unsigned: true }))
	})

	test('resumed without its key by who started it; else it is asked', async () => {
		const { backups } = gatewayOf({ ...safe(), backups: [status({ state: 'stopped', encrypted: true, signature: 'valid' })] })
		backups.resume.mockRejectedValueOnce(new Error('is encrypted: its private key is needed'))
		show(backups)
		fireEvent.click(await enabled('Resume b1'))
		fireEvent.change(await screen.findByLabelText('private key'), { target: { value: KEY } })
		fireEvent.click(await enabled('Resume'))
		await waitFor(() => expect(backups.resume).toHaveBeenLastCalledWith('shop', 'main', 'b1', { identity: KEY }))
	})
})

const ofStage = (patch: Partial<StageBackupStatus> = {}): StageBackupStatus => ({
	id: 's1', stage: 'default', state: 'completed', startedAt: '2026-12-28T10:00:00Z', objects: 6, objectsDone: 6, rows: 1300, estimatedRows: 1300, bytes: 4096,
	sources: [status({ id: 's1' }), status({ id: 's1', source: 'other' })], skipped: [{ source: 'rates', reason: 'a source of Http has no backup' }], ...patch
})

describe('StageBackupsPanel', () => {
	const gateway = (list: StageBackupStatus[] = []) => {
		const next = { status: ofStage() }
		return {
			next,
			backups: {
				list: vi.fn(async () => ({ stage: 'default', backups: list })),
				status: vi.fn(async () => { list = [next.status]; return next.status }),
				start: vi.fn(async () => ofStage({ state: 'running', sources: [status({ state: 'running', current: 'orders' }), status({ source: 'other' })] })),
				stop: vi.fn(async () => ofStage({ state: 'stopping' })),
				resume: vi.fn(async () => ofStage({ state: 'running' })),
				cancel: vi.fn(async () => ofStage({ state: 'cancelling' })),
				delete: vi.fn(async () => { list = [] })
			}
		}
	}
	const show = (backups: ReturnType<typeof gateway>['backups'], permissions = ['backup', 'destructive'], pollMs = 100) =>
		render(<StageBackupsPanel api={{ whoami: async () => ({ ...WHO_ALL, permissions }) }} backups={backups} schema="shop" stage="default" locale="en" pollMs={pollMs} />)

	test('all its sources started, each one in sight while it runs; ended, unfolded with what is not copied; deleted', async () => {
		const { backups } = gateway()
		show(backups)
		fireEvent.click(await enabled('Back up now'))
		expect(await screen.findByText('↳ main')).toBeTruthy()
		expect(screen.getByText('orders')).toBeTruthy()
		expect(backups.start).toHaveBeenCalledWith('shop', 'default')
		await waitFor(() => expect(screen.queryByText('↳ main')).toBeNull())
		fireEvent.click(screen.getByRole('button', { name: 'sources s1' }))
		expect(screen.getByText('↳ other')).toBeTruthy()
		expect(screen.getByText(/not copied: a source of Http/)).toBeTruthy()
		fireEvent.click(await enabled('Delete… s1'))
		fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
		expect(await screen.findByText('There are no backups yet.')).toBeTruthy()
	})

	test('stopped and resumed; cancelled only after it is confirmed', async () => {
		const { backups, next } = gateway([ofStage({ state: 'running' })])
		next.status = ofStage({ state: 'stopped' })
		show(backups, undefined, 200)
		fireEvent.click(await enabled('Cancel… s1'))
		expect(backups.cancel).not.toHaveBeenCalled()
		fireEvent.click(screen.getByRole('button', { name: 'Close' }))
		fireEvent.click(await enabled('Stop s1'))
		expect(await screen.findByText('stopped')).toBeTruthy()
		fireEvent.click(await enabled('Resume s1'))
		await waitFor(() => expect(backups.resume).toHaveBeenCalledWith('shop', 'default', 's1'))
		fireEvent.click(await enabled('Cancel… s1'))
		fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
		await waitFor(() => expect(backups.cancel).toHaveBeenCalledWith('shop', 'default', 's1'))
	})

	test('why it did not start, and the source that failed', async () => {
		const { backups } = gateway([ofStage({ state: 'failed', sources: [status({ state: 'failed', error: 'disk full' })] })])
		backups.start.mockRejectedValueOnce(new Error('other: its connection says nothing of where its backups go'))
		show(backups)
		expect(await screen.findByText('disk full')).toBeTruthy()
		fireEvent.click(await enabled('Back up now'))
		expect((await screen.findByRole('alert')).textContent).toContain('other: its connection')
	})

	test('the destination of each of its sources, but the ones without backup', async () => {
		const admin = adminOf([{ name: 'main', connection: '${A}' }, { name: 'other', connection: '${B}', backup: { storage: 'disk', path: 'daily' } }])
		render(<StageBackupsPanel admin={admin} api={{ whoami: async () => ({ ...WHO_ALL, permissions: ['backup', 'infrastructure.write'] }) }} backups={gateway().backups} schema="shop" stage="default" locale="en" />)
		fireEvent.click(await enabled('Destination…'))
		const select = screen.getByLabelText('source') as HTMLSelectElement
		expect([...select.options].map(o => o.value)).toEqual(['main', 'other'])
		fireEvent.change(select, { target: { value: 'other' } })
		await waitFor(() => expect((screen.getByLabelText('backup path') as HTMLSelectElement).value).toBe('daily'))
		await screen.findByRole('option', { name: 'monthly' })
		fireEvent.change(screen.getByLabelText('backup path'), { target: { value: 'monthly' } })
		fireEvent.click(await enabled('Save'))
		await waitFor(() => expect(admin.patchSchema).toHaveBeenCalledWith('shop', expect.objectContaining({ at: ['infrastructure', 'sources', 'other'], value: { name: 'other', connection: '${B}', backup: { storage: 'disk', path: 'monthly' } } })))
	})

	test('it is a tab of the stage, in a gateway that has them', async () => {
		const admin = { commands: async () => ({ stages: ['default'], can: {} }), jobs: async () => [] } as unknown as AdminApiPort
		const api = { whoami: async () => ({ ...WHO_ALL, permissions: ['backup'] }), stageBackups: gateway().backups }
		render(<CommandsPanel admin={admin} api={api} schema="shop" stageName="default" locale="en"><p>its form</p></CommandsPanel>)
		fireEvent.click(screen.getByRole('tab', { name: 'Backups' }))
		expect(await screen.findByText('There are no backups yet.')).toBeTruthy()
		expect(screen.getByText('its form').closest('[hidden]')).toBeTruthy()
		cleanup()
		render(<CommandsPanel admin={admin} schema="shop" stageName="default" locale="en"><p>its form</p></CommandsPanel>)
		expect(screen.queryByRole('tab', { name: 'Backups' })).toBeNull()
	})
})

describe('the actions backup and restore', () => {
	const stageApi = (list: StageBackupStatus[]) => ({
		list: vi.fn(async () => ({ stage: 'default', backups: list })), start: vi.fn(async () => ofStage({ state: 'running' })), status: vi.fn(async () => ofStage())
	}) as any
	const Actions: React.FC<{ api: any, owner: BackupsOwner, onBackups?: () => void }> = ({ api, owner, onBackups = () => undefined }) => {
		const { actions, at, detail } = useBackupActions({ api, schema: 'shop', owner, locale: 'en', onBackups, pollMs: 5 })
		return <ActionList actions={actions} at={at} detail={detail} locale="en" />
	}
	const apiOf = (backups: unknown, stageBackups?: unknown, permissions = ['backup', 'restore', 'destructive']) => ({ whoami: async () => ({ ...WHO_ALL, permissions }), backups, stageBackups })
	const source = { source: 'main', targets: ['copy'] }

	test('a backup of a source, followed there; why it did not start, with the way to its tab', async () => {
		const { backups } = gatewayOf()
		const onBackups = vi.fn()
		render(<Actions api={apiOf(backups)} owner={source} onBackups={onBackups} />)
		fireEvent.click(await enabled('backup'))
		expect(await screen.findByText('completed')).toBeTruthy()
		expect(backups.start).toHaveBeenCalledTimes(1)
		backups.start.mockRejectedValueOnce(new Error('the source says nothing of where its backups go'))
		fireEvent.click(await enabled('backup'))
		expect((await screen.findByRole('alert')).textContent).toContain('says nothing')
		fireEvent.click(screen.getByRole('button', { name: 'Backups' }))
		expect(onBackups).toHaveBeenCalled()
	})

	test('the restore lists the whole backups, the last one first, and nothing runs until one is chosen', async () => {
		const { backups } = gatewayOf({ backups: [status({ id: 'old', startedAt: '2026-12-01T10:00:00Z' }), status({ id: 'half', state: 'stopped' }), status({ id: 'new' })] })
		render(<Actions api={apiOf(backups)} owner={source} />)
		fireEvent.click(await enabled('restore…'))
		expect((await screen.findAllByRole('radio')).map(r => r.getAttribute('aria-label'))).toEqual(['backup new', 'backup old'])
		expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull()
		fireEvent.click(screen.getByRole('radio', { name: 'backup old' }))
		fireEvent.change(screen.getByLabelText('target'), { target: { value: 'copy' } })
		fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
		expect(await screen.findByText('Restore → copy')).toBeTruthy()
		expect(backups.restore).toHaveBeenCalledWith('shop', 'main', 'old', { target: 'copy', replace: false })
	})

	test('of a stage: the sources chosen; the one refused can be tried again alone', async () => {
		const { backups } = gatewayOf()
		backups.restore.mockImplementationOnce(async () => { throw new Error('it already has orders') })
		render(<Actions api={apiOf(backups, stageApi([ofStage()]))} owner={{ stage: 'default' }} />)
		fireEvent.click(await enabled('restore…'))
		fireEvent.click(await screen.findByRole('radio', { name: 'backup s1' }))
		fireEvent.click(screen.getByRole('button', { name: 'Restore' }))
		expect((await screen.findByRole('alert')).textContent).toBe('main: it already has orders')
		expect(screen.getByText('Restore → other')).toBeTruthy()
		fireEvent.click(screen.getByLabelText('replace'))
		expect(screen.getByText(/that main has are dropped/)).toBeTruthy()
		fireEvent.click(await enabled('Restore'))
		await waitFor(() => expect(backups.restore).toHaveBeenCalledTimes(3))
		expect(backups.restore).toHaveBeenLastCalledWith('shop', 'main', 's1', { target: 'main', replace: true })
	})

	test('a backup of the stage, with each of its sources; without the permission restore, only the backup', async () => {
		const stage = stageApi([])
		render(<Actions api={apiOf(gatewayOf().backups, stage, ['backup'])} owner={{ stage: 'default' }} />)
		fireEvent.click(await enabled('backup'))
		expect(await screen.findByText('↳ other')).toBeTruthy()
		expect(stage.start).toHaveBeenCalledWith('shop', 'default')
		expect((screen.getByRole('button', { name: 'restore…' }) as HTMLButtonElement).disabled).toBe(true)
	})
})

test('the REST of the gateway: its paths and methods', async () => {
	const calls: string[] = []
	const fetcher = (async (url: string, init: any) => { calls.push(`${init.method} ${url} ${init.body ?? ''}`.trim()); return new Response('{}') }) as unknown as typeof fetch
	const { backups, stageBackups } = new RestQueryApi('http://gw', undefined, fetcher)
	await backups.list('shop', 'my source')
	await backups.start('shop', 'main')
	await backups.stop('shop', 'main', 'b1')
	await backups.status('shop', 'copy', 'restore', 'b1')
	await backups.cancel('shop', 'copy', 'restore', 'b1')
	await backups.restore('shop', 'main', 'b1', { target: 'copy' })
	await backups.delete('shop', 'main', 'b1')
	await stageBackups.start('shop', 'default')
	await stageBackups.cancel('shop', 'default', 's1')
	await stageBackups.delete('shop', 'default', 's1')
	expect(calls).toEqual([
		'GET http://gw/shop/sources/my%20source/backups', 'POST http://gw/shop/sources/main/backups {}', 'POST http://gw/shop/sources/main/backups/b1/stop {}',
		'GET http://gw/shop/sources/copy/restores/b1', 'POST http://gw/shop/sources/copy/restores/b1/cancel {}',
		'POST http://gw/shop/sources/main/backups/b1/restore {"target":"copy"}', 'DELETE http://gw/shop/sources/main/backups/b1',
		'POST http://gw/shop/stages/default/backups {}', 'POST http://gw/shop/stages/default/backups/s1/cancel {}', 'DELETE http://gw/shop/stages/default/backups/s1'
	])
})

describe('a storage of the gateway', () => {
	const storages = [{ name: 'archive', type: 's3', paths: ['daily', 'weekly'] }]
	const open = (source: any, props: { list?: typeof storages, current?: string } = {}) => {
		const admin = { ...adminOf([source]), storages: vi.fn(async () => props.list ?? storages) }
		const onSaved = vi.fn()
		render(<BackupDestination admin={admin} schema="shop" sources={['main']} current={props.current} onSaved={onSaved} onClose={() => undefined} locale="en" />)
		return { admin, onSaved }
	}
	const storage = () => screen.getByLabelText('backup storage') as HTMLSelectElement

	test('is the only thing that can be chosen, with a path and a folder that stays inside', async () => {
		const { admin, onSaved } = open({ name: 'main', dialect: 'PostgreSQL', connection: { host: 'db', backup: { type: 's3', bucket: 'b', path: 'old' } } })
		await screen.findByRole('option', { name: 'archive' })
		await waitFor(() => expect([...storage().options].map(o => o.textContent)).toEqual(['S3 b/old (as it is now)', 'archive']))
		expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
		fireEvent.change(storage(), { target: { value: 'archive' } })
		fireEvent.change(screen.getByLabelText('backup path'), { target: { value: 'weekly' } })
		for (const wrong of ['../x', '/etc', 'a//b']) {
			fireEvent.change(screen.getByLabelText('backup folder'), { target: { value: wrong } })
			expect(screen.getByRole('note').textContent).toContain('inside the storage')
			expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
		}
		fireEvent.change(screen.getByLabelText('backup folder'), { target: { value: 'erp/night' } })
		expect(screen.getByText('They will go to archive / weekly / erp/night / shop')).toBeTruthy()
		fireEvent.click(await enabled('Save'))
		await waitFor(() => expect(onSaved).toHaveBeenCalled())
		expect(admin.patchSchema).toHaveBeenCalledWith('shop', expect.objectContaining({
			value: { name: 'main', dialect: 'PostgreSQL', connection: { host: 'db' }, backup: { storage: 'archive', path: 'weekly', folder: 'erp/night' } }
		}))
	})

	test('the storage itself, and going back to none', async () => {
		const { admin } = open({ name: 'main', connection: '${C}', backup: { storage: 'archive', path: 'daily' } })
		await screen.findByRole('option', { name: 'weekly' })
		fireEvent.change(screen.getByLabelText('backup path'), { target: { value: '' } })
		fireEvent.click(await enabled('Save'))
		await waitFor(() => expect(admin.patchSchema).toHaveBeenLastCalledWith('shop', expect.objectContaining({ value: { name: 'main', connection: '${C}', backup: { storage: 'archive' } } })))
		fireEvent.change(storage(), { target: { value: '' } })
		fireEvent.click(await enabled('Save'))
		await waitFor(() => expect(admin.patchSchema).toHaveBeenLastCalledWith('shop', expect.objectContaining({ value: { name: 'main', connection: '${C}' } })))
	})

	test('one that is no longer there is still shown; without storages it says where they are defined', async () => {
		open({ name: 'main', connection: '${C}', backup: { storage: 'tape', path: 'old' } })
		await waitFor(() => expect(storage().selectedOptions[0].textContent).toBe('tape'))
		expect((screen.getByLabelText('backup path') as HTMLSelectElement).selectedOptions[0].textContent).toBe('old')
		cleanup()
		open({ name: 'main', connection: '${C}' }, { list: [], current: '/backups' })
		expect(await screen.findByText(/Administration › Storages/)).toBeTruthy()
		await waitFor(() => expect(storage().selectedOptions[0].textContent).toBe('/backups (as it is now)'))
	})

	test('its form keeps what it doesn’t know', () => {
		const onChange = vi.fn()
		render(<StorageFields value={{ type: 's3', bucket: 'b', other: 1 }} name="archive" editable onChange={onChange} locale="en" />)
		fireEvent.change(screen.getByLabelText('storage region'), { target: { value: 'eu-west-1' } })
		expect(onChange).toHaveBeenCalledWith({ type: 's3', bucket: 'b', region: 'eu-west-1', other: 1 })
	})
})
