import type { ConnectionField, ConnectionForm, ConnectionSpec } from './connectionForm'
import { at, byPaths, plain } from './connectionForm'

/**
 * The backups of a source and where they go (docs/BACKUP.md). The destination is in the source (`backup`): a
 * folder of where the gateway runs, an FTP or an S3.
 */

/** valid: made by who its destination knows, and nobody changed it */
export type BackupSignature = 'valid' | 'invalid' | 'untrusted'

export const COMPRESSIONS = ['none', 'gzip', 'zstd'] as const
export type CompressionAlgorithm = typeof COMPRESSIONS[number]
/** How a backup is compressed; without a level, the usual one of its algorithm */
export interface BackupCompression { algorithm: CompressionAlgorithm, level?: number }

/** the last level of each algorithm: the first one is 1, and `none` has no level */
export const LAST_LEVEL: Record<CompressionAlgorithm, number> = { none: 0, gzip: 9, zstd: 19 }
export const isCompression = ({ algorithm, level }: BackupCompression): boolean =>
	level === undefined || (Number.isInteger(level) && level >= 1 && level <= LAST_LEVEL[algorithm])

/** a compression as it is written: `zstd`, or `{ algorithm, level }`; undefined: none, or in a variable */
export const compressionOf = (written: unknown): BackupCompression | undefined => {
	const { algorithm, level } = (typeof written === 'string' ? { algorithm: written } : written ?? {}) as { algorithm?: unknown, level?: unknown }
	const known = COMPRESSIONS.find(c => c === algorithm)
	const number = level === undefined || level === null || level === '' ? undefined : Number(level)
	return known && { algorithm: known, ...(number === undefined ? {} : { level: number }) }
}
/** in a line; empty, it isn't known */
export const compressionText = (of: BackupCompression | null | undefined, none: string): string =>
	!of ? '' : of.algorithm === 'none' ? none : [of.algorithm, of.level].filter(x => x !== undefined).join(' ')

/** With what one was encrypted; `keys`: the SHA256 of each public key, whose private one opens it */
export interface BackupEncryption { algorithm: string, keys: string[] }

/** What a destination does with what it keeps; without it, it neither encrypts nor signs */
export interface BackupProtection {
	encrypts: boolean
	/** nothing is kept without encryption */
	required: boolean
	/** whether one is encrypted when who starts it doesn't say it */
	default?: boolean
	error?: string | null
}

/** whether the next one is encrypted: `asked`, or else what its destination says */
export const encryptsNext = (protection: BackupProtection | null | undefined, asked?: boolean): boolean =>
	!!protection?.encrypts && (protection.required || (asked ?? protection.default ?? true))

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
	/** who asked for it */
	by?: string
	/** without the pauses between stopping and resuming it */
	elapsedMs?: number
	objects: number
	objectsDone: number
	current?: string
	rows: number
	estimatedRows: number
	bytes: number
	/** all of it is of one instant */
	consistent: boolean
	/** it is restored with its private key */
	encrypted?: boolean
	compression?: BackupCompression
	encryption?: BackupEncryption
	/** what its signature says; without it, it isn't signed (or it still runs) */
	signature?: BackupSignature
	error?: string
	warnings?: string[]
}

/** How the backup of a stage goes: its totals, and each of its sources */
export interface StageBackupStatus extends Pick<BackupStatus, 'id' | 'state' | 'startedAt' | 'finishedAt' | 'by' | 'elapsedMs' | 'objects' | 'objectsDone' | 'rows' | 'estimatedRows' | 'bytes' | 'error' | 'warnings'> {
	stage: string
	sources: BackupStatus[]
	/** the sources that have no backup (an API), and why */
	skipped: { source: string, reason: string }[]
}

const partsOf = (status: BackupStatus | StageBackupStatus): BackupStatus[] => 'sources' in status ? status.sources : [status]

/** A backup that can be restored: of a source, or of the sources of a stage */
export interface RestoreChoice extends Pick<BackupStatus, 'id' | 'startedAt' | 'objects' | 'rows' | 'bytes' | 'stage' | 'encrypted' | 'signature'> { sources: string[], keys: string[] }

