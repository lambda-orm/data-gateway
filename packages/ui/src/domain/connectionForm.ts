/**
 * The connection of a source as a form, by dialect (docs/SOURCE.md §10): the fields each adapter of λORM reads, and the
 * `connection` they make. What the form doesn't know stays in extra (JSON) and is not lost. A connection is kept as a
 * variable (${NAME}, its value in the .env of the schema) or written as it is (JSON).
 */

type Json = any

/** How a connection is edited: its fields, a variable that has it, or its JSON as it is */
export type ConnectionMode = 'form' | 'variable' | 'raw'

export type FieldKind = 'text' | 'number' | 'password' | 'checkbox' | 'list' | 'json'

/** A field of the form; label: a key of the messages of the form (host, port…), else the key itself is shown */
export interface ConnectionField {
	key: string
	kind: FieldKind
	label?: string
	placeholder?: string
	/** its value can't come from a variable: the adapter takes only a number, and a variable is a text */
	literal?: boolean
	/** of a checkbox: what the adapter takes when it isn't written */
	default?: boolean
}

export type ConnectionValues = Record<string, string | boolean>

/** A connection as a form: the values of its fields, and the rest of it */
export interface ConnectionForm {
	values: ConnectionValues
	extra: Record<string, Json>
}

/** How a connection is read as a form and written from it */
export interface ConnectionSpec {
	fields: ConnectionField[]
	/** the values of a new connection (the port of the dialect) */
	initial: ConnectionValues
	read: (connection: Json) => ConnectionForm | undefined
	write: (form: ConnectionForm) => Json
}

export const DEFAULT_PORTS: Record<string, number> = { PostgreSQL: 5432, MySQL: 3306, MariaDB: 3306, SqlServer: 1433, Oracle: 1521, MongoDB: 27017, FerretDB: 27017, TimescaleDB: 5432, Greenplum: 5432, CrateDB: 5432, H2: 5435, GreptimeDB: 4002, Redis: 6379, Valkey: 6379, Cassandra: 9042, ScyllaDB: 9042 }

const isObject = (v: unknown): v is Record<string, Json> => typeof v === 'object' && v !== null && !Array.isArray(v)
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/** a text that is a variable: ${NAME} or $NAME */
export const isReference = (value: unknown): boolean => typeof value === 'string' && /\$\{?[A-Za-z_][A-Za-z0-9_]*\}?/.test(value)

/** the variable a connection is, when it is only that: ${NAME} or $NAME */
export const variableOf = (connection: unknown): string | undefined => {
	if (typeof connection !== 'string') return undefined
	const match = /^\s*\$(?:\{([A-Za-z_][A-Za-z0-9_]*)\}|([A-Za-z_][A-Za-z0-9_]*))\s*$/.exec(connection)
	return match ? (match[1] ?? match[2]) : undefined
}

/** a name for the variable of the connection of a source, as the labs name them: ORM_MAIN_CNX */
export const suggestedVariable = (source: string | undefined): string => {
	const name = (source ?? '').replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').toUpperCase()
	return `ORM_${name || 'SOURCE'}_CNX`
}

/** a name for the variable of one field of the connection of a source: ORM_MAIN_PASSWORD */
export const suggestedFieldVariable = (source: string | undefined, field: string): string =>
	`${suggestedVariable(source).replace(/_CNX$/, '')}_${field.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toUpperCase()}`

/** whether a field can be a variable of its own (a checkbox, a list or a JSON can't; a JSON takes them inside) */
export const takesVariable = (field: ConnectionField): boolean => !field.literal && ['text', 'number', 'password'].includes(field.kind)

/** what the variable of a field keeps: in MongoDB the user and the password go inside a url, encoded */
export const variableValueOf = (dialect: string | undefined, field: string, text: string): string =>
	(dialect === 'MongoDB' || dialect === 'FerretDB') && ['user', 'password', 'authSource', 'replicaSet'].includes(field) ? encodeURIComponent(text) : text

const getAt = (object: Json, path: string[]): Json => path.reduce((v, k) => isObject(v) ? v[k] : undefined, object)
const setAt = (object: Record<string, Json>, path: string[], value: Json) => {
	let at = object
	for (const k of path.slice(0, -1)) {
		if (!isObject(at[k])) at[k] = {}
		at = at[k]
	}
	at[path[path.length - 1]] = value
}
const removeAt = (object: Record<string, Json>, path: string[]) => {
	const parent = getAt(object, path.slice(0, -1))
	if (!isObject(parent)) return
	delete parent[path[path.length - 1]]
	// the objects left empty go too
	for (let i = path.length - 1; i > 0; i--) {
		const at = getAt(object, path.slice(0, i))
		if (isObject(at) && Object.keys(at).length === 0) delete getAt(object, path.slice(0, i - 1))[path[i - 1]]
		else break
	}
}

