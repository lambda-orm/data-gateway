import { useEffect, useState } from 'react'
import { QueryApiPort } from '../application/ports'

/** the permissions of who is connected in a schema; undefined while they are read */
export const usePermissions = (api: Pick<QueryApiPort, 'whoami'> | undefined, schema: string, revision: unknown, onError: (error: string) => void): string[] | undefined => {
	const [permissions, setPermissions] = useState<string[]>()
	useEffect(() => {
		if (!api) return
		let live = true
		api.whoami(schema).then(who => { if (live) setPermissions(who.permissions) }, e => { if (live) onError(e?.message ?? String(e)) })
		return () => { live = false }
	}, [api, schema, revision])
	return permissions
}

export interface Followed<T> {
	/** the ones that haven't ended */
	going: T[]
	/** how one goes now */
	ask: (one: T) => Promise<T>
	isGoing: (one: T) => boolean
	put: (now: T) => void
	/** the whole list again: when one ends (a cancelled backup is no longer there) */
	read: () => Promise<void>
	pollMs: number
}

/** Asks how the ones that haven't ended go, until they end */
export const useFollow = <T>({ going, ask, isGoing, put, read, pollMs }: Followed<T>) => {
	const [, setTick] = useState(0)
	useEffect(() => {
		if (going.length === 0) return
		let live = true
		const timer = setTimeout(async () => {
			const now = await Promise.all(going.map(one => ask(one).catch(() => undefined)))
			if (!live) return
			now.forEach(one => one && put(one))
			if (now.some(one => !one || !isGoing(one))) await read()
			else setTick(n => n + 1)
		}, pollMs)
		return () => { live = false; clearTimeout(timer) }
	})
}
