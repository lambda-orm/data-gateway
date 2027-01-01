import type { ManagementClient } from './management'

/** the names of the storages of a gateway, for its tree (their pages, settings.tsx, are loaded when one is opened) */
export const loadStorages = async (client: ManagementClient): Promise<string[]> => {
	const response = await client.fetch(`${client.base}/admin/storages`)
	if (!response.ok) throw new Error(`HTTP ${response.status}`)
	return ((await response.json()).storages as { storage: { name: string } }[]).map(x => x.storage.name)
}
