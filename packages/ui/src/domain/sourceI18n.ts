import { Locale } from './i18n'

/**
 * The texts of the view of a source (SourceView, docs/SOURCE.md): its information, its diagram compared with its
 * database, and push, pull, drop and incorporate on it. λORM's names (source, stage, mapping, push, pull…) are not translated.
 */
export interface SourceMessages {
	information: string
	diagram: string
	whereTitle: string
	stage: string
	condition: string
	entities: string
	theRest: string
	inNoStage: string
	physical: string
	logical: string
	compare: string
	compareAgain: string
	comparing: string
	unreadable: string
	missing: string
	extra: string
	differs: string
	inStep: string
	comparedAt: string
	stale: string
	onlyInDatabase: string
	table: string
	differences: string
	pushNotResolved: string
	typeSource: string
	stepEntities: string
	stepReview: string
	next: string
	back: string
	cancel: string
	statusNew: string
	statusDiffers: string
	statusOnlyInSchema: string
	statusEqual: string
	showEqual: string
	filter: string
	addToRule: string
	ruleOther: string
	chooseOne: string
	removeNote: string
	ruleAdded: string
	dataFile: string
	entityOfData: string
	preview: string
	stepProperties: string
	column: string
	newName: string
	tablePrefix: string
	columnNew: string
	columnDiffers: string
	columnGone: string
	goneRemoved: string
	goneKept: string
	apiSource: string
}

const en: SourceMessages = {
	information: 'Information', diagram: 'Diagram', whereTitle: 'Where it is', stage: 'Stage', condition: 'Condition', entities: 'Entities', theRest: 'the rest',
	inNoStage: 'No stage takes this source: the diagram shows the entities of its mapping, and no rule routes them to it.',
	physical: 'Physical', logical: 'Logical', compare: 'Compare', compareAgain: 'Compare again', comparing: 'Comparing…', unreadable: 'could not read the database: {error}',
	missing: 'missing in the database', extra: 'only in the database', differs: 'differ', inStep: 'in step', comparedAt: 'compared at {time}',
	stale: 'The schema changed since it was compared', onlyInDatabase: 'Only in the database', table: 'Table', differences: 'Differences',
	pushNotResolved: 'Push doesn’t remove what is only in the database: {n} tables stay as they are.', typeSource: 'Type the source {name} to confirm',
	stepEntities: 'Entities', stepReview: 'Review', next: 'Next', back: 'Back', cancel: 'Cancel',
	statusNew: 'new', statusDiffers: 'differs', statusOnlyInSchema: 'only in the schema', statusEqual: 'equal', showEqual: 'Show also what matches', filter: 'Filter',
	addToRule: 'Add the new entities to the rule of {source} in {stage}', ruleOther: 'The condition of {source} in {stage} is not entity.in([...]): add the new entities to it by hand.',
	chooseOne: 'Choose an entity.', removeNote: 'An entity only in the schema is taken out of the model.', ruleAdded: 'The rule of {source} in {stage} takes the new entities.',
	dataFile: 'Data (JSON)', entityOfData: 'Its entity', preview: 'Preview',
		stepProperties: 'Properties', column: 'Column', newName: 'Name', tablePrefix: 'Prefix of the tables', columnNew: 'new', columnDiffers: 'differs', columnGone: 'gone from the database', goneRemoved: 'taken out of the model', goneKept: 'kept: λORM takes out only all of them, with every change of the entity chosen', apiSource: 'A source of dialect {dialect} is an API, without tables: the diagram shows its entities; compare, push, pull and drop are not for it.'
}

