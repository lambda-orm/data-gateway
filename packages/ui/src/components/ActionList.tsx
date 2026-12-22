import React, { useEffect, useRef } from 'react'
import { adminMessagesOf } from '../domain/adminI18n'

/** An action of a schema, a stage or a source: what it is called, what it does and how it is run */
export interface ActionItem {
	key: string
	name: string
	icon: React.ReactNode
	/** what it does, in a line */
	text: string
	/** its role lets it (otherwise it is said) */
	allowed: boolean
	/** it can't run now (another one runs) */
	disabled?: boolean
	/** it asks for something, or shows what it will do, before it runs */
	asks?: boolean
	onRun: () => void
}

/** What an action asks or answers, brought to sight when it appears */
const ActionDetail: React.FC<{ children: React.ReactNode }> = ({ children }) => {
	const ref = useRef<HTMLDivElement>(null)
	useEffect(() => { ref.current?.scrollIntoView?.({ block: 'nearest' }) }, [])
	return <div ref={ref} className="lw-action-detail">{children}</div>
}

/**
 * The tab Actions of a schema, a stage or a source: each action with its name and a short explanation and, at
 * the right, its button, with its icon and its name.
 * What an action asks or answers (`detail`) goes under it (`at`).
 */
export const ActionList: React.FC<{ actions: ActionItem[], at?: string, detail?: React.ReactNode, locale?: string }> = ({ actions, at, detail, locale }) => {
	const m = adminMessagesOf(locale)
	const placed = actions.some(action => action.key === at)
	return (
		<>
			{actions.some(action => action.asks) && <p className="lw-type">{m.actionsNote}</p>}
			<ul className="lw-action-list" aria-label={m.actions}>
				{actions.map(action => (
					<li key={action.key}>
						<div className="lw-action">
							<div className="lw-action-text">
								<strong>{action.name}</strong>
								<p>{action.text[0].toUpperCase() + action.text.slice(1)}</p>
								{!action.allowed && <p className="lw-type">{m.forbidden}</p>}
							</div>
							<button type="button" disabled={!action.allowed || action.disabled} onClick={action.onRun}>{action.icon} {action.name}{action.asks ? '…' : ''}</button>
						</div>
						{detail && action.key === at && <ActionDetail key={at}>{detail}</ActionDetail>}
					</li>
				))}
			</ul>
			{detail && !placed && <ActionDetail>{detail}</ActionDetail>}
		</>
	)
}