/** a number written, as a number; a variable or anything else as it is */
const numberOf = (text: string): Json => /^\d+$/.test(text.trim()) ? Number(text.trim()) : text.trim()
const textOf = (value: Json): string => value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value)

type PathField = ConnectionField & { path: string[] }

/** A dialect whose fields are keys of its object (some inside others: options.port) */
export const byPaths = (fields: PathField[], initial: ConnectionValues, fixed: (written: Record<string, Json>) => void = () => {}): ConnectionSpec => ({
	fields,
	initial,
	read: connection => {
		if (connection === undefined || connection === null || connection === '') return { values: { ...initial }, extra: {} }
		if (!isObject(connection)) return undefined
		const extra = clone(connection)
		const values: ConnectionValues = {}
		for (const f of fields) {
			const value = getAt(connection, f.path)
			if (value === undefined) continue
			if (f.kind === 'checkbox') {
				if (typeof value !== 'boolean') continue
				values[f.key] = value
			} else if (f.kind === 'json') {
				values[f.key] = JSON.stringify(value)
			} else if (f.kind === 'list') {
				values[f.key] = Array.isArray(value) ? value.join(', ') : textOf(value)
			} else {
				if (typeof value === 'object') continue
				values[f.key] = String(value)
			}
			removeAt(extra, f.path)
		}
		return { values, extra }
	},
	write: ({ values, extra }) => {
		const out: Record<string, Json> = clone(extra ?? {})
		for (const f of fields) {
			const value = values[f.key]
			if (f.kind === 'checkbox') {
				if (typeof value === 'boolean' && value !== f.default) setAt(out, f.path, value)
				continue
			}
			const text = typeof value === 'string' ? value.trim() : ''
			if (!text) continue
			if (f.kind === 'number') setAt(out, f.path, numberOf(text))
			else if (f.kind === 'list') {
				const list = text.split(',').map(t => t.trim()).filter(Boolean)
				setAt(out, f.path, list.length === 1 ? list[0] : list)
			} else if (f.kind === 'json') {
				try { setAt(out, f.path, JSON.parse(text)) } catch { setAt(out, f.path, text) }
			} else setAt(out, f.path, text)
		}
		fixed(out)
		return out
	}
})

export const at = (key: string, kind: FieldKind, path: string[] = [key], more: Partial<ConnectionField> = {}): PathField => ({ key, kind, path, label: key, ...more })
export const plain = (key: string, kind: FieldKind, more: Partial<PathField> = {}): PathField => ({ key, kind, path: [key], ...more })

const sql = (port: number, pool: string): ConnectionSpec => byPaths([
	at('host', 'text', undefined, { placeholder: 'localhost' }),
	at('port', 'number', undefined, { placeholder: String(port) }),
	at('database', 'text'),
	at('user', 'text'),
	at('password', 'password'),
	plain(pool, 'number')
], { host: 'localhost', port: String(port) })

/** host:port/service of Oracle (Easy Connect); a descriptor (DESCRIPTION=…) is not a form */
const ORACLE_CONNECT = /^([^:/()\s]+)(?::(\d+|\$\{?\w+\}?))?(?:\/(.+))?$/

