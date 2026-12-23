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

/** the ones that scroll what holds an element, the closest first; the page, last */
const scrollersOf = (el: HTMLElement): HTMLElement[] => {
	const found: HTMLElement[] = []
	for (let at = el.parentElement; at; at = at.parentElement) {
		const overflow = getComputedStyle(at).overflowY
		if ((overflow === 'auto' || overflow === 'scroll') && at.scrollHeight > 0) found.push(at)
	}
	const page = (document.scrollingElement ?? document.documentElement) as HTMLElement
	return found.includes(page) ? found : [...found, page]
}

/** Higher than any window: what grows with it is as high as what it holds */
const ENDLESS = '100000px'

/**
 * The height (inside its borders) from the top of an element to the bottom of the window or of what scrolls it, less
 * what goes under it. One that scrolls but is only as high as what it holds is no limit (it grows with the element, up
 * to its own maximum): the next one is.
 */
export const fillHeightOf = (el: HTMLElement): number => {
	const own = getComputedStyle(el)
	const borders = (parseFloat(own.borderTopWidth) || 0) + (parseFloat(own.borderBottomWidth) || 0)
	const top = el.getBoundingClientRect().top
	const scrollers = scrollersOf(el)
	const bottoms = () => scrollers.map(s => s.getBoundingClientRect().bottom)
	const now = bottoms()
	const height = el.style.height
	el.style.height = ENDLESS
	const grown = bottoms()
	el.style.height = height
	let room = Infinity
	for (const [i, scroller] of scrollers.entries()) {
		const page = i === scrollers.length - 1
		const bottom = page ? window.innerHeight : Math.min(window.innerHeight, grown[i])
		room = Math.min(room, bottom - top - belowOf(el, scroller))
		if (grown[i] - now[i] <= 1) break
	}
	return Math.floor(room - borders - 1)
}
