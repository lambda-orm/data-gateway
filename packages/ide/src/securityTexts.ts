import type { Locale } from '@lambdaorm/ui'

/**
 * The texts of the security of a gateway (docs/DATA_GATEWAY_AUTHORIZATION.md §8.1): its users, its roles of the
 * administration and, by schema, what the gateway adds to its roles of λORM
 */
export interface SecurityTexts {
	activity: string
	users: string
	usersNote: string
	newUser: string
	addUser: string
	userName: string
	security: string
	authorization: string
	authenticationNote: string
	adminRoles: string
	adminRolesNote: string
	actions: string
	actionsNote: string
	gatewayActions: string
	schemaActions: string
	whoHasIt: string
	tools: string
	toolsNote: string
	server: string
	requires: string
	anyCredential: string
	context: string
	contextHint: string
	password: string
	hasPassword: string
	newPassword: string
	noPassword: string
	keys: string
	keyName: string
	createKey: string
	newKey: string
	newAdminRole: string
	newSchemaRole: string
	keyCreated: string
	keepKey: string
	edit: string
	save: string
	remove: string
	revert: string
	reason: string
	confirmRemove: string
	removedNote: string
	fromConfig: string
	fromAgents: string
	agentsView: string
	agentsViewNote: string
	addAgentsView: string
	fromState: string
	changedBy: string
	gone: string
	none: string
	roles: string
	rolesNote: string
	newRole: string
	addRole: string
	roleName: string
	stages: string
	everyStage: string
	permissions: string
	maxRows: string
	limits: string
	limitsNote: string
	maxTotalRows: string
	maxBytes: string
	maxQueriesPerMinute: string
	timeout: string
	/** a limit in the list of roles: {count} */
	perMinute: string
	approval: string
	owner: string
	changes: string
	jwtClaims: string
	rolesBySchema: string
	/** the node of the administration with what the gateway adds to the roles of λORM of each schema */
	schemaRolesNode: string
	rolesBySchemaHint: string
	noRole: string
	schemaStage: string
	stagesHint: string
	plainRoles: string
	plainRolesNote: string
	roleOfOrmNote: string
	viewRole: string
	stageInUse: string
	viewAndRole: string
}

const en: SecurityTexts = {
	activity: 'Activity', users: 'Users', usersNote: 'The users of the gateway: their role in each schema (one, a role of λORM: view.role), their roles of the administration, their context, their password and their API keys. A token of an identity provider brings its own (its user need not be here).', newUser: 'New user', addUser: '+ Add a user', userName: 'User',
	security: 'Security', authorization: 'Authorization', authenticationNote: 'How one comes in: the methods of the gateway, by level. The keys and the passwords are of the users; a token brings its user and its roles in its claims.',
	adminRoles: 'Roles of the administration', adminRolesNote: 'They give the actions of the gateway (not of a schema): administer the users and the roles, its observability, where it keeps its state, the workspaces, the sessions.',
	actions: 'Actions', actionsNote: 'What a role may do that is not reading or writing an entity.', gatewayActions: 'Of the gateway (roles of the administration)', schemaActions: 'Of a schema (roles of a schema)', whoHasIt: 'Roles that have it', tools: 'MCP tools', toolsNote: 'Every tool of the MCP of a schema and of management, the permissions that show it (any of them) and what the configuration must say too. An agent sees only those its role allows.', server: 'Server', requires: 'Also needs', anyCredential: 'Any credential',
	context: 'Context', contextHint: 'one by line: variable: value (what the readExp and writeExp of its roles read)',
	password: 'Password', hasPassword: 'it has one', newPassword: 'New password', noPassword: 'Without a password',
	keys: 'API keys', keyName: 'Name of the key', createKey: 'Create a key', newKey: 'New API key', newAdminRole: 'New role of the administration', newSchemaRole: 'New role in {schema}', keyCreated: 'Its value, shown only now: copy it.', keepKey: 'keep',
	edit: 'Edit', save: 'Save', remove: 'Remove', revert: 'Back to the configuration', reason: 'Why (optional)', confirmRemove: 'Remove it?',
	removedNote: 'Removed from the administration: the configuration has it, it stays removed until it goes back to the configuration.',
	fromAgents: 'Of the AI agents (the gateway)', agentsView: 'The view of the AI agents', agentsViewNote: 'The roles agents.* (and the users agent-*) are the gateway\'s, but what they read is the view agents of the lambdaORM.yaml, which this schema doesn\'t have: until it has it they read nothing. It adds every entity, read only, the personal data masked (pii: mask); then mark the personal data of the domain with pii.', addAgentsView: 'Add the view agents', fromConfig: 'of the configuration', fromState: 'of the administration', changedBy: 'changed by {name} · {time}', gone: 'It is no longer in the gateway.', none: 'None yet.',
	roles: 'Roles', rolesNote: 'The roles of λORM of this schema (its lambdaORM.yaml says what each one reads and writes) and what the gateway adds to them: their stages, their actions and their limits. Its users have them as {schema}.<view>.<role>.', newRole: 'New role', addRole: '+ Add a role', roleName: 'Role',
	stages: 'Stages', everyStage: 'every stage (*)',
	permissions: 'Permissions',
	limits: 'Limits', limitsNote: 'Empty: no limit. Passing one is an error, never a cut in silence. A user with several roles in the schema has the least restrictive value of each limit; without it in one of its roles, it has none.',
	maxTotalRows: 'Most rows with its includes', maxBytes: 'Largest answer', maxQueriesPerMinute: 'Queries per minute, each user', timeout: 'Most time of a query', perMinute: '{count} queries/min',
	maxRows: 'Most rows', approval: 'Its writes wait for a person to approve them',
	owner: 'default (default.owner of λORM): every schema has it, with every entity, every stage and every action. It can’t be changed.',
	changes: 'Its changes', jwtClaims: 'its user in {name}, its roles in {roles}',
	rolesBySchema: 'Its roles in each schema', schemaRolesNode: 'Roles by schema', rolesBySchemaHint: 'Each schema: the roles of λORM it has (view.role, a view without roles, or default: everything). It works with the first, by name, unless it chooses another in the tab of the schema. Without any, nothing in that schema.', noRole: 'no role: nothing in this schema',
	schemaStage: 'the stage of the schema', stagesHint: 'None: the stage of the schema.', plainRoles: 'Roles of λORM without an entry', plainRolesNote: 'They work in the stage of the schema, without actions; add an entry to give them more.', roleOfOrmNote: 'What this role reads and writes (its entities, rows and properties) is in the lambdaORM.yaml of the schema; here, what the gateway adds to it. An entry for a view applies to each of its roles without one of its own.',
	viewRole: 'View.role', stageInUse: 'Stage in use', viewAndRole: 'view {view}, role {role}'
}

