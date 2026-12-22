import { Locale } from './i18n'

/** The texts of the wizard of a source (SourceWizard, docs/SOURCE.md §11). λORM's names (source, stage…) are not translated. */
const ORDER: Locale[] = ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']
const TEXTS = {
	title: ['Entities from a database', 'Entidades desde una base de datos', 'Entidades a partir de um banco de dados', 'Entités depuis une base de données', 'Entità da un database', 'Entitäten aus einer Datenbank', 'Entiteiten uit een database', 'Entitats des d’una base de dades', 'Entidades desde unha base de datos', 'Entitateak datu-base batetik'],
	stepSource: ['Source', 'Source', 'Source', 'Source', 'Source', 'Source', 'Source', 'Source', 'Source', 'Source'],
	newSource: ['New connection', 'Nueva conexión', 'Nova conexão', 'Nouvelle connexion', 'Nuova connessione', 'Neue Verbindung', 'Nieuwe verbinding', 'Connexió nova', 'Nova conexión', 'Konexio berria'],
	sourceName: ['Name of the source', 'Nombre del source', 'Nome do source', 'Nom du source', 'Nome del source', 'Name des Source', 'Naam van de source', 'Nom del source', 'Nome do source', 'Source-aren izena'],
	dialect: ['Database', 'Base de datos', 'Banco de dados', 'Base de données', 'Database', 'Datenbank', 'Database', 'Base de dades', 'Base de datos', 'Datu-basea'],
	keptIn: ['The connection has a password: it is kept in the variable {name} of the .env, not in the lambdaORM.yaml.', 'La conexión tiene una contraseña: se guarda en la variable {name} del .env, no en el lambdaORM.yaml.', 'A conexão tem uma senha: fica na variável {name} do .env, não no lambdaORM.yaml.', 'La connexion a un mot de passe : il est gardé dans la variable {name} du .env, pas dans le lambdaORM.yaml.', 'La connessione ha una password: resta nella variabile {name} del .env, non nel lambdaORM.yaml.', 'Die Verbindung hat ein Passwort: Sie steht in der Variable {name} der .env, nicht in der lambdaORM.yaml.', 'De verbinding heeft een wachtwoord: het staat in de variabele {name} van de .env, niet in lambdaORM.yaml.', 'La connexió té una contrasenya: es desa a la variable {name} del .env, no al lambdaORM.yaml.', 'A conexión ten un contrasinal: gárdase na variable {name} do .env, non no lambdaORM.yaml.', 'Konexioak pasahitza du: .env-ko {name} aldagaian gordetzen da, ez lambdaORM.yaml-en.'],
	reading: ['Reading the database…', 'Leyendo la base…', 'Lendo o banco…', 'Lecture de la base…', 'Lettura del database…', 'Datenbank wird gelesen…', 'Database wordt gelezen…', 'Llegint la base…', 'Lendo a base…', 'Datu-basea irakurtzen…'],
	noTables: ['The database has no tables this user can see.', 'La base no tiene tablas que este usuario pueda ver.', 'O banco não tem tabelas que este usuário possa ver.', 'La base n’a pas de tables visibles pour cet utilisateur.', 'Il database non ha tabelle visibili a questo utente.', 'Die Datenbank hat keine Tabellen, die dieser Benutzer sieht.', 'De database heeft geen tabellen die deze gebruiker ziet.', 'La base no té taules que aquest usuari pugui veure.', 'A base non ten táboas que este usuario poida ver.', 'Datu-baseak ez du erabiltzaile honek ikus dezakeen taularik.'],
	chosen: ['{n} of {total} chosen', '{n} de {total} elegidas', '{n} de {total} escolhidas', '{n} sur {total} choisies', '{n} di {total} scelte', '{n} von {total} gewählt', '{n} van {total} gekozen', '{n} de {total} triades', '{n} de {total} escollidas', '{total}tik {n} aukeratuta'],
	onlyChosen: ['Only the chosen ones', 'Solo las elegidas', 'Só as escolhidas', 'Seulement les choisies', 'Solo le scelte', 'Nur die gewählten', 'Alleen de gekozen', 'Només les triades', 'Só as escollidas', 'Aukeratuak bakarrik'],
	all: ['All', 'Todas', 'Todas', 'Toutes', 'Tutte', 'Alle', 'Alle', 'Totes', 'Todas', 'Denak'],
	none: ['None', 'Ninguna', 'Nenhuma', 'Aucune', 'Nessuna', 'Keine', 'Geen', 'Cap', 'Ningunha', 'Bat ere ez'],
	entity: ['Entity', 'Entidad', 'Entidade', 'Entité', 'Entità', 'Entität', 'Entiteit', 'Entitat', 'Entidade', 'Entitatea'],
	property: ['Property', 'Propiedad', 'Propriedade', 'Propriété', 'Proprietà', 'Eigenschaft', 'Eigenschap', 'Propietat', 'Propiedade', 'Propietatea'],
	columns: ['Columns', 'Columnas', 'Colunas', 'Colonnes', 'Colonne', 'Spalten', 'Kolommen', 'Columnes', 'Columnas', 'Zutabeak'],
	type: ['Type', 'Tipo', 'Tipo', 'Type', 'Tipo', 'Typ', 'Type', 'Tipus', 'Tipo', 'Mota'],
	view: ['view', 'vista', 'visão', 'vue', 'vista', 'Sicht', 'view', 'vista', 'vista', 'ikuspegia'],
	inSchema: ['in the schema', 'en el esquema', 'no esquema', 'dans le schéma', 'nello schema', 'im Schema', 'in het schema', 'a l’esquema', 'no esquema', 'eskeman'],
	newInTable: ['{n} new columns', '{n} columnas nuevas', '{n} colunas novas', '{n} nouvelles colonnes', '{n} colonne nuove', '{n} neue Spalten', '{n} nieuwe kolommen', '{n} columnes noves', '{n} columnas novas', '{n} zutabe berri'],
	related: ['They relate to tables that are not chosen (their relations would be left out):', 'Se relacionan con tablas no elegidas (esas relaciones quedarían afuera):', 'Relacionam-se com tabelas não escolhidas (essas relações ficariam de fora):', 'Elles sont liées à des tables non choisies (ces relations seraient omises) :', 'Sono collegate a tabelle non scelte (quelle relazioni resterebbero fuori):', 'Sie beziehen sich auf nicht gewählte Tabellen (diese Beziehungen fehlen dann):', 'Ze verwijzen naar niet gekozen tabellen (die relaties vallen weg):', 'Es relacionen amb taules no triades (aquestes relacions en quedarien fora):', 'Relaciónanse con táboas non escollidas (esas relacións quedarían fóra):', 'Aukeratu gabeko taulekin erlazionatuta daude (erlazio horiek kanpoan geratuko lirateke):'],
	addThem: ['Add them', 'Agregarlas', 'Adicioná-las', 'Les ajouter', 'Aggiungerle', 'Hinzufügen', 'Toevoegen', 'Afegir-les', 'Engadilas', 'Gehitu'],
	changes: ['The schema {name} changes:', 'El esquema {name} cambia:', 'O esquema {name} muda:', 'Le schéma {name} change :', 'Lo schema {name} cambia:', 'Das Schema {name} ändert sich:', 'Het schema {name} verandert:', 'L’esquema {name} canvia:', 'O esquema {name} cambia:', '{name} eskema aldatzen da:'],
	readOnly: ['The database is only read: nothing changes in it.', 'La base solo se lee: no cambia nada en ella.', 'O banco só é lido: nada muda nele.', 'La base est seulement lue : rien n’y change.', 'Il database viene solo letto: non cambia nulla.', 'Die Datenbank wird nur gelesen: dort ändert sich nichts.', 'De database wordt alleen gelezen: er verandert niets.', 'La base només es llegeix: no hi canvia res.', 'A base só se le: non cambia nada nela.', 'Datu-basea irakurri besterik ez da egiten: ez da ezer aldatzen.'],
	apply: ['Apply', 'Aplicar', 'Aplicar', 'Appliquer', 'Applica', 'Anwenden', 'Toepassen', 'Aplicar', 'Aplicar', 'Aplikatu'],
	changed: ['{name} changed', '{name} cambió', '{name} mudou', '{name} a changé', '{name} è cambiato', '{name} wurde geändert', '{name} is gewijzigd', '{name} ha canviat', '{name} cambiou', '{name} aldatu da']
} satisfies Record<string, string[]>

export type SourceWizardMessages = Record<keyof typeof TEXTS, string>

export const sourceWizardMessagesOf = (locale: string | undefined): SourceWizardMessages => {
	const at = Math.max(0, ORDER.findIndex(l => l === locale || l === (locale ?? '').slice(0, 2)))
	return Object.fromEntries(Object.entries(TEXTS).map(([key, texts]) => [key, texts[at] ?? texts[0]])) as SourceWizardMessages
}