const oracle: ConnectionSpec = {
	fields: [
		{ key: 'host', kind: 'text', label: 'host', placeholder: 'localhost' },
		{ key: 'port', kind: 'number', label: 'port', placeholder: '1521' },
		{ key: 'service', kind: 'text', label: 'service', placeholder: 'XEPDB1' },
		{ key: 'user', kind: 'text', label: 'user' },
		{ key: 'password', kind: 'password', label: 'password' },
		{ key: 'poolMax', kind: 'number' }
	],
	initial: { host: 'localhost', port: '1521' },
	read: connection => {
		if (connection === undefined || connection === null || connection === '') return { values: { ...oracle.initial }, extra: {} }
		if (!isObject(connection)) return undefined
		const extra = clone(connection)
		const values: ConnectionValues = {}
		const connect = connection.connectString ?? connection.connectionString
		if (connect !== undefined) {
			const match = typeof connect === 'string' ? ORACLE_CONNECT.exec(connect.trim()) : null
			if (!match) return undefined
			values.host = match[1]
			if (match[2]) values.port = match[2]
			if (match[3]) values.service = match[3]
			delete extra.connectString
			delete extra.connectionString
		}
		for (const key of ['user', 'password', 'poolMax']) {
			if (connection[key] === undefined || typeof connection[key] === 'object') continue
			values[key] = String(connection[key])
			delete extra[key]
		}
		return { values, extra }
	},
	write: ({ values, extra }) => {
		const out: Record<string, Json> = clone(extra ?? {})
		const text = (k: string) => typeof values[k] === 'string' ? (values[k] as string).trim() : ''
		if (text('host')) out.connectString = `${text('host')}${text('port') ? `:${text('port')}` : ''}${text('service') ? `/${text('service')}` : ''}`
		if (text('user')) out.user = text('user')
		if (text('password')) out.password = text('password')
		if (text('poolMax')) out.poolMax = numberOf(text('poolMax'))
		return out
	}
}

/** mongodb[+srv]://user:password@host:port/?params; a variable in it is written as it is (not encoded) */
const MONGO_URL = /^mongodb(\+srv)?:\/\/(?:([^:@/]*)(?::([^@/]*))?@)?([^/?]*)(?:\/([^?]*))?(?:\?(.*))?$/
const encode = (text: string) => isReference(text) ? text : encodeURIComponent(text)
const decode = (text: string) => { try { return decodeURIComponent(text) } catch { return text } }

const mongo: ConnectionSpec = {
	fields: [
		{ key: 'host', kind: 'text', label: 'host', placeholder: 'localhost' },
		{ key: 'port', kind: 'number', label: 'port', placeholder: '27017' },
		{ key: 'database', kind: 'text', label: 'database' },
		{ key: 'user', kind: 'text', label: 'user' },
		{ key: 'password', kind: 'password', label: 'password' },
		{ key: 'authSource', kind: 'text' },
		{ key: 'replicaSet', kind: 'text' },
		{ key: 'tls', kind: 'checkbox', label: 'tls', default: false },
		{ key: 'srv', kind: 'checkbox', label: 'srv', default: false },
		{ key: 'params', kind: 'text', label: 'params', placeholder: 'retryWrites=true&w=majority' }
	],
	initial: { host: 'localhost', port: '27017' },
	read: connection => {
		if (connection === undefined || connection === null || connection === '') return { values: { ...mongo.initial }, extra: {} }
		if (!isObject(connection)) return undefined
		const extra = clone(connection)
		const values: ConnectionValues = {}
		if (connection.url !== undefined) {
			const match = typeof connection.url === 'string' ? MONGO_URL.exec(connection.url.trim()) : null
			if (!match) return undefined
			values.srv = !!match[1]
			if (match[2]) values.user = decode(match[2])
			if (match[3]) values.password = decode(match[3])
			// one host with its port; several (a replica set) stay as they are
			const hosts = match[4] ?? ''
			const one = !hosts.includes(',') ? /^(.*?)(?::(\d+|\$\{?\w+\}?))?$/.exec(hosts) : null
			values.host = one ? one[1] : hosts
			if (one?.[2]) values.port = one[2]
			const rest: string[] = []
			for (const pair of (match[6] ?? '').split('&').filter(Boolean)) {
				const [k, v = ''] = pair.split('=')
				if (k === 'authSource' || k === 'replicaSet') values[k] = decode(v)
				else if (k === 'tls' || k === 'ssl') values.tls = v === 'true'
				else rest.push(pair)
			}
			if (rest.length) values.params = rest.join('&')
			// a database in the path of the url is the one to authenticate against when there is no authSource
			if (match[5] && values.authSource === undefined) values.authSource = decode(match[5])
			delete extra.url
		}
		if (typeof connection.database === 'string') { values.database = connection.database; delete extra.database }
		return { values, extra }
	},
	write: ({ values, extra }) => {
		const out: Record<string, Json> = clone(extra ?? {})
		const text = (k: string) => typeof values[k] === 'string' ? (values[k] as string).trim() : ''
		const srv = values.srv === true
		const auth = text('user') ? `${encode(text('user'))}${text('password') ? `:${encode(text('password'))}` : ''}@` : ''
		const host = `${text('host') || 'localhost'}${!srv && text('port') && !text('host').includes(',') ? `:${text('port')}` : ''}`
		const params = [
			...(text('authSource') ? [`authSource=${encode(text('authSource'))}`] : []),
			...(text('replicaSet') ? [`replicaSet=${encode(text('replicaSet'))}`] : []),
			...(values.tls === true ? ['tls=true'] : []),
			...(text('params') ? [text('params').replace(/^[?&]+/, '')] : [])
		]
		out.url = `mongodb${srv ? '+srv' : ''}://${auth}${host}/${params.length ? `?${params.join('&')}` : ''}`
		if (text('database')) out.database = text('database')
		return out
	}
}