/** the backups that can be restored, the last one first: only what is whole */
export const restoreChoicesOf = (backups: (BackupStatus | StageBackupStatus)[]): RestoreChoice[] => backups
	.filter(s => s.state === 'completed')
	.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
	.map(s => ({ id: s.id, startedAt: s.startedAt, objects: s.objects, rows: s.rows, bytes: s.bytes, stage: s.stage, sources: partsOf(s).map(of => of.source), encrypted: isEncrypted(s), signature: signatureOf(s), keys: keysOf(s) }))

export interface SourceBackups {
	source: string
	/** null: the source doesn't say where they go */
	destination: { type: string, place: string, encryption?: BackupProtection | null, compression?: BackupCompression | null } | null
	backups: BackupStatus[]
	restores: BackupStatus[]
}

/** `identity`: the private key of an encrypted one; `unsigned`: accept one that isn't signed where they are */
export interface RestoreRequest { target?: string, replace?: boolean, objects?: string[], identity?: string, unsigned?: boolean }
export interface ResumeRequest { identity?: string }

export const isEncrypted = (status: BackupStatus | StageBackupStatus): boolean => partsOf(status).some(s => s.encrypted)
const uniqueOf = (all: string[]): string[] => [...new Set(all.filter(Boolean))]
/** of a stage, those of its sources */
export const keysOf = (status: BackupStatus | StageBackupStatus): string[] => uniqueOf(partsOf(status).flatMap(s => s.encryption?.keys ?? []))
export const compressionsOf = (status: BackupStatus | StageBackupStatus, none: string): string => uniqueOf(partsOf(status).map(s => compressionText(s.compression, none))).join(', ')
export const encryptionsOf = (status: BackupStatus | StageBackupStatus): string => uniqueOf(partsOf(status).map(s => s.encryption?.algorithm ?? '')).join(', ')
/** the reference of a key, to tell it from the others at a glance */
export const shortKey = (key: string): string => key.length > 20 ? `${key.slice(0, 19)}…` : key

/** of a stage, the worst of its sources */
export const signatureOf = (status: BackupStatus | StageBackupStatus): BackupSignature | undefined => {
	const all = partsOf(status).map(s => s.signature)
	return all.find(s => s === 'invalid') ?? all.find(s => s === 'untrusted') ?? (all.length > 0 && all.every(s => s === 'valid') ? 'valid' : undefined)
}

export interface OpeningNeeds { key: boolean, keys: string[], unsigned: boolean, refused?: 'invalid' | 'untrusted' }
/** what has to be given to restore one: the gateway checks it again */
export const openingOf = (backup: Pick<BackupStatus, 'encrypted' | 'signature'> & { keys?: string[], encryption?: BackupEncryption }, protection?: BackupProtection | null): OpeningNeeds => ({
	key: !!backup.encrypted,
	keys: backup.keys ?? backup.encryption?.keys ?? [],
	unsigned: !!protection && !backup.signature,
	...(backup.signature === 'invalid' || backup.signature === 'untrusted' ? { refused: backup.signature } : {})
})
export const isOpened = (needs: OpeningNeeds, given: { identity: string, unsigned: boolean }): boolean =>
	!needs.refused && (!needs.key || !!given.identity.trim()) && (!needs.unsigned || given.unsigned)
/** only what it needs */
export const openingRequest = (needs: OpeningNeeds, given: { identity: string, unsigned: boolean }): Pick<RestoreRequest, 'identity' | 'unsigned'> =>
	({ ...(needs.key ? { identity: given.identity.trim() } : {}), ...(needs.unsigned && given.unsigned ? { unsigned: true } : {}) })

/** the dialects λORM copies: the others are only read, or keep no data of their own */
const DIALECTS = new Set([
	'PostgreSQL', 'TimescaleDB', 'Greenplum', 'MySQL', 'MariaDB', 'SQLjs', 'SqlServer', 'Oracle', 'H2', 'Etcd', 'LibSQL', 'CrateDB', 'GreptimeDB',
	'MongoDB', 'FerretDB', 'Cassandra', 'ScyllaDB', 'Redis', 'Valkey', 'CouchDB', 'Couchbase', 'Elasticsearch', 'OpenSearch', 'Solr', 'DynamoDB',
	'CosmosDBNoSQL', 'InfluxDB', 'TDengine', 'IoTDB', 'Machbase'
])
export const hasBackup = (dialect: string | undefined): boolean => DIALECTS.has(dialect ?? '')

