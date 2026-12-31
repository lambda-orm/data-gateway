import type { MapEdge } from '@lambdaorm/ui'

/** What the overview reads of each connection: its schemas, the stages of each one and the sources of each stage */
export interface StageInfo { name: string, sources: { name: string, condition?: string }[] }
export interface SourceInfo { name: string, dialect?: string, mapping?: string, capabilities?: Record<string, boolean> }
export interface SchemaInfo {
	path: string
	status: string
	since?: string
	restarts?: number
	error?: string
	stages: StageInfo[]
	sources: SourceInfo[]
	/** the stage used when none is chosen, by the credential of the connection */
	defaultStage?: string
	view?: string
	roles?: string[]
	permissions?: string[]
	/** why its stages couldn't be read */
	problem?: string
}
export interface ConnectionInfo { version?: string, uptime?: number, schemas: SchemaInfo[], problem?: string }

/** A node of the overview: what it is of */
export type Ref =
	| { kind: 'connection', connection: string }
	| { kind: 'schema', connection: string, schema: string }
	| { kind: 'stage' | 'source', connection: string, schema: string, name: string }

export const KINDS: Ref['kind'][] = ['connection', 'schema', 'stage', 'source']

/** a list as text: a name may have any character */
export const idOf = (ref: Ref): string => JSON.stringify([ref.kind, ref.connection, 'schema' in ref ? ref.schema : null, 'name' in ref ? ref.name : null])

/** The nodes and the lines between them: a source is one in its schema, for all the stages that use it */
export const overviewOf = (connections: { id: string }[], infos: Record<string, ConnectionInfo | undefined>): { refs: Map<string, Ref>, edges: MapEdge[] } => {
	const refs = new Map<string, Ref>()
	const edges: MapEdge[] = []
	const add = (ref: Ref, from?: string) => {
		const id = idOf(ref)
		refs.set(id, ref)
		if (from) edges.push({ source: from, target: id })
		return id
	}
	for (const { id: connection } of connections) {
		const root = add({ kind: 'connection', connection })
		for (const s of infos[connection]?.schemas ?? []) {
			const schema = add({ kind: 'schema', connection, schema: s.path }, root)
			for (const stage of s.stages) {
				const at = add({ kind: 'stage', connection, schema: s.path, name: stage.name }, schema)
				for (const source of new Set(stage.sources.map(x => x.name))) add({ kind: 'source', connection, schema: s.path, name: source }, at)
			}
		}
	}
	return { refs, edges }
}

/** 3 d 4 h, 4 h 12 min, 12 min, 40 s: the two largest units */
export const durationOf = (seconds: number): string => {
	const units: [number, string][] = [[86400, 'd'], [3600, 'h'], [60, 'min'], [1, 's']]
	const at = units.findIndex(([size]) => seconds >= size)
	if (at < 0) return '0 s'
	const [size, name] = units[at]
	const next = units[at + 1]
	const rest = next && size > 60 ? Math.floor((seconds % size) / next[0]) : 0
	return `${Math.floor(seconds / size)} ${name}${rest ? ` ${rest} ${next[1]}` : ''}`
}
