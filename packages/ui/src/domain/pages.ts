/** The pages of a list, the first one is 1; a list without items has one, empty */
export const pageCount = (total: number, size: number): number => Math.max(1, Math.ceil(total / size))

/** The page an item is on (`index` from 0; the first page when it isn't in the list) */
export const pageOf = (index: number, size: number): number => index < 0 ? 1 : Math.floor(index / size) + 1

/**
 * The pages a pager shows: the first, the last and those around the current one; `undefined`, a gap. As many of them on
 * every page of a long list, so that its buttons don't move.
 */
export const pagesShown = (page: number, count: number): (number | undefined)[] => {
	const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i)
	if (count <= 7) return range(1, count)
	if (page <= 4) return [...range(1, 5), undefined, count]
	if (page >= count - 3) return [1, undefined, ...range(count - 4, count)]
	return [1, undefined, page - 1, page, page + 1, undefined, count]
}
