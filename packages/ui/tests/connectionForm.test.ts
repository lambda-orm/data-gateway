// The connection of a source as a form by dialect (docs/SOURCE.md §10): the fields each adapter of λORM reads, what the
// form doesn't know kept in extra, variables, and the password written in the schema noticed.
import { describe, expect, test } from 'vitest'
import {
	connectionOf, fieldsOf, formForDialect, formOf, fromRaw, initialForm, modeOf, passwordInVariable, plainSecretIn, rawOf, suggestedFieldVariable, suggestedVariable, takesVariable, variableOf, variableValueOf
} from '../src/domain/connectionForm'
import { connectionMessagesOf } from '../src/domain/connectionI18n'
import { LOCALES } from '../src/domain/i18n'

describe('the form of a connection', () => {
	test('a new connection starts with the port of its dialect', () => {
		expect(initialForm('PostgreSQL').values).toEqual({ host: 'localhost', port: '5432' })
		expect(initialForm('MySQL').values.port).toBe('3306')
		expect(initialForm('SqlServer').values.port).toBe('1433')
		expect(initialForm('Oracle').values.port).toBe('1521')
		expect(initialForm('MongoDB').values.port).toBe('27017')
		expect(formOf('PostgreSQL', undefined)!.values.port).toBe('5432')
	})

	test('PostgreSQL: its keys, numbers as numbers, the rest kept in extra', () => {
		const form = formOf('PostgreSQL', { host: 'db', port: 5433, user: 'app', password: '${PG_PASSWORD}', database: 'shop', application_name: 'ide' })!
		expect(form.values).toEqual({ host: 'db', port: '5433', user: 'app', password: '${PG_PASSWORD}', database: 'shop' })
		expect(form.extra).toEqual({ application_name: 'ide' })
		expect(connectionOf('PostgreSQL', { ...form, values: { ...form.values, max: '10' } }))
			.toEqual({ application_name: 'ide', host: 'db', port: 5433, database: 'shop', user: 'app', password: '${PG_PASSWORD}', max: 10 })
		// a variable in a number stays a text
		expect(connectionOf('PostgreSQL', { values: { host: 'db', port: '${PG_PORT}' }, extra: {} })).toEqual({ host: 'db', port: '${PG_PORT}' })
		// a JSON text (as a variable keeps it) is a form too
		expect(formOf('PostgreSQL', '{"host":"db"}')!.values).toEqual({ host: 'db' })
	})

	test('SqlServer: tedious inside options and authentication, encrypt and trustServerCertificate by default', () => {
		const connection = connectionOf('SqlServer', { values: { host: 'sql', port: '1433', database: 'shop', user: 'sa', password: 'x', encrypt: true, trustServerCertificate: false }, extra: {} })
		expect(connection).toEqual({
			server: 'sql',
			options: { port: 1433, database: 'shop', trustServerCertificate: false },
			authentication: { type: 'default', options: { userName: 'sa', password: 'x' } }
		})
		const form = formOf('SqlServer', connection)!
		expect(form.values).toMatchObject({ host: 'sql', port: '1433', database: 'shop', user: 'sa', password: 'x', trustServerCertificate: false })
		expect(form.extra).toEqual({ authentication: { type: 'default' } })
		expect(connectionOf('SqlServer', form)).toEqual(connection)
	})

	test('Oracle: its connectString from host, port and service; a descriptor is not a form', () => {
		const connection = connectionOf('Oracle', { values: { host: 'ora', port: '1521', service: 'XEPDB1', user: 'hr', password: 'p' }, extra: {} })
		expect(connection).toEqual({ connectString: 'ora:1521/XEPDB1', user: 'hr', password: 'p' })
		expect(formOf('Oracle', connection)!.values).toEqual({ host: 'ora', port: '1521', service: 'XEPDB1', user: 'hr', password: 'p' })
		expect(formOf('Oracle', { connectString: '(DESCRIPTION=(ADDRESS=(HOST=x)))' })).toBeUndefined()
		expect(modeOf('Oracle', { connectString: '(DESCRIPTION=(ADDRESS=(HOST=x)))' })).toBe('raw')
	})

	test('MongoDB: its url built and read back, a variable in it not encoded', () => {
		const form = { values: { host: 'mongo', port: '27017', user: 'app', password: 'p@ss', authSource: 'admin', tls: true, params: 'retryWrites=true', database: 'shop' }, extra: {} }
		const connection = connectionOf('MongoDB', form)
		expect(connection).toEqual({ url: 'mongodb://app:p%40ss@mongo:27017/?authSource=admin&tls=true&retryWrites=true', database: 'shop' })
		expect(formOf('MongoDB', connection)!.values).toEqual({ srv: false, host: 'mongo', port: '27017', user: 'app', password: 'p@ss', authSource: 'admin', tls: true, params: 'retryWrites=true', database: 'shop' })
		expect(connectionOf('MongoDB', { values: { host: 'cluster0.x.net', port: '27017', srv: true, user: 'app', password: '${MONGO_PASSWORD}' }, extra: {} }))
			.toEqual({ url: 'mongodb+srv://app:${MONGO_PASSWORD}@cluster0.x.net/' })
		// several hosts (a replica set) stay as they are
		expect(formOf('MongoDB', { url: 'mongodb://a:1,b:2/?replicaSet=rs0' })!.values).toMatchObject({ host: 'a:1,b:2', replicaSet: 'rs0' })
		expect(formOf('MongoDB', { url: 'not a url' })).toBeUndefined()
	})

	test('SQLjs: the path alone or { file }; Http and Grpc: their url, headers, proto', () => {
		expect(formOf('SQLjs', 'data/shop.sqlite')!.values).toEqual({ file: 'data/shop.sqlite' })
		expect(connectionOf('SQLjs', { values: { file: 'data/shop.sqlite' }, extra: {} })).toEqual({ file: 'data/shop.sqlite' })
		expect(connectionOf('Http', { values: { url: 'https://api', headers: '{"x-key":"${KEY}"}', timeout: '5000' }, extra: { auth: { tokenUrl: 't' } } }))
			.toEqual({ auth: { tokenUrl: 't' }, url: 'https://api', headers: { 'x-key': '${KEY}' }, timeout: 5000 })
		const grpc = connectionOf('Grpc', { values: { url: 'localhost:50051', proto: 'a.proto, b.proto', service: 'shop.Orders', tls: true }, extra: {} })
		expect(grpc).toEqual({ url: 'localhost:50051', proto: ['a.proto', 'b.proto'], service: 'shop.Orders', tls: true })
		expect(formOf('Grpc', grpc)!.values).toEqual({ url: 'localhost:50051', proto: 'a.proto, b.proto', service: 'shop.Orders', tls: true })
		expect(fieldsOf('Grpc').map(f => f.key)).toContain('includeDirs')
		expect(fieldsOf(undefined)).toEqual([])
	})

	test('Mcp: a server by its url, or the program of one by stdio', () => {
		const url = { url: 'https://mcp.example.com/mcp', headers: { Authorization: 'Bearer ${TOKEN}' } }
		expect(connectionOf('Mcp', formOf('Mcp', url)!)).toEqual(url)
		const program = { command: 'npx', args: ['-y', '@acme/mcp'], env: { ACME_TOKEN: '${ACME_TOKEN}' } }
		expect(modeOf('Mcp', program)).toBe('form')
		expect(connectionOf('Mcp', formOf('Mcp', program)!)).toEqual(program)
	})

	test('another dialect keeps what both have, with the port of the new one', () => {
		const pg = { values: { host: 'db', port: '5432', user: 'app', password: 'x', database: 'shop', options: '-c a=b' }, extra: {} }
		expect(formForDialect('PostgreSQL', 'MySQL', pg).values).toEqual({ host: 'db', port: '3306', user: 'app', password: 'x', database: 'shop' })
		// a port that is not the default one is kept
		expect(formForDialect('PostgreSQL', 'MySQL', { ...pg, values: { ...pg.values, port: '6000' } }).values.port).toBe('6000')
	})
})

