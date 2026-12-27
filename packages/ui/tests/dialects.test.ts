// The engines a source can be of: each one with its form, that gives back the connection it was given
import { describe, expect, test } from 'vitest'
import { connectionOf, fieldsOf, formOf, initialForm, passwordInVariable, plainSecretIn, secretFieldOf } from '../src/domain/connectionForm'
import { addsOnlySource, DIALECT_NAMES, DIALECTS, searchDialects } from '../src/domain/dialects'
import { sourceWizardMessagesOf } from '../src/domain/sourceWizardI18n'

describe('the engines', () => {
	test('each one is there once, with a form, its license and a site', () => {
		expect(new Set(DIALECT_NAMES).size).toBe(DIALECTS.length)
		for (const d of DIALECTS) {
			expect(fieldsOf(d.dialect).length, d.dialect).toBeGreaterThan(0)
			expect(d.license, d.dialect).not.toBe('')
			expect(d.website, d.dialect).toMatch(/^https:\/\//)
		}
	})

	test('its form keeps what is written in it', () => {
		for (const { dialect } of DIALECTS) {
			const values = { ...initialForm(dialect).values }
			for (const f of fieldsOf(dialect)) if (f.kind === 'text' && values[f.key] === undefined && f.key !== 'params') values[f.key] = 'x'
			const back = formOf(dialect, connectionOf(dialect, { values, extra: {} }))!
			expect(back.values, dialect).toMatchObject(values)
		}
	})

	test('every kind and license has its text in every language', () => {
		for (const locale of ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']) {
			const w = sourceWizardMessagesOf(locale)
			for (const d of DIALECTS) for (const text of [w[`kind_${d.kind}`], w[`license_${d.licenseType}`], w[`reads_${d.reads}`]]) expect(text, `${locale} ${d.dialect}`).toBeTruthy()
		}
	})

	test('a search has every word somewhere, without case', () => {
		expect(searchDialects(DIALECTS, 'grafana AGPL').map(d => d.dialect)).toEqual(['Loki', 'Tempo'])
		expect(searchDialects(DIALECTS, '')).toHaveLength(DIALECTS.length)
		expect(addsOnlySource('Redis')).toBe(true)
		expect(addsOnlySource('PostgreSQL')).toBe(false)
	})

	test('the secret of each one goes in a variable, whatever it is called', () => {
		const inVariable = (dialect: string, connection: object) => [secretFieldOf(dialect, connection), passwordInVariable(dialect, connection, 'X')]
		expect(inVariable('Elasticsearch', { url: 'http://es', apiKey: 'k' })).toEqual(['apiKey', { connection: { url: 'http://es', apiKey: '${X}' }, value: 'k' }])
		expect(inVariable('CosmosDBNoSQL', { endpoint: 'https://a', key: 'k', database: 'd' })).toEqual(['key', { connection: { endpoint: 'https://a', key: '${X}', database: 'd' }, value: 'k' }])
		// two secrets: the whole connection goes in one
		expect(inVariable('DynamoDB', { region: 'r', secretAccessKey: 'a', sessionToken: 'b' })).toEqual(['secretAccessKey', undefined])
		expect(plainSecretIn({ apiKey: 'k' })).toBe(true)
		expect(plainSecretIn({ keyspace: 'k', accessKeyId: 'AK' })).toBe(false)
	})
})
