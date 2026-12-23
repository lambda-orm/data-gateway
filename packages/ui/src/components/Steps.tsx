import React from 'react'
import { Icons } from './dialogs'

export interface StepsProps {
	steps: { id: string, label: string }[]
	current: string
	/** more steps follow, not known yet */
	open?: boolean
	/** back to a step that is done, by a click on it */
	onBack?: (id: string) => void
	disabled?: boolean
}

/** The steps of a wizard in a line: the ones done with a check, the current one, and the ones to come by their number */
export const Steps: React.FC<StepsProps> = ({ steps, current, open = false, onBack, disabled = false }) => {
	const at = steps.findIndex(s => s.id === current)
	return (
		<ol className="lw-steps">
			{steps.map(({ id, label }, i) => {
				const done = i < at
				const content = (
					<>
						<span className="lw-step-mark" aria-hidden="true">{done ? <Icons.check size={14} /> : i + 1}</span>
						<span className="lw-step-label">{label}</span>
					</>
				)
				return (
					<li key={id} title={label} className={i === at ? 'lw-active' : done ? 'lw-done' : ''} aria-current={i === at ? 'step' : undefined}>
						{done && onBack ? <button type="button" className="lw-step" disabled={disabled} onClick={() => onBack(id)}>{content}</button> : <span className="lw-step">{content}</span>}
					</li>
				)
			})}
			{open && <li aria-hidden="true"><span className="lw-step"><span className="lw-step-mark">…</span></span></li>}
		</ol>
	)
}
