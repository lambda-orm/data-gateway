/** The page of the wiki of each form of the schema, in the language of the UI (or the nearest one the wiki has) */
const WIKI = 'https://lambda-orm.github.io/wiki/'
const LANGUAGES: Record<string, string> = { en: '', es: 'es/', pt: 'pt/', de: 'de/', ca: 'es/', gl: 'es/', eu: 'es/' }
const PAGES: Record<string, string> = {
	about: 'schema/SchemaDefinition/#structure',
	entities: 'schema/SchemaDefinition/#entity',
	enums: 'schema/SchemaDefinition/#enum',
	mappings: 'schema/SchemaDefinition/#mapping',
	sources: 'schema/SchemaDefinition/#source',
	stages: 'schema/SchemaDefinition/#stage',
	views: 'schema/Views/',
	roles: 'schema/Roles/',
	application: 'schema/SchemaDefinition-Application/',
	variables: 'schema/SchemaDefinition-EnvironmentVariables/'
}

export const helpUrl = (section: string, locale?: string): string =>
	`${WIKI}${LANGUAGES[locale ?? 'en'] ?? LANGUAGES[(locale ?? '').slice(0, 2)] ?? ''}${PAGES[section] ?? 'schema/SchemaDefinition/'}`
