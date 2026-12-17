import type { Locale } from '@lambdaorm/ui'

/** The texts of the AI (MCP tools) and Endpoints sections of the administration; a locale without them reads English */
export interface AiTexts {
	ai: string
	mcp: string
	tools: string
	resources: string
	prompts: string
	promptsAbout: string
	promptCount: string
	noPrompts: string
	getPrompt: string
	promptHow: string
	promptMessages: string
	resourcesAbout: string
	resourceCount: string
	noResources: string
	group: string
	mimeType: string
	template: string
	templateAbout: string
	read: string
	reading: string
	readIn: string
	binary: string
	endpoints: string
	source: string
	adminMcp: string
	schemaMcp: string
	filter: string
	grid: string
	cards: string
	yaml: string
	form: string
	name: string
	title: string
	description: string
	parameters: string
	required: string
	type: string
	defaultValue: string
	values: string
	annotations: string
	readOnly: string
	destructive: string
	inputSchema: string
	outputSchema: string
	noOutputSchema: string
	noParameters: string
	noTools: string
	toolCount: string
	notFound: string
	loading: string
	reload: string
	endpointsNote: string
	notAvailable: string
	availableFor: string
	noSchemaAccess: string
	url: string
	path: string
	protocol: string
	credential: string
	docs: string
	example: string
	clientConfig: string
	schemas: string
	permissions: string
	via: string
	legacySseOff: string
	adminMcpNote: string
	http: string
	httpSse: string
	webSocket: string
	mcpHttp: string
	mcpWebSocket: string
	httpAbout: string
	httpSseAbout: string
	webSocketAbout: string
	mcpHttpAbout: string
	mcpWebSocketAbout: string
	copy: string
	connection: string
	definition: string
	execute: string
	executing: string
	exampleOf: string
	clear: string
	request: string
	response: string
	requestInvalid: string
	invalidRequest: string
	invalidSchema: string
	ok: string
	failed: string
	noResponse: string
	tryIt: string
	examplesCount: string
	oneExample: string
	someExamples: string
	fromSchema: string
	fromSchemaAbout: string
}

