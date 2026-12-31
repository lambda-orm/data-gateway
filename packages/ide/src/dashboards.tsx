import React from 'react'
import { LayoutDashboard, ShieldCheck } from 'lucide-react'
import { BarMenu } from '@lambdaorm/ui'
import type { DashboardProps } from './dashboardParts'
import { DashboardsTexts, dashboardsTextsOf } from './dashboardsTexts'
import { OverviewPage } from './overviewPage'
import { RolesPage } from './rolesPage'
import { usePrefs } from './shared'

/** The dashboards of the IDE: each one, a tab. A new one goes here */
export const DASHBOARDS: { key: string, title: (x: DashboardsTexts) => string, icon: React.ReactNode, Page: React.FC<DashboardProps> }[] = [
	{ key: 'overview', title: x => x.overview, icon: <LayoutDashboard size={14} aria-hidden="true" />, Page: OverviewPage },
	{ key: 'roles', title: x => x.roles, icon: <ShieldCheck size={14} aria-hidden="true" />, Page: RolesPage }
]
export const dashboardKey = (key: string) => `dashboard:${key}`

/** The button of the bar: the dashboards there are */
export const DashboardsMenu: React.FC<{ onOpen: (key: string) => void }> = ({ onOpen }) => {
	const { locale } = usePrefs()
	const x = dashboardsTextsOf(locale)
	return (
		<BarMenu label={x.dashboards} icon={<LayoutDashboard size={18} aria-hidden="true" />} empty={false}>{close =>
			DASHBOARDS.map(d => <button key={d.key} type="button" role="menuitem" onClick={() => { close(); onOpen(dashboardKey(d.key)) }}>{d.icon} {d.title(x)}</button>)}
		</BarMenu>
	)
}
