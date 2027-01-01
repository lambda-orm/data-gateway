import React, { Suspense } from 'react'
import { usePrefs } from './shared'

/*
 * The pages of the IDE that are not there when it starts: each group is a file of its own, read when one of its pages is
 * opened (or once the IDE is idle, loadPages), so the start only reads the workspace.
 */

/** the file of a page is not there: another version of the IDE was deployed while this one was open */
const Outdated: React.FC = () => {
	const { t } = usePrefs()
	return <div className="dg-pane"><p role="alert">{t.updated} <button type="button" onClick={() => window.location.reload()}>{t.reload}</button></p></div>
}

const lazyPage = <P extends object>(load: () => Promise<React.ComponentType<P>>): React.FC<P> => {
	const Loaded = React.lazy(() => load().then(page => ({ default: page }), () => ({ default: Outdated as React.ComponentType<P> }))) as unknown as React.ComponentType<P>
	return props => <Suspense fallback={null}><Loaded {...props} /></Suspense>
}

const security = () => import('./security')
const administration = () => import('./administration')
const settings = () => import('./settings')
const sessions = () => import('./sessions')
const approvals = () => import('./approvals')
const ai = () => import('./ai')
const console = () => import('./console')
const connectionWizard = () => import('./connectionWizard')
const overviewPage = () => import('./overviewPage')
const rolesPage = () => import('./rolesPage')

/** Reads them all: once the IDE started, so opening one doesn't wait */
export const loadPages = (): void => { for (const load of [security, administration, settings, sessions, approvals, ai, console, connectionWizard, overviewPage, rolesPage]) load().catch(() => undefined) }

export const UsersPage = lazyPage(() => security().then(m => m.UsersPage))
export const UserPage = lazyPage(() => security().then(m => m.UserPage))
export const NewKeyPage = lazyPage(() => security().then(m => m.NewKeyPage))
export const AdminRolesPage = lazyPage(() => security().then(m => m.AdminRolesPage))
export const AdminRolePage = lazyPage(() => security().then(m => m.AdminRolePage))
export const ActionsPage = lazyPage(() => security().then(m => m.ActionsPage))
export const SchemaRolesPage = lazyPage(() => security().then(m => m.SchemaRolesPage))
export const SchemaRolePage = lazyPage(() => security().then(m => m.SchemaRolePage))
export const AccessPage = lazyPage(() => administration().then(m => m.AccessPage))
export const ObservabilityPage = lazyPage(() => administration().then(m => m.ObservabilityPage))
export const MeCard = lazyPage(() => administration().then(m => m.MeCard))
export const SettingsPage = lazyPage(() => settings().then(m => m.SettingsPage))
export const StoragesPage = lazyPage(() => settings().then(m => m.StoragesPage))
export const StoragePage = lazyPage(() => settings().then(m => m.StoragePage))
export const VariablesPage = lazyPage(() => settings().then(m => m.VariablesPage))
export const SessionsPanel = lazyPage(() => sessions().then(m => m.SessionsPanel))
export const ApprovalsPanel = lazyPage(() => approvals().then(m => m.ApprovalsPanel))
export const McpToolsPage = lazyPage(() => ai().then(m => m.McpToolsPage))
export const McpToolPage = lazyPage(() => ai().then(m => m.McpToolPage))
export const McpConnectionPage = lazyPage(() => ai().then(m => m.McpConnectionPage))
export const McpResourcesPage = lazyPage(() => ai().then(m => m.McpResourcesPage))
export const McpResourcePage = lazyPage(() => ai().then(m => m.McpResourcePage))
export const McpPromptsPage = lazyPage(() => ai().then(m => m.McpPromptsPage))
export const McpPromptPage = lazyPage(() => ai().then(m => m.McpPromptPage))
export const EndpointsPage = lazyPage(() => ai().then(m => m.EndpointsPage))
export const EndpointPage = lazyPage(() => ai().then(m => m.EndpointPage))
export const EndpointConsole = lazyPage(() => console().then(m => m.EndpointConsole))
export const ConnectionWizard = lazyPage(() => connectionWizard().then(m => m.ConnectionWizard))
export const OverviewPage = lazyPage(() => overviewPage().then(m => m.OverviewPage))
export const RolesPage = lazyPage(() => rolesPage().then(m => m.RolesPage))