const sqlite: ConnectionSpec = {
	...byPaths([at('file', 'text', undefined, { placeholder: 'data/database.sqlite' })], {}),
	// λORM takes the path alone too
	read: connection => connection === undefined || connection === null || connection === ''
		? { values: {}, extra: {} }
		: typeof connection === 'string' ? { values: { file: connection }, extra: {} } : byPaths([at('file', 'text')], {}).read(connection)
}

const postgres = (port: number): ConnectionSpec => byPaths([
	at('host', 'text', undefined, { placeholder: 'localhost' }),
	at('port', 'number', undefined, { placeholder: String(port) }),
	at('database', 'text'),
	at('user', 'text'),
	at('password', 'password'),
	plain('max', 'number'),
	plain('connectionTimeoutMillis', 'number'),
	plain('options', 'text', { placeholder: '-c search_path=sales' })
], { host: 'localhost', port: String(port) })

const url = (placeholder: string) => at('url', 'text', undefined, { placeholder })
const user = [at('user', 'text'), at('password', 'password')]
const database = at('database', 'text')

/** a store that is asked by HTTP: its url, what is its own, and what goes with each request */
const http = (placeholder: string, ...own: PathField[]): ConnectionSpec => byPaths([
	url(placeholder), ...own, plain('headers', 'json', { placeholder: '{"X-Scope-OrgID": "acme"}' }), at('timeout', 'number', undefined, { literal: true })
], {})
/** how far back a query without a range of time looks */
const lookback = plain('lookback', 'text', { placeholder: '1h' })

/** several nodes, sentinels or a translation of addresses go in its extra (JSON) */
const redis: ConnectionSpec = byPaths([
	at('host', 'text', undefined, { placeholder: 'localhost' }),
	at('port', 'number', undefined, { placeholder: '6379' }),
	database, ...user,
	at('tls', 'checkbox', undefined, { default: false }),
	plain('cluster', 'checkbox', { default: false })
], { host: 'localhost', port: '6379' })
const cassandra: ConnectionSpec = byPaths([
	at('host', 'text', undefined, { placeholder: 'localhost' }),
	at('port', 'number', undefined, { placeholder: '9042' }),
	plain('keyspace', 'text'), ...user,
	plain('singleNode', 'checkbox', { default: false })
], { host: 'localhost', port: '9042' })
const elastic: ConnectionSpec = byPaths([url('http://localhost:9200'), ...user, plain('apiKey', 'password')], {})