const es: SecurityTexts = {
	activity: 'Actividad', users: 'Usuarios', usersNote: 'Los usuarios de la gateway: su rol en cada schema (uno, un rol de λORM: vista.rol), sus roles de Administración, su contexto, su password y sus API keys. Un token de un proveedor de identidad trae los suyos (su usuario no tiene que estar acá).', newUser: 'Nuevo usuario', addUser: '+ Agregar un usuario', userName: 'Usuario',
	security: 'Seguridad', authorization: 'Autorización', authenticationNote: 'Cómo se entra: los métodos de la gateway, por nivel. Las keys y las passwords son de los usuarios; un token trae su usuario y sus roles en sus claims.',
	adminRoles: 'Roles de administración', adminRolesNote: 'Dan las acciones de la gateway (no de un schema): administrar los usuarios y los roles, su observabilidad, dónde guarda su estado, los workspaces, las sesiones.',
	actions: 'Acciones', actionsNote: 'Lo que un rol puede hacer que no es leer o escribir una entidad.', gatewayActions: 'De la gateway (roles de administración)', schemaActions: 'De un schema (roles de un schema)', whoHasIt: 'Roles que la tienen', tools: 'Tools MCP', toolsNote: 'Cada tool del MCP de un schema y del de management, los permisos que la muestran (cualquiera de ellos) y lo que además tiene que decir la configuración. Un agente ve solo las que su rol permite.', server: 'Servidor', requires: 'Además necesita', anyCredential: 'Cualquier credencial',
	context: 'Contexto', contextHint: 'uno por línea: variable: valor (lo que leen los readExp y writeExp de sus roles)',
	password: 'Contraseña', hasPassword: 'tiene una', newPassword: 'Nueva contraseña', noPassword: 'Sin contraseña',
	keys: 'API keys', keyName: 'Nombre de la key', createKey: 'Crear una key', newKey: 'Nueva API key', newAdminRole: 'Nuevo rol de administración', newSchemaRole: 'Nuevo rol en {schema}', keyCreated: 'Su valor, solo ahora: copialo.', keepKey: 'conservar',
	edit: 'Editar', save: 'Guardar', remove: 'Quitar', revert: 'Volver a la configuración', reason: 'Por qué (opcional)', confirmRemove: '¿Quitarlo?',
	removedNote: 'Quitado desde la administración: la configuración lo tiene, sigue quitado hasta volver a la configuración.',
	fromAgents: 'De los agentes de IA (la gateway)', agentsView: 'La vista de los agentes de IA', agentsViewNote: 'Los roles agents.* (y los usuarios agent-*) son de la gateway, pero lo que leen es la vista agents del lambdaORM.yaml, que este schema no tiene: hasta que la tenga no leen nada. Agrega todas las entidades, solo lectura, los datos personales enmascarados (pii: mask); después marcá los datos personales del dominio con pii.', addAgentsView: 'Agregar la vista agents', fromConfig: 'de la configuración', fromState: 'de la administración', changedBy: 'cambiado por {name} · {time}', gone: 'Ya no está en la gateway.', none: 'Ninguno todavía.',
	roles: 'Roles', rolesNote: 'Los roles de λORM de este schema (su lambdaORM.yaml dice qué lee y escribe cada uno) y lo que la gateway les agrega: sus stages, sus acciones y sus límites. Sus usuarios los tienen como {schema}.<vista>.<rol>.', newRole: 'Nuevo rol', addRole: '+ Agregar un rol', roleName: 'Rol',
	stages: 'Stages', everyStage: 'todos los stages (*)',
	permissions: 'Permisos',
	limits: 'Límites', limitsNote: 'Vacío: sin límite. Pasarse es un error, nunca un corte en silencio. Un usuario con varios roles en el schema tiene el valor menos restrictivo de cada límite; si uno de sus roles no lo tiene, no tiene límite.',
	maxTotalRows: 'Máximo de filas con sus includes', maxBytes: 'Tamaño máximo de la respuesta', maxQueriesPerMinute: 'Consultas por minuto, por usuario', timeout: 'Tiempo máximo de una consulta', perMinute: '{count} consultas/min',
	maxRows: 'Máximo de filas', approval: 'Sus escrituras esperan que una persona las apruebe',
	owner: 'default (default.owner de λORM): lo tiene todo schema, con todas las entidades, todos los stages y todas las acciones. No se puede cambiar.',
	changes: 'Sus cambios', jwtClaims: 'su usuario en {name}, sus roles en {roles}',
	rolesBySchema: 'Sus roles en cada schema', schemaRolesNode: 'Roles por schema', rolesBySchemaHint: 'En cada schema, los roles de λORM que tiene (vista.rol, una vista sin roles, o default: todo). Trabaja con el primero, por nombre, salvo que elija otro en la pestaña del schema. Sin ninguno, nada en ese schema.', noRole: 'sin rol: nada en este schema',
	schemaStage: 'el stage del schema', stagesHint: 'Ninguno: el stage del schema.', plainRoles: 'Roles de λORM sin entrada', plainRolesNote: 'Trabajan en el stage del schema, sin acciones; agregá una entrada para darles más.', roleOfOrmNote: 'Lo que este rol lee y escribe (sus entidades, filas y propiedades) está en el lambdaORM.yaml del schema; acá, lo que la gateway le agrega. Una entrada de una vista vale para cada rol suyo que no tiene una propia.',
	viewRole: 'Vista.rol', stageInUse: 'Stage en uso', viewAndRole: 'vista {view}, rol {role}'
}

const pt: SecurityTexts = {
	activity: 'Atividade', users: 'Usuários', usersNote: 'Os usuários do gateway: seu papel em cada schema (um, um papel do λORM: vista.papel), seus papéis da Administração, seu contexto, sua senha e suas API keys. Um token de um provedor de identidade traz os seus (seu usuário não precisa estar aqui).', newUser: 'Novo usuário', addUser: '+ Adicionar um usuário', userName: 'Usuário',
	security: 'Segurança', authorization: 'Autorização', authenticationNote: 'Como se entra: os métodos do gateway, por nível. As keys e as senhas são dos usuários; um token traz seu usuário e seus papéis em seus claims.',
	adminRoles: 'Papéis de administração', adminRolesNote: 'Dão as ações do gateway (não de um schema): administrar os usuários e os papéis, sua observabilidade, onde guarda seu estado, os workspaces, as sessões.',
	actions: 'Ações', actionsNote: 'O que um papel pode fazer que não é ler ou escrever uma entidade.', gatewayActions: 'Do gateway (papéis de administração)', schemaActions: 'De um schema (papéis de um schema)', whoHasIt: 'Papéis que a têm', tools: 'Tools MCP', toolsNote: 'Cada tool do MCP de um schema e do de management, as permissões que a mostram (qualquer uma delas) e o que a configuração também precisa dizer. Um agente vê só as que seu papel permite.', server: 'Servidor', requires: 'Também precisa', anyCredential: 'Qualquer credencial',
	context: 'Contexto', contextHint: 'um por linha: variável: valor (o que leem os readExp e writeExp de seus papéis)',
	password: 'Senha', hasPassword: 'tem uma', newPassword: 'Nova senha', noPassword: 'Sem senha',
	keys: 'API keys', keyName: 'Nome da key', createKey: 'Criar uma key', newKey: 'Nova API key', newAdminRole: 'Novo papel de administração', newSchemaRole: 'Novo papel em {schema}', keyCreated: 'Seu valor, só agora: copie-o.', keepKey: 'manter',
	edit: 'Editar', save: 'Salvar', remove: 'Remover', revert: 'Voltar à configuração', reason: 'Por quê (opcional)', confirmRemove: 'Remover?',
	removedNote: 'Removido pela administração: a configuração o tem, continua removido até voltar à configuração.',
	fromAgents: 'Dos agentes de IA (o gateway)', agentsView: 'A view dos agentes de IA', agentsViewNote: 'Os papéis agents.* (e os usuários agent-*) são do gateway, mas o que leem é a view agents do lambdaORM.yaml, que este schema não tem: até tê-la não leem nada. Adiciona todas as entidades, só leitura, os dados pessoais mascarados (pii: mask); depois marque os dados pessoais do domínio com pii.', addAgentsView: 'Adicionar a view agents', fromConfig: 'da configuração', fromState: 'da administração', changedBy: 'alterado por {name} · {time}', gone: 'Já não está no gateway.', none: 'Nenhum ainda.',
	roles: 'Papéis', rolesNote: 'Os papéis do λORM deste schema (seu lambdaORM.yaml diz o que cada um lê e escreve) e o que o gateway lhes acrescenta: seus stages, suas ações e seus limites. Seus usuários os têm como {schema}.<vista>.<papel>.', newRole: 'Novo papel', addRole: '+ Adicionar um papel', roleName: 'Papel',
	stages: 'Stages', everyStage: 'todos os stages (*)',
	permissions: 'Permissões',
	limits: 'Limites', limitsNote: 'Vazio: sem limite. Passar é um erro, nunca um corte em silêncio. Um usuário com vários papéis no schema tem o valor menos restritivo de cada limite; se um dos seus papéis não o tem, não tem limite.',
	maxTotalRows: 'Máximo de linhas com os includes', maxBytes: 'Tamanho máximo da resposta', maxQueriesPerMinute: 'Consultas por minuto, por usuário', timeout: 'Tempo máximo de uma consulta', perMinute: '{count} consultas/min',
	maxRows: 'Máximo de linhas', approval: 'Suas escritas esperam que uma pessoa as aprove',
	owner: 'default (default.owner do λORM): todo schema o tem, com todas as entidades, todos os stages e todas as ações. Não pode ser alterado.',
	changes: 'Suas alterações', jwtClaims: 'seu usuário em {name}, seus papéis em {roles}',
	rolesBySchema: 'Seus papéis em cada schema', schemaRolesNode: 'Papéis por schema', rolesBySchemaHint: 'Em cada schema, os papéis do λORM que tem (vista.papel, uma vista sem papéis, ou default: tudo). Trabalha com o primeiro, por nome, salvo se escolher outro na aba do schema. Sem nenhum, nada nesse schema.', noRole: 'sem papel: nada neste schema',
	schemaStage: 'o stage do schema', stagesHint: 'Nenhum: o stage do schema.', plainRoles: 'Papéis do λORM sem entrada', plainRolesNote: 'Trabalham no stage do schema, sem ações; adicione uma entrada para dar-lhes mais.', roleOfOrmNote: 'O que este papel lê e escreve (suas entidades, linhas e propriedades) está no lambdaORM.yaml do schema; aqui, o que o gateway lhe acrescenta. Uma entrada de uma vista vale para cada papel seu sem uma própria.',
	viewRole: 'Vista.papel', stageInUse: 'Stage em uso', viewAndRole: 'vista {view}, papel {role}'
}