describe('variables, JSON and secrets', () => {
	test('a connection that is a variable, and the name suggested for one', () => {
		expect(variableOf('${SHOP_CNX}')).toBe('SHOP_CNX')
		expect(variableOf('$SHOP_CNX')).toBe('SHOP_CNX')
		expect(variableOf('{"host":"${H}"}')).toBeUndefined()
		expect(modeOf('PostgreSQL', '${SHOP_CNX}')).toBe('variable')
		expect(modeOf('PostgreSQL', { host: 'db' })).toBe('form')
		expect(modeOf('PostgreSQL', 'postgres://u@db/x')).toBe('raw')
		expect(suggestedVariable('mainDb')).toBe('ORM_MAIN_DB_CNX')
		expect(suggestedVariable(undefined)).toBe('ORM_SOURCE_CNX')
	})

	test('the JSON as it is', () => {
		expect(rawOf({ host: 'db' })).toBe('{\n  "host": "db"\n}')
		expect(rawOf('${X}')).toBe('${X}')
		expect(fromRaw('{"host":"db"}')).toEqual({ host: 'db' })
		expect(fromRaw('{"host":')).toBe('{"host":')
		expect(fromRaw('  ')).toBeUndefined()
	})

	test('a password written in the schema is noticed; one in a variable is not', () => {
		expect(plainSecretIn({ host: 'db', password: 'secret' })).toBe(true)
		expect(plainSecretIn({ host: 'db', password: '${PG_PASSWORD}' })).toBe(false)
		expect(plainSecretIn({ authentication: { options: { password: 'x' } } })).toBe(true)
		expect(plainSecretIn({ url: 'mongodb://app:secret@mongo/' })).toBe(true)
		expect(plainSecretIn({ url: 'mongodb://app:${PW}@mongo/' })).toBe(false)
		expect(plainSecretIn('${SHOP_CNX}')).toBe(false)
		expect(plainSecretIn({ host: 'db' })).toBe(false)
	})

	test('every text of the form in every language', () => {
		const en = connectionMessagesOf('en')
		for (const { code } of LOCALES) {
			const m = connectionMessagesOf(code)
			for (const key of Object.keys(en)) expect((m as any)[key], `${code} ${key}`).toBeTruthy()
		}
		expect(connectionMessagesOf('es').test).toBe('Probar')
	})
})

