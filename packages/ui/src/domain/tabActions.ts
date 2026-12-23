/** Something that can be done with what a tab shows */
export interface TabAction {
	run: () => void
	/** it is there but can't be done now (nothing to undo, nothing changed) */
	disabled?: boolean
	/** its name, when it is not the usual one (the Save that creates a new element: Create) */
	label?: string
}

/** What always has its place in the general bar, disabled when it doesn't apply to the tab */
export const FIXED_ACTIONS = ['edit', 'save', 'saveAs', 'cancel', 'undo', 'redo', 'rename', 'remove'] as const
/** What is only there for the tabs that have it (the text of a query) */
export const TEXT_ACTIONS = ['copy', 'format', 'wizard'] as const

export type TabActionName = typeof FIXED_ACTIONS[number] | typeof TEXT_ACTIONS[number]

/** What can be done with a tab now: the bar over the tabs shows it, for the active one */
export interface TabActions extends Partial<Record<TabActionName, TabAction>> {
	/** there are changes not saved: saves them all (Save All); false when they couldn't be, and the view says why */
	pending?: () => Promise<boolean>
}

/** What the bar shows of the actions: it is drawn again only when this changes (run is always the last one given) */
export const shapeOfActions = (actions: TabActions | undefined): string =>
	[...FIXED_ACTIONS, ...TEXT_ACTIONS].map(name => { const a = actions?.[name]; return a ? `${name}:${a.disabled ? 0 : 1}:${a.label ?? ''}` : '' }).join('|') + (actions?.pending ? '|pending' : '')