const fr: SecurityTexts = {
	activity: 'Activité', users: 'Utilisateurs', usersNote: 'Les utilisateurs de la gateway : leur rôle dans chaque schéma (un, un rôle de λORM : vue.rôle), leurs rôles de l’Administration, leur contexte, leur mot de passe et leurs clés API. Un jeton d’un fournisseur d’identité apporte les siens (son utilisateur n’a pas besoin d’être ici).', newUser: 'Nouvel utilisateur', addUser: '+ Ajouter un utilisateur', userName: 'Utilisateur',
	security: 'Sécurité', authorization: 'Autorisation', authenticationNote: 'Comment on entre : les méthodes de la gateway, par niveau. Les clés et les mots de passe sont des utilisateurs ; un jeton apporte son utilisateur et ses rôles dans ses claims.',
	adminRoles: 'Rôles d’administration', adminRolesNote: 'Ils donnent les actions de la passerelle (pas d’un schéma) : administrer les utilisateurs et les rôles, son observabilité, où elle garde son état, les workspaces, les sessions.',
	actions: 'Actions', actionsNote: 'Ce qu’un rôle peut faire qui n’est pas lire ou écrire une entité.', gatewayActions: 'De la passerelle (rôles d’administration)', schemaActions: 'D’un schéma (rôles d’un schéma)', whoHasIt: 'Rôles qui l’ont', tools: 'Outils MCP', toolsNote: 'Chaque outil du MCP d’un schéma et de celui de management, les permissions qui le montrent (l’une d’elles) et ce que la configuration doit aussi dire. Un agent ne voit que ceux que son rôle permet.', server: 'Serveur', requires: 'Nécessite aussi', anyCredential: 'Toute identité',
	context: 'Contexte', contextHint: 'une par ligne : variable : valeur (ce que lisent les readExp et writeExp de ses rôles)',
	password: 'Mot de passe', hasPassword: 'il en a un', newPassword: 'Nouveau mot de passe', noPassword: 'Sans mot de passe',
	keys: 'Clés d’API', keyName: 'Nom de la clé', createKey: 'Créer une clé', newKey: 'Nouvelle clé d’API', newAdminRole: 'Nouveau rôle d’administration', newSchemaRole: 'Nouveau rôle dans {schema}', keyCreated: 'Sa valeur, seulement maintenant : copiez-la.', keepKey: 'garder',
	edit: 'Modifier', save: 'Enregistrer', remove: 'Supprimer', revert: 'Revenir à la configuration', reason: 'Pourquoi (facultatif)', confirmRemove: 'Le supprimer ?',
	removedNote: 'Supprimé depuis l’administration : la configuration l’a, il reste supprimé jusqu’au retour à la configuration.',
	fromAgents: 'Des agents IA (la passerelle)', agentsView: 'La vue des agents IA', agentsViewNote: 'Les rôles agents.* (et les utilisateurs agent-*) sont de la passerelle, mais ce qu’ils lisent est la vue agents du lambdaORM.yaml, que ce schéma n’a pas : tant qu’il ne l’a pas, ils ne lisent rien. Elle ajoute toutes les entités, en lecture seule, les données personnelles masquées (pii: mask) ; marquez ensuite les données personnelles du domaine avec pii.', addAgentsView: 'Ajouter la vue agents', fromConfig: 'de la configuration', fromState: 'de l’administration', changedBy: 'modifié par {name} · {time}', gone: 'Il n’est plus dans la passerelle.', none: 'Aucun pour l’instant.',
	roles: 'Rôles', rolesNote: 'Les rôles de λORM de ce schéma (son lambdaORM.yaml dit ce que chacun lit et écrit) et ce que la gateway leur ajoute : leurs stages, leurs actions et leurs limites. Ses utilisateurs les ont comme {schema}.<vue>.<rôle>.', newRole: 'Nouveau rôle', addRole: '+ Ajouter un rôle', roleName: 'Rôle',
	stages: 'Stages', everyStage: 'tous les stages (*)',
	permissions: 'Permissions',
	limits: 'Limites', limitsNote: 'Vide : sans limite. La dépasser est une erreur, jamais une coupure en silence. Un utilisateur avec plusieurs rôles dans le schema a la valeur la moins restrictive de chaque limite ; si un de ses rôles ne l’a pas, il n’a pas de limite.',
	maxTotalRows: 'Lignes au plus, includes compris', maxBytes: 'Taille maximale de la réponse', maxQueriesPerMinute: 'Requêtes par minute, par utilisateur', timeout: 'Durée maximale d’une requête', perMinute: '{count} requêtes/min',
	maxRows: 'Lignes au plus', approval: 'Ses écritures attendent qu’une personne les approuve',
	owner: 'default (default.owner de λORM) : tout schéma l’a, avec toutes les entités, tous les stages et toutes les actions. Il ne peut pas être modifié.',
	changes: 'Ses modifications', jwtClaims: 'son utilisateur dans {name}, ses rôles dans {roles}',
	rolesBySchema: 'Ses rôles dans chaque schéma', schemaRolesNode: 'Rôles par schéma', rolesBySchemaHint: 'Dans chaque schéma, les rôles de λORM qu’il a (vue.rôle, une vue sans rôles, ou default : tout). Il travaille avec le premier, par nom, sauf s’il en choisit un autre dans l’onglet du schéma. Sans aucun, rien dans ce schéma.', noRole: 'sans rôle : rien dans ce schéma',
	schemaStage: 'le stage du schéma', stagesHint: 'Aucun : le stage du schéma.', plainRoles: 'Rôles de λORM sans entrée', plainRolesNote: 'Ils travaillent dans le stage du schéma, sans actions ; ajoutez une entrée pour leur donner plus.', roleOfOrmNote: 'Ce que ce rôle lit et écrit (ses entités, lignes et propriétés) est dans le lambdaORM.yaml du schéma ; ici, ce que la gateway lui ajoute. Une entrée d’une vue vaut pour chacun de ses rôles sans entrée propre.',
	viewRole: 'Vue.rôle', stageInUse: 'Stage utilisé', viewAndRole: 'vue {view}, rôle {role}'
}

