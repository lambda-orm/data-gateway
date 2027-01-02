/** The page of the wiki of each form of the schema, in the language of the UI (or the nearest one the wiki has) */
const WIKI = 'https://lambda-orm.github.io/wiki/'
const LANGUAGES: Record<string, string> = { en: '', es: 'es/', pt: 'pt/', de: 'de/', ca: 'es/', gl: 'es/', eu: 'es/' }
const PAGES: Record<string, string> = {
	about: 'schema/SchemaDefinition/#structure',
	entities: 'schema/SchemaDefinition/#entity',
	enums: 'schema/SchemaDefinition/#enum',
	mappings: 'schema/SchemaDefinition/#mapping',
	sources: 'schema/SchemaDefinition/#source',
	stages: 'schema/SchemaDefinition/#stage',
	views: 'schema/Views/',
	roles: 'schema/Roles/',
	application: 'schema/SchemaDefinition-Application/',
	variables: 'schema/SchemaDefinition-EnvironmentVariables/'
}

export const helpUrl = (section: string, locale?: string): string =>
	`${WIKI}${LANGUAGES[locale ?? 'en'] ?? LANGUAGES[(locale ?? '').slice(0, 2)] ?? ''}${PAGES[section] ?? 'schema/SchemaDefinition/'}`

/**
 * What the wiki explains, by its page (and its section): its title in each language the wiki has (en, es, pt, de), as
 * the wiki says it. ide/ is how it is done in the IDE; the rest, what it is in λORM and in the data-gateway
 */