const SPECS: Record<string, ConnectionSpec> = {
	PostgreSQL: postgres(5432),
	TimescaleDB: postgres(5432),
	Greenplum: postgres(5432),
	CrateDB: sql(5432, 'max'),
	H2: sql(5435, 'max'),
	GreptimeDB: sql(4002, 'connectionLimit'),
	FerretDB: mongo,
	LibSQL: byPaths([at('file', 'text', undefined, { placeholder: 'data/database.db' }), url('http://localhost:8080'), plain('authToken', 'password')], {}),
	Redis: redis,
	Valkey: redis,
	Etcd: byPaths([url('http://localhost:2379'), ...user], {}),
	Cassandra: cassandra,
	ScyllaDB: cassandra,
	CouchDB: byPaths([url('http://localhost:5984'), database, ...user], {}),
	Couchbase: byPaths([url('http://localhost:8093'), ...user, plain('keyspace', 'text', { placeholder: 'bucket.scope.collection' })], {}),
	CosmosDBNoSQL: byPaths([plain('endpoint', 'text', { placeholder: 'https://account.documents.azure.com' }), plain('key', 'password'), database, plain('container', 'text', { placeholder: 'lambdaorm' })], {}),
	DynamoDB: byPaths([
		plain('region', 'text', { placeholder: 'eu-west-1' }), plain('accessKeyId', 'text'), plain('secretAccessKey', 'password'), plain('sessionToken', 'password'),
		plain('tablePrefix', 'text'), plain('endpoint', 'text', { placeholder: 'http://localhost:8000' })
	], {}),
	Elasticsearch: elastic,
	OpenSearch: elastic,
	Quickwit: byPaths([url('http://localhost:7280/api/v1/_elastic'), ...user], {}),
	Solr: byPaths([url('http://localhost:8983/solr'), plain('core', 'text'), ...user], {}),
	InfluxDB: byPaths([url('http://localhost:8181'), database, plain('token', 'password')], {}),
	TDengine: byPaths([url('http://localhost:6041'), database, ...user], {}),
	IoTDB: byPaths([url('http://localhost:18080'), database, ...user], {}),
	Machbase: byPaths([url('http://localhost:5654'), plain('token', 'password')], {}),
	Loki: http('http://localhost:3100', lookback),
	Tempo: http('http://localhost:3200', lookback),
	Prometheus: http('http://localhost:9090', lookback, plain('step', 'text', { placeholder: '1m' })),
	VictoriaMetrics: http('http://localhost:8428', lookback, plain('step', 'text', { placeholder: '1m' })),
	VictoriaLogs: http('http://localhost:9428', lookback),
	VictoriaTraces: http('http://localhost:10428', lookback),
	GreptimeDBHttp: http('http://localhost:4000', database, ...user),
	OpenObserve: http('http://localhost:5080', ...user, plain('organization', 'text', { placeholder: 'default' }), lookback),
	MySQL: sql(3306, 'connectionLimit'),
	MariaDB: sql(3306, 'connectionLimit'),
	SqlServer: byPaths([
		at('host', 'text', ['server'], { placeholder: 'localhost' }),
		at('port', 'number', ['options', 'port'], { placeholder: '1433' }),
		at('database', 'text', ['options', 'database']),
		at('user', 'text', ['authentication', 'options', 'userName']),
		at('password', 'password', ['authentication', 'options', 'password']),
		plain('encrypt', 'checkbox', { path: ['options', 'encrypt'], default: true }),
		plain('trustServerCertificate', 'checkbox', { path: ['options', 'trustServerCertificate'], default: true }),
		plain('connectTimeout', 'number', { path: ['options', 'connectTimeout'] }),
		plain('max', 'number')
	], { host: 'localhost', port: '1433' }, written => {
		// tedious: the authentication of a user and a password is the default one
		if (isObject(written.authentication) && written.authentication.type === undefined) written.authentication = { type: 'default', ...written.authentication }
	}),
	Oracle: oracle,
	MongoDB: mongo,
	SQLjs: sqlite,
	Http: byPaths([
		at('url', 'text', undefined, { placeholder: 'https://api.example.com/v1' }),
		plain('headers', 'json', { placeholder: '{"x-api-key": "${API_KEY}"}' }),
		at('timeout', 'number', undefined, { literal: true })
	], {}),
	Grpc: byPaths([
		at('url', 'text', undefined, { placeholder: 'localhost:50051' }),
		plain('proto', 'list', { placeholder: 'protos/orders.proto' }),
		plain('service', 'text', { placeholder: 'shop.Orders' }),
		at('tls', 'checkbox', undefined, { default: false }),
		at('timeout', 'number', undefined, { literal: true }),
		plain('includeDirs', 'list', { placeholder: 'protos' })
	], {}),
	Mcp: byPaths([
		at('url', 'text', undefined, { placeholder: 'https://mcp.example.com/mcp' }),
		plain('headers', 'json', { placeholder: '{"Authorization": "Bearer ${MCP_TOKEN}"}' }),
		at('timeout', 'number', undefined, { literal: true }),
		// a server by stdio, in the place of the url (the gateway needs LAMBDAORM_MCP_STDIO=true)
		plain('command', 'text', { placeholder: 'npx' }),
		plain('args', 'list', { placeholder: '-y, @acme/mcp-server' }),
		plain('env', 'json', { placeholder: '{"ACME_TOKEN": "${ACME_TOKEN}"}' })
	], {})
}

/** the fields of the form of a dialect (none: a dialect without a form, its JSON as it is) */
export const fieldsOf = (dialect: string | undefined): ConnectionField[] => SPECS[dialect ?? '']?.fields ?? []

/** a JSON text of an object, as its object (how a variable keeps it, and how λORM reads it) */
const parsed = (connection: unknown): Json => {
	if (typeof connection !== 'string' || !connection.trim().startsWith('{')) return connection
	try { return JSON.parse(connection) } catch { return connection }
}