const it: SecurityTexts = {
	activity: 'Attività', users: 'Utenti', usersNote: 'Gli utenti del gateway: il loro ruolo in ogni schema (uno, un ruolo di λORM: vista.ruolo), i loro ruoli dell’Amministrazione, il loro contesto, la loro password e le loro API key. Un token di un provider di identità porta i suoi (il suo utente non deve essere qui).', newUser: 'Nuovo utente', addUser: '+ Aggiungi un utente', userName: 'Utente',
	security: 'Sicurezza', authorization: 'Autorizzazione', authenticationNote: 'Come si entra: i metodi del gateway, per livello. Le key e le password sono degli utenti; un token porta il suo utente e i suoi ruoli nei suoi claim.',
	adminRoles: 'Ruoli di amministrazione', adminRolesNote: 'Danno le azioni del gateway (non di uno schema): amministrare gli utenti e i ruoli, la sua osservabilità, dove tiene il suo stato, i workspace, le sessioni.',
	actions: 'Azioni', actionsNote: 'Ciò che un ruolo può fare che non è leggere o scrivere un’entità.', gatewayActions: 'Del gateway (ruoli di amministrazione)', schemaActions: 'Di uno schema (ruoli di uno schema)', whoHasIt: 'Ruoli che la hanno', tools: 'Strumenti MCP', toolsNote: 'Ogni strumento dell’MCP di uno schema e di quello di management, i permessi che lo mostrano (uno qualsiasi) e cosa deve dire anche la configurazione. Un agente vede solo quelli che il suo ruolo consente.', server: 'Server', requires: 'Richiede anche', anyCredential: 'Qualsiasi credenziale',
	context: 'Contesto', contextHint: 'uno per riga: variabile: valore (ciò che leggono i readExp e writeExp dei suoi ruoli)',
	password: 'Password', hasPassword: 'ne ha una', newPassword: 'Nuova password', noPassword: 'Senza password',
	keys: 'Chiavi API', keyName: 'Nome della chiave', createKey: 'Crea una chiave', newKey: 'Nuova chiave API', newAdminRole: 'Nuovo ruolo di amministrazione', newSchemaRole: 'Nuovo ruolo in {schema}', keyCreated: 'Il suo valore, solo ora: copialo.', keepKey: 'mantieni',
	edit: 'Modifica', save: 'Salva', remove: 'Rimuovi', revert: 'Torna alla configurazione', reason: 'Perché (facoltativo)', confirmRemove: 'Rimuoverlo?',
	removedNote: 'Rimosso dall’amministrazione: la configurazione lo ha, resta rimosso finché non si torna alla configurazione.',
	fromAgents: 'Degli agenti IA (il gateway)', agentsView: 'La vista degli agenti IA', agentsViewNote: 'I ruoli agents.* (e gli utenti agent-*) sono del gateway, ma ciò che leggono è la vista agents del lambdaORM.yaml, che questo schema non ha: finché non la ha non leggono nulla. Aggiunge tutte le entità, sola lettura, i dati personali mascherati (pii: mask); poi segna i dati personali del dominio con pii.', addAgentsView: 'Aggiungi la vista agents', fromConfig: 'della configurazione', fromState: 'dell’amministrazione', changedBy: 'modificato da {name} · {time}', gone: 'Non è più nel gateway.', none: 'Nessuno ancora.',
	roles: 'Ruoli', rolesNote: 'I ruoli di λORM di questo schema (il suo lambdaORM.yaml dice cosa legge e scrive ciascuno) e ciò che il gateway aggiunge loro: i loro stage, le loro azioni e i loro limiti. I suoi utenti li hanno come {schema}.<vista>.<ruolo>.', newRole: 'Nuovo ruolo', addRole: '+ Aggiungi un ruolo', roleName: 'Ruolo',
	stages: 'Stage', everyStage: 'tutti gli stage (*)',
	permissions: 'Permessi',
	limits: 'Limiti', limitsNote: 'Vuoto: senza limite. Superarlo è un errore, mai un taglio in silenzio. Un utente con più ruoli nello schema ha il valore meno restrittivo di ogni limite; se uno dei suoi ruoli non lo ha, non ha limite.',
	maxTotalRows: 'Righe al massimo con gli include', maxBytes: 'Dimensione massima della risposta', maxQueriesPerMinute: 'Query al minuto, per utente', timeout: 'Tempo massimo di una query', perMinute: '{count} query/min',
	maxRows: 'Righe al massimo', approval: 'Le sue scritture attendono che una persona le approvi',
	owner: 'default (default.owner di λORM): ogni schema lo ha, con tutte le entità, tutti gli stage e tutte le azioni. Non si può modificare.',
	changes: 'Le sue modifiche', jwtClaims: 'il suo utente in {name}, i suoi ruoli in {roles}',
	rolesBySchema: 'I suoi ruoli in ogni schema', schemaRolesNode: 'Ruoli per schema', rolesBySchemaHint: 'In ogni schema, i ruoli di λORM che ha (vista.ruolo, una vista senza ruoli, o default: tutto). Lavora con il primo, per nome, salvo che ne scelga un altro nella scheda dello schema. Senza nessuno, niente in quello schema.', noRole: 'nessun ruolo: niente in questo schema',
	schemaStage: 'lo stage dello schema', stagesHint: 'Nessuno: lo stage dello schema.', plainRoles: 'Ruoli di λORM senza voce', plainRolesNote: 'Lavorano nello stage dello schema, senza azioni; aggiungi una voce per dar loro di più.', roleOfOrmNote: 'Ciò che questo ruolo legge e scrive (le sue entità, righe e proprietà) è nel lambdaORM.yaml dello schema; qui, ciò che il gateway gli aggiunge. Una voce di una vista vale per ogni suo ruolo senza una propria.',
	viewRole: 'Vista.ruolo', stageInUse: 'Stage in uso', viewAndRole: 'vista {view}, ruolo {role}'
}