/** it hasn't ended: it is asked again how it goes */
export const isGoing = (status: Pick<BackupStatus, 'state'>): boolean => ['running', 'stopping', 'cancelling'].includes(status.state)

/** how long it took, or has been going; one from before doesn't say it: from its start to its end. undefined: unknown */
export const elapsedOf = (status: Pick<BackupStatus, 'startedAt' | 'finishedAt' | 'elapsedMs'>): number | undefined => {
	const ms = status.elapsedMs ?? (status.finishedAt ? Date.parse(status.finishedAt) - Date.parse(status.startedAt) : NaN)
	return Number.isFinite(ms) ? Math.max(ms, 0) : undefined
}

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

/** a storage of the gateway, one of its paths (by its name; none: the storage itself) and a folder inside it: a backup goes there without saying how it is reached */
export interface StoragePath {
	storage: string
	path?: string
	folder?: string
	/** whether the backups of this source are encrypted; without it, as the storage and its path say */
	encrypt?: boolean
	/** how they are compressed, as it is written; without it, as the storage and its path say */
	compression?: unknown
}

/** a storage as who configures a source sees it: its name and its paths, not its connection */
export interface StorageChoice { name: string, type: string, description?: string, paths: string[], encryption?: BackupProtection | null, pathEncryption?: Record<string, BackupProtection | null>, compression?: BackupCompression | null, pathCompression?: Record<string, BackupCompression | null> }

/** the encryption where a source keeps its backups: of the path or, without one, of the storage */
export const protectionIn = (storage: StorageChoice | undefined, path?: string): BackupProtection | null | undefined =>
	path ? storage?.pathEncryption?.[path] : storage?.encryption

export const compressionIn = (storage: StorageChoice | undefined, path?: string): BackupCompression | null | undefined =>
	path ? storage?.pathCompression?.[path] : storage?.compression

export const storagePathOf = (backup: unknown): StoragePath | undefined => {
	const { storage, path, folder, encrypt, compression } = (typeof backup === 'object' && backup !== null ? backup : {}) as Record<string, unknown>
	const text = (value: unknown) => typeof value === 'string' && value ? value : undefined
	return text(storage) ? { storage: storage as string, path: text(path), folder: text(folder), ...(typeof encrypt === 'boolean' ? { encrypt } : {}), ...(compression ? { compression } : {}) } : undefined
}

/** as it is written: only what it says */
const writtenStorageOf = ({ storage, path, folder, encrypt, compression }: StoragePath): Record<string, unknown> =>
	({ storage, ...(path ? { path } : {}), ...(folder?.trim() ? { folder: folder.trim().replace(/\/+$/, '') } : {}), ...(encrypt === undefined ? {} : { encrypt }), ...(compression === undefined ? {} : { compression }) })

/** a folder is inside its storage: relative, and it never leaves it (the gateway refuses it too) */
export const isInside = (folder: string): boolean => {
	const path = folder.trim().replace(/\/+$/, '')
	return !path || (!/[\\]/.test(path) && path.split('/').every(part => part !== '' && part !== '.' && part !== '..'))
}

/** a destination written whole in the source, not in a storage: what it is and where, without its credentials */
export const ownPlaceOf = (backup: unknown): string | undefined => {
	const own = destinationOf(backup)
	const { host, bucket, path } = own?.form.values ?? {}
	return own && [own.type === 'file' ? '' : own.type.toUpperCase(), [host ?? bucket, path].filter(Boolean).join('/')].filter(Boolean).join(' ')
}

export const backupOf = ({ type, form }: Destination): Record<string, unknown> => ({ type, ...DESTINATIONS[type].write(form) })

const inConnection = (source: any): unknown => typeof source?.connection === 'object' ? source.connection?.backup : undefined

/** where a source of the lambdaORM.yaml says its backups go; in the gateway 9.45 it was part of its connection */
export const writtenDestinationOf = (source: any): unknown => source?.backup ?? inConnection(source)

/** the source with another destination, or without one: the one of its connection leaves, or it would still count */
export const sourceTo = (source: any, destination: StoragePath | undefined): Record<string, unknown> => {
	const next = { ...source }
	delete next.backup
	if (inConnection(source) !== undefined) {
		next.connection = { ...source.connection }
		delete next.connection.backup
	}
	return destination ? { ...next, backup: writtenStorageOf(destination) } : next
}
