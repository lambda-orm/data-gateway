import { RefObject, useEffect, useState } from 'react'

/**
 * The height from the top of an element to the bottom of the window (again when the window or the page change), at
 * least `min`; undefined while the element is not shown (a hidden tab) or in a document without layout (tests).
 */
export const useFillHeight = (ref: RefObject<HTMLElement>, min = 360, margin = 12): number | undefined => {
	const [height, setHeight] = useState<number>()
	useEffect(() => {
		const update = () => {
			const el = ref.current
			if (!el || !el.offsetParent) return
			const next = Math.max(min, Math.floor(window.innerHeight - el.getBoundingClientRect().top - margin))
			setHeight(h => h === next ? h : next)
		}
		update()
		window.addEventListener('resize', update)
		const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
		if (ref.current?.parentElement) observer?.observe(ref.current.parentElement)
		observer?.observe(document.body)
		return () => { window.removeEventListener('resize', update); observer?.disconnect() }
	}, [ref, min, margin])
	return height
}