const de: SecurityTexts = {
	activity: 'Aktivität', users: 'Benutzer', usersNote: 'Die Benutzer des Gateways: ihre Rolle in jedem Schema (eine, eine Rolle von λORM: Sicht.Rolle), ihre Rollen der Verwaltung, ihr Kontext, ihr Passwort und ihre API-Keys. Ein Token eines Identitätsanbieters bringt seine eigenen mit (sein Benutzer muss nicht hier sein).', newUser: 'Neuer Benutzer', addUser: '+ Benutzer hinzufügen', userName: 'Benutzer',
	security: 'Sicherheit', authorization: 'Autorisierung', authenticationNote: 'Wie man hereinkommt: die Methoden des Gateways, nach Ebene. Die Keys und die Passwörter gehören den Benutzern; ein Token bringt seinen Benutzer und seine Rollen in seinen Claims mit.',
	adminRoles: 'Rollen der Administration', adminRolesNote: 'Sie geben die Aktionen des Gateways (nicht eines Schemas): die Benutzer und die Rollen verwalten, seine Beobachtbarkeit, wo es seinen Zustand hält, die Workspaces, die Sitzungen.',
	actions: 'Aktionen', actionsNote: 'Was eine Rolle tun darf, das nicht Lesen oder Schreiben einer Entität ist.', gatewayActions: 'Des Gateways (Rollen der Administration)', schemaActions: 'Eines Schemas (Rollen eines Schemas)', whoHasIt: 'Rollen, die sie haben', tools: 'MCP-Tools', toolsNote: 'Jedes Tool des MCP eines Schemas und des Managements, die Berechtigungen, die es zeigen (eine davon genügt), und was die Konfiguration zusätzlich sagen muss. Ein Agent sieht nur die, die seine Rolle erlaubt.', server: 'Server', requires: 'Braucht auch', anyCredential: 'Jede Anmeldung',
	context: 'Kontext', contextHint: 'eine pro Zeile: Variable: Wert (was die readExp und writeExp seiner Rollen lesen)',
	password: 'Passwort', hasPassword: 'hat eines', newPassword: 'Neues Passwort', noPassword: 'Ohne Passwort',
	keys: 'API-Schlüssel', keyName: 'Name des Schlüssels', createKey: 'Schlüssel erstellen', newKey: 'Neuer API-Schlüssel', newAdminRole: 'Neue Rolle der Administration', newSchemaRole: 'Neue Rolle in {schema}', keyCreated: 'Sein Wert, nur jetzt: kopieren Sie ihn.', keepKey: 'behalten',
	edit: 'Bearbeiten', save: 'Speichern', remove: 'Entfernen', revert: 'Zurück zur Konfiguration', reason: 'Warum (optional)', confirmRemove: 'Entfernen?',
	removedNote: 'Von der Administration entfernt: die Konfiguration hat es, es bleibt entfernt, bis zur Konfiguration zurückgekehrt wird.',
	fromAgents: 'Der KI-Agenten (das Gateway)', agentsView: 'Die Sicht der KI-Agenten', agentsViewNote: 'Die Rollen agents.* (und die Benutzer agent-*) gehören dem Gateway, aber was sie lesen, ist die Sicht agents der lambdaORM.yaml, die dieses Schema nicht hat: bis es sie hat, lesen sie nichts. Sie fügt alle Entitäten hinzu, nur lesend, die personenbezogenen Daten maskiert (pii: mask); danach die personenbezogenen Daten der Domäne mit pii markieren.', addAgentsView: 'Sicht agents hinzufügen', fromConfig: 'der Konfiguration', fromState: 'der Administration', changedBy: 'geändert von {name} · {time}', gone: 'Es ist nicht mehr im Gateway.', none: 'Noch keine.',
	roles: 'Rollen', rolesNote: 'Die Rollen von λORM dieses Schemas (seine lambdaORM.yaml sagt, was jede liest und schreibt) und was das Gateway ihnen hinzufügt: ihre Stages, ihre Aktionen und ihre Grenzen. Seine Benutzer haben sie als {schema}.<Sicht>.<Rolle>.', newRole: 'Neue Rolle', addRole: '+ Rolle hinzufügen', roleName: 'Rolle',
	stages: 'Stages', everyStage: 'alle Stages (*)',
	permissions: 'Berechtigungen',
	limits: 'Limits', limitsNote: 'Leer: kein Limit. Es zu überschreiten ist ein Fehler, nie ein stilles Abschneiden. Ein Benutzer mit mehreren Rollen im Schema hat von jedem Limit den am wenigsten restriktiven Wert; fehlt es in einer seiner Rollen, hat er keins.',
	maxTotalRows: 'Höchstens Zeilen mit den Includes', maxBytes: 'Maximale Größe der Antwort', maxQueriesPerMinute: 'Abfragen pro Minute, je Benutzer', timeout: 'Maximale Dauer einer Abfrage', perMinute: '{count} Abfragen/min',
	maxRows: 'Höchstens Zeilen', approval: 'Seine Schreibvorgänge warten, bis eine Person sie genehmigt',
	owner: 'default (default.owner von λORM): Jedes Schema hat sie, mit allen Entitäten, allen Stages und allen Aktionen. Sie kann nicht geändert werden.',
	changes: 'Seine Änderungen', jwtClaims: 'sein Benutzer in {name}, seine Rollen in {roles}',
	rolesBySchema: 'Seine Rollen in jedem Schema', schemaRolesNode: 'Rollen nach Schema', rolesBySchemaHint: 'In jedem Schema die Rollen von λORM, die es hat (Sicht.Rolle, eine Sicht ohne Rollen oder default: alles). Es arbeitet mit der ersten, nach Name, außer es wählt im Tab des Schemas eine andere. Ohne eine nichts in diesem Schema.', noRole: 'keine Rolle: nichts in diesem Schema',
	schemaStage: 'die Stage des Schemas', stagesHint: 'Keine: die Stage des Schemas.', plainRoles: 'Rollen von λORM ohne Eintrag', plainRolesNote: 'Sie arbeiten in der Stage des Schemas, ohne Aktionen; fügen Sie einen Eintrag hinzu, um ihnen mehr zu geben.', roleOfOrmNote: 'Was diese Rolle liest und schreibt (ihre Entitäten, Zeilen und Eigenschaften), steht in der lambdaORM.yaml des Schemas; hier, was das Gateway ihr hinzufügt. Ein Eintrag einer Sicht gilt für jede ihrer Rollen ohne eigenen.',
	viewRole: 'Sicht.Rolle', stageInUse: 'Stage in Verwendung', viewAndRole: 'Sicht {view}, Rolle {role}'
}

