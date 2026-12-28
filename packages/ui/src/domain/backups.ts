import type { ConnectionField, ConnectionForm, ConnectionSpec } from './connectionForm'
import { at, byPaths, plain } from './connectionForm'

/**
 * The backups of a source and where they go (docs/BACKUP.md). The destination is in the source (`backup`): a
 * folder of where the gateway runs, an FTP or an S3.
 */

export type BackupState = 'running' | 'stopping' | 'stopped' | 'cancelling' | 'cancelled' | 'completed' | 'failed'

/** How a backup or a restore goes, as the gateway says it */
export interface BackupStatus {
	id: string
	kind: 'backup' | 'restore'
	/** of a restore, the source it is restored in */
	source: string
	dialect: string
	/** the stage, when it is part of the backup of one: the other sources have the same id */
	stage?: string
	state: BackupState
	startedAt: string
	finishedAt?: string
	objects: number
	objectsDone: number
	current?: string
	rows: number
	estimatedRows: number
	bytes: number
	/** all of it is of one instant */
	consistent: boolean
	error?: string
	warnings?: string[]
}

/** How the backup of a stage goes: its totals, and each of its sources */
export interface StageBackupStatus extends Pick<BackupStatus, 'id' | 'state' | 'startedAt' | 'finishedAt' | 'objects' | 'objectsDone' | 'rows' | 'estimatedRows' | 'bytes' | 'error' | 'warnings'> {
	stage: string
	sources: BackupStatus[]
	/** the sources that have no backup (an API), and why */
	skipped: { source: string, reason: string }[]
}

/** A backup that can be restored: of a source, or of the sources of a stage */
export interface RestoreChoice extends Pick<BackupStatus, 'id' | 'startedAt' | 'objects' | 'rows' | 'bytes' | 'stage'> { sources: string[] }

/** the backups that can be restored, the last one first: only what is whole */
export const restoreChoicesOf = (backups: (BackupStatus | StageBackupStatus)[]): RestoreChoice[] => backups
	.filter(s => s.state === 'completed')
	.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
	.map(({ id, startedAt, objects, rows, bytes, stage, ...s }) => ({ id, startedAt, objects, rows, bytes, stage, sources: 'sources' in s ? s.sources.map(of => of.source) : [s.source] }))

export interface SourceBackups {
	source: string
	/** null: the source doesn't say where they go */
	destination: { type: string, place: string } | null
	backups: BackupStatus[]
	restores: BackupStatus[]
}

export interface RestoreRequest { target?: string, replace?: boolean, objects?: string[] }

/** the dialects λORM copies: the others are only read, or keep no data of their own */
const DIALECTS = new Set([
	'PostgreSQL', 'TimescaleDB', 'Greenplum', 'MySQL', 'MariaDB', 'SQLjs', 'SqlServer', 'Oracle', 'H2', 'Etcd', 'LibSQL', 'CrateDB', 'GreptimeDB',
	'MongoDB', 'FerretDB', 'Cassandra', 'ScyllaDB', 'Redis', 'Valkey', 'CouchDB', 'Couchbase', 'Elasticsearch', 'OpenSearch', 'Solr', 'DynamoDB',
	'CosmosDBNoSQL', 'InfluxDB', 'TDengine', 'IoTDB', 'Machbase'
])
export const hasBackup = (dialect: string | undefined): boolean => DIALECTS.has(dialect ?? '')

/** it hasn't ended: it is asked again how it goes */
export const isGoing = (status: Pick<BackupStatus, 'state'>): boolean => ['running', 'stopping', 'cancelling'].includes(status.state)

/** how much is done, from 0 to 1: by its rows when the database estimates them, else by its objects; undefined: unknown */
export const progressOf = (status: Pick<BackupStatus, 'state' | 'rows' | 'estimatedRows' | 'objects' | 'objectsDone'>): number | undefined => {
	if (status.state === 'completed') return 1
	const [done, all] = status.estimatedRows > 0 ? [status.rows, status.estimatedRows] : [status.objectsDone, status.objects]
	// an estimate falls short: it isn't whole until it says so
	return all > 0 ? Math.min(done / all, 0.99) : undefined
}

const path = (placeholder: string) => at('path', 'text', undefined, { label: 'folder', placeholder })

const DESTINATIONS = {
	file: byPaths([path('/var/backups')], {}),
	ftp: byPaths([
		at('host', 'text', undefined, { placeholder: 'ftp.example.com' }), at('port', 'number', undefined, { placeholder: '21' }),
		at('user', 'text'), at('password', 'password'), at('tls', 'checkbox', undefined, { default: false }), path('backups')
	], {}),
	s3: byPaths([
		plain('bucket', 'text'), plain('region', 'text', { placeholder: 'eu-west-1' }), plain('accessKeyId', 'text'), plain('secretAccessKey', 'password'),
		plain('sessionToken', 'password'), path('backups'), plain('endpoint', 'text', { placeholder: 'https://minio.example.com' }), plain('pathStyle', 'checkbox', { default: false })
	], {})
} satisfies Record<string, ConnectionSpec>

export type DestinationType = keyof typeof DESTINATIONS
export const DESTINATION_TYPES = Object.keys(DESTINATIONS) as DestinationType[]

export interface Destination { type: DestinationType, form: ConnectionForm }

export const destinationFields = (type: DestinationType): ConnectionField[] => DESTINATIONS[type].fields

/** the `backup` of a source as a form; undefined: there is none, or it can't be shown as one (a variable, another type) */
export const destinationOf = (backup: unknown): Destination | undefined => {
	if (typeof backup !== 'object' || backup === null) return undefined
	const { type, ...rest } = backup as Record<string, unknown>
	if (typeof type !== 'string' || !(type in DESTINATIONS)) return undefined
	const form = DESTINATIONS[type as DestinationType].read(rest)
	return form && { type: type as DestinationType, form }
}

/** what each one can't go without */
const NEEDED: Record<DestinationType, string> = { file: 'path', ftp: 'host', s3: 'bucket' }
export const isComplete = ({ type, form }: Destination): boolean => !!form.values[NEEDED[type]]

export const backupOf = ({ type, form }: Destination): Record<string, unknown> => ({ type, ...DESTINATIONS[type].write(form) })

const inConnection = (source: any): unknown => typeof source?.connection === 'object' ? source.connection?.backup : undefined

/** where a source of the lambdaORM.yaml says its backups go; in the gateway 9.45 it was part of its connection */
export const writtenDestinationOf = (source: any): unknown => source?.backup ?? inConnection(source)

/** the source with another destination, or without one: the one of its connection leaves, or it would still count */
export const sourceTo = (source: any, destination: Destination | undefined): Record<string, unknown> => {
	const next = { ...source }
	delete next.backup
	if (inConnection(source) !== undefined) {
		next.connection = { ...source.connection }
		delete next.connection.backup
	}
	return destination ? { ...next, backup: backupOf(destination) } : next
}
