import { principal } from '../../domain/auth/principal'
import { SchemaDirectoryPort } from '../ports/input/schemaDirectoryPort'
import { LoggerPort } from '../ports/output/supportPorts'
import { AdminService } from './adminService'

/** admin.model: off, update (the model.ts there kept in step), create (also written when it isn't there) */
export type ModelMode = 'off' | 'update' | 'create'

/**
 * Keeps the model.ts of each workspace in step with the domain of its schema (admin.model): when a version of the
 * schema is served (at start, and each reload that started), the gateway generates it again from the domain it serves,
 * the one of `lambdaorm build`, and writes it if it changed. A version that didn't start changes nothing.
 */
export class ModelKeeper {
	private readonly gateway = principal('data-gateway', ['read'])
	private unsubscribe?: () => void

	constructor (private readonly admin: AdminService, private readonly directory: SchemaDirectoryPort, private readonly mode: Exclude<ModelMode, 'off'>, private readonly logger: LoggerPort) {}

	/** each version of a schema served; where they never reload (inline), the ones ready now */
	public start (): void {
		if (this.directory.onServed) {
			this.unsubscribe = this.directory.onServed(path => { this.keep(path).catch(() => undefined) })
			return
		}
		for (const state of this.directory.states()) if (state.status === 'ready') this.keep(state.path).catch(() => undefined)
	}

	public stop (): void { this.unsubscribe?.() }

	/** the model of a schema from the domain it serves now; what it wrote, or nothing */
	public async keep (path: string): Promise<{ path: string, written: 'created' | 'updated' } | undefined> {
		const served = this.directory.schemas().find(s => s.path === path)
		// a schema without a workspace (declared inline) has nowhere to write it
		if (!served?.workspace) return undefined
		try {
			const domain = await served.gateway.domain({ principal: this.gateway, transport: 'admin' })
			return await this.admin.refreshModel(path, domain, this.mode)
		} catch (error: any) {
			this.logger.warn(`[data-gateway] the model of schema "${path || '/'}" was not written: ${error?.message ?? String(error)}`)
			return undefined
		}
	}
}