const nl: SecurityTexts = {
	activity: 'Activiteit', users: 'Gebruikers', usersNote: 'De gebruikers van de gateway: hun rol in elk schema (één, een rol van λORM: view.rol), hun rollen van het Beheer, hun context, hun wachtwoord en hun API-keys. Een token van een identiteitsprovider brengt de zijne mee (zijn gebruiker hoeft hier niet te staan).', newUser: 'Nieuwe gebruiker', addUser: '+ Gebruiker toevoegen', userName: 'Gebruiker',
	security: 'Beveiliging', authorization: 'Autorisatie', authenticationNote: 'Hoe men binnenkomt: de methoden van de gateway, per niveau. De keys en de wachtwoorden zijn van de gebruikers; een token brengt zijn gebruiker en zijn rollen in zijn claims mee.',
	adminRoles: 'Rollen van het beheer', adminRolesNote: 'Ze geven de acties van de gateway (niet van een schema): de gebruikers en de rollen beheren, zijn observeerbaarheid, waar hij zijn toestand bewaart, de workspaces, de sessies.',
	actions: 'Acties', actionsNote: 'Wat een rol mag doen dat geen entiteit lezen of schrijven is.', gatewayActions: 'Van de gateway (rollen van het beheer)', schemaActions: 'Van een schema (rollen van een schema)', whoHasIt: 'Rollen die haar hebben', tools: 'MCP-tools', toolsNote: 'Elke tool van de MCP van een schema en van management, de rechten die hem tonen (één ervan volstaat) en wat de configuratie ook moet zeggen. Een agent ziet alleen die zijn rol toestaat.', server: 'Server', requires: 'Heeft ook nodig', anyCredential: 'Elke referentie',
	context: 'Context', contextHint: 'één per regel: variabele: waarde (wat de readExp en writeExp van zijn rollen lezen)',
	password: 'Wachtwoord', hasPassword: 'heeft er een', newPassword: 'Nieuw wachtwoord', noPassword: 'Zonder wachtwoord',
	keys: 'API-sleutels', keyName: 'Naam van de sleutel', createKey: 'Sleutel aanmaken', newKey: 'Nieuwe API-sleutel', newAdminRole: 'Nieuwe rol van het beheer', newSchemaRole: 'Nieuwe rol in {schema}', keyCreated: 'Zijn waarde, alleen nu: kopieer hem.', keepKey: 'behouden',
	edit: 'Bewerken', save: 'Opslaan', remove: 'Verwijderen', revert: 'Terug naar de configuratie', reason: 'Waarom (optioneel)', confirmRemove: 'Verwijderen?',
	removedNote: 'Verwijderd vanuit het beheer: de configuratie heeft het, het blijft verwijderd tot men teruggaat naar de configuratie.',
	fromAgents: 'Van de AI-agenten (de gateway)', agentsView: 'De view van de AI-agenten', agentsViewNote: 'De rollen agents.* (en de gebruikers agent-*) zijn van de gateway, maar wat ze lezen is de view agents van de lambdaORM.yaml, die dit schema niet heeft: tot het die heeft lezen ze niets. Hij voegt alle entiteiten toe, alleen lezen, de persoonsgegevens gemaskeerd (pii: mask); markeer daarna de persoonsgegevens van het domein met pii.', addAgentsView: 'View agents toevoegen', fromConfig: 'van de configuratie', fromState: 'van het beheer', changedBy: 'gewijzigd door {name} · {time}', gone: 'Het staat niet meer in de gateway.', none: 'Nog geen.',
	roles: 'Rollen', rolesNote: 'De rollen van λORM van dit schema (zijn lambdaORM.yaml zegt wat elk leest en schrijft) en wat de gateway eraan toevoegt: hun stages, hun acties en hun limieten. Zijn gebruikers hebben ze als {schema}.<view>.<rol>.', newRole: 'Nieuwe rol', addRole: '+ Rol toevoegen', roleName: 'Rol',
	stages: 'Stages', everyStage: 'alle stages (*)',
	permissions: 'Rechten',
	limits: 'Limieten', limitsNote: 'Leeg: geen limiet. Erover gaan is een fout, nooit een stille afkapping. Een gebruiker met meer rollen in het schema heeft van elke limiet de minst beperkende waarde; ontbreekt die in een van zijn rollen, dan heeft hij geen limiet.',
	maxTotalRows: 'Hoogstens rijen met de includes', maxBytes: 'Grootste antwoord', maxQueriesPerMinute: 'Queries per minuut, per gebruiker', timeout: 'Langste duur van een query', perMinute: '{count} queries/min',
	maxRows: 'Hoogstens rijen', approval: 'Zijn schrijfacties wachten tot een persoon ze goedkeurt',
	owner: 'default (default.owner van λORM): elk schema heeft haar, met alle entiteiten, alle stages en alle acties. Ze kan niet worden gewijzigd.',
	changes: 'Zijn wijzigingen', jwtClaims: 'zijn gebruiker in {name}, zijn rollen in {roles}',
	rolesBySchema: 'Zijn rollen in elk schema', schemaRolesNode: 'Rollen per schema', rolesBySchemaHint: 'In elk schema de rollen van λORM die hij heeft (view.rol, een view zonder rollen, of default: alles). Hij werkt met de eerste, op naam, tenzij hij in het tabblad van het schema een andere kiest. Zonder rol niets in dat schema.', noRole: 'geen rol: niets in dit schema',
	schemaStage: 'de stage van het schema', stagesHint: 'Geen: de stage van het schema.', plainRoles: 'Rollen van λORM zonder item', plainRolesNote: 'Ze werken in de stage van het schema, zonder acties; voeg een item toe om ze meer te geven.', roleOfOrmNote: 'Wat deze rol leest en schrijft (zijn entiteiten, rijen en eigenschappen) staat in de lambdaORM.yaml van het schema; hier, wat de gateway eraan toevoegt. Een item van een view geldt voor elk van haar rollen zonder eigen item.',
	viewRole: 'View.rol', stageInUse: 'Stage in gebruik', viewAndRole: 'view {view}, rol {role}'
}