/** the connection of a dialect as a form; undefined when the form can't show it (its JSON as it is) */
export const formOf = (dialect: string | undefined, connection: unknown): ConnectionForm | undefined => {
	const spec = SPECS[dialect ?? '']
	if (!spec || variableOf(connection)) return undefined
	return spec.read(parsed(connection))
}

/** the connection a form makes */
export const connectionOf = (dialect: string | undefined, form: ConnectionForm): Json => {
	const spec = SPECS[dialect ?? '']
	return spec ? spec.write(form) : clone(form.extra)
}

/** how a connection is shown first: a variable, a form, or its JSON when the form can't show it */
export const modeOf = (dialect: string | undefined, connection: unknown): ConnectionMode =>
	variableOf(connection) ? 'variable' : formOf(dialect, connection) ? 'form' : 'raw'

/** the connection as its text (the raw mode): a text as it is, an object as JSON */
export const rawOf = (connection: unknown): string =>
	connection === undefined || connection === null ? '' : typeof connection === 'string' ? connection : JSON.stringify(connection, null, 2)

/** a text written in the raw mode: an object when it is one in JSON, else the text */
export const fromRaw = (text: string): Json => {
	const trimmed = text.trim()
	if (!trimmed) return undefined
	if (trimmed.startsWith('{')) {
		try { return JSON.parse(trimmed) } catch { /* not yet JSON: as it is */ }
	}
	return text
}

/** a url with a user and a password written in it (not a variable) */
const passwordInUrl = (text: string): boolean => {
	const match = /:\/\/[^:@/\s]+:([^@/\s]+)@/.exec(text)
	return !!match && !isReference(match[1])
}

/** whether the connection writes a password (or a url with one) in the schema as it is, not as a variable */
export const plainSecretIn = (connection: unknown): boolean => {
	const value = parsed(connection)
	if (typeof value === 'string') return !variableOf(value) && passwordInUrl(value)
	let found = false
	const walk = (v: Json, key?: string) => {
		if (found) return
		if (isObject(v)) { for (const [k, x] of Object.entries(v)) walk(x, k); return }
		if (Array.isArray(v)) { v.forEach(x => walk(x)); return }
		if (typeof v !== 'string' || !v) return
		if ((key && /password|secret|token|pwd|^api_?key$|^key$/i.test(key) && !isReference(v)) || passwordInUrl(v)) found = true
	}
	walk(value)
	return found
}

/** the first field of the form with a secret written (password, token, apiKey…), not from a variable */
export const secretFieldOf = (dialect: string | undefined, connection: unknown): string | undefined => {
	const form = formOf(dialect, connection)
	return form && fieldsOf(dialect).find(f => f.kind === 'password' && !!form.values[f.key] && !isReference(form.values[f.key]))?.key
}

/**
 * The connection with only its password in a variable, and what the variable keeps; undefined when the form can't show
 * it or its secret is somewhere else (a header, a url): then the whole connection is kept in one
 */
export const passwordInVariable = (dialect: string | undefined, connection: unknown, name: string): { connection: Json, value: string } | undefined => {
	const form = formOf(dialect, connection)
	const field = secretFieldOf(dialect, connection)
	if (!form || !field) return undefined
	const kept = connectionOf(dialect, { ...form, values: { ...form.values, [field]: `\${${name}}` } })
	return plainSecretIn(kept) ? undefined : { connection: kept, value: variableValueOf(dialect, field, form.values[field] as string) }
}

/** the initial values of a new connection of a dialect (its port) */
export const initialForm = (dialect: string | undefined): ConnectionForm => ({ values: { ...(SPECS[dialect ?? '']?.initial ?? {}) }, extra: {} })

/** a form taken to another dialect: what both have stays (host, user…), the port is the one of the new dialect */
export const formForDialect = (from: string | undefined, to: string | undefined, form: ConnectionForm | undefined): ConnectionForm => {
	const next = initialForm(to)
	if (!form) return next
	// where its backups go is not of the dialect
	if (form.extra.backup !== undefined) next.extra.backup = form.extra.backup
	const keys = new Set(fieldsOf(to).map(f => f.key))
	for (const [k, v] of Object.entries(form.values)) {
		if (!keys.has(k) || v === '' || v === undefined) continue
		if (k === 'port' && from && String(v) === String(DEFAULT_PORTS[from] ?? '')) continue
		next.values[k] = v
	}
	return next
}
