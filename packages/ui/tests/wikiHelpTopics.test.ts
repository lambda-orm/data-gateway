import { describe, expect, test } from 'vitest'
import { helpLinks, helpTopicsOf } from '../src/domain/wikiHelp'

describe('Help: what the menu of the bar offers of a tab', () => {
	test('a performance test has its page first, in the language of the UI', () => {
		const [first] = helpLinks(helpTopicsOf({ kind: 'performanceTest' }), 'es')
		expect(first).toEqual({ title: 'Tests de performance', url: 'https://lambda-orm.github.io/wiki/es/ide/PerformanceTests/', of: 'IDE' })
	})
	test('the wizards of a schema and of a source have theirs', () => {
		expect(helpTopicsOf({ kind: 'schemaWizard' }).slice(0, 2)).toEqual(['ide/Administration#new-schema-remove-a-schema', 'ide/SourceWizard'])
		expect(helpTopicsOf({ kind: 'sourceWizard' })[0]).toBe('ide/SourceWizard')
	})
})
