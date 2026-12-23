import { createContext, useContext, useEffect, useRef } from 'react'
import { TabActions } from '../domain/tabActions'

/** Takes what a view of a tab (source) can do now; without actions, the view is gone */
export type GiveTabActions = (source: object, actions?: TabActions) => void

/** The bar over the tabs, for the views inside one; none: each view has its own buttons */
export const TabActionsContext = createContext<GiveTabActions | undefined>(undefined)

/** Gives the bar what this view can do, at every render; false when there is no bar: the view shows its own buttons */
export const useTabActions = (actions: TabActions): boolean => {
	const give = useContext(TabActionsContext)
	const source = useRef({}).current
	useEffect(() => { give?.(source, actions) })
	useEffect(() => () => give?.(source), [])
	return !!give
}
