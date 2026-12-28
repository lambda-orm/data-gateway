// The backups of a source (docs/BACKUP.md): where they go in its connection, and the panel that starts, follows, stops,
// resumes, cancels, restores and deletes them.
import React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { BackupsPanel } from '../src/components/BackupsPanel'
import { ConnectionEditor } from '../src/components/ConnectionEditor'
import { AdminApiPort, BackupsApiPort } from '../src/application/ports'
import { backupOf, BackupStatus, destinationOf, hasBackup, progressOf, SourceBackups } from '../src/domain/backups'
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

	test('in the form of the connection: chosen, its fields, its password in a variable of its own; the extra stays', () => {
		const seen = vi.fn()
		const Harness = () => {
			const [value, setValue] = React.useState<unknown>({ host: 'db', extraKey: 1 })
			return <ConnectionEditor admin={{} as AdminApiPort} schema="shop" source="main" dialect="PostgreSQL" value={value} editable canAdmin saved={false} locale="en" onChange={v => { seen(v); setValue(v) }} />
		}
		render(<Harness />)
		const last = () => seen.mock.calls[seen.mock.calls.length - 1][0]
		fireEvent.change(screen.getByLabelText('backup type'), { target: { value: 'ftp' } })
		fireEvent.change(screen.getByLabelText('backup host'), { target: { value: 'ftp.acme.com' } })
		const toggles = screen.getAllByRole('button', { name: /Password/ })
		fireEvent.click(toggles[toggles.length - 1])
		expect(last()).toEqual({ host: 'db', extraKey: 1, backup: { type: 'ftp', host: 'ftp.acme.com', password: '${ORM_MAIN_BACKUP_PASSWORD}' } })
		expect((screen.getByLabelText('extra') as HTMLTextAreaElement).value).not.toContain('backup')
		fireEvent.change(screen.getByLabelText('extra'), { target: { value: '{"max": 3}' } })
		expect(last().backup.host).toBe('ftp.acme.com')
		fireEvent.change(screen.getByLabelText('backup type'), { target: { value: '' } })
		expect(last().backup).toBeUndefined()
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

const show = (backups: BackupsApiPort, permissions = ['backup', 'restore', 'destructive'], onConfigure = vi.fn(), pollMs = 5) => {
	render(<BackupsPanel api={{ whoami: async () => ({ ...WHO_ALL, permissions }) }} backups={backups} schema="shop" source="main" targets={['copy']} locale="en" onConfigure={onConfigure} pollMs={pollMs} />)
	return onConfigure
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

	test('no destination: it says so and takes to the connection', async () => {
		const onConfigure = show(gatewayOf({ destination: null }).backups)
		fireEvent.click(await screen.findByRole('button', { name: 'Set where they go' }))
		expect(onConfigure).toHaveBeenCalled()
		expect((screen.getByRole('button', { name: 'Back up now' }) as HTMLButtonElement).disabled).toBe(true)
	})
})

test('the REST of the gateway: its paths and methods', async () => {
	const calls: string[] = []
	const fetcher = (async (url: string, init: any) => { calls.push(`${init.method} ${url} ${init.body ?? ''}`.trim()); return new Response('{}') }) as unknown as typeof fetch
	const { backups } = new RestQueryApi('http://gw', undefined, fetcher)
	await backups.list('shop', 'my source')
	await backups.start('shop', 'main')
	await backups.stop('shop', 'main', 'b1')
	await backups.status('shop', 'copy', 'restore', 'b1')
	await backups.cancel('shop', 'copy', 'restore', 'b1')
	await backups.restore('shop', 'main', 'b1', { target: 'copy' })
	await backups.delete('shop', 'main', 'b1')
	expect(calls).toEqual([
		'GET http://gw/shop/sources/my%20source/backups', 'POST http://gw/shop/sources/main/backups {}', 'POST http://gw/shop/sources/main/backups/b1/stop {}',
		'GET http://gw/shop/sources/copy/restores/b1', 'POST http://gw/shop/sources/copy/restores/b1/cancel {}',
		'POST http://gw/shop/sources/main/backups/b1/restore {"target":"copy"}', 'DELETE http://gw/shop/sources/main/backups/b1'
	])
})