export const HELP_TOPICS = {
	'ide/': ['Data Gateway IDE', 'Data Gateway IDE', 'Data Gateway IDE', 'Data Gateway IDE'],
	'ide/Explorer': ['Explorer', 'Explorador', 'Explorador', 'Explorer'],
	'ide/Dashboards': ['Dashboards', 'Dashboards', 'Dashboards', 'Dashboards'],
	'ide/Dashboards#overview': ['Overview', 'Vista general', 'Visão geral', 'Übersicht'],
	'ide/Dashboards#roles': ['The roles in a diagram', 'Los roles en un diagrama', 'Os papéis em um diagrama', 'Die Rollen in einem Diagramm'],
	'ide/Connections': ['Connections', 'Conexiones', 'Conexões', 'Verbindungen'],
	'ide/Connections#administration': ['Its administration', 'Su administración', 'Sua administração', 'Ihre Administration'],
	'ide/Connections#users': ['Users', 'Usuarios', 'Usuários', 'Benutzer'],
	'ide/Connections#roles': ['Roles', 'Roles', 'Papéis', 'Rollen'],
	'ide/Connections#access': ['Authentication', 'Autenticación', 'Autenticação', 'Authentifizierung'],
	'ide/Connections#persist': ['Persist', 'Persistencia', 'Persistência', 'Persistenz'],
	'ide/Connections#tools': ['Tools', 'Herramientas', 'Ferramentas', 'Werkzeuge'],
	'ide/Connections#observability': ['Observability', 'Observabilidad', 'Observabilidade', 'Observability'],
	'ide/Connections#approvals': ['Writes that wait', 'Escrituras que esperan', 'Escritas que aguardam', 'Wartende Schreibvorgänge'],
	'ide/Connections#sessions': ['Sessions', 'Sesiones', 'Sessões', 'Sitzungen'],
	'ide/Queries': ['Queries', 'Consultas', 'Consultas', 'Abfragen'],
	'ide/Queries#save-to-file': ['Save to file', 'Grabar en archivo', 'Gravar em arquivo', 'In Datei speichern'],
	'ide/QueryWizard': ['Query wizard', 'Asistente de consultas', 'Assistente de consultas', 'Abfrage-Assistent'],
	'ide/Plan': ['Plan', 'Plan', 'Plan', 'Plan'],
	'ide/Trace': ['Trace', 'Trace', 'Trace', 'Trace'],
	'ide/Diagrams': ['Diagrams', 'Diagramas', 'Diagramas', 'Diagramme'],
	'ide/Diagrams#the-diagram-of-an-entity': ['The diagram of an entity', 'El diagrama de una entidad', 'O diagrama de uma entidade', 'Das Diagramm einer Entität'],
	'ide/Diagrams#the-diagram-of-the-domain': ['The diagram of the domain', 'El diagrama del dominio', 'O diagrama do domínio', 'Das Diagramm der Domäne'],
	'ide/Diagrams#the-diagram-of-a-stage': ['The diagram of a stage', 'El diagrama de un stage', 'O diagrama de um stage', 'Das Diagramm eines Stage'],
	'ide/Diagrams#the-diagram-of-a-view-or-of-a-role': ['The diagram of a view or of a role', 'El diagrama de una view o de un rol', 'O diagrama de uma view ou de um role', 'Das Diagramm einer View oder einer Rolle'],
	'ide/Entities': ['Entities', 'Entidades', 'Entidades', 'Entitäten'],
	'ide/Entities#abstract': ['Abstract entities and what an entity inherits', 'Entidades abstractas y lo que hereda una entidad', 'Entidades abstratas e o que uma entidade herda', 'Abstrakte Entitäten und was eine Entität erbt'],
	'ide/Sources': ['Sources', 'Sources', 'Sources', 'Sources'],
	'ide/SourceWizard': ['New source', 'Source nuevo', 'Novo source', 'Neue Source'],
	'ide/Sources#the-connection': ['The connection', 'La conexión', 'A conexão', 'Die Verbindung'],
	'ide/Projects': ['Workbench', 'Workbench', 'Workbench', 'Workbench'],
	'ide/Projects#dashboards': ['Dashboards', 'Dashboards', 'Dashboards', 'Dashboards'],
	'ide/PerformanceTests': ['Performance tests', 'Tests de performance', 'Testes de desempenho', 'Leistungstests'],
	'ide/PerformanceTests#steps': ['The steps of a test', 'Los pasos de un test', 'Os passos de um teste', 'Die Schritte eines Tests'],
	'ide/PerformanceTests#results': ['The results of a test', 'Los resultados de un test', 'Os resultados de um teste', 'Die Ergebnisse eines Tests'],
	'ide/PerformanceTests#what-it-measures': ['What a test measures', 'Qué mide un test', 'O que um teste mede', 'Was ein Test misst'],
	'ide/Application': ['Application', 'Aplicación', 'Aplicação', 'Anwendung'],
	'ide/Application#forms': ['Forms', 'Formularios', 'Formulários', 'Formulare'],
	'ide/Application#tests': ['Tests', 'Tests', 'Testes', 'Tests'],
	'ide/Administration#the-schema-tab': ['The schema tab', 'La pestaña del esquema', 'A aba do esquema', 'Der Tab des Schemas'],
	'ide/Administration#the-yaml': ['The YAML', 'El YAML', 'O YAML', 'Das YAML'],
	'ide/Administration#forms': ['Forms', 'Formularios', 'Formulários', 'Formulare'],
	'ide/Administration#mappings': ['Mappings', 'Mappings', 'Mappings', 'Mappings'],
	'ide/Administration#views-and-roles': ['Views and roles', 'Views y roles', 'Views e roles', 'Views und Rollen'],
	'ide/Administration#variables': ['Variables (.env)', 'Variables (.env)', 'Variáveis (.env)', 'Variablen (.env)'],
	'ide/Administration#state': ['State', 'Estado', 'Estado', 'Zustand'],
	'ide/Administration#settings': ['Settings of the gateway', 'Settings del gateway', 'Settings do gateway', 'Einstellungen des Gateways'],
	'ide/Administration#storages': ['Storages', 'Storages', 'Storages', 'Storages'],
	'ide/Administration#gateway-variables': ['Variables of the gateway', 'Variables del gateway', 'Variáveis do gateway', 'Variablen des Gateways'],
	'ide/Administration#source-code': ['Source code', 'Código fuente', 'Código-fonte', 'Quellcode'],
	'ide/Administration#new-schema-remove-a-schema': ['New schema, remove a schema', 'Nuevo esquema, eliminar un esquema', 'Novo esquema, remover um esquema', 'Neues Schema, ein Schema entfernen'],
	'queries/Query-Language': ['Query Language', 'Lenguaje de consultas', 'Linguagem de consulta', 'Abfragesprache'],
	'queries/Select': ['Select', 'Select', 'Select', 'Select'],
	'queries/Join': ['Join', 'Join', 'Join', 'Join'],
	'queries/Include': ['Include', 'Include', 'Include', 'Include'],
	'queries/Grouping': ['Grouping', 'Agrupación', 'Agrupamento', 'Gruppierung'],
	'queries/Insert': ['Insert', 'Insert', 'Insert', 'Einfügen'],
	'queries/Update': ['Update', 'Update', 'Update', 'Aktualisieren'],
	'queries/Delete': ['Delete', 'Delete', 'Delete', 'Löschen'],
	'queries/CrossSource': ['Queries across sources', 'Consultas entre fuentes', 'Consultas entre fontes', 'Abfragen über Quellen hinweg'],
	'queries/operatorsAndFunctions/OperatorsAndFunctions': ['Operators and Functions', 'Operadores y funciones', 'Operadores e funções', 'Operatoren und Funktionen'],
	'schema/SchemaDefinition': ['Definition', 'Definición', 'Definição', 'Definition'],
	'schema/SchemaDefinition#structure': ['Structure', 'Estructura', 'Estrutura', 'Struktur'],
	'schema/SchemaDefinition#domain': ['Domain', 'Dominio', 'Domínio', 'Domäne'],
	'schema/SchemaDefinition#entity': ['Entity', 'Entidad', 'Entidade', 'Entität'],
	'schema/SchemaDefinition#abstract-and-extends-in-entity': ['Abstract and extends in Entity', 'Abstract y extends en la entidad', 'Abstract e extends na entidade', 'Abstract und extends in der Entität'],
	'schema/SchemaDefinition#property': ['Property', 'Propiedad', 'Propriedade', 'Eigenschaft'],
	'schema/SchemaDefinition#relation': ['Relation', 'Relación', 'Relação', 'Beziehung'],
	'schema/SchemaDefinition#index': ['Index', 'Índice', 'Índice', 'Index'],
	'schema/SchemaDefinition#constraint': ['Constraint', 'Restricción', 'Restrição', 'Constraint'],
	'schema/SchemaDefinition#enum': ['Enum', 'Enum', 'Enum', 'Enum'],
	'schema/SchemaDefinition#mapping': ['Mapping', 'Mapping', 'Mapeamento', 'Mapping'],
	'schema/SchemaDefinition#entity-mapping': ['Entity Mapping', 'Mapping de entidad', 'Mapeamento de entidade', 'Entitäts-Mapping'],
	'schema/SchemaDefinition#property-mapping': ['Property Mapping', 'Mapping de propiedad', 'Mapeamento de propriedade', 'Eigenschafts-Mapping'],
	'schema/SchemaDefinition#source': ['Source', 'Fuente', 'Fonte', 'Quelle'],
	'schema/SchemaDefinition#stage': ['Stage', 'Stage', 'Stage', 'Stage'],
	'schema/SchemaDefinition-Application': ['Application', 'Aplicación', 'Aplicação', 'Application'],
	'schema/SchemaDefinition-Application#queries': ['Queries', 'Consultas', 'Consultas', 'Abfragen'],
	'schema/SchemaDefinition-Application#scripts': ['Scripts', 'Scripts', 'Scripts', 'Skripte'],
	'schema/SchemaDefinition-Application#listeners': ['Listeners', 'Listeners', 'Listeners', 'Listener'],
	'schema/SchemaDefinition-Application#tasks': ['Tasks', 'Tareas', 'Tarefas', 'Tasks'],
	'schema/SchemaDefinition-Application#functions': ['Functions', 'Funciones', 'Funções', 'Funktionen'],
	'schema/SchemaDefinition-Application#expression-functions': ['Expression functions', 'Funciones de expresión', 'Funções de expressão', 'Ausdrucksfunktionen'],
	'schema/SchemaDefinition-Application#dialect-functions': ['Dialect functions', 'Funciones de dialecto', 'Funções de dialeto', 'Dialektfunktionen'],
	'schema/SchemaDefinition-Application#transformation-functions': ['Transformation functions', 'Funciones de transformación', 'Funções de transformação', 'Transformationsfunktionen'],
	'schema/SchemaDefinition-Application#tests': ['Tests', 'Tests', 'Testes', 'Tests'],
	'schema/SchemaDefinition-Expressions': ['Expressions on Schema', 'Expresiones en el esquema', 'Expressões no esquema', 'Ausdrücke im Schema'],
	'schema/SchemaDefinition-EnvironmentVariables': ['Environment Variables on Schema', 'Variables de entorno en el esquema', 'Variáveis de ambiente no esquema', 'Umgebungsvariablen im Schema'],
	'schema/Views': ['Views', 'Vistas', 'Visões', 'Sichten'],
	'schema/Roles': ['Roles', 'Roles', 'Papéis', 'Rollen'],
	'schema/Context': ['Context and row filters', 'Contexto y filtros de filas', 'Contexto e filtros de linhas', 'Kontext und Zeilenfilter'],
	'schema/Engines': ['Engines', 'Motores de base de datos', 'Mecanismos de banco de dados', 'Datenbank-Engines'],
	'schema/HttpSource': ['A REST API as a source', 'Una API REST como fuente', 'Uma API REST como fonte', 'Eine REST-API als Quelle'],
	'schema/SchemaSynchronization': ['Synchronization', 'Sincronización', 'Sincronização', 'Synchronisierung'],
	'schema/SchemaSynchronization-Push': ['Push', 'Push', 'Push', 'Push'],
	'schema/SchemaSynchronization-Pull': ['Pull', 'Pull', 'Pull', 'Pull'],
	'schema/SchemaSynchronization-Introspect': ['Introspect', 'Introspect', 'Introspect', 'Introspect'],
	'schema/Observability': ['Observability', 'Observabilidad', 'Observabilidade', 'Observability'],
	'data-gateway/Security': ['Security', 'Seguridad', 'Segurança', 'Sicherheit'],
	'data-gateway/Security#authentication': ['Authentication', 'Autenticación', 'Autenticação', 'Authentifizierung'],
	'data-gateway/Security#users': ['Users', 'Usuarios', 'Usuários', 'Benutzer'],
	'data-gateway/Security#roles': ['The roles of a schema', 'Los roles de un esquema', 'Os papéis de um esquema', 'Die Rollen eines Schemas'],
	'data-gateway/Security#permissions': ['Actions', 'Acciones', 'Ações', 'Aktionen'],
	'data-gateway/Security#approvals': ['Writes that wait for a person', 'Escrituras que esperan a una persona', 'Escritas que aguardam uma pessoa', 'Schreibvorgänge, die auf eine Person warten'],
	'data-gateway/Admin': ['Administration', 'Administración', 'Administração', 'Administration'],
	'data-gateway/Admin#persist': ['Where the state is kept', 'Dónde se guarda el estado', 'Onde o estado é guardado', 'Wo der Zustand liegt'],
	'data-gateway/Admin#observability': ['The observability', 'La observabilidad', 'A observabilidade', 'Die Observability'],
	'data-gateway/Configuration#repository': ['The repository of the configuration', 'El repositorio de la configuración', 'O repositório da configuração', 'Das Repository der Konfiguration'],
	'data-gateway/Configuration#vault': ['The vault', 'El vault', 'O vault', 'Der Vault'],
	'data-gateway/Transports#pages': ['A page to try each transport', 'Una página para probar cada transporte', 'Uma página para testar cada transporte', 'Eine Seite, um jeden Transport auszuprobieren'],
	'data-gateway/Transports': ['Transports', 'Transportes', 'Transportes', 'Transporte'],
	'data-gateway/Rest': ['REST API', 'API REST', 'API REST', 'REST API'],
	'data-gateway/WebSocket': ['WebSocket API', 'API WebSocket', 'API WebSocket', 'WebSocket API'],
	'data-gateway/Mcp': ['MCP', 'MCP', 'MCP', 'MCP'],
	'ai/Connect': ['Connect an agent', 'Conectar un agente', 'Conectar um agente', 'Einen Agenten verbinden'],
	'ai/Tools': ['Tools', 'Tools', 'Tools', 'Tools'],
	'ai/Documentation': ['Documentation for the agent', 'Documentación para el agente', 'Documentação para o agente', 'Dokumentation für den Agenten'],
	'ai/Workflows': ['Working with an agent', 'Trabajar con un agente', 'Trabalhar com um agente', 'Mit einem Agenten arbeiten']
} as const

