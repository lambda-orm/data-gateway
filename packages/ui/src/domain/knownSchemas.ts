import { KnownElement, KnownProjectPlan, KnownSchemaInfo } from '../application/ports'

/** A known product (docs/LAMBDAORM_SCHEMAS.md): its schemas by version, the newest first */
export interface KnownProduct {
	name: string
	/** as it calls itself: what its description says before its version */
	title: string
	category: string
	description: string
	/** the databases it is known on, the main one first, as its description says them */
	dialects: string[]
	versions: string[]
	/** its site, its source code and its logo (an SVG), of the products that have them */
	website?: string
	repository?: string
	/** of its code in its newest version: SPDX, or its name */
	license?: string
	icon?: string
	/** the one suggested for the names of its entities */
	prefix?: string
	/** it has sample data: a source of it needs no database of the product */
	mock: boolean
	/** anyone can use it: its connection is known, and it has its own data */
	public: boolean
}

/** How it is asked for, and said among its databases */
export const MOCK = 'Mock'
/** How a public source is marked */
export const PUBLIC = 'Public'

/** `Keycloak 26.4.6 — Identidad y acceso (PostgreSQL, MySQL)`: its title, what it is, its databases */
export const partsOf = (schema: KnownSchemaInfo): { title: string, text: string, dialects: string[] } => {
	const at = schema.description.indexOf(' — ')
	const head = at < 0 ? schema.name : schema.description.slice(0, at)
	const rest = at < 0 ? schema.description : schema.description.slice(at + 3)
	const databases = /^(.*?)\s*\(([^()]*)\)\s*$/.exec(rest)
	return {
		title: head.endsWith(` ${schema.version}`) ? head.slice(0, -schema.version.length - 1) : head,
		text: databases ? databases[1] : rest,
		dialects: databases ? databases[2].split(',').map(d => d.trim()).filter(Boolean) : []
	}
}

/** Only a link of the web is opened */
const linkOf = (url?: string) => url !== undefined && /^https?:\/\//i.test(url) ? url : undefined

/** The products of the list (by category, name and version, the oldest first), as the newest version says them */
export const productsOf = (schemas: KnownSchemaInfo[]): KnownProduct[] => {
	const byName = new Map<string, KnownProduct>()
	for (const schema of schemas) {
		const { title, text, dialects } = partsOf(schema)
		const versions = [schema.version, ...(byName.get(schema.name)?.versions ?? [])]
		byName.set(schema.name, { name: schema.name, title, category: schema.category, description: text, dialects, versions, website: linkOf(schema.website), repository: linkOf(schema.repository), license: schema.license || undefined, icon: schema.icon, prefix: schema.prefix || undefined, mock: !!schema.dialects?.includes(MOCK), public: !!schema.public })
	}
	return [...byName.values()].sort((a, b) => a.title.localeCompare(b.title))
}

export const categoryOf = (category: string): string => category.replace(/_/g, ' ')

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Every word is somewhere in its name, its category or its description; without accents nor case */
export const searchProducts = (products: KnownProduct[], text: string): KnownProduct[] => {
	const words = plain(text).split(/\s+/).filter(Boolean)
	if (!words.length) return products
	return products.filter(p => {
		const all = plain([p.name, p.title, p.category, categoryOf(p.category), p.description, p.license ?? '', ...p.dialects, p.mock ? MOCK : '', p.public ? PUBLIC : ''].join(' '))
		return words.every(w => all.includes(w))
	})
}

/** The name of its source: the one of the product, or the next that is free */
export const sourceNameOf = (product: string, taken: string[]): string => {
	const wanted = product.replace(/[^A-Za-z0-9_-]/g, '_')
	let name = wanted
	for (let n = 2; taken.some(t => t.toLowerCase() === name.toLowerCase()); n++) name = `${wanted}${n}`
	return name
}

/** A source without a connection: it is in the schema, and can't be used until it is completed */
export const isDisconnected = (source: { connection?: unknown } | undefined): boolean => {
	const connection = source?.connection
	return !!source && (connection === undefined || connection === null || connection === '' || (typeof connection === 'object' && Object.keys(connection).length === 0))
}

/** A query of a project with where it is: its folder, and its name as it is called */
export interface KnownQuery {
	key: string
	folder: string
	signature: string
	description?: string
	ok: boolean
	error?: string
}

const calledOf = (element: KnownElement): string => (element.signature ?? element.name).split('(')[0].trim()

export const queriesOf = (project: KnownProjectPlan): KnownQuery[] => {
	const walk = (content: KnownElement[], path: string[]): KnownQuery[] => content.flatMap(e => e.content
		? walk(e.content, [...path, e.name])
		: [{ key: calledOf(e), folder: path.join(' / '), signature: e.signature ?? e.name, description: e.description, ok: !!e.ok, error: e.error }])
	return walk(project.content, [])
}

/** The content of the project with the queries chosen only (those that can be planned), without empty folders */
export const chosenContent = (project: KnownProjectPlan, chosen: string[]): Record<string, unknown>[] => {
	const keep = (content: KnownElement[]): Record<string, unknown>[] => content.flatMap(element => {
		const { ok, content: inside, ...e } = element
		delete e.error
		if (inside) {
			const kept = keep(inside)
			return kept.length ? [{ ...e, content: kept }] : []
		}
		return ok && chosen.includes(calledOf(e as KnownElement)) ? [e] : []
	})
	return keep(project.content)
}

/** SQLite is `SQLjs` in the sources of λORM */
export const databaseName = (dialect: string): string => dialect === 'SQLjs' ? 'SQLite' : dialect
