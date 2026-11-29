import type { Locale } from '@lambdaorm/ui'

/**
 * The texts of the security of a gateway (docs/DATA_GATEWAY_AUTHORIZATION.md §8.1): its users, its roles of the
 * administration and, by schema, its roles and permissions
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
	viewsByRole: string
	view: string
	noView: string
	schemaRoles: string
	adminRoles: string
	adminRolesNote: string
	actions: string
	actionsNote: string
	gatewayActions: string
	schemaActions: string
	whoHasIt: string
	context: string
	contextHint: string
	password: string
	hasPassword: string
	newPassword: string
	noPassword: string
	keys: string
	keyName: string
	createKey: string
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
	permissionsNote: string
	newPermission: string
	addPermission: string
	permissionName: string
	maxRows: string
	approval: string
	owner: string
	entity: string
	read: string
	write: string
	relations: string
	relationsHint: string
	everyEntity: string
	addPattern: string
	patternHint: string
	changes: string
	jwtClaims: string
}

const en: SecurityTexts = {
	activity: 'Activity', users: 'Users', usersNote: 'The users of the gateway: their view and their roles in each schema, their roles of the administration, their context, their password and their API keys. A token of an identity provider brings its own (its user need not be here).', newUser: 'New user', addUser: '+ Add a user', userName: 'User',
	security: 'Security', authorization: 'Authorization', authenticationNote: 'How one comes in: the methods of the gateway, by level. The keys and the passwords are of the users; a token brings its user, its views and its roles in its claims.',
	viewsByRole: 'By schema: its view and its roles', view: 'View', noView: 'no view: nothing in this schema', schemaRoles: 'Roles of the schema',
	adminRoles: 'Roles of the administration', adminRolesNote: 'They give the actions of the gateway (not of a schema): administer the users and the roles, its observability, where it keeps its state, the workspaces, the sessions.',
	actions: 'Actions', actionsNote: 'What a role may do that is not reading or writing an entity.', gatewayActions: 'Of the gateway (roles of the administration)', schemaActions: 'Of a schema (roles of a schema)', whoHasIt: 'Roles that have it',
	context: 'Context', contextHint: 'one by line: variable: value (what the row filters of its views read)',
	password: 'Password', hasPassword: 'it has one', newPassword: 'New password', noPassword: 'Without a password',
	keys: 'API keys', keyName: 'Name of the key', createKey: 'Create a key', keyCreated: 'Its value, shown only now: copy it.', keepKey: 'keep',
	edit: 'Edit', save: 'Save', remove: 'Remove', revert: 'Back to the configuration', reason: 'Why (optional)', confirmRemove: 'Remove it?',
	removedNote: 'Removed from the administration: the configuration has it, it stays removed until it goes back to the configuration.',
	fromConfig: 'of the configuration', fromState: 'of the administration', changedBy: 'changed by {name} · {time}', gone: 'It is no longer in the gateway.', none: 'None yet.',
	roles: 'Roles', rolesNote: 'The roles of this schema: where they work (their stages), what they may read and write (their permissions) and their actions. Its users have them as {schema}.<role>.', newRole: 'New role', addRole: '+ Add a role', roleName: 'Role',
	stages: 'Stages', everyStage: 'every stage (*)',
	permissions: 'Permissions', permissionsNote: 'By entity, what a permission gives: to read it, to write it and, with Relations, the same to its children. * every entity; customer*, *detail, *stage*: those that match.', newPermission: 'New permission', addPermission: '+ Add a permission', permissionName: 'Permission',
	maxRows: 'Most rows', approval: 'Its writes wait for a person to approve them',
	owner: 'Every schema has it: every entity to read and to write, every stage, every action. It can’t be changed.',
	entity: 'Entity', read: 'Read', write: 'Write', relations: 'Relations', relationsHint: 'also its children', everyEntity: 'every entity', addPattern: 'Add an entity or a pattern', patternHint: 'customer*, *detail, *stage*',
	changes: 'Its changes', jwtClaims: 'its user in {name}, its views in {views}, its roles in {roles}'
}

const es: SecurityTexts = {
	activity: 'Actividad', users: 'Usuarios', usersNote: 'Los usuarios de la gateway: su vista y sus roles en cada schema, sus roles de administración, su contexto, su contraseña y sus API keys. Un token de un proveedor de identidad trae los suyos (su usuario no necesita estar acá).', newUser: 'Nuevo usuario', addUser: '+ Agregar un usuario', userName: 'Usuario',
	security: 'Seguridad', authorization: 'Autorización', authenticationNote: 'Cómo se entra: los métodos de la gateway, por nivel. Las keys y las contraseñas son de los usuarios; un token trae su usuario, sus vistas y sus roles en sus claims.',
	viewsByRole: 'Por schema: su vista y sus roles', view: 'Vista', noView: 'sin vista: nada en este schema', schemaRoles: 'Roles del schema',
	adminRoles: 'Roles de administración', adminRolesNote: 'Dan las acciones de la gateway (no de un schema): administrar los usuarios y los roles, su observabilidad, dónde guarda su estado, los workspaces, las sesiones.',
	actions: 'Acciones', actionsNote: 'Lo que un rol puede hacer que no es leer o escribir una entidad.', gatewayActions: 'De la gateway (roles de administración)', schemaActions: 'De un schema (roles de un schema)', whoHasIt: 'Roles que la tienen',
	context: 'Contexto', contextHint: 'una por línea: variable: valor (lo que leen los filtros de fila de sus vistas)',
	password: 'Contraseña', hasPassword: 'tiene una', newPassword: 'Nueva contraseña', noPassword: 'Sin contraseña',
	keys: 'API keys', keyName: 'Nombre de la key', createKey: 'Crear una key', keyCreated: 'Su valor, solo ahora: copialo.', keepKey: 'conservar',
	edit: 'Editar', save: 'Guardar', remove: 'Quitar', revert: 'Volver a la configuración', reason: 'Por qué (opcional)', confirmRemove: '¿Quitarlo?',
	removedNote: 'Quitado desde la administración: la configuración lo tiene, sigue quitado hasta volver a la configuración.',
	fromConfig: 'de la configuración', fromState: 'de la administración', changedBy: 'cambiado por {name} · {time}', gone: 'Ya no está en la gateway.', none: 'Ninguno todavía.',
	roles: 'Roles', rolesNote: 'Los roles de este schema: dónde trabajan (sus stages), qué pueden leer y escribir (sus permisos) y sus acciones. Sus usuarios los tienen como {schema}.<rol>.', newRole: 'Nuevo rol', addRole: '+ Agregar un rol', roleName: 'Rol',
	stages: 'Stages', everyStage: 'todos los stages (*)',
	permissions: 'Permisos', permissionsNote: 'Por entidad, lo que da un permiso: leerla, escribirla y, con Relaciones, lo mismo a sus hijas. * todas las entidades; customer*, *detail, *stage*: las que coinciden.', newPermission: 'Nuevo permiso', addPermission: '+ Agregar un permiso', permissionName: 'Permiso',
	maxRows: 'Máximo de filas', approval: 'Sus escrituras esperan que una persona las apruebe',
	owner: 'Lo tiene todo schema: todas las entidades en lectura y escritura, todos los stages, todas las acciones. No se puede cambiar.',
	entity: 'Entidad', read: 'Lectura', write: 'Escritura', relations: 'Relaciones', relationsHint: 'también sus hijas', everyEntity: 'todas las entidades', addPattern: 'Agregar una entidad o un patrón', patternHint: 'customer*, *detail, *stage*',
	changes: 'Sus cambios', jwtClaims: 'su usuario en {name}, sus vistas en {views}, sus roles en {roles}'
}

const pt: SecurityTexts = {
	activity: 'Atividade', users: 'Usuários', usersNote: 'Os usuários do gateway: sua visão e seus papéis em cada schema, seus papéis de administração, seu contexto, sua senha e suas API keys. Um token de um provedor de identidade traz os seus (seu usuário não precisa estar aqui).', newUser: 'Novo usuário', addUser: '+ Adicionar um usuário', userName: 'Usuário',
	security: 'Segurança', authorization: 'Autorização', authenticationNote: 'Como se entra: os métodos do gateway, por nível. As keys e as senhas são dos usuários; um token traz seu usuário, suas visões e seus papéis em suas claims.',
	viewsByRole: 'Por schema: sua visão e seus papéis', view: 'Visão', noView: 'sem visão: nada neste schema', schemaRoles: 'Papéis do schema',
	adminRoles: 'Papéis de administração', adminRolesNote: 'Dão as ações do gateway (não de um schema): administrar os usuários e os papéis, sua observabilidade, onde guarda seu estado, os workspaces, as sessões.',
	actions: 'Ações', actionsNote: 'O que um papel pode fazer que não é ler ou escrever uma entidade.', gatewayActions: 'Do gateway (papéis de administração)', schemaActions: 'De um schema (papéis de um schema)', whoHasIt: 'Papéis que a têm',
	context: 'Contexto', contextHint: 'uma por linha: variável: valor (o que os filtros de linha de suas visões leem)',
	password: 'Senha', hasPassword: 'tem uma', newPassword: 'Nova senha', noPassword: 'Sem senha',
	keys: 'API keys', keyName: 'Nome da key', createKey: 'Criar uma key', keyCreated: 'Seu valor, só agora: copie-o.', keepKey: 'manter',
	edit: 'Editar', save: 'Salvar', remove: 'Remover', revert: 'Voltar à configuração', reason: 'Por quê (opcional)', confirmRemove: 'Remover?',
	removedNote: 'Removido pela administração: a configuração o tem, continua removido até voltar à configuração.',
	fromConfig: 'da configuração', fromState: 'da administração', changedBy: 'alterado por {name} · {time}', gone: 'Já não está no gateway.', none: 'Nenhum ainda.',
	roles: 'Papéis', rolesNote: 'Os papéis deste schema: onde trabalham (seus stages), o que podem ler e escrever (suas permissões) e suas ações. Seus usuários os têm como {schema}.<papel>.', newRole: 'Novo papel', addRole: '+ Adicionar um papel', roleName: 'Papel',
	stages: 'Stages', everyStage: 'todos os stages (*)',
	permissions: 'Permissões', permissionsNote: 'Por entidade, o que uma permissão dá: lê-la, escrevê-la e, com Relações, o mesmo às suas filhas. * todas as entidades; customer*, *detail, *stage*: as que coincidem.', newPermission: 'Nova permissão', addPermission: '+ Adicionar uma permissão', permissionName: 'Permissão',
	maxRows: 'Máximo de linhas', approval: 'Suas escritas esperam que uma pessoa as aprove',
	owner: 'Todo schema o tem: todas as entidades em leitura e escrita, todos os stages, todas as ações. Não pode ser alterado.',
	entity: 'Entidade', read: 'Leitura', write: 'Escrita', relations: 'Relações', relationsHint: 'também suas filhas', everyEntity: 'todas as entidades', addPattern: 'Adicionar uma entidade ou um padrão', patternHint: 'customer*, *detail, *stage*',
	changes: 'Suas alterações', jwtClaims: 'seu usuário em {name}, suas visões em {views}, seus papéis em {roles}'
}

const fr: SecurityTexts = {
	activity: 'Activité', users: 'Utilisateurs', usersNote: 'Les utilisateurs de la passerelle : leur vue et leurs rôles dans chaque schéma, leurs rôles d’administration, leur contexte, leur mot de passe et leurs clés d’API. Un jeton d’un fournisseur d’identité apporte les siens (son utilisateur n’a pas besoin d’être ici).', newUser: 'Nouvel utilisateur', addUser: '+ Ajouter un utilisateur', userName: 'Utilisateur',
	security: 'Sécurité', authorization: 'Autorisation', authenticationNote: 'Comment on entre : les méthodes de la passerelle, par niveau. Les clés et les mots de passe sont aux utilisateurs ; un jeton apporte son utilisateur, ses vues et ses rôles dans ses claims.',
	viewsByRole: 'Par schéma : sa vue et ses rôles', view: 'Vue', noView: 'sans vue : rien dans ce schéma', schemaRoles: 'Rôles du schéma',
	adminRoles: 'Rôles d’administration', adminRolesNote: 'Ils donnent les actions de la passerelle (pas d’un schéma) : administrer les utilisateurs et les rôles, son observabilité, où elle garde son état, les workspaces, les sessions.',
	actions: 'Actions', actionsNote: 'Ce qu’un rôle peut faire qui n’est pas lire ou écrire une entité.', gatewayActions: 'De la passerelle (rôles d’administration)', schemaActions: 'D’un schéma (rôles d’un schéma)', whoHasIt: 'Rôles qui l’ont',
	context: 'Contexte', contextHint: 'une par ligne : variable : valeur (ce que lisent les filtres de lignes de ses vues)',
	password: 'Mot de passe', hasPassword: 'il en a un', newPassword: 'Nouveau mot de passe', noPassword: 'Sans mot de passe',
	keys: 'Clés d’API', keyName: 'Nom de la clé', createKey: 'Créer une clé', keyCreated: 'Sa valeur, seulement maintenant : copiez-la.', keepKey: 'garder',
	edit: 'Modifier', save: 'Enregistrer', remove: 'Supprimer', revert: 'Revenir à la configuration', reason: 'Pourquoi (facultatif)', confirmRemove: 'Le supprimer ?',
	removedNote: 'Supprimé depuis l’administration : la configuration l’a, il reste supprimé jusqu’au retour à la configuration.',
	fromConfig: 'de la configuration', fromState: 'de l’administration', changedBy: 'modifié par {name} · {time}', gone: 'Il n’est plus dans la passerelle.', none: 'Aucun pour l’instant.',
	roles: 'Rôles', rolesNote: 'Les rôles de ce schéma : où ils travaillent (leurs stages), ce qu’ils peuvent lire et écrire (leurs permissions) et leurs actions. Ses utilisateurs les ont comme {schema}.<rôle>.', newRole: 'Nouveau rôle', addRole: '+ Ajouter un rôle', roleName: 'Rôle',
	stages: 'Stages', everyStage: 'tous les stages (*)',
	permissions: 'Permissions', permissionsNote: 'Par entité, ce que donne une permission : la lire, l’écrire et, avec Relations, de même pour ses enfants. * toutes les entités ; customer*, *detail, *stage* : celles qui correspondent.', newPermission: 'Nouvelle permission', addPermission: '+ Ajouter une permission', permissionName: 'Permission',
	maxRows: 'Lignes au plus', approval: 'Ses écritures attendent qu’une personne les approuve',
	owner: 'Tout schéma l’a : toutes les entités en lecture et en écriture, tous les stages, toutes les actions. Il ne peut pas être modifié.',
	entity: 'Entité', read: 'Lecture', write: 'Écriture', relations: 'Relations', relationsHint: 'aussi ses enfants', everyEntity: 'toutes les entités', addPattern: 'Ajouter une entité ou un motif', patternHint: 'customer*, *detail, *stage*',
	changes: 'Ses modifications', jwtClaims: 'son utilisateur dans {name}, ses vues dans {views}, ses rôles dans {roles}'
}

const it: SecurityTexts = {
	activity: 'Attività', users: 'Utenti', usersNote: 'Gli utenti del gateway: la loro vista e i loro ruoli in ogni schema, i loro ruoli di amministrazione, il loro contesto, la loro password e le loro chiavi API. Un token di un provider di identità porta i suoi (il suo utente non deve essere qui).', newUser: 'Nuovo utente', addUser: '+ Aggiungi un utente', userName: 'Utente',
	security: 'Sicurezza', authorization: 'Autorizzazione', authenticationNote: 'Come si entra: i metodi del gateway, per livello. Le chiavi e le password sono degli utenti; un token porta il suo utente, le sue viste e i suoi ruoli nei suoi claim.',
	viewsByRole: 'Per schema: la sua vista e i suoi ruoli', view: 'Vista', noView: 'senza vista: niente in questo schema', schemaRoles: 'Ruoli dello schema',
	adminRoles: 'Ruoli di amministrazione', adminRolesNote: 'Danno le azioni del gateway (non di uno schema): amministrare gli utenti e i ruoli, la sua osservabilità, dove tiene il suo stato, i workspace, le sessioni.',
	actions: 'Azioni', actionsNote: 'Ciò che un ruolo può fare che non è leggere o scrivere un’entità.', gatewayActions: 'Del gateway (ruoli di amministrazione)', schemaActions: 'Di uno schema (ruoli di uno schema)', whoHasIt: 'Ruoli che la hanno',
	context: 'Contesto', contextHint: 'una per riga: variabile: valore (ciò che leggono i filtri di riga delle sue viste)',
	password: 'Password', hasPassword: 'ne ha una', newPassword: 'Nuova password', noPassword: 'Senza password',
	keys: 'Chiavi API', keyName: 'Nome della chiave', createKey: 'Crea una chiave', keyCreated: 'Il suo valore, solo ora: copialo.', keepKey: 'mantieni',
	edit: 'Modifica', save: 'Salva', remove: 'Rimuovi', revert: 'Torna alla configurazione', reason: 'Perché (facoltativo)', confirmRemove: 'Rimuoverlo?',
	removedNote: 'Rimosso dall’amministrazione: la configurazione lo ha, resta rimosso finché non si torna alla configurazione.',
	fromConfig: 'della configurazione', fromState: 'dell’amministrazione', changedBy: 'modificato da {name} · {time}', gone: 'Non è più nel gateway.', none: 'Nessuno ancora.',
	roles: 'Ruoli', rolesNote: 'I ruoli di questo schema: dove lavorano (i loro stage), cosa possono leggere e scrivere (i loro permessi) e le loro azioni. I suoi utenti li hanno come {schema}.<ruolo>.', newRole: 'Nuovo ruolo', addRole: '+ Aggiungi un ruolo', roleName: 'Ruolo',
	stages: 'Stage', everyStage: 'tutti gli stage (*)',
	permissions: 'Permessi', permissionsNote: 'Per entità, ciò che dà un permesso: leggerla, scriverla e, con Relazioni, lo stesso alle sue figlie. * tutte le entità; customer*, *detail, *stage*: quelle che corrispondono.', newPermission: 'Nuovo permesso', addPermission: '+ Aggiungi un permesso', permissionName: 'Permesso',
	maxRows: 'Righe al massimo', approval: 'Le sue scritture attendono che una persona le approvi',
	owner: 'Ogni schema lo ha: tutte le entità in lettura e scrittura, tutti gli stage, tutte le azioni. Non si può modificare.',
	entity: 'Entità', read: 'Lettura', write: 'Scrittura', relations: 'Relazioni', relationsHint: 'anche le sue figlie', everyEntity: 'tutte le entità', addPattern: 'Aggiungi un’entità o un modello', patternHint: 'customer*, *detail, *stage*',
	changes: 'Le sue modifiche', jwtClaims: 'il suo utente in {name}, le sue viste in {views}, i suoi ruoli in {roles}'
}

const de: SecurityTexts = {
	activity: 'Aktivität', users: 'Benutzer', usersNote: 'Die Benutzer des Gateways: ihre Ansicht und ihre Rollen in jedem Schema, ihre Rollen der Administration, ihr Kontext, ihr Passwort und ihre API-Schlüssel. Ein Token eines Identitätsanbieters bringt seine eigenen mit (sein Benutzer muss nicht hier sein).', newUser: 'Neuer Benutzer', addUser: '+ Benutzer hinzufügen', userName: 'Benutzer',
	security: 'Sicherheit', authorization: 'Autorisierung', authenticationNote: 'Wie man hineinkommt: die Methoden des Gateways, nach Ebene. Die Schlüssel und die Passwörter gehören den Benutzern; ein Token bringt seinen Benutzer, seine Ansichten und seine Rollen in seinen Claims mit.',
	viewsByRole: 'Pro Schema: seine Ansicht und seine Rollen', view: 'Ansicht', noView: 'keine Ansicht: nichts in diesem Schema', schemaRoles: 'Rollen des Schemas',
	adminRoles: 'Rollen der Administration', adminRolesNote: 'Sie geben die Aktionen des Gateways (nicht eines Schemas): die Benutzer und die Rollen verwalten, seine Beobachtbarkeit, wo es seinen Zustand hält, die Workspaces, die Sitzungen.',
	actions: 'Aktionen', actionsNote: 'Was eine Rolle tun darf, das nicht Lesen oder Schreiben einer Entität ist.', gatewayActions: 'Des Gateways (Rollen der Administration)', schemaActions: 'Eines Schemas (Rollen eines Schemas)', whoHasIt: 'Rollen, die sie haben',
	context: 'Kontext', contextHint: 'eine pro Zeile: Variable: Wert (was die Zeilenfilter seiner Ansichten lesen)',
	password: 'Passwort', hasPassword: 'hat eines', newPassword: 'Neues Passwort', noPassword: 'Ohne Passwort',
	keys: 'API-Schlüssel', keyName: 'Name des Schlüssels', createKey: 'Schlüssel erstellen', keyCreated: 'Sein Wert, nur jetzt: kopieren Sie ihn.', keepKey: 'behalten',
	edit: 'Bearbeiten', save: 'Speichern', remove: 'Entfernen', revert: 'Zurück zur Konfiguration', reason: 'Warum (optional)', confirmRemove: 'Entfernen?',
	removedNote: 'Von der Administration entfernt: die Konfiguration hat es, es bleibt entfernt, bis zur Konfiguration zurückgekehrt wird.',
	fromConfig: 'der Konfiguration', fromState: 'der Administration', changedBy: 'geändert von {name} · {time}', gone: 'Es ist nicht mehr im Gateway.', none: 'Noch keine.',
	roles: 'Rollen', rolesNote: 'Die Rollen dieses Schemas: wo sie arbeiten (ihre Stages), was sie lesen und schreiben dürfen (ihre Berechtigungen) und ihre Aktionen. Seine Benutzer haben sie als {schema}.<Rolle>.', newRole: 'Neue Rolle', addRole: '+ Rolle hinzufügen', roleName: 'Rolle',
	stages: 'Stages', everyStage: 'alle Stages (*)',
	permissions: 'Berechtigungen', permissionsNote: 'Pro Entität, was eine Berechtigung gibt: sie lesen, sie schreiben und, mit Beziehungen, dasselbe für ihre Kinder. * alle Entitäten; customer*, *detail, *stage*: die passenden.', newPermission: 'Neue Berechtigung', addPermission: '+ Berechtigung hinzufügen', permissionName: 'Berechtigung',
	maxRows: 'Höchstens Zeilen', approval: 'Seine Schreibvorgänge warten, bis eine Person sie genehmigt',
	owner: 'Jedes Schema hat sie: alle Entitäten zum Lesen und Schreiben, alle Stages, alle Aktionen. Sie kann nicht geändert werden.',
	entity: 'Entität', read: 'Lesen', write: 'Schreiben', relations: 'Beziehungen', relationsHint: 'auch ihre Kinder', everyEntity: 'alle Entitäten', addPattern: 'Entität oder Muster hinzufügen', patternHint: 'customer*, *detail, *stage*',
	changes: 'Seine Änderungen', jwtClaims: 'sein Benutzer in {name}, seine Ansichten in {views}, seine Rollen in {roles}'
}

const nl: SecurityTexts = {
	activity: 'Activiteit', users: 'Gebruikers', usersNote: 'De gebruikers van de gateway: hun weergave en hun rollen in elk schema, hun rollen van het beheer, hun context, hun wachtwoord en hun API-sleutels. Een token van een identiteitsprovider brengt de zijne mee (zijn gebruiker hoeft hier niet te staan).', newUser: 'Nieuwe gebruiker', addUser: '+ Gebruiker toevoegen', userName: 'Gebruiker',
	security: 'Beveiliging', authorization: 'Autorisatie', authenticationNote: 'Hoe men binnenkomt: de methoden van de gateway, per niveau. De sleutels en de wachtwoorden zijn van de gebruikers; een token brengt zijn gebruiker, zijn weergaven en zijn rollen in zijn claims mee.',
	viewsByRole: 'Per schema: zijn weergave en zijn rollen', view: 'Weergave', noView: 'geen weergave: niets in dit schema', schemaRoles: 'Rollen van het schema',
	adminRoles: 'Rollen van het beheer', adminRolesNote: 'Ze geven de acties van de gateway (niet van een schema): de gebruikers en de rollen beheren, zijn observeerbaarheid, waar hij zijn toestand bewaart, de workspaces, de sessies.',
	actions: 'Acties', actionsNote: 'Wat een rol mag doen dat geen entiteit lezen of schrijven is.', gatewayActions: 'Van de gateway (rollen van het beheer)', schemaActions: 'Van een schema (rollen van een schema)', whoHasIt: 'Rollen die haar hebben',
	context: 'Context', contextHint: 'één per regel: variabele: waarde (wat de rijfilters van zijn weergaven lezen)',
	password: 'Wachtwoord', hasPassword: 'heeft er een', newPassword: 'Nieuw wachtwoord', noPassword: 'Zonder wachtwoord',
	keys: 'API-sleutels', keyName: 'Naam van de sleutel', createKey: 'Sleutel aanmaken', keyCreated: 'Zijn waarde, alleen nu: kopieer hem.', keepKey: 'behouden',
	edit: 'Bewerken', save: 'Opslaan', remove: 'Verwijderen', revert: 'Terug naar de configuratie', reason: 'Waarom (optioneel)', confirmRemove: 'Verwijderen?',
	removedNote: 'Verwijderd vanuit het beheer: de configuratie heeft het, het blijft verwijderd tot men teruggaat naar de configuratie.',
	fromConfig: 'van de configuratie', fromState: 'van het beheer', changedBy: 'gewijzigd door {name} · {time}', gone: 'Het staat niet meer in de gateway.', none: 'Nog geen.',
	roles: 'Rollen', rolesNote: 'De rollen van dit schema: waar ze werken (hun stages), wat ze mogen lezen en schrijven (hun rechten) en hun acties. Zijn gebruikers hebben ze als {schema}.<rol>.', newRole: 'Nieuwe rol', addRole: '+ Rol toevoegen', roleName: 'Rol',
	stages: 'Stages', everyStage: 'alle stages (*)',
	permissions: 'Rechten', permissionsNote: 'Per entiteit, wat een recht geeft: haar lezen, haar schrijven en, met Relaties, hetzelfde voor haar kinderen. * alle entiteiten; customer*, *detail, *stage*: die overeenkomen.', newPermission: 'Nieuw recht', addPermission: '+ Recht toevoegen', permissionName: 'Recht',
	maxRows: 'Hoogstens rijen', approval: 'Zijn schrijfacties wachten tot een persoon ze goedkeurt',
	owner: 'Elk schema heeft haar: alle entiteiten om te lezen en te schrijven, alle stages, alle acties. Ze kan niet worden gewijzigd.',
	entity: 'Entiteit', read: 'Lezen', write: 'Schrijven', relations: 'Relaties', relationsHint: 'ook haar kinderen', everyEntity: 'alle entiteiten', addPattern: 'Entiteit of patroon toevoegen', patternHint: 'customer*, *detail, *stage*',
	changes: 'Zijn wijzigingen', jwtClaims: 'zijn gebruiker in {name}, zijn weergaven in {views}, zijn rollen in {roles}'
}

const ca: SecurityTexts = {
	activity: 'Activitat', users: 'Usuaris', usersNote: 'Els usuaris de la passarel·la: la seva vista i els seus rols a cada schema, els seus rols d’administració, el seu context, la seva contrasenya i les seves API keys. Un token d’un proveïdor d’identitat porta els seus (el seu usuari no cal que sigui aquí).', newUser: 'Nou usuari', addUser: '+ Afegir un usuari', userName: 'Usuari',
	security: 'Seguretat', authorization: 'Autorització', authenticationNote: 'Com s’hi entra: els mètodes de la passarel·la, per nivell. Les keys i les contrasenyes són dels usuaris; un token porta el seu usuari, les seves vistes i els seus rols als seus claims.',
	viewsByRole: 'Per schema: la seva vista i els seus rols', view: 'Vista', noView: 'sense vista: res en aquest schema', schemaRoles: 'Rols del schema',
	adminRoles: 'Rols d’administració', adminRolesNote: 'Donen les accions de la passarel·la (no d’un schema): administrar els usuaris i els rols, la seva observabilitat, on guarda el seu estat, els workspaces, les sessions.',
	actions: 'Accions', actionsNote: 'El que un rol pot fer que no és llegir o escriure una entitat.', gatewayActions: 'De la passarel·la (rols d’administració)', schemaActions: 'D’un schema (rols d’un schema)', whoHasIt: 'Rols que la tenen',
	context: 'Context', contextHint: 'una per línia: variable: valor (el que llegeixen els filtres de fila de les seves vistes)',
	password: 'Contrasenya', hasPassword: 'en té una', newPassword: 'Nova contrasenya', noPassword: 'Sense contrasenya',
	keys: 'API keys', keyName: 'Nom de la key', createKey: 'Crear una key', keyCreated: 'El seu valor, només ara: copia’l.', keepKey: 'conservar',
	edit: 'Editar', save: 'Desar', remove: 'Treure', revert: 'Tornar a la configuració', reason: 'Per què (opcional)', confirmRemove: 'Treure’l?',
	removedNote: 'Tret des de l’administració: la configuració el té, continua tret fins a tornar a la configuració.',
	fromConfig: 'de la configuració', fromState: 'de l’administració', changedBy: 'canviat per {name} · {time}', gone: 'Ja no és a la passarel·la.', none: 'Cap encara.',
	roles: 'Rols', rolesNote: 'Els rols d’aquest schema: on treballen (els seus stages), què poden llegir i escriure (els seus permisos) i les seves accions. Els seus usuaris els tenen com {schema}.<rol>.', newRole: 'Nou rol', addRole: '+ Afegir un rol', roleName: 'Rol',
	stages: 'Stages', everyStage: 'tots els stages (*)',
	permissions: 'Permisos', permissionsNote: 'Per entitat, el que dona un permís: llegir-la, escriure-la i, amb Relacions, el mateix a les seves filles. * totes les entitats; customer*, *detail, *stage*: les que coincideixen.', newPermission: 'Nou permís', addPermission: '+ Afegir un permís', permissionName: 'Permís',
	maxRows: 'Màxim de files', approval: 'Les seves escriptures esperen que una persona les aprovi',
	owner: 'El té tot schema: totes les entitats en lectura i escriptura, tots els stages, totes les accions. No es pot canviar.',
	entity: 'Entitat', read: 'Lectura', write: 'Escriptura', relations: 'Relacions', relationsHint: 'també les seves filles', everyEntity: 'totes les entitats', addPattern: 'Afegir una entitat o un patró', patternHint: 'customer*, *detail, *stage*',
	changes: 'Els seus canvis', jwtClaims: 'el seu usuari a {name}, les seves vistes a {views}, els seus rols a {roles}'
}

const gl: SecurityTexts = {
	activity: 'Actividade', users: 'Usuarios', usersNote: 'Os usuarios da pasarela: a súa vista e os seus roles en cada schema, os seus roles de administración, o seu contexto, o seu contrasinal e as súas API keys. Un token dun provedor de identidade trae os seus (o seu usuario non precisa estar aquí).', newUser: 'Novo usuario', addUser: '+ Engadir un usuario', userName: 'Usuario',
	security: 'Seguridade', authorization: 'Autorización', authenticationNote: 'Como se entra: os métodos da pasarela, por nivel. As keys e os contrasinais son dos usuarios; un token trae o seu usuario, as súas vistas e os seus roles nos seus claims.',
	viewsByRole: 'Por schema: a súa vista e os seus roles', view: 'Vista', noView: 'sen vista: nada neste schema', schemaRoles: 'Roles do schema',
	adminRoles: 'Roles de administración', adminRolesNote: 'Dan as accións da pasarela (non dun schema): administrar os usuarios e os roles, a súa observabilidade, onde garda o seu estado, os workspaces, as sesións.',
	actions: 'Accións', actionsNote: 'O que un rol pode facer que non é ler ou escribir unha entidade.', gatewayActions: 'Da pasarela (roles de administración)', schemaActions: 'Dun schema (roles dun schema)', whoHasIt: 'Roles que a teñen',
	context: 'Contexto', contextHint: 'unha por liña: variable: valor (o que len os filtros de fila das súas vistas)',
	password: 'Contrasinal', hasPassword: 'ten un', newPassword: 'Novo contrasinal', noPassword: 'Sen contrasinal',
	keys: 'API keys', keyName: 'Nome da key', createKey: 'Crear unha key', keyCreated: 'O seu valor, só agora: cópiao.', keepKey: 'conservar',
	edit: 'Editar', save: 'Gardar', remove: 'Quitar', revert: 'Volver á configuración', reason: 'Por que (opcional)', confirmRemove: 'Quitalo?',
	removedNote: 'Quitado desde a administración: a configuración téno, segue quitado ata volver á configuración.',
	fromConfig: 'da configuración', fromState: 'da administración', changedBy: 'cambiado por {name} · {time}', gone: 'Xa non está na pasarela.', none: 'Ningún aínda.',
	roles: 'Roles', rolesNote: 'Os roles deste schema: onde traballan (os seus stages), que poden ler e escribir (os seus permisos) e as súas accións. Os seus usuarios téñenos como {schema}.<rol>.', newRole: 'Novo rol', addRole: '+ Engadir un rol', roleName: 'Rol',
	stages: 'Stages', everyStage: 'todos os stages (*)',
	permissions: 'Permisos', permissionsNote: 'Por entidade, o que dá un permiso: lela, escribila e, con Relacións, o mesmo ás súas fillas. * todas as entidades; customer*, *detail, *stage*: as que coinciden.', newPermission: 'Novo permiso', addPermission: '+ Engadir un permiso', permissionName: 'Permiso',
	maxRows: 'Máximo de filas', approval: 'As súas escrituras agardan que unha persoa as aprobe',
	owner: 'Teno todo schema: todas as entidades en lectura e escritura, todos os stages, todas as accións. Non se pode cambiar.',
	entity: 'Entidade', read: 'Lectura', write: 'Escritura', relations: 'Relacións', relationsHint: 'tamén as súas fillas', everyEntity: 'todas as entidades', addPattern: 'Engadir unha entidade ou un padrón', patternHint: 'customer*, *detail, *stage*',
	changes: 'Os seus cambios', jwtClaims: 'o seu usuario en {name}, as súas vistas en {views}, os seus roles en {roles}'
}

const eu: SecurityTexts = {
	activity: 'Jarduera', users: 'Erabiltzaileak', usersNote: 'Pasabidearen erabiltzaileak: schema bakoitzeko haien ikuspegia eta rolak, administrazioko rolak, testuingurua, pasahitza eta API gakoak. Identitate-hornitzaile baten token batek bereak dakartza (bere erabiltzaileak ez du hemen egon behar).', newUser: 'Erabiltzaile berria', addUser: '+ Gehitu erabiltzaile bat', userName: 'Erabiltzailea',
	security: 'Segurtasuna', authorization: 'Baimentzea', authenticationNote: 'Nola sartzen den: pasabidearen metodoak, mailaka. Gakoak eta pasahitzak erabiltzaileenak dira; token batek bere erabiltzailea, ikuspegiak eta rolak dakartza bere claimetan.',
	viewsByRole: 'Schemaka: bere ikuspegia eta rolak', view: 'Ikuspegia', noView: 'ikuspegirik gabe: ezer ez schema honetan', schemaRoles: 'Schemaren rolak',
	adminRoles: 'Administrazioko rolak', adminRolesNote: 'Pasabidearen ekintzak ematen dituzte (ez schema batenak): erabiltzaileak eta rolak administratu, behagarritasuna, egoera non gordetzen duen, workspaceak, saioak.',
	actions: 'Ekintzak', actionsNote: 'Rol batek egin dezakeena, entitate bat irakurri edo idaztea ez dena.', gatewayActions: 'Pasabidearenak (administrazioko rolak)', schemaActions: 'Schema batenak (schema baten rolak)', whoHasIt: 'Hura duten rolak',
	context: 'Testuingurua', contextHint: 'bat lerroko: aldagaia: balioa (bere ikuspegien errenkada-iragazkiek irakurtzen dutena)',
	password: 'Pasahitza', hasPassword: 'badu bat', newPassword: 'Pasahitz berria', noPassword: 'Pasahitzik gabe',
	keys: 'API gakoak', keyName: 'Gakoaren izena', createKey: 'Sortu gako bat', keyCreated: 'Bere balioa, orain bakarrik: kopiatu.', keepKey: 'gorde',
	edit: 'Editatu', save: 'Gorde', remove: 'Kendu', revert: 'Itzuli konfiguraziora', reason: 'Zergatik (aukerakoa)', confirmRemove: 'Kendu?',
	removedNote: 'Administraziotik kendua: konfigurazioak badu, kenduta jarraitzen du konfiguraziora itzuli arte.',
	fromConfig: 'konfiguraziokoa', fromState: 'administraziokoa', changedBy: '{name}(e)k aldatua · {time}', gone: 'Jada ez dago pasabidean.', none: 'Bat ere ez oraindik.',
	roles: 'Rolak', rolesNote: 'Schema honen rolak: non lan egiten duten (haien stageak), zer irakur eta idatz dezaketen (haien baimenak) eta haien ekintzak. Bere erabiltzaileek {schema}.<rola> gisa dituzte.', newRole: 'Rol berria', addRole: '+ Gehitu rol bat', roleName: 'Rola',
	stages: 'Stageak', everyStage: 'stage guztiak (*)',
	permissions: 'Baimenak', permissionsNote: 'Entitateka, baimen batek ematen duena: irakurri, idatzi eta, Erlazioekin, gauza bera bere alabei. * entitate guztiak; customer*, *detail, *stage*: bat datozenak.', newPermission: 'Baimen berria', addPermission: '+ Gehitu baimen bat', permissionName: 'Baimena',
	maxRows: 'Gehienezko errenkadak', approval: 'Bere idazketek pertsona batek onartu arte itxaroten dute',
	owner: 'Schema orok du: entitate guztiak irakurtzeko eta idazteko, stage guztiak, ekintza guztiak. Ezin da aldatu.',
	entity: 'Entitatea', read: 'Irakurri', write: 'Idatzi', relations: 'Erlazioak', relationsHint: 'bere alabak ere bai', everyEntity: 'entitate guztiak', addPattern: 'Gehitu entitate bat edo eredu bat', patternHint: 'customer*, *detail, *stage*',
	changes: 'Bere aldaketak', jwtClaims: 'bere erabiltzailea {name}(e)n, ikuspegiak {views}(e)n, rolak {roles}(e)n'
}

const TEXTS: Record<Locale, SecurityTexts> = { en, es, pt, fr, it, de, nl, ca, gl, eu }

export const securityTextsOf = (locale: Locale): SecurityTexts => TEXTS[locale] ?? en
