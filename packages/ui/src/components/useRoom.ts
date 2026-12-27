import { RefObject, useLayoutEffect, useState } from 'react'
import { fillHeightOf } from './fillHeight'

/**
 * The height that takes an element down to the bottom of the window (fillHeightOf), again when the window or the page
 * change; undefined until it is seen, and when it isn't wanted. Before it is painted: it opens at its height.
 */
export const useRoom = (ref: RefObject<HTMLElement>, min: number, wanted = true): number | undefined => {
	const [room, setRoom] = useState<number>()
	useLayoutEffect(() => {
		if (!wanted) return
		const update = () => {
			const el = ref.current
			if (!el || !el.offsetParent) return
			setRoom(Math.max(min, fillHeightOf(el)))
		}
		update()
		window.addEventListener('resize', update)
		const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
		const holder = ref.current?.parentElement
		// what holds it, and what is next to it: a panel under it that grows takes room from it
		if (holder) for (const el of [holder, ...holder.children]) if (el !== ref.current) observer?.observe(el)
		observer?.observe(document.body)
		return () => { window.removeEventListener('resize', update); observer?.disconnect() }
	}, [wanted, min])
	return room
}
