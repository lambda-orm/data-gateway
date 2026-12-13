import React from 'react'
import { Braces, Calendar, CaseSensitive, Hash, KeyRound, List, LucideIcon, SquareFunction, ToggleLeft } from 'lucide-react'
import { TypeKind } from '../domain/typeKind'

const GLYPHS: Record<TypeKind, LucideIcon> = {
	string: CaseSensitive,
	number: Hash,
	boolean: ToggleLeft,
	date: Calendar,
	json: Braces,
	enum: List,
	key: KeyRound,
	expression: SquareFunction
}

export interface TypeIconProps {
	kind: TypeKind
	/** the whole type (text(80), integer · auto): its tooltip */
	title?: string
	size?: number
	/** in an SVG (a box of a diagram): where it goes */
	x?: number
	y?: number
	/** its stroke: a colour of the drawing, so an exported diagram looks the same (currentColor by default) */
	color?: string
	className?: string
}

/**
 * The icon of the type of a property (Lucide, as the icons of the workbench), its whole type as its tooltip: an <svg>,
 * in HTML or inside the SVG of a diagram (at x, y)
 */
export const TypeIcon: React.FC<TypeIconProps> = ({ kind, title, size = 14, x, y, color, className }) => {
	const Glyph = GLYPHS[kind]
	return (
		<svg x={x} y={y} width={size} height={size} viewBox="0 0 24 24" className={`lw-type-icon lw-type-${kind}${className ? ` ${className}` : ''}`}
			data-type-kind={kind} role="img" aria-label={title ?? kind}>
			{title !== undefined && <title>{title}</title>}
			{/* a transparent square: the hover of the tooltip on the whole icon, not only its strokes */}
			<rect width={24} height={24} fill="transparent" />
			<Glyph size={24} color={color ?? 'currentColor'} strokeWidth={2} aria-hidden="true" focusable="false" />
		</svg>
	)
}