const MESSAGES: Record<Locale, SourceMessages> = {
	en,
	es: {
		information: 'Información', diagram: 'Diagrama', whereTitle: 'Dónde está', stage: 'Stage', condition: 'Condición', entities: 'Entidades', theRest: 'el resto',
		inNoStage: 'Ningún stage lleva a este source: el diagrama muestra las entidades de su mapping, y ninguna regla las enruta.',
		physical: 'Físico', logical: 'Lógico', compare: 'Comparar', compareAgain: 'Comparar de nuevo', comparing: 'Comparando…', unreadable: 'no se pudo leer la base: {error}',
		missing: 'falta en la base', extra: 'solo en la base', differs: 'difieren', inStep: 'en sincronía', comparedAt: 'comparado a las {time}',
		stale: 'El esquema cambió desde que se comparó', onlyInDatabase: 'Solo en la base', table: 'Tabla', differences: 'Diferencias',
		pushNotResolved: 'Push no borra lo que está solo en la base: {n} tablas quedan como están.', typeSource: 'Escribe el source {name} para confirmar',
		stepEntities: 'Entidades', stepReview: 'Revisión', next: 'Siguiente', back: 'Atrás', cancel: 'Cancelar',
		statusNew: 'nueva', statusDiffers: 'difiere', statusOnlyInSchema: 'solo en el esquema', statusEqual: 'igual', showEqual: 'Mostrar también lo que coincide', filter: 'Filtro',
		addToRule: 'Agregar las entidades nuevas a la regla de {source} en {stage}', ruleOther: 'La condición de {source} en {stage} no es entity.in([...]): agrégale a mano las entidades nuevas.',
		chooseOne: 'Elige una entidad.', removeNote: 'Una entidad solo en el esquema se quita del modelo.', ruleAdded: 'La regla de {source} en {stage} lleva las entidades nuevas.',
		dataFile: 'Datos (JSON)', entityOfData: 'Su entidad', preview: 'Vista previa',
		stepProperties: 'Propiedades', column: 'Columna', newName: 'Nombre', tablePrefix: 'Prefijo de las tablas', columnNew: 'nueva', columnDiffers: 'difiere', columnGone: 'ya no está en la base', goneRemoved: 'se quita del modelo', goneKept: 'se queda: λORM solo las quita todas, con todos los cambios de la entidad elegidos', apiSource: 'Un source de dialecto {dialect} es una API, sin tablas: el diagrama muestra sus entidades; comparar, push, pull y drop no son para él.'
	},
	pt: {
		information: 'Informação', diagram: 'Diagrama', whereTitle: 'Onde está', stage: 'Stage', condition: 'Condição', entities: 'Entidades', theRest: 'o resto',
		inNoStage: 'Nenhum stage leva a este source: o diagrama mostra as entidades do seu mapping, e nenhuma regra as encaminha.',
		physical: 'Físico', logical: 'Lógico', compare: 'Comparar', compareAgain: 'Comparar de novo', comparing: 'Comparando…', unreadable: 'não foi possível ler o banco: {error}',
		missing: 'falta no banco', extra: 'só no banco', differs: 'diferem', inStep: 'em sincronia', comparedAt: 'comparado às {time}',
		stale: 'O esquema mudou desde a comparação', onlyInDatabase: 'Só no banco', table: 'Tabela', differences: 'Diferenças',
		pushNotResolved: 'Push não apaga o que está só no banco: {n} tabelas ficam como estão.', typeSource: 'Digite o source {name} para confirmar',
		stepEntities: 'Entidades', stepReview: 'Revisão', next: 'Seguinte', back: 'Voltar', cancel: 'Cancelar',
		statusNew: 'nova', statusDiffers: 'difere', statusOnlyInSchema: 'só no esquema', statusEqual: 'igual', showEqual: 'Mostrar também o que coincide', filter: 'Filtro',
		addToRule: 'Adicionar as entidades novas à regra de {source} em {stage}', ruleOther: 'A condição de {source} em {stage} não é entity.in([...]): adicione as entidades novas à mão.',
		chooseOne: 'Escolha uma entidade.', removeNote: 'Uma entidade só no esquema é retirada do modelo.', ruleAdded: 'A regra de {source} em {stage} leva as entidades novas.',
		dataFile: 'Dados (JSON)', entityOfData: 'Sua entidade', preview: 'Pré-visualização',
		stepProperties: 'Propriedades', column: 'Coluna', newName: 'Nome', tablePrefix: 'Prefixo das tabelas', columnNew: 'nova', columnDiffers: 'difere', columnGone: 'já não está no banco', goneRemoved: 'sai do modelo', goneKept: 'fica: λORM só as tira todas, com todas as mudanças da entidade escolhidas', apiSource: 'Um source do dialeto {dialect} é uma API, sem tabelas: o diagrama mostra as suas entidades; comparar, push, pull e drop não são para ele.'
	},
	fr: {
		information: 'Informations', diagram: 'Diagramme', whereTitle: 'Où il est', stage: 'Stage', condition: 'Condition', entities: 'Entités', theRest: 'le reste',
		inNoStage: 'Aucun stage ne mène à ce source : le diagramme montre les entités de son mapping, et aucune règle ne les y route.',
		physical: 'Physique', logical: 'Logique', compare: 'Comparer', compareAgain: 'Comparer à nouveau', comparing: 'Comparaison…', unreadable: 'impossible de lire la base : {error}',
		missing: 'manquent dans la base', extra: 'seulement dans la base', differs: 'diffèrent', inStep: 'synchronisé', comparedAt: 'comparé à {time}',
		stale: 'Le schéma a changé depuis la comparaison', onlyInDatabase: 'Seulement dans la base', table: 'Table', differences: 'Différences',
		pushNotResolved: 'Push ne supprime pas ce qui est seulement dans la base : {n} tables restent telles quelles.', typeSource: 'Tapez le source {name} pour confirmer',
		stepEntities: 'Entités', stepReview: 'Révision', next: 'Suivant', back: 'Retour', cancel: 'Annuler',
		statusNew: 'nouvelle', statusDiffers: 'diffère', statusOnlyInSchema: 'seulement dans le schéma', statusEqual: 'identique', showEqual: 'Montrer aussi ce qui coïncide', filter: 'Filtre',
		addToRule: 'Ajouter les nouvelles entités à la règle de {source} dans {stage}', ruleOther: 'La condition de {source} dans {stage} n’est pas entity.in([...]) : ajoutez-y les nouvelles entités à la main.',
		chooseOne: 'Choisissez une entité.', removeNote: 'Une entité seulement dans le schéma est retirée du modèle.', ruleAdded: 'La règle de {source} dans {stage} prend les nouvelles entités.',
		dataFile: 'Données (JSON)', entityOfData: 'Son entité', preview: 'Aperçu',
		stepProperties: 'Propriétés', column: 'Colonne', newName: 'Nom', tablePrefix: 'Préfixe des tables', columnNew: 'nouvelle', columnDiffers: 'diffère', columnGone: 'absente de la base', goneRemoved: 'retirée du modèle', goneKept: 'conservée : λORM ne les retire que toutes, avec tous les changements de l’entité choisis', apiSource: 'Un source du dialecte {dialect} est une API, sans tables : le diagramme montre ses entités ; comparer, push, pull et drop ne s’y appliquent pas.'
	},
	it: {
		information: 'Informazioni', diagram: 'Diagramma', whereTitle: 'Dove si trova', stage: 'Stage', condition: 'Condizione', entities: 'Entità', theRest: 'il resto',
		inNoStage: 'Nessuno stage porta a questo source: il diagramma mostra le entità del suo mapping, e nessuna regola le instrada.',
		physical: 'Fisico', logical: 'Logico', compare: 'Confronta', compareAgain: 'Confronta di nuovo', comparing: 'Confronto…', unreadable: 'impossibile leggere il database: {error}',
		missing: 'mancano nel database', extra: 'solo nel database', differs: 'differiscono', inStep: 'allineato', comparedAt: 'confrontato alle {time}',
		stale: 'Lo schema è cambiato dal confronto', onlyInDatabase: 'Solo nel database', table: 'Tabella', differences: 'Differenze',
		pushNotResolved: 'Push non elimina ciò che è solo nel database: {n} tabelle restano come sono.', typeSource: 'Scrivi il source {name} per confermare',
		stepEntities: 'Entità', stepReview: 'Revisione', next: 'Avanti', back: 'Indietro', cancel: 'Annulla',
		statusNew: 'nuova', statusDiffers: 'differisce', statusOnlyInSchema: 'solo nello schema', statusEqual: 'uguale', showEqual: 'Mostra anche ciò che coincide', filter: 'Filtro',
		addToRule: 'Aggiungi le nuove entità alla regola di {source} in {stage}', ruleOther: 'La condizione di {source} in {stage} non è entity.in([...]): aggiungi a mano le nuove entità.',
		chooseOne: 'Scegli un’entità.', removeNote: 'Un’entità solo nello schema viene tolta dal modello.', ruleAdded: 'La regola di {source} in {stage} prende le nuove entità.',
		dataFile: 'Dati (JSON)', entityOfData: 'La sua entità', preview: 'Anteprima',
		stepProperties: 'Proprietà', column: 'Colonna', newName: 'Nome', tablePrefix: 'Prefisso delle tabelle', columnNew: 'nuova', columnDiffers: 'differisce', columnGone: 'non più nel database', goneRemoved: 'tolta dal modello', goneKept: 'resta: λORM le toglie solo tutte, con tutte le modifiche dell’entità scelte', apiSource: 'Un source del dialetto {dialect} è un’API, senza tabelle: il diagramma mostra le sue entità; confronto, push, pull e drop non sono per lui.'
	},
	de: {
		information: 'Informationen', diagram: 'Diagramm', whereTitle: 'Wo er ist', stage: 'Stage', condition: 'Bedingung', entities: 'Entitäten', theRest: 'der Rest',
		inNoStage: 'Kein Stage führt zu diesem Source: das Diagramm zeigt die Entitäten seines Mappings, und keine Regel leitet sie dorthin.',
		physical: 'Physisch', logical: 'Logisch', compare: 'Vergleichen', compareAgain: 'Erneut vergleichen', comparing: 'Vergleiche…', unreadable: 'die Datenbank konnte nicht gelesen werden: {error}',
		missing: 'fehlen in der Datenbank', extra: 'nur in der Datenbank', differs: 'unterscheiden sich', inStep: 'synchron', comparedAt: 'verglichen um {time}',
		stale: 'Das Schema hat sich seit dem Vergleich geändert', onlyInDatabase: 'Nur in der Datenbank', table: 'Tabelle', differences: 'Unterschiede',
		pushNotResolved: 'Push löscht nicht, was nur in der Datenbank ist: {n} Tabellen bleiben, wie sie sind.', typeSource: 'Geben Sie den Source {name} zur Bestätigung ein',
		stepEntities: 'Entitäten', stepReview: 'Prüfung', next: 'Weiter', back: 'Zurück', cancel: 'Abbrechen',
		statusNew: 'neu', statusDiffers: 'unterscheidet sich', statusOnlyInSchema: 'nur im Schema', statusEqual: 'gleich', showEqual: 'Auch Übereinstimmendes zeigen', filter: 'Filter',
		addToRule: 'Die neuen Entitäten zur Regel von {source} in {stage} hinzufügen', ruleOther: 'Die Bedingung von {source} in {stage} ist kein entity.in([...]): fügen Sie die neuen Entitäten von Hand hinzu.',
		chooseOne: 'Wählen Sie eine Entität.', removeNote: 'Eine Entität nur im Schema wird aus dem Modell entfernt.', ruleAdded: 'Die Regel von {source} in {stage} nimmt die neuen Entitäten.',
		dataFile: 'Daten (JSON)', entityOfData: 'Ihre Entität', preview: 'Vorschau',
		stepProperties: 'Eigenschaften', column: 'Spalte', newName: 'Name', tablePrefix: 'Präfix der Tabellen', columnNew: 'neu', columnDiffers: 'abweichend', columnGone: 'nicht mehr in der Datenbank', goneRemoved: 'aus dem Modell entfernt', goneKept: 'bleibt: λORM entfernt nur alle, wenn alle Änderungen der Entität gewählt sind', apiSource: 'Ein source des Dialekts {dialect} ist eine API ohne Tabellen: das Diagramm zeigt ihre Entitäten; Vergleichen, push, pull und drop gelten nicht für sie.'
	},
	nl: {
		information: 'Informatie', diagram: 'Diagram', whereTitle: 'Waar hij is', stage: 'Stage', condition: 'Voorwaarde', entities: 'Entiteiten', theRest: 'de rest',
		inNoStage: 'Geen stage leidt naar deze source: het diagram toont de entiteiten van zijn mapping, en geen regel stuurt ze erheen.',
		physical: 'Fysiek', logical: 'Logisch', compare: 'Vergelijken', compareAgain: 'Opnieuw vergelijken', comparing: 'Vergelijken…', unreadable: 'de database kon niet worden gelezen: {error}',
		missing: 'ontbreken in de database', extra: 'alleen in de database', differs: 'verschillen', inStep: 'in sync', comparedAt: 'vergeleken om {time}',
		stale: 'Het schema is gewijzigd sinds de vergelijking', onlyInDatabase: 'Alleen in de database', table: 'Tabel', differences: 'Verschillen',
		pushNotResolved: 'Push verwijdert niet wat alleen in de database staat: {n} tabellen blijven zoals ze zijn.', typeSource: 'Typ de source {name} om te bevestigen',
		stepEntities: 'Entiteiten', stepReview: 'Controle', next: 'Volgende', back: 'Terug', cancel: 'Annuleren',
		statusNew: 'nieuw', statusDiffers: 'verschilt', statusOnlyInSchema: 'alleen in het schema', statusEqual: 'gelijk', showEqual: 'Ook tonen wat overeenkomt', filter: 'Filter',
		addToRule: 'De nieuwe entiteiten toevoegen aan de regel van {source} in {stage}', ruleOther: 'De voorwaarde van {source} in {stage} is geen entity.in([...]): voeg de nieuwe entiteiten met de hand toe.',
		chooseOne: 'Kies een entiteit.', removeNote: 'Een entiteit alleen in het schema wordt uit het model gehaald.', ruleAdded: 'De regel van {source} in {stage} neemt de nieuwe entiteiten.',
		dataFile: 'Gegevens (JSON)', entityOfData: 'Haar entiteit', preview: 'Voorbeeld',
		stepProperties: 'Eigenschappen', column: 'Kolom', newName: 'Naam', tablePrefix: 'Voorvoegsel van de tabellen', columnNew: 'nieuw', columnDiffers: 'verschilt', columnGone: 'niet meer in de database', goneRemoved: 'uit het model gehaald', goneKept: 'blijft: λORM haalt ze alleen allemaal weg, met alle wijzigingen van de entiteit gekozen', apiSource: 'Een source van dialect {dialect} is een API, zonder tabellen: het diagram toont zijn entiteiten; vergelijken, push, pull en drop zijn er niet voor.'
	},
	ca: {
		information: 'Informació', diagram: 'Diagrama', whereTitle: 'On és', stage: 'Stage', condition: 'Condició', entities: 'Entitats', theRest: 'la resta',
		inNoStage: 'Cap stage no porta a aquest source: el diagrama mostra les entitats del seu mapping, i cap regla no les hi encamina.',
		physical: 'Físic', logical: 'Lògic', compare: 'Comparar', compareAgain: 'Comparar de nou', comparing: 'Comparant…', unreadable: 'no s’ha pogut llegir la base: {error}',
		missing: 'falten a la base', extra: 'només a la base', differs: 'difereixen', inStep: 'en sincronia', comparedAt: 'comparat a les {time}',
		stale: 'L’esquema ha canviat des que es va comparar', onlyInDatabase: 'Només a la base', table: 'Taula', differences: 'Diferències',
		pushNotResolved: 'Push no esborra el que és només a la base: {n} taules queden com són.', typeSource: 'Escriu el source {name} per confirmar',
		stepEntities: 'Entitats', stepReview: 'Revisió', next: 'Següent', back: 'Enrere', cancel: 'Cancel·lar',
		statusNew: 'nova', statusDiffers: 'difereix', statusOnlyInSchema: 'només a l’esquema', statusEqual: 'igual', showEqual: 'Mostrar també el que coincideix', filter: 'Filtre',
		addToRule: 'Afegir les entitats noves a la regla de {source} a {stage}', ruleOther: 'La condició de {source} a {stage} no és entity.in([...]): afegeix-hi a mà les entitats noves.',
		chooseOne: 'Tria una entitat.', removeNote: 'Una entitat només a l’esquema es treu del model.', ruleAdded: 'La regla de {source} a {stage} porta les entitats noves.',
		dataFile: 'Dades (JSON)', entityOfData: 'La seva entitat', preview: 'Previsualització',
		stepProperties: 'Propietats', column: 'Columna', newName: 'Nom', tablePrefix: 'Prefix de les taules', columnNew: 'nova', columnDiffers: 'difereix', columnGone: 'ja no és a la base', goneRemoved: 'es treu del model', goneKept: 'es queda: λORM només les treu totes, amb tots els canvis de l’entitat triats', apiSource: 'Un source de dialecte {dialect} és una API, sense taules: el diagrama mostra les seves entitats; comparar, push, pull i drop no són per a ell.'
	},
	gl: {
		information: 'Información', diagram: 'Diagrama', whereTitle: 'Onde está', stage: 'Stage', condition: 'Condición', entities: 'Entidades', theRest: 'o resto',
		inNoStage: 'Ningún stage leva a este source: o diagrama mostra as entidades do seu mapping, e ningunha regra as encamiña.',
		physical: 'Físico', logical: 'Lóxico', compare: 'Comparar', compareAgain: 'Comparar de novo', comparing: 'Comparando…', unreadable: 'non se puido ler a base: {error}',
		missing: 'faltan na base', extra: 'só na base', differs: 'difiren', inStep: 'en sincronía', comparedAt: 'comparado ás {time}',
		stale: 'O esquema cambiou dende que se comparou', onlyInDatabase: 'Só na base', table: 'Táboa', differences: 'Diferenzas',
		pushNotResolved: 'Push non borra o que está só na base: {n} táboas quedan como están.', typeSource: 'Escribe o source {name} para confirmar',
		stepEntities: 'Entidades', stepReview: 'Revisión', next: 'Seguinte', back: 'Atrás', cancel: 'Cancelar',
		statusNew: 'nova', statusDiffers: 'difire', statusOnlyInSchema: 'só no esquema', statusEqual: 'igual', showEqual: 'Amosar tamén o que coincide', filter: 'Filtro',
		addToRule: 'Engadir as entidades novas á regra de {source} en {stage}', ruleOther: 'A condición de {source} en {stage} non é entity.in([...]): engádelle a man as entidades novas.',
		chooseOne: 'Escolle unha entidade.', removeNote: 'Unha entidade só no esquema quítase do modelo.', ruleAdded: 'A regra de {source} en {stage} leva as entidades novas.',
		dataFile: 'Datos (JSON)', entityOfData: 'A súa entidade', preview: 'Vista previa',
		stepProperties: 'Propiedades', column: 'Columna', newName: 'Nome', tablePrefix: 'Prefixo das táboas', columnNew: 'nova', columnDiffers: 'difire', columnGone: 'xa non está na base', goneRemoved: 'sae do modelo', goneKept: 'queda: λORM só as quita todas, con todos os cambios da entidade escollidos', apiSource: 'Un source de dialecto {dialect} é unha API, sen táboas: o diagrama mostra as súas entidades; comparar, push, pull e drop non son para el.'
	},
	eu: {
		information: 'Informazioa', diagram: 'Diagrama', whereTitle: 'Non dagoen', stage: 'Stage', condition: 'Baldintza', entities: 'Entitateak', theRest: 'gainerakoa',
		inNoStage: 'Ez dago source honetara daraman stage-rik: diagramak bere mappingaren entitateak erakusten ditu, eta ez dago haiek bideratzen dituen araurik.',
		physical: 'Fisikoa', logical: 'Logikoa', compare: 'Alderatu', compareAgain: 'Berriro alderatu', comparing: 'Alderatzen…', unreadable: 'ezin izan da datu-basea irakurri: {error}',
		missing: 'datu-basean falta dira', extra: 'datu-basean bakarrik', differs: 'desberdinak', inStep: 'sinkronizatuta', comparedAt: '{time}(e)tan alderatua',
		stale: 'Eskema aldatu egin da alderatu zenetik', onlyInDatabase: 'Datu-basean bakarrik', table: 'Taula', differences: 'Desberdintasunak',
		pushNotResolved: 'Push-ek ez du ezabatzen datu-basean bakarrik dagoena: {n} taula dauden bezala geratzen dira.', typeSource: 'Idatzi {name} source-a berresteko',
		stepEntities: 'Entitateak', stepReview: 'Berrikuspena', next: 'Hurrengoa', back: 'Atzera', cancel: 'Utzi',
		statusNew: 'berria', statusDiffers: 'desberdina', statusOnlyInSchema: 'eskeman bakarrik', statusEqual: 'berdina', showEqual: 'Bat datorrena ere erakutsi', filter: 'Iragazkia',
		addToRule: 'Gehitu entitate berriak {source}(r)en arauari {stage}-n', ruleOther: '{source}(r)en baldintza {stage}-n ez da entity.in([...]): gehitu eskuz entitate berriak.',
		chooseOne: 'Aukeratu entitate bat.', removeNote: 'Eskeman bakarrik dagoen entitatea eredutik kentzen da.', ruleAdded: '{source}(r)en arauak {stage}-n entitate berriak hartzen ditu.',
		dataFile: 'Datuak (JSON)', entityOfData: 'Bere entitatea', preview: 'Aurrebista',
		stepProperties: 'Propietateak', column: 'Zutabea', newName: 'Izena', tablePrefix: 'Taulen aurrizkia', columnNew: 'berria', columnDiffers: 'desberdina', columnGone: 'ez dago datu-basean', goneRemoved: 'eredutik kentzen da', goneKept: 'geratzen da: λORMek denak bakarrik kentzen ditu, entitatearen aldaketa guztiak aukeratuta', apiSource: '{dialect} dialektoko source bat API bat da, taularik gabe: diagramak bere entitateak erakusten ditu; konparatu, push, pull eta drop ez dira harentzat.'
	}
}

export const sourceMessagesOf = (locale: string | undefined): SourceMessages => MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