const en: AiTexts = {
	ai: 'AI',
	mcp: 'MCP',
	tools: 'Tools',
	resources: 'Resources',
	prompts: 'Prompts',
	promptsAbout: 'Messages the MCP of a schema has ready for an agent: start gives the guide to begin (what λORM and the gateway are, the first calls, the query language, where the rest is) with the entities of the schema and the task. In Claude Code they are slash commands: /mcp__<server>__start.',
	promptCount: '{shown} of {total} prompts',
	noPrompts: 'No prompts.',
	getPrompt: 'Get',
	promptHow: 'Fill in its arguments and Get: the messages it gives, as the agent gets them.',
	promptMessages: '{n} messages · {size} characters · {ms} ms',
	resourcesAbout: 'What the MCP of a schema gives an agent to read, besides its tools: the domain, each entity (a template) and the documentation (the guides for an agent and the pages of the wiki), as resources/list gives them. A click opens one with its content (resources/read).',
	resourceCount: '{shown} of {total} resources',
	noResources: 'No resources.',
	group: 'Group',
	mimeType: 'Type',
	template: 'template',
	templateAbout: 'A template: its URI has parameters. Fill them in and read it.',
	read: 'Read',
	reading: 'Reading…',
	readIn: '{uri} · {size} characters · {ms} ms',
	binary: '(binary content)',
	endpoints: 'Endpoints',
	source: 'MCP',
	adminMcp: 'Administration (management)',
	schemaMcp: 'Schema {name}',
	filter: 'Filter by name, title or description',
	grid: 'Grid',
	cards: 'Cards',
	yaml: 'YAML',
	form: 'Form',
	name: 'Name',
	title: 'Title',
	description: 'Description',
	parameters: 'Parameters',
	required: 'required',
	type: 'Type',
	defaultValue: 'Default',
	values: 'Values',
	annotations: 'Annotations',
	readOnly: 'read only',
	destructive: 'destructive',
	inputSchema: 'Input schema',
	outputSchema: 'Output schema',
	noOutputSchema: 'The tool declares no output schema: it answers MCP content (text, JSON as text).',
	noParameters: 'No parameters.',
	noTools: 'No tool matches.',
	toolCount: '{shown} of {total} tools',
	notFound: 'The tool {name} is not among the tools of this MCP (any more).',
	loading: 'Loading…',
	reload: 'Reload',
	endpointsNote: 'Where clients reach this data-gateway, by transport: only those it exposes and that the credential of this connection may use (a data permission in some schema).',
	notAvailable: 'This data-gateway doesn’t expose it, or the credential of this connection has no data permission in any schema.',
	availableFor: 'Schemas this credential may use on it',
	noSchemaAccess: 'no data permission in any schema',
	url: 'URL',
	path: 'Path of a schema',
	protocol: 'Protocol',
	credential: 'Credential',
	docs: 'Documentation',
	example: 'Example',
	clientConfig: 'Configuration of an MCP client',
	schemas: 'Schemas',
	permissions: 'Permissions',
	via: 'As the IDE reaches it; a client outside its network may use another host (a proxy, a public name).',
	legacySseOff: 'The HTTP+SSE of MCP 2024-11-05 (GET {schema}/sse, POST {schema}/messages) is on only with transports.mcpHttp.legacySse.',
	adminMcpNote: 'The MCP of the administration is always on the management port: each endpoint of /admin is a tool, run with the permissions of the credential.',
	http: 'HTTP',
	httpSse: 'HTTP SSE',
	webSocket: 'WebSocket',
	mcpHttp: 'MCP HTTP',
	mcpWebSocket: 'MCP WebSocket',
	httpAbout: 'REST API: one route per operation (execute, queries, script, transactions, files…), JSON in and out. Its OpenAPI describes it.',
	httpSseAbout: 'Server-Sent Events on the http transport: GET {schema}/subscribe keeps a stream open and the gateway pushes each change of the entities it subscribes to.',
	webSocketAbout: 'JSON-RPC 2.0 over a WebSocket per schema: the operations of REST as methods, plus subscriptions on the same socket. Its AsyncAPI describes it.',
	mcpHttpAbout: 'Model Context Protocol over Streamable HTTP (POST {schema}/mcp), for agents: the operations of the schema as tools. With legacySse, also the HTTP+SSE of MCP 2024-11-05.',
	mcpWebSocketAbout: 'Model Context Protocol over a WebSocket per schema ({schema}/mcp): the same tools as MCP HTTP, on one connection.',
	copy: 'Copy',
	connection: 'Connection',
	definition: 'Definition',
	execute: 'Execute',
	executing: 'Executing…',
	exampleOf: 'Example {n} of {of}',
	clear: 'Clear',
	request: 'Request',
	response: 'Response',
	requestInvalid: "The request doesn't fit the input schema",
	invalidRequest: 'Not valid',
	invalidSchema: "The input schema can't be checked",
	ok: 'OK',
	failed: 'Error',
	noResponse: 'Execute the tool to see its response.',
	tryIt: 'Try it',
	examplesCount: '{n} examples…',
	oneExample: '1 example',
	someExamples: '{n} examples',
	fromSchema: 'From its schema',
	fromSchemaAbout: 'Its required properties, each with its default or an empty value of its type'
}

