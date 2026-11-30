import type { Locale } from '@lambdaorm/ui'

/** The permissions of the gateway (docs/DATA_GATEWAY.md §6.2): those of the data and those of the administration */
export const DATA_PERMISSIONS = ['read', 'write', 'script', 'queue', 'stageExport', 'stageImport']
/** the actions of a role of the administration (of the gateway, not of a schema) */
export const GATEWAY_ACTIONS = ['roles', 'observability', 'persist', 'schemaAdmin', 'sessionAdmin']
export const ADMIN_PERMISSIONS = ['schemaRead', 'schemaWrite', 'schemaAdmin', 'workbenchWrite', 'ddl', 'destructive', 'build', 'sessionAdmin', 'approve', 'roles', 'observability', 'persist']

type Descriptions = Record<string, string> & { data: string, admin: string, granted: string, notGranted: string, other: string }

const EN: Descriptions = {
	data: 'Data', admin: 'Administration', granted: 'granted', notGranted: 'not granted', other: 'Other',
	read: 'Read: queries that only select, the schema, plans and metadata (what its role of λORM reads).',
	write: 'Write: queries that insert, update, delete, upsert or merge rows.',
	script: 'Run scripts (3xpr): a script can do anything inside the schema.',
	queue: 'Send queries to the queue to run later (and write, when they write).',
	stageExport: 'Export the data of a stage: every row, whatever its role of λORM reads.',
	stageImport: 'Import data into a stage.',
	schemaRead: 'Read the lambdaORM.yaml of each workspace (without secrets) and validate it.',
	schemaWrite: 'Change the lambdaORM.yaml: entities, sources, stages… from the forms or the YAML.',
	schemaAdmin: 'Create and remove workspaces (schemas).',
	workbenchWrite: 'Save queries, scripts and diagrams in the projects of the workspaces.',
	ddl: 'Change the structure of the databases of a stage (push, drop).',
	build: 'Generate the code of the domain (model and repositories) in src/ of the workspace.',
	sessionAdmin: 'See every session of management (who is connected) and revoke those of other credentials.',
	destructive: 'With ddl, a push or a migration that loses data.',
	approve: 'Approve or reject the writes of agents that wait for a person (never its own).',
	roles: 'See and change the users, the roles and the permissions of the gateway and of each schema (also those of its configuration).',
	observability: 'See and change the observability of the gateway: where its metrics, logs and traces go and where they are seen (it restarts the edge).',
	persist: 'See and change where the gateway keeps its administration (its database and the mapping of its tables): the state is copied there and the gateway restarts.'
}
const ES: Descriptions = {
	data: 'Datos', admin: 'Administración', granted: 'otorgado', notGranted: 'no otorgado', other: 'Otros',
	read: 'Leer: consultas que solo seleccionan, el esquema, planes y metadatos (lo que lee su rol de λORM).',
	write: 'Escribir: consultas que insertan, actualizan, borran, hacen upsert o merge de filas.',
	script: 'Ejecutar scripts (3xpr): un script puede hacer cualquier cosa dentro del esquema.',
	queue: 'Enviar consultas a la cola para ejecutarlas después (y escribir, si escriben).',
	stageExport: 'Exportar los datos de un stage: todas las filas, lea lo que lea su rol de λORM.',
	stageImport: 'Importar datos en un stage.',
	schemaRead: 'Leer el lambdaORM.yaml de cada workspace (sin secretos) y validarlo.',
	schemaWrite: 'Cambiar el lambdaORM.yaml: entidades, sources, stages… desde los formularios o el YAML.',
	schemaAdmin: 'Crear y eliminar workspaces (esquemas).',
	workbenchWrite: 'Guardar consultas, scripts y diagramas en los proyectos de los workspaces.',
	ddl: 'Cambiar la estructura de las bases de un stage (push, drop).',
	build: 'Generar el código del dominio (modelo y repositorios) en src/ del workspace.',
	sessionAdmin: 'Ver todas las sesiones de management (quién está conectado) y revocar las de otras credenciales.',
	destructive: 'Con ddl, un push o una migración que pierde datos.',
	approve: 'Aprobar o rechazar las escrituras de agentes que esperan a una persona (nunca las propias).',
	roles: 'Ver y cambiar los usuarios, los roles y los permisos de la gateway y de cada schema (también los de su configuración).',
	observability: 'Ver y cambiar la observabilidad del gateway: a dónde van sus métricas, logs y trazas y dónde se ven (reinicia el edge).',
	persist: 'Ver y cambiar dónde guarda el gateway su administración (su base y el mapping de sus tablas): el estado se copia ahí y el gateway se reinicia.'
}
const PT: Descriptions = {
	data: 'Dados', admin: 'Administração', granted: 'concedida', notGranted: 'não concedida', other: 'Outras',
	read: 'Ler: consultas que só selecionam, o esquema, planos e metadados (o que seu papel do λORM lê).',
	write: 'Escrever: consultas que inserem, atualizam, apagam, fazem upsert ou merge de linhas.',
	script: 'Executar scripts (3xpr): um script pode fazer qualquer coisa dentro do esquema.',
	queue: 'Enviar consultas à fila para executar depois (e escrever, se escrevem).',
	stageExport: 'Exportar os dados de um stage: todas as linhas, seja o que for que seu papel do λORM leia.',
	stageImport: 'Importar dados em um stage.',
	schemaRead: 'Ler o lambdaORM.yaml de cada workspace (sem segredos) e validá-lo.',
	schemaWrite: 'Alterar o lambdaORM.yaml: entidades, sources, stages… pelos formulários ou pelo YAML.',
	schemaAdmin: 'Criar e remover workspaces (esquemas).',
	workbenchWrite: 'Salvar consultas, scripts e diagramas nos projetos dos workspaces.',
	ddl: 'Alterar a estrutura dos bancos de um stage (push, drop).',
	build: 'Gerar o código do domínio (modelo e repositórios) em src/ do workspace.',
	sessionAdmin: 'Ver todas as sessões do management (quem está conectado) e revogar as de outras credenciais.',
	destructive: 'Com ddl, um push ou uma migração que perde dados.',
	approve: 'Aprovar ou recusar as escritas de agentes que aguardam uma pessoa (nunca as próprias).',
	roles: 'Ver e mudar os papéis guardados no estado do gateway: adicionar um, ou dar a um mais views, stages ou permissões.',
	observability: 'Ver e mudar a observabilidade do gateway: para onde vão suas métricas, logs e traces e onde se veem (reinicia o edge).',
	persist: 'Ver e mudar onde o gateway guarda sua administração (seu banco e o mapping das tabelas): o estado é copiado para lá e o gateway reinicia.'
}
const FR: Descriptions = {
	data: 'Données', admin: 'Administration', granted: 'accordée', notGranted: 'non accordée', other: 'Autres',
	read: 'Lire : requêtes qui ne font que sélectionner, le schéma, les plans et les métadonnées (ce que lit son rôle de λORM).',
	write: 'Écrire : requêtes qui insèrent, modifient, suppriment, font un upsert ou un merge de lignes.',
	script: 'Exécuter des scripts (3xpr) : un script peut tout faire dans le schéma.',
	queue: 'Envoyer des requêtes à la file pour les exécuter plus tard (et écrire, si elles écrivent).',
	stageExport: 'Exporter les données d’un stage : toutes les lignes, quoi que lise son rôle de λORM.',
	stageImport: 'Importer des données dans un stage.',
	schemaRead: 'Lire le lambdaORM.yaml de chaque workspace (sans secrets) et le valider.',
	schemaWrite: 'Modifier le lambdaORM.yaml : entités, sources, stages… depuis les formulaires ou le YAML.',
	schemaAdmin: 'Créer et supprimer des workspaces (schémas).',
	workbenchWrite: 'Enregistrer requêtes, scripts et diagrammes dans les projets des workspaces.',
	ddl: 'Modifier la structure des bases d’un stage (push, drop).',
	build: 'Générer le code du domaine (modèle et dépôts) dans src/ du workspace.',
	sessionAdmin: 'Voir toutes les sessions de management (qui est connecté) et révoquer celles des autres identifiants.',
	destructive: 'Avec ddl, un push ou une migration qui perd des données.',
	approve: 'Approuver ou rejeter les écritures des agents qui attendent une personne (jamais les siennes).',
	roles: 'Voir et changer les rôles gardés dans l’état de la gateway : en ajouter un, ou donner à un plus de vues, de stages ou de permissions.',
	observability: 'Voir et changer l’observabilité de la gateway : où vont ses métriques, logs et traces et où on les voit (redémarre l’edge).',
	persist: 'Voir et changer où la gateway garde son administration (sa base et le mapping de ses tables) : l’état y est copié et la gateway redémarre.'
}
const IT: Descriptions = {
	data: 'Dati', admin: 'Amministrazione', granted: 'concesso', notGranted: 'non concesso', other: 'Altri',
	read: 'Leggere: query che selezionano soltanto, lo schema, i piani e i metadati (ciò che legge il suo ruolo di λORM).',
	write: 'Scrivere: query che inseriscono, aggiornano, eliminano, fanno upsert o merge di righe.',
	script: 'Eseguire script (3xpr): uno script può fare qualsiasi cosa nello schema.',
	queue: 'Inviare query alla coda per eseguirle dopo (e scrivere, se scrivono).',
	stageExport: 'Esportare i dati di uno stage: tutte le righe, qualunque cosa legga il suo ruolo di λORM.',
	stageImport: 'Importare dati in uno stage.',
	schemaRead: 'Leggere il lambdaORM.yaml di ogni workspace (senza segreti) e validarlo.',
	schemaWrite: 'Modificare il lambdaORM.yaml: entità, sources, stages… dai moduli o dallo YAML.',
	schemaAdmin: 'Creare ed eliminare workspace (schemi).',
	workbenchWrite: 'Salvare query, script e diagrammi nei progetti dei workspace.',
	ddl: 'Modificare la struttura dei database di uno stage (push, drop).',
	build: 'Generare il codice del dominio (modello e repository) in src/ del workspace.',
	sessionAdmin: 'Vedere tutte le sessioni di management (chi è connesso) e revocare quelle di altre credenziali.',
	destructive: 'Con ddl, un push o una migrazione che perde dati.',
	approve: 'Approvare o rifiutare le scritture degli agenti che attendono una persona (mai le proprie).',
	roles: 'Vedere e cambiare i ruoli tenuti nello stato del gateway: aggiungerne uno, o dare a uno più viste, stage o permessi.',
	observability: 'Vedere e cambiare l’osservabilità del gateway: dove vanno metriche, log e tracce e dove si vedono (riavvia l’edge).',
	persist: 'Vedere e cambiare dove il gateway conserva la sua amministrazione (il database e il mapping delle tabelle): lo stato viene copiato lì e il gateway si riavvia.'
}
const DE: Descriptions = {
	data: 'Daten', admin: 'Verwaltung', granted: 'erteilt', notGranted: 'nicht erteilt', other: 'Weitere',
	read: 'Lesen: Abfragen, die nur auswählen, das Schema, Pläne und Metadaten (was seine Rolle von λORM liest).',
	write: 'Schreiben: Abfragen, die Zeilen einfügen, ändern, löschen, upserten oder mergen.',
	script: 'Skripte ausführen (3xpr): ein Skript kann im Schema alles tun.',
	queue: 'Abfragen in die Warteschlange stellen, um sie später auszuführen (und schreiben, wenn sie schreiben).',
	stageExport: 'Die Daten eines Stages exportieren: alle Zeilen, egal was seine Rolle von λORM liest.',
	stageImport: 'Daten in einen Stage importieren.',
	schemaRead: 'Die lambdaORM.yaml jedes Workspace lesen (ohne Geheimnisse) und prüfen.',
	schemaWrite: 'Die lambdaORM.yaml ändern: Entitäten, Sources, Stages… über die Formulare oder das YAML.',
	schemaAdmin: 'Workspaces (Schemas) anlegen und entfernen.',
	workbenchWrite: 'Abfragen, Skripte und Diagramme in den Projekten der Workspaces speichern.',
	ddl: 'Die Struktur der Datenbanken eines Stage ändern (push, drop).',
	build: 'Den Code der Domäne (Modell und Repositories) in src/ des Workspace erzeugen.',
	sessionAdmin: 'Alle Sitzungen von management sehen (wer verbunden ist) und die anderer Anmeldedaten widerrufen.',
	destructive: 'Mit ddl ein Push oder eine Migration, die Daten verliert.',
	approve: 'Schreibvorgänge von Agenten, die auf eine Person warten, genehmigen oder ablehnen (nie die eigenen).',
	roles: 'Die im Zustand des Gateways gehaltenen Rollen sehen und ändern: eine hinzufügen oder einer mehr Views, Stages oder Berechtigungen geben.',
	observability: 'Die Observability des Gateways sehen und ändern: wohin Metriken, Logs und Traces gehen und wo man sie sieht (startet den Edge neu).',
	persist: 'Sehen und ändern, wo das Gateway seine Administration aufbewahrt (Datenbank und Mapping der Tabellen): der Zustand wird dorthin kopiert und das Gateway startet neu.'
}
const NL: Descriptions = {
	data: 'Gegevens', admin: 'Beheer', granted: 'toegekend', notGranted: 'niet toegekend', other: 'Overige',
	read: 'Lezen: queries die alleen selecteren, het schema, plannen en metadata (wat zijn rol van λORM leest).',
	write: 'Schrijven: queries die rijen invoegen, wijzigen, verwijderen, upserten of mergen.',
	script: 'Scripts uitvoeren (3xpr): een script kan alles binnen het schema.',
	queue: 'Queries naar de wachtrij sturen om later uit te voeren (en schrijven, als ze schrijven).',
	stageExport: 'De gegevens van een stage exporteren: alle rijen, wat zijn rol van λORM ook leest.',
	stageImport: 'Gegevens in een stage importeren.',
	schemaRead: 'De lambdaORM.yaml van elke workspace lezen (zonder geheimen) en valideren.',
	schemaWrite: 'De lambdaORM.yaml wijzigen: entiteiten, sources, stages… via de formulieren of de YAML.',
	schemaAdmin: 'Workspaces (schema’s) aanmaken en verwijderen.',
	workbenchWrite: 'Queries, scripts en diagrammen opslaan in de projecten van de workspaces.',
	ddl: 'De structuur van de databases van een stage wijzigen (push, drop).',
	build: 'De code van het domein (model en repositories) genereren in src/ van de workspace.',
	sessionAdmin: 'Alle sessies van management zien (wie verbonden is) en die van andere inloggegevens intrekken.',
	destructive: 'Met ddl een push of een migratie die gegevens verliest.',
	approve: 'Schrijfacties van agents die op een persoon wachten goedkeuren of afwijzen (nooit de eigen).',
	roles: 'De rollen in de staat van de gateway zien en wijzigen: er een toevoegen, of er een meer views, stages of rechten geven.',
	observability: 'De observability van de gateway zien en wijzigen: waar metrics, logs en traces heen gaan en waar je ze ziet (herstart de edge).',
	persist: 'Zien en wijzigen waar de gateway zijn beheer bewaart (database en mapping van de tabellen): de staat wordt gekopieerd en de gateway herstart.'
}
const CA: Descriptions = {
	data: 'Dades', admin: 'Administració', granted: 'atorgat', notGranted: 'no atorgat', other: 'Altres',
	read: 'Llegir: consultes que només seleccionen, l’esquema, plans i metadades (el que llegeix el seu rol de λORM).',
	write: 'Escriure: consultes que insereixen, actualitzen, esborren, fan upsert o merge de files.',
	script: 'Executar scripts (3xpr): un script pot fer qualsevol cosa dins l’esquema.',
	queue: 'Enviar consultes a la cua per executar-les després (i escriure, si escriuen).',
	stageExport: 'Exportar les dades d’un stage: totes les files, llegeixi el que llegeixi el seu rol de λORM.',
	stageImport: 'Importar dades en un stage.',
	schemaRead: 'Llegir el lambdaORM.yaml de cada workspace (sense secrets) i validar-lo.',
	schemaWrite: 'Canviar el lambdaORM.yaml: entitats, sources, stages… des dels formularis o el YAML.',
	schemaAdmin: 'Crear i eliminar workspaces (esquemes).',
	workbenchWrite: 'Desar consultes, scripts i diagrames als projectes dels workspaces.',
	ddl: 'Canviar l’estructura de les bases d’un stage (push, drop).',
	build: 'Generar el codi del domini (model i repositoris) a src/ del workspace.',
	sessionAdmin: 'Veure totes les sessions de management (qui està connectat) i revocar les d’altres credencials.',
	destructive: 'Amb ddl, un push o una migració que perd dades.',
	approve: 'Aprovar o rebutjar les escriptures d’agents que esperen una persona (mai les pròpies).',
	roles: 'Veure i canviar els rols desats a l’estat de la gateway: afegir-ne un, o donar-ne a un més vistes, stages o permisos.',
	observability: 'Veure i canviar l’observabilitat de la gateway: on van les mètriques, logs i traces i on es veuen (reinicia l’edge).',
	persist: 'Veure i canviar on guarda la gateway la seva administració (la base i el mapping de les taules): l’estat s’hi copia i la gateway es reinicia.'
}
const GL: Descriptions = {
	data: 'Datos', admin: 'Administración', granted: 'outorgado', notGranted: 'non outorgado', other: 'Outros',
	read: 'Ler: consultas que só seleccionan, o esquema, plans e metadatos (o que le o seu rol de λORM).',
	write: 'Escribir: consultas que inseren, actualizan, borran, fan upsert ou merge de filas.',
	script: 'Executar scripts (3xpr): un script pode facer calquera cousa dentro do esquema.',
	queue: 'Enviar consultas á cola para executalas despois (e escribir, se escriben).',
	stageExport: 'Exportar os datos dun stage: todas as filas, lea o que lea o seu rol de λORM.',
	stageImport: 'Importar datos nun stage.',
	schemaRead: 'Ler o lambdaORM.yaml de cada workspace (sen segredos) e validalo.',
	schemaWrite: 'Cambiar o lambdaORM.yaml: entidades, sources, stages… desde os formularios ou o YAML.',
	schemaAdmin: 'Crear e eliminar workspaces (esquemas).',
	workbenchWrite: 'Gardar consultas, scripts e diagramas nos proxectos dos workspaces.',
	ddl: 'Cambiar a estrutura das bases dun stage (push, drop).',
	build: 'Xerar o código do dominio (modelo e repositorios) en src/ do workspace.',
	sessionAdmin: 'Ver todas as sesións de management (quen está conectado) e revogar as doutras credenciais.',
	destructive: 'Con ddl, un push ou unha migración que perde datos.',
	approve: 'Aprobar ou rexeitar as escritas de axentes que agardan unha persoa (nunca as propias).',
	roles: 'Ver e cambiar os roles gardados no estado da gateway: engadir un, ou darlle a un máis vistas, stages ou permisos.',
	observability: 'Ver e cambiar a observabilidade da gateway: a onde van as métricas, logs e trazas e onde se ven (reinicia o edge).',
	persist: 'Ver e cambiar onde garda a gateway a súa administración (a base e o mapping das táboas): o estado cópiase alí e a gateway reiníciase.'
}
const EU: Descriptions = {
	data: 'Datuak', admin: 'Administrazioa', granted: 'emanda', notGranted: 'eman gabe', other: 'Besteak',
	read: 'Irakurri: hautatu besterik egiten ez duten kontsultak, eskema, planak eta metadatuak (bere λORMren rolak irakurtzen duena).',
	write: 'Idatzi: errenkadak txertatu, eguneratu, ezabatu, upsert edo merge egiten dituzten kontsultak.',
	script: 'Scriptak exekutatu (3xpr): script batek edozer egin dezake eskemaren barruan.',
	queue: 'Kontsultak ilarara bidali geroago exekutatzeko (eta idatzi, idazten badute).',
	stageExport: 'Stage baten datuak esportatu: errenkada guztiak, bere λORMren rolak irakurtzen duena edozein dela ere.',
	stageImport: 'Datuak stage batean inportatu.',
	schemaRead: 'Workspace bakoitzaren lambdaORM.yaml irakurri (sekreturik gabe) eta balioztatu.',
	schemaWrite: 'lambdaORM.yaml aldatu: entitateak, sources, stages… formularioetatik edo YAMLetik.',
	schemaAdmin: 'Workspaceak (eskemak) sortu eta ezabatu.',
	workbenchWrite: 'Kontsultak, scriptak eta diagramak workspaceen proiektuetan gorde.',
	ddl: 'Stage baten datu-baseen egitura aldatu (push, drop).',
	build: 'Domeinuaren kodea (eredua eta biltegiak) workspaceko src/ karpetan sortu.',
	sessionAdmin: 'Management-eko saio guztiak ikusi (nor dagoen konektatuta) eta beste kredentzialenak baliogabetu.',
	destructive: 'ddl-rekin, datuak galtzen dituen push edo migrazio bat.',
	approve: 'Pertsona baten zain dauden agenteen idazketak onartu edo baztertu (inoiz ez norberarenak).',
	roles: 'Gatewayaren egoeran gordetako rolak ikusi eta aldatu: bat gehitu, edo bati view, stage edo baimen gehiago eman.',
	observability: 'Gatewayaren behagarritasuna ikusi eta aldatu: metrikak, logak eta trazak nora doazen eta non ikusten diren (edge-a berrabiarazten du).',
	persist: 'Gatewayak bere administrazioa non gordetzen duen ikusi eta aldatu (datu-basea eta taulen mapping-a): egoera bertara kopiatzen da eta gatewaya berrabiarazten da.'
}

const BY_LOCALE: Record<string, Descriptions> = { en: EN, es: ES, pt: PT, fr: FR, it: IT, de: DE, nl: NL, ca: CA, gl: GL, eu: EU }

export const permissionTextsOf = (locale: Locale): Descriptions => BY_LOCALE[locale] ?? EN

/** What one permission (or action) does, in a language */
export const describePermission = (permission: string, locale: Locale): string => permissionTextsOf(locale)[permission] ?? ''
