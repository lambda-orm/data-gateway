// The height that takes an element down to the bottom of what is seen of it ('fill': an editor, a diagram), so
// that nothing scrolls but it.

/**
 * What goes under an element down to the end of what scrolls it: what follows it and each one that holds it (their
 * heights, margins and the gaps between them) and the paddings and borders under them. Not the room left empty when
 * what holds it is stretched (a tab as high as its panel): that is the room it fills.
 */
const belowOf = (el: HTMLElement, scroller: HTMLElement): number => {
	let below = 0
	for (let at: HTMLElement = el; at !== scroller && at.parentElement; at = at.parentElement) {
		const parent = at.parentElement
		const holder = getComputedStyle(parent)
		const gap = holder.display.includes('flex') || holder.display.includes('grid') ? parseFloat(holder.rowGap) || 0 : 0
		below += parseFloat(getComputedStyle(at).marginBottom) || 0
		for (let next = at.nextElementSibling as HTMLElement | null; next; next = next.nextElementSibling as HTMLElement | null) {
			const style = getComputedStyle(next)
			if (style.display === 'none' || style.position === 'absolute' || style.position === 'fixed') continue
			below += gap + next.getBoundingClientRect().height + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0)
		}
		below += (parseFloat(holder.paddingBottom) || 0) + (parseFloat(holder.borderBottomWidth) || 0)
		if (parent === scroller) break
	}
	return below
}

/** the closest one that scrolls what holds an element (the page when none does) */
const scrollerOf = (el: HTMLElement): HTMLElement => {
	for (let at = el.parentElement; at; at = at.parentElement) {
		const overflow = getComputedStyle(at).overflowY
		if ((overflow === 'auto' || overflow === 'scroll') && at.scrollHeight > 0) return at
	}
	return (document.scrollingElement ?? document.documentElement) as HTMLElement
}

/**
 * The height (inside its borders) from the top of an element to the bottom of the window or of what scrolls it, less
 * what goes under it.
 */
export const fillHeightOf = (el: HTMLElement): number => {
	const scroller = scrollerOf(el)
	const rect = el.getBoundingClientRect()
	const page = scroller === document.scrollingElement || scroller === document.documentElement
	const visibleBottom = page ? window.innerHeight : Math.min(window.innerHeight, scroller.getBoundingClientRect().bottom)
	const own = getComputedStyle(el)
	const borders = (parseFloat(own.borderTopWidth) || 0) + (parseFloat(own.borderBottomWidth) || 0)
	return Math.floor(visibleBottom - rect.top - belowOf(el, scroller) - borders - 1)
}