const es: AiTexts = {
	ai: 'IA',
	mcp: 'MCP',
	tools: 'Tools',
	resources: 'Resources',
	prompts: 'Prompts',
	promptsAbout: 'Mensajes que el MCP de un esquema tiene listos para un agente: start da la guía para empezar (qué son λORM y la gateway, las primeras llamadas, el lenguaje de consultas, dónde está el resto) con las entidades del esquema y la tarea. En Claude Code son comandos con barra: /mcp__<servidor>__start.',
	promptCount: '{shown} de {total} prompts',
	noPrompts: 'No hay prompts.',
	getPrompt: 'Obtener',
	promptHow: 'Completá sus argumentos y Obtener: los mensajes que da, como los recibe el agente.',
	promptMessages: '{n} mensajes · {size} caracteres · {ms} ms',
	resourcesAbout: 'Lo que el MCP de un esquema le da a leer a un agente, además de sus tools: el dominio, cada entidad (una plantilla) y la documentación (las guías para un agente y las páginas de la wiki), como las da resources/list. Un clic abre uno con su contenido (resources/read).',
	resourceCount: '{shown} de {total} resources',
	noResources: 'No hay resources.',
	group: 'Grupo',
	mimeType: 'Tipo',
	template: 'plantilla',
	templateAbout: 'Una plantilla: su URI tiene parámetros. Completalos y leelo.',
	read: 'Leer',
	reading: 'Leyendo…',
	readIn: '{uri} · {size} caracteres · {ms} ms',
	binary: '(contenido binario)',
	endpoints: 'Endpoints',
	source: 'MCP',
	adminMcp: 'Administración (management)',
	schemaMcp: 'Esquema {name}',
	filter: 'Filtrar por nombre, título o descripción',
	grid: 'Grilla',
	cards: 'Tarjetas',
	yaml: 'YAML',
	form: 'Formulario',
	name: 'Nombre',
	title: 'Título',
	description: 'Descripción',
	parameters: 'Parámetros',
	required: 'obligatorio',
	type: 'Tipo',
	defaultValue: 'Por defecto',
	values: 'Valores',
	annotations: 'Anotaciones',
	readOnly: 'solo lectura',
	destructive: 'destructiva',
	inputSchema: 'Esquema de entrada',
	outputSchema: 'Esquema de salida',
	noOutputSchema: 'La tool no declara un esquema de salida: responde contenido MCP (texto, JSON como texto).',
	noParameters: 'Sin parámetros.',
	noTools: 'Ninguna tool coincide.',
	toolCount: '{shown} de {total} tools',
	notFound: 'La tool {name} no está (ya) entre las tools de este MCP.',
	loading: 'Cargando…',
	reload: 'Recargar',
	endpointsNote: 'Por dónde llegan los clientes a esta data-gateway, por transporte: solo los que expone y que la credencial de esta conexión puede usar (un permiso de datos en algún esquema).',
	notAvailable: 'Esta data-gateway no lo expone, o la credencial de esta conexión no tiene permisos de datos en ningún esquema.',
	availableFor: 'Esquemas que esta credencial puede usar por él',
	noSchemaAccess: 'sin permisos de datos en ningún esquema',
	url: 'URL',
	path: 'Ruta de un esquema',
	protocol: 'Protocolo',
	credential: 'Credencial',
	docs: 'Documentación',
	example: 'Ejemplo',
	clientConfig: 'Configuración de un cliente MCP',
	schemas: 'Esquemas',
	permissions: 'Permisos',
	via: 'Como la alcanza el IDE; un cliente fuera de su red puede usar otro host (un proxy, un nombre público).',
	legacySseOff: 'El HTTP+SSE de MCP 2024-11-05 (GET {schema}/sse, POST {schema}/messages) solo está con transports.mcpHttp.legacySse.',
	adminMcpNote: 'El MCP de la administración está siempre en el puerto de management: cada endpoint de /admin es una tool, que corre con los permisos de la credencial.',
	http: 'HTTP',
	httpSse: 'HTTP SSE',
	webSocket: 'WebSocket',
	mcpHttp: 'MCP HTTP',
	mcpWebSocket: 'MCP WebSocket',
	httpAbout: 'API REST: una ruta por operación (execute, queries, script, transactions, files…), JSON de ida y vuelta. La describe su OpenAPI.',
	httpSseAbout: 'Server-Sent Events en el transporte http: GET {schema}/subscribe deja un stream abierto y la gateway manda cada cambio de las entidades suscriptas.',
	webSocketAbout: 'JSON-RPC 2.0 sobre un WebSocket por esquema: las operaciones de REST como métodos, y suscripciones en el mismo socket. La describe su AsyncAPI.',
	mcpHttpAbout: 'Model Context Protocol sobre Streamable HTTP (POST {schema}/mcp), para agentes: las operaciones del esquema como tools. Con legacySse, también el HTTP+SSE de MCP 2024-11-05.',
	mcpWebSocketAbout: 'Model Context Protocol sobre un WebSocket por esquema ({schema}/mcp): las mismas tools que MCP HTTP, en una sola conexión.',
	copy: 'Copiar',
	connection: 'Conexión',
	definition: 'Definición',
	execute: 'Ejecutar',
	executing: 'Ejecutando…',
	exampleOf: 'Ejemplo {n} de {of}',
	clear: 'Limpiar',
	request: 'Request',
	response: 'Response',
	requestInvalid: 'El request no cumple el input schema',
	invalidRequest: 'No es válido',
	invalidSchema: 'No se puede validar con el input schema',
	ok: 'OK',
	failed: 'Error',
	noResponse: 'Ejecutá la tool para ver su respuesta.',
	tryIt: 'Probar',
	examplesCount: '{n} ejemplos…',
	oneExample: '1 ejemplo',
	someExamples: '{n} ejemplos',
	fromSchema: 'Desde su schema',
	fromSchemaAbout: 'Sus propiedades obligatorias, cada una con su valor por defecto o uno vacío de su tipo'
}

const TEXTS: Partial<Record<Locale, AiTexts>> = { en, es }

export const aiTextsOf = (locale: Locale): AiTexts => TEXTS[locale] ?? en
