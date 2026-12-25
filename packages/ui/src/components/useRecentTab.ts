import { useState } from 'react'

const KEY = 'lambdaorm-ui:recent-tabs'
const MAX = 30
/** the same tab under another key: what is chosen in one view is found in the others by what it shows */
const SAME: Record<string, string> = { entities: 'list', indexes: 'keys' }
const nameOf = (tab: string) => SAME[tab] ?? tab

const readRecent = (): string[] => {
	try {
		const read = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]')
		return Array.isArray(read) ? read.filter(x => typeof x === 'string') : []
	} catch { return [] }
}

/** A tab chosen by who uses it: the next views that have it open in it */
export const rememberTab = (tab: string): void => {
	const name = nameOf(tab)
	try { globalThis.localStorage?.setItem(KEY, JSON.stringify([name, ...readRecent().filter(x => x !== name)].slice(0, MAX))) } catch { /* only a convenience */ }
}

const pick = <T extends string>(recent: string[], tabs: readonly T[]): T | undefined => {
	for (const name of recent) {
		const found = tabs.find(t => nameOf(t) === name)
		if (found) return found
	}
	return undefined
}

/** Of these tabs, the last one chosen, in any view */
export const recentTab = <T extends string>(tabs: readonly T[]): T | undefined => pick(readRecent(), tabs)

/**
 * The tab of a view. It opens in the last one chosen among those it has, in whatever view it was; none, in `fallback`.
 * `initial`: it opens in this one (it was asked). `choose` is a click on a tab, remembered; `show` goes to one because
 * of something else (Edit, a failed test), not remembered. What is open stays where it is.
 */
export const useRecentTab = <T extends string>(tabs: readonly T[], fallback: T, initial?: T): [T, (tab: T) => void, (tab: T) => void] => {
	const [recent] = useState(readRecent)
	const [shown, show] = useState<T | undefined>(initial)
	const choose = (tab: T) => { rememberTab(tab); show(tab) }
	return [shown ?? pick(recent, tabs) ?? fallback, choose, show]
}
