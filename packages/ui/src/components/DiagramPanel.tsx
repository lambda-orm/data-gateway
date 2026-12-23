import React, { useLayoutEffect, useRef, useState } from 'react'

const MIN_WIDTH = 220
/** the drawing is still seen next to it */
const LEFT_FOR_DRAWING = 160
const keyOf = (name: string) => `lambdaorm.diagram.panel.${name}`
const savedWidth = (name: string): number | undefined => {
	try { return Number(localStorage.getItem(keyOf(name))) || undefined } catch { return undefined }
}

/**
 * The panel over a diagram, against its right side from top to bottom. Its left border is dragged (or ← → on it) to
 * change its width, kept in this browser by the name of the panel; a double click on it, the width it had at first.
 */
export const DiagramPanel: React.FC<{ name: string, resizeLabel: string, children: React.ReactNode }> = ({ name, resizeLabel, children }) => {
	const panel = useRef<HTMLDivElement>(null)
	const [width, setWidth] = useState<number | undefined>(() => savedWidth(name))
	// the diagram knows it too: what it draws in that corner goes beside the panel
	useLayoutEffect(() => {
		const diagram = panel.current?.parentElement
		if (width === undefined) diagram?.style.removeProperty('--lw-panel-width')
		else diagram?.style.setProperty('--lw-panel-width', `${width}px`)
	}, [width])
	const resize = (to: number | undefined) => {
		const room = panel.current?.parentElement?.clientWidth || Infinity
		const next = to === undefined ? undefined : Math.round(Math.max(MIN_WIDTH, Math.min(to, Math.max(MIN_WIDTH, room - LEFT_FOR_DRAWING))))
		setWidth(next)
		try {
			if (next === undefined) localStorage.removeItem(keyOf(name))
			else localStorage.setItem(keyOf(name), String(next))
		} catch { /* only a convenience */ }
	}
	const now = () => panel.current?.getBoundingClientRect().width || width || MIN_WIDTH
	const start = (e: React.PointerEvent) => {
		e.preventDefault()
		const from = e.clientX
		const was = now()
		const move = (x: PointerEvent) => resize(was + from - x.clientX)
		const end = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); window.removeEventListener('pointercancel', end) }
		window.addEventListener('pointermove', move)
		window.addEventListener('pointerup', end)
		window.addEventListener('pointercancel', end)
	}
	return (
		<div ref={panel} className="lw-diagram-panel" onPointerDown={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
			<div role="separator" aria-orientation="vertical" aria-label={resizeLabel} title={resizeLabel} tabIndex={0} aria-valuenow={width} aria-valuemin={MIN_WIDTH} className="lw-panel-resize"
				onPointerDown={start} onDoubleClick={() => resize(undefined)}
				onKeyDown={e => {
					if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
					e.preventDefault()
					resize(now() + (e.key === 'ArrowLeft' ? 20 : -20))
				}} />
			{children}
		</div>
	)
}