describe('a field from a variable', () => {
	test('the port of MongoDB and Oracle as a variable is read back', () => {
		for (const dialect of ['MongoDB', 'Oracle']) {
			const values = { host: '${H}', port: '${P}', user: 'app', password: '${PW}' }
			expect(formOf(dialect, connectionOf(dialect, { values, extra: {} }))!.values, dialect).toMatchObject(values)
		}
	})
	test('the value of a variable that goes inside a url is encoded', () => {
		expect(variableValueOf('MongoDB', 'password', 'p@ss/1')).toBe('p%40ss%2F1')
		expect(variableValueOf('PostgreSQL', 'password', 'p@ss/1')).toBe('p@ss/1')
	})
	test('only the password in a variable; a secret the form can\'t show: none', () => {
		expect(passwordInVariable('SqlServer', connectionOf('SqlServer', { values: { host: 'db', user: 'sa', password: 'x' }, extra: {} }), 'PW'))
			.toEqual({ connection: { server: 'db', authentication: { type: 'default', options: { userName: 'sa', password: '${PW}' } } }, value: 'x' })
		expect(passwordInVariable('PostgreSQL', { host: 'db', password: 'x', token: 'y' }, 'PW')).toBeUndefined()
		expect(passwordInVariable('PostgreSQL', 'postgres://u:p@db/x', 'PW')).toBeUndefined()
	})
	test('what an adapter takes only as a number is not a variable', () => {
		expect(fieldsOf('Http').filter(takesVariable).map(f => f.key)).toEqual(['url'])
		expect(suggestedFieldVariable('main', 'connectionTimeoutMillis')).toBe('ORM_MAIN_CONNECTION_TIMEOUT_MILLIS')
	})
})