const ca: SecurityTexts = {
	activity: 'Activitat', users: 'Usuaris', usersNote: 'Els usuaris de la gateway: el seu rol a cada schema (un, un rol de λORM: vista.rol), els seus rols d’Administració, el seu context, la seva contrasenya i les seves API keys. Un token d’un proveïdor d’identitat porta els seus (el seu usuari no cal que sigui aquí).', newUser: 'Nou usuari', addUser: '+ Afegir un usuari', userName: 'Usuari',
	security: 'Seguretat', authorization: 'Autorització', authenticationNote: 'Com s’entra: els mètodes de la gateway, per nivell. Les keys i les contrasenyes són dels usuaris; un token porta el seu usuari i els seus rols als seus claims.',
	adminRoles: 'Rols d’administració', adminRolesNote: 'Donen les accions de la passarel·la (no d’un schema): administrar els usuaris i els rols, la seva observabilitat, on guarda el seu estat, els workspaces, les sessions.',
	actions: 'Accions', actionsNote: 'El que un rol pot fer que no és llegir o escriure una entitat.', gatewayActions: 'De la passarel·la (rols d’administració)', schemaActions: 'D’un schema (rols d’un schema)', whoHasIt: 'Rols que la tenen', tools: 'Eines MCP', toolsNote: 'Cada eina de l’MCP d’un schema i del de management, els permisos que la mostren (qualsevol d’ells) i el que també ha de dir la configuració. Un agent només veu les que el seu rol permet.', server: 'Servidor', requires: 'També necessita', anyCredential: 'Qualsevol credencial',
	context: 'Context', contextHint: 'un per línia: variable: valor (el que llegeixen els readExp i writeExp dels seus rols)',
	password: 'Contrasenya', hasPassword: 'en té una', newPassword: 'Nova contrasenya', noPassword: 'Sense contrasenya',
	keys: 'API keys', keyName: 'Nom de la key', createKey: 'Crear una key', newKey: 'Nova API key', newAdminRole: 'Nou rol d’administració', newSchemaRole: 'Nou rol a {schema}', keyCreated: 'El seu valor, només ara: copia’l.', keepKey: 'conservar',
	edit: 'Editar', save: 'Desar', remove: 'Treure', revert: 'Tornar a la configuració', reason: 'Per què (opcional)', confirmRemove: 'Treure’l?',
	removedNote: 'Tret des de l’administració: la configuració el té, continua tret fins a tornar a la configuració.',
	fromAgents: 'Dels agents d’IA (la passarel·la)', agentsView: 'La vista dels agents d’IA', agentsViewNote: 'Els rols agents.* (i els usuaris agent-*) són de la passarel·la, però el que llegeixen és la vista agents del lambdaORM.yaml, que aquest schema no té: fins que la tingui no llegeixen res. Afegeix totes les entitats, només lectura, les dades personals emmascarades (pii: mask); després marca les dades personals del domini amb pii.', addAgentsView: 'Afegir la vista agents', fromConfig: 'de la configuració', fromState: 'de l’administració', changedBy: 'canviat per {name} · {time}', gone: 'Ja no és a la passarel·la.', none: 'Cap encara.',
	roles: 'Rols', rolesNote: 'Els rols de λORM d’aquest schema (el seu lambdaORM.yaml diu què llegeix i escriu cadascun) i el que la gateway els afegeix: els seus stages, les seves accions i els seus límits. Els seus usuaris els tenen com {schema}.<vista>.<rol>.', newRole: 'Nou rol', addRole: '+ Afegir un rol', roleName: 'Rol',
	stages: 'Stages', everyStage: 'tots els stages (*)',
	permissions: 'Permisos',
	limits: 'Límits', limitsNote: 'Buit: sense límit. Passar-se’n és un error, mai un tall en silenci. Un usuari amb diversos rols a l’schema té el valor menys restrictiu de cada límit; si un dels seus rols no el té, no té límit.',
	maxTotalRows: 'Màxim de files amb els includes', maxBytes: 'Mida màxima de la resposta', maxQueriesPerMinute: 'Consultes per minut, per usuari', timeout: 'Temps màxim d’una consulta', perMinute: '{count} consultes/min',
	maxRows: 'Màxim de files', approval: 'Les seves escriptures esperen que una persona les aprovi',
	owner: 'default (default.owner de λORM): el té tot schema, amb totes les entitats, tots els stages i totes les accions. No es pot canviar.',
	changes: 'Els seus canvis', jwtClaims: 'el seu usuari a {name}, els seus rols a {roles}',
	rolesBySchema: 'Els seus rols a cada schema', schemaRolesNode: 'Rols per schema', rolesBySchemaHint: 'A cada schema, els rols de λORM que té (vista.rol, una vista sense rols, o default: tot). Treballa amb el primer, per nom, tret que en triï un altre a la pestanya del schema. Sense cap, res en aquell schema.', noRole: 'sense rol: res en aquest schema',
	schemaStage: 'l’stage del schema', stagesHint: 'Cap: l’stage del schema.', plainRoles: 'Rols de λORM sense entrada', plainRolesNote: 'Treballen a l’stage del schema, sense accions; afegiu-hi una entrada per donar-los més.', roleOfOrmNote: 'El que aquest rol llegeix i escriu (les seves entitats, files i propietats) és al lambdaORM.yaml del schema; aquí, el que la gateway li afegeix. Una entrada d’una vista val per a cada rol seu sense una de pròpia.',
	viewRole: 'Vista.rol', stageInUse: 'Stage en ús', viewAndRole: 'vista {view}, rol {role}'
}

const gl: SecurityTexts = {
	activity: 'Actividade', users: 'Usuarios', usersNote: 'Os usuarios da gateway: o seu rol en cada schema (un, un rol de λORM: vista.rol), os seus roles da Administración, o seu contexto, o seu contrasinal e as súas API keys. Un token dun provedor de identidade trae os seus (o seu usuario non ten que estar aquí).', newUser: 'Novo usuario', addUser: '+ Engadir un usuario', userName: 'Usuario',
	security: 'Seguridade', authorization: 'Autorización', authenticationNote: 'Como se entra: os métodos da gateway, por nivel. As keys e os contrasinais son dos usuarios; un token trae o seu usuario e os seus roles nos seus claims.',
	adminRoles: 'Roles de administración', adminRolesNote: 'Dan as accións da pasarela (non dun schema): administrar os usuarios e os roles, a súa observabilidade, onde garda o seu estado, os workspaces, as sesións.',
	actions: 'Accións', actionsNote: 'O que un rol pode facer que non é ler ou escribir unha entidade.', gatewayActions: 'Da pasarela (roles de administración)', schemaActions: 'Dun schema (roles dun schema)', whoHasIt: 'Roles que a teñen', tools: 'Ferramentas MCP', toolsNote: 'Cada ferramenta do MCP dun schema e do de management, os permisos que a mostran (calquera deles) e o que ademais ten que dicir a configuración. Un axente só ve as que o seu rol permite.', server: 'Servidor', requires: 'Ademais precisa', anyCredential: 'Calquera credencial',
	context: 'Contexto', contextHint: 'un por liña: variable: valor (o que len os readExp e writeExp dos seus roles)',
	password: 'Contrasinal', hasPassword: 'ten un', newPassword: 'Novo contrasinal', noPassword: 'Sen contrasinal',
	keys: 'API keys', keyName: 'Nome da key', createKey: 'Crear unha key', newKey: 'Nova API key', newAdminRole: 'Novo rol de administración', newSchemaRole: 'Novo rol en {schema}', keyCreated: 'O seu valor, só agora: cópiao.', keepKey: 'conservar',
	edit: 'Editar', save: 'Gardar', remove: 'Quitar', revert: 'Volver á configuración', reason: 'Por que (opcional)', confirmRemove: 'Quitalo?',
	removedNote: 'Quitado desde a administración: a configuración téno, segue quitado ata volver á configuración.',
	fromAgents: 'Dos axentes de IA (a pasarela)', agentsView: 'A vista dos axentes de IA', agentsViewNote: 'Os roles agents.* (e os usuarios agent-*) son da pasarela, pero o que len é a vista agents do lambdaORM.yaml, que este schema non ten: ata que a teña non len nada. Engade todas as entidades, só lectura, os datos persoais enmascarados (pii: mask); despois marca os datos persoais do dominio con pii.', addAgentsView: 'Engadir a vista agents', fromConfig: 'da configuración', fromState: 'da administración', changedBy: 'cambiado por {name} · {time}', gone: 'Xa non está na pasarela.', none: 'Ningún aínda.',
	roles: 'Roles', rolesNote: 'Os roles de λORM deste schema (o seu lambdaORM.yaml di que le e escribe cada un) e o que a gateway lles engade: os seus stages, as súas accións e os seus límites. Os seus usuarios téñenos como {schema}.<vista>.<rol>.', newRole: 'Novo rol', addRole: '+ Engadir un rol', roleName: 'Rol',
	stages: 'Stages', everyStage: 'todos os stages (*)',
	permissions: 'Permisos',
	limits: 'Límites', limitsNote: 'Baleiro: sen límite. Pasarse é un erro, nunca un corte en silencio. Un usuario con varios roles no schema ten o valor menos restritivo de cada límite; se un dos seus roles non o ten, non ten límite.',
	maxTotalRows: 'Máximo de filas cos seus includes', maxBytes: 'Tamaño máximo da resposta', maxQueriesPerMinute: 'Consultas por minuto, por usuario', timeout: 'Tempo máximo dunha consulta', perMinute: '{count} consultas/min',
	maxRows: 'Máximo de filas', approval: 'As súas escrituras agardan que unha persoa as aprobe',
	owner: 'default (default.owner de λORM): teno todo schema, con todas as entidades, todos os stages e todas as accións. Non se pode cambiar.',
	changes: 'Os seus cambios', jwtClaims: 'o seu usuario en {name}, os seus roles en {roles}',
	rolesBySchema: 'Os seus roles en cada schema', schemaRolesNode: 'Roles por schema', rolesBySchemaHint: 'En cada schema, os roles de λORM que ten (vista.rol, unha vista sen roles, ou default: todo). Traballa co primeiro, por nome, salvo que escolla outro na lapela do schema. Sen ningún, nada nese schema.', noRole: 'sen rol: nada neste schema',
	schemaStage: 'o stage do schema', stagesHint: 'Ningún: o stage do schema.', plainRoles: 'Roles de λORM sen entrada', plainRolesNote: 'Traballan no stage do schema, sen accións; engade unha entrada para darlles máis.', roleOfOrmNote: 'O que este rol le e escribe (as súas entidades, filas e propiedades) está no lambdaORM.yaml do schema; aquí, o que a gateway lle engade. Unha entrada dunha vista vale para cada rol seu sen unha propia.',
	viewRole: 'Vista.rol', stageInUse: 'Stage en uso', viewAndRole: 'vista {view}, rol {role}'
}

