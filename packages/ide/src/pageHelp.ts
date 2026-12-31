import type { HelpTopic } from '@lambdaorm/ui'

/** What the Help of the bar offers of the wiki in each page of the IDE: the start of its key (without admin:) */
const HELP: [string, HelpTopic[]][] = [
	['preferences', ['ide/', 'ide/Explorer', 'ide/Connections']],
	['dashboard:roles', ['ide/Dashboards#roles', 'ide/Dashboards', 'ide/Connections#roles', 'data-gateway/Security#roles', 'schema/Views', 'schema/Roles']],
	['dashboard:', ['ide/Dashboards#overview', 'ide/Dashboards', 'ide/Connections', 'ide/Explorer']],
	['connection:', ['ide/Connections', 'ide/Connections#administration', 'data-gateway/Transports', 'data-gateway/Security#authentication']],
	['user', ['ide/Connections#users', 'ide/Connections#roles', 'data-gateway/Security#users', 'data-gateway/Security#authentication']],
	['access:', ['ide/Connections#access', 'data-gateway/Security#authentication', 'data-gateway/Security']],
	['adminrole', ['ide/Connections#roles', 'data-gateway/Security#permissions', 'data-gateway/Security']],
	['schemarole', ['ide/Connections#roles', 'data-gateway/Security#roles', 'schema/Roles', 'schema/Views']],
	['actions:', ['ide/Connections#roles', 'data-gateway/Security#permissions']],
	['sessions:', ['ide/Connections#sessions', 'data-gateway/Security']],
	['approvals:', ['ide/Connections#approvals', 'data-gateway/Security#approvals']],
	['settings:', ['ide/Administration#settings', 'data-gateway/Configuration#repository', 'data-gateway/Configuration#vault', 'ide/Connections#persist', 'data-gateway/Admin']],
	['storage', ['ide/Administration#storages', 'data-gateway/Admin']],
	['variables:', ['ide/Administration#gateway-variables', 'data-gateway/Security']],
	['metrics:', ['ide/Connections#observability', 'data-gateway/Admin#observability', 'schema/Observability']],
	['logs:', ['ide/Connections#observability', 'data-gateway/Admin#observability', 'schema/Observability']],
	['traces:', ['ide/Connections#observability', 'ide/Trace', 'data-gateway/Admin#observability', 'schema/Observability']],
	['endpoint-webSocket', ['ide/Connections#tools', 'data-gateway/Transports#pages', 'data-gateway/WebSocket', 'data-gateway/Transports']],
	['endpoint-mcp', ['ide/Connections#tools', 'data-gateway/Transports#pages', 'data-gateway/Mcp', 'ai/Connect']],
	['endpoint-', ['ide/Connections#tools', 'data-gateway/Transports#pages', 'data-gateway/Rest', 'data-gateway/Transports']],
	['endpoints:', ['ide/Connections#tools', 'data-gateway/Transports', 'data-gateway/Rest', 'data-gateway/WebSocket', 'data-gateway/Mcp']],
	['swagger:', ['ide/Connections#tools', 'data-gateway/Rest']],
	['websocket:', ['ide/Connections#tools', 'data-gateway/WebSocket']],
	// its tools, resources and prompts, and each one opened
	['mcp', ['ide/Connections#tools', 'ai/Connect', 'ai/Tools', 'ai/Documentation', 'ai/Workflows', 'data-gateway/Mcp']]
]

export const helpOfPage = (key: string): HelpTopic[] | undefined => {
	const page = key.replace(/^admin:/, '')
	return HELP.find(([start]) => page.startsWith(start))?.[1]
}

export const withHelp = <T extends object>(pages: Record<string, T>): Record<string, T & { help?: HelpTopic[] }> =>
	Object.fromEntries(Object.entries(pages).map(([key, page]) => [key, { ...page, help: helpOfPage(key) }]))