export type HelpTopic = keyof typeof HELP_TOPICS

/** A topic as the menu shows it: its title, its page of the wiki, and whether it is about the IDE or about λORM */
export interface HelpLink { title: string, url: string, of: 'IDE' | 'λORM' }

const languageOf = (locale = 'en'): string => LANGUAGES[locale] ?? LANGUAGES[locale.slice(0, 2)] ?? ''

/** the start of the wiki, in the language of the UI (or the nearest one it has) */
export const wikiHome = (locale?: string): string => `${WIKI}${languageOf(locale)}`

export const helpLinks = (topics: HelpTopic[], locale?: string): HelpLink[] => {
	const language = languageOf(locale)
	const at = Math.max(0, ['', 'es/', 'pt/', 'de/'].indexOf(language))
	return topics.map(topic => {
		const [page, section] = topic.split('#')
		return { title: HELP_TOPICS[topic][at], url: `${WIKI}${language}${page.replace(/\/$/, '')}/${section ? `#${section}` : ''}`, of: topic.startsWith('ide/') ? 'IDE' : 'λORM' }
	})
}

const QUERY: HelpTopic[] = ['queries/Query-Language', 'queries/Select', 'queries/Join', 'queries/Include', 'queries/Grouping', 'queries/operatorsAndFunctions/OperatorsAndFunctions']
const APPLICATION = 'schema/SchemaDefinition-Application'
const VIEWS: HelpTopic[] = ['ide/Administration#views-and-roles', 'ide/Diagrams#the-diagram-of-a-view-or-of-a-role']

/** what helps with each thing a tab shows: a kind of tab, a section of the schema (element:…) or a kind of element of a project (app:…) */
const HELP_OF: Record<string, HelpTopic[]> = {
	query: ['ide/Queries', 'ide/QueryWizard', 'ide/Plan', 'ide/Trace', 'ide/Queries#save-to-file', ...QUERY, 'queries/CrossSource'],
	script: ['ide/Queries', 'ide/Queries#save-to-file', 'queries/Query-Language', 'queries/Insert', 'queries/Update', 'queries/Delete', `${APPLICATION}#scripts`],
	wizard: ['ide/QueryWizard', ...QUERY],
	entity: ['ide/Entities', 'ide/Entities#abstract', 'ide/Diagrams#the-diagram-of-an-entity', 'schema/SchemaDefinition#entity', 'schema/SchemaDefinition#property', 'schema/SchemaDefinition#relation', 'schema/SchemaDefinition#index', 'schema/SchemaDefinition#constraint'],
	domain: ['ide/Diagrams#the-diagram-of-the-domain', 'ide/Entities', 'schema/SchemaDefinition#domain', 'schema/SchemaDefinition#entity', 'schema/SchemaDefinition#enum'],
	diagram: ['ide/Diagrams', 'ide/Projects', 'schema/SchemaDefinition#entity', 'schema/SchemaDefinition#relation'],
	stageDiagram: ['ide/Diagrams#the-diagram-of-a-stage', 'schema/SchemaDefinition#stage', 'queries/CrossSource'],
	panel: ['ide/Projects#dashboards', 'ide/Projects', 'ide/QueryWizard', 'queries/Query-Language'],
	mapping: ['ide/Administration#mappings', 'schema/SchemaDefinition#mapping', 'schema/SchemaDefinition#entity-mapping', 'schema/SchemaDefinition#property-mapping'],
	schemas: ['ide/Administration#the-schema-tab', 'ide/Administration#new-schema-remove-a-schema', 'schema/SchemaDefinition', 'schema/SchemaSynchronization', 'schema/SchemaSynchronization-Push', 'schema/SchemaSynchronization-Pull'],
	schema: ['ide/Administration#the-schema-tab', 'ide/Administration#new-schema-remove-a-schema', 'schema/SchemaDefinition', 'schema/SchemaSynchronization', 'schema/SchemaSynchronization-Push', 'schema/SchemaSynchronization-Pull'],
	schemaFile: ['ide/Administration#the-yaml', 'schema/SchemaDefinition', 'schema/SchemaDefinition#structure', 'schema/SchemaDefinition-Expressions'],
	projectFile: ['ide/Application', 'ide/Administration#the-yaml', APPLICATION],
	viewFile: [...VIEWS, 'schema/Views', 'schema/Roles', 'schema/Context'],
	file: ['ide/Administration#source-code', 'ide/Administration#state', 'schema/SchemaSynchronization'],
	performanceTest: ['ide/PerformanceTests', 'ide/PerformanceTests#steps', 'ide/PerformanceTests#results', 'ide/PerformanceTests#what-it-measures', 'ide/Projects', 'data-gateway/Security#roles'],
	schemaWizard: ['ide/Administration#new-schema-remove-a-schema', 'ide/SourceWizard', 'ide/Administration#the-schema-tab', 'schema/SchemaDefinition', 'schema/Engines'],
	sourceWizard: ['ide/SourceWizard', 'ide/Sources', 'ide/Sources#the-connection', 'schema/SchemaDefinition#source', 'schema/Engines', 'schema/HttpSource', 'schema/SchemaSynchronization-Introspect'],
	'element:about': ['ide/Administration#the-schema-tab', 'schema/SchemaDefinition#structure'],
	'element:abstracts': ['ide/Entities#abstract', 'ide/Entities', 'schema/SchemaDefinition#abstract-and-extends-in-entity', 'schema/SchemaDefinition#property'],
	'element:enums': ['ide/Administration#forms', 'schema/SchemaDefinition#enum'],
	'element:sources': ['ide/Sources', 'ide/Sources#the-connection', 'schema/SchemaDefinition#source', 'schema/Engines', 'schema/HttpSource', 'schema/SchemaSynchronization'],
	'element:stages': ['ide/Administration#forms', 'ide/Diagrams#the-diagram-of-a-stage', 'schema/SchemaDefinition#stage', 'schema/SchemaDefinition-Expressions', 'queries/CrossSource'],
	'element:views': [...VIEWS, 'schema/Views', 'schema/Roles'],
	'element:roles': [...VIEWS, 'schema/Roles', 'schema/Views', 'schema/Context'],
	'element:application': ['ide/Application', APPLICATION],
	'element:variables': ['ide/Administration#variables', 'schema/SchemaDefinition-EnvironmentVariables'],
	'app:query': ['ide/Application', 'ide/Queries', 'ide/QueryWizard', `${APPLICATION}#queries`, ...QUERY],
	'app:script': ['ide/Application', 'ide/Application#tests', `${APPLICATION}#scripts`, 'queries/Query-Language', 'queries/Insert', 'queries/Update', 'queries/Delete'],
	'app:dashboard': ['ide/Projects#dashboards', 'ide/Application', 'ide/QueryWizard', 'queries/Query-Language'],
	'app:listener': ['ide/Application', 'ide/Application#forms', `${APPLICATION}#listeners`, 'schema/SchemaDefinition-Expressions'],
	'app:task': ['ide/Application', 'ide/Application#forms', `${APPLICATION}#tasks`, 'schema/SchemaDefinition-Expressions'],
	'app:expressionFunction': ['ide/Application', 'ide/Application#tests', `${APPLICATION}#expression-functions`, 'queries/operatorsAndFunctions/OperatorsAndFunctions'],
	'app:dialectFunction': ['ide/Application', 'ide/Application#tests', `${APPLICATION}#dialect-functions`, 'queries/operatorsAndFunctions/OperatorsAndFunctions'],
	'app:transformationFunction': ['ide/Application', 'ide/Application#tests', `${APPLICATION}#transformation-functions`, 'queries/operatorsAndFunctions/OperatorsAndFunctions']
}
/** nothing open, or nothing of its own: the IDE itself */
const GENERAL: HelpTopic[] = ['ide/', 'ide/Explorer', 'ide/Connections', 'ide/Projects', 'queries/Query-Language', 'schema/SchemaDefinition']

/** What a tab shows: its kind, the section of the schema of its form, or the kind of the element of a project */
export interface HelpSubject { kind: string, section?: string, element?: string }

export const helpTopicsOf = (subject?: HelpSubject): HelpTopic[] => {
	if (!subject) return GENERAL
	const { kind, section, element } = subject
	const key = kind === 'element' ? section === 'entities' ? 'entity' : section === 'mappings' ? 'mapping' : `element:${section}` : kind === 'appElement' ? `app:${element}` : kind
	return HELP_OF[key] ?? GENERAL
}