const eu: SecurityTexts = {
	activity: 'Jarduera', users: 'Erabiltzaileak', usersNote: 'Gatewayaren erabiltzaileak: schema bakoitzean duten rola (bat, λORMren rol bat: ikuspegia.rola), Administrazioko rolak, testuingurua, pasahitza eta API keyak. Identitate-hornitzaile baten token batek bereak dakartza (bere erabiltzaileak ez du hemen egon behar).', newUser: 'Erabiltzaile berria', addUser: '+ Gehitu erabiltzaile bat', userName: 'Erabiltzailea',
	security: 'Segurtasuna', authorization: 'Baimentzea', authenticationNote: 'Nola sartzen den: gatewayaren metodoak, mailaka. Keyak eta pasahitzak erabiltzaileenak dira; token batek bere erabiltzailea eta rolak dakartza bere claimetan.',
	adminRoles: 'Administrazioko rolak', adminRolesNote: 'Pasabidearen ekintzak ematen dituzte (ez schema batenak): erabiltzaileak eta rolak administratu, behagarritasuna, egoera non gordetzen duen, workspaceak, saioak.',
	actions: 'Ekintzak', actionsNote: 'Rol batek egin dezakeena, entitate bat irakurri edo idaztea ez dena.', gatewayActions: 'Pasabidearenak (administrazioko rolak)', schemaActions: 'Schema batenak (schema baten rolak)', whoHasIt: 'Hura duten rolak', tools: 'MCP tresnak', toolsNote: 'Schema baten MCParen eta managementarenaren tresna bakoitza, hura erakusten duten baimenak (edozein) eta konfigurazioak ere esan behar duena. Agente batek bere rolak uzten dituenak bakarrik ikusten ditu.', server: 'Zerbitzaria', requires: 'Hau ere behar du', anyCredential: 'Edozein kredentzial',
	context: 'Testuingurua', contextHint: 'bat lerro bakoitzeko: aldagaia: balioa (bere rolen readExp eta writeExp-ek irakurtzen dutena)',
	password: 'Pasahitza', hasPassword: 'badu bat', newPassword: 'Pasahitz berria', noPassword: 'Pasahitzik gabe',
	keys: 'API gakoak', keyName: 'Gakoaren izena', createKey: 'Sortu gako bat', newKey: 'API gako berria', newAdminRole: 'Administrazioko rol berria', newSchemaRole: 'Rol berria {schema} schemakoa', keyCreated: 'Bere balioa, orain bakarrik: kopiatu.', keepKey: 'gorde',
	edit: 'Editatu', save: 'Gorde', remove: 'Kendu', revert: 'Itzuli konfiguraziora', reason: 'Zergatik (aukerakoa)', confirmRemove: 'Kendu?',
	removedNote: 'Administraziotik kendua: konfigurazioak badu, kenduta jarraitzen du konfiguraziora itzuli arte.',
	fromAgents: 'IA agenteenak (pasabidea)', agentsView: 'IA agenteen ikuspegia', agentsViewNote: 'agents.* rolak (eta agent-* erabiltzaileak) pasabidearenak dira, baina irakurtzen dutena lambdaORM.yaml-eko agents ikuspegia da, schema honek ez duena: izan arte ez dute ezer irakurtzen. Entitate guztiak gehitzen ditu, irakurtzeko soilik, datu pertsonalak ezkutatuta (pii: mask); gero markatu domeinuko datu pertsonalak pii-rekin.', addAgentsView: 'Gehitu agents ikuspegia', fromConfig: 'konfiguraziokoa', fromState: 'administraziokoa', changedBy: '{name}(e)k aldatua · {time}', gone: 'Jada ez dago pasabidean.', none: 'Bat ere ez oraindik.',
	roles: 'Rolak', rolesNote: 'Schema honetako λORMren rolak (bere lambdaORM.yamlak dio bakoitzak zer irakurtzen eta idazten duen) eta gatewayak gehitzen diena: haien stageak, ekintzak eta mugak. Bere erabiltzaileek {schema}.<ikuspegia>.<rola> gisa dituzte.', newRole: 'Rol berria', addRole: '+ Gehitu rol bat', roleName: 'Rola',
	stages: 'Stageak', everyStage: 'stage guztiak (*)',
	permissions: 'Baimenak',
	limits: 'Mugak', limitsNote: 'Hutsik: mugarik gabe. Gainditzea errorea da, inoiz ez isileko mozketa. Schemako hainbat rol dituen erabiltzaileak muga bakoitzaren baliorik ez-murriztaileena du; bere roletako batek ez badu, ez du mugarik.',
	maxTotalRows: 'Gehienezko errenkadak includeekin', maxBytes: 'Erantzunaren gehienezko tamaina', maxQueriesPerMinute: 'Kontsultak minutuko, erabiltzaile bakoitzeko', timeout: 'Kontsulta baten gehienezko denbora', perMinute: '{count} kontsulta/min',
	maxRows: 'Gehienezko errenkadak', approval: 'Bere idazketek pertsona batek onartu arte itxaroten dute',
	owner: 'default (λORMren default.owner): schema orok du, entitate guztiekin, stage guztiekin eta ekintza guztiekin. Ezin da aldatu.',
	changes: 'Bere aldaketak', jwtClaims: 'bere erabiltzailea {name}(e)n, rolak {roles}(e)n',
	rolesBySchema: 'Bere rolak schema bakoitzean', schemaRolesNode: 'Rolak schemaka', rolesBySchemaHint: 'Schema bakoitzean, dituen λORMren rolak (ikuspegia.rola, rolik gabeko ikuspegi bat, edo default: dena). Lehenarekin lan egiten du, izenez, schemaren fitxan beste bat aukeratzen ez badu. Bat ere gabe, ezer ez schema horretan.', noRole: 'rolik ez: ezer ez schema honetan',
	schemaStage: 'schemaren stagea', stagesHint: 'Bat ere ez: schemaren stagea.', plainRoles: 'Sarrerarik gabeko λORMren rolak', plainRolesNote: 'Schemaren stagean lan egiten dute, ekintzarik gabe; gehitu sarrera bat gehiago emateko.', roleOfOrmNote: 'Rol honek irakurtzen eta idazten duena (bere entitateak, errenkadak eta propietateak) schemaren lambdaORM.yamlean dago; hemen, gatewayak gehitzen diona. Ikuspegi baten sarrerak balio du berea ez duen bere rol bakoitzarentzat.',
	viewRole: 'Ikuspegia.rola', stageInUse: 'Erabiltzen den stagea', viewAndRole: 'ikuspegia {view}, rola {role}'
}

const TEXTS: Record<Locale, SecurityTexts> = { en, es, pt, fr, it, de, nl, ca, gl, eu }

export const securityTextsOf = (locale: Locale): SecurityTexts => TEXTS[locale] ?? en
