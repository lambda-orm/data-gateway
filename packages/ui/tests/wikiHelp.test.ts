import { describe, expect, test } from 'vitest'
import { helpUrl } from '../src/domain/wikiHelp'

describe('Help: the page of the wiki of each form', () => {
	test('by its section, in the language of the UI or the nearest one the wiki has', () => {
		expect(helpUrl('entities', 'en')).toBe('https://lambda-orm.github.io/wiki/schema/SchemaDefinition/#entity')
		expect(helpUrl('roles', 'es')).toBe('https://lambda-orm.github.io/wiki/es/schema/Roles/')
		expect(helpUrl('variables', 'eu')).toBe('https://lambda-orm.github.io/wiki/es/schema/SchemaDefinition-EnvironmentVariables/')
		expect(helpUrl('stages', 'fr')).toBe('https://lambda-orm.github.io/wiki/schema/SchemaDefinition/#stage')
		expect(helpUrl('stages', 'pt-BR')).toBe('https://lambda-orm.github.io/wiki/pt/schema/SchemaDefinition/#stage')
	})
})
