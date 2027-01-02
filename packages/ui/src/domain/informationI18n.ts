import { Locale } from './i18n'

/** The texts of the tab Information of an item: what it is and where. λORM's names (source, stage, mapping, view…) are not translated */
export interface InformationMessages {
	information: string
	name: string
	description: string
	kind: string
	schema: string
	project: string
	folder: string
	file: string
	version: string
	created: string
	updated: string
	usedBy: string
	entities: string
	abstracts: string
	enums: string
	properties: string
	relations: string
	values: string
	indexes: string
	constraints: string
	primaryKey: string
	uniqueKey: string
	extends: string
	extendedBy: string
	referencedBy: string
	entity: string
	abstractEntity: string
	viewEntity: string
	role: string
	roles: string
	projects: string
	elements: string
	signature: string
	tests: string
	dialects: string
	on: string
	query: string
	script: string
	diagram: string
	stageDiagram: string
	panel: string
	cards: string
	refresh: string
	byHand: string
	lines: string
	size: string
	content: string
	list: string
	defined: string
	notDefined: string
	definition: string
}

type Row = [keyof InformationMessages, string, string, string, string, string, string, string, string, string, string]

// en, es, pt, fr, it, de, nl, ca, gl, eu
const ROWS: Row[] = [
	['information', 'Information', 'Información', 'Informação', 'Informations', 'Informazioni', 'Informationen', 'Informatie', 'Informació', 'Información', 'Informazioa'],
	['name', 'Name', 'Nombre', 'Nome', 'Nom', 'Nome', 'Name', 'Naam', 'Nom', 'Nome', 'Izena'],
	['description', 'Description', 'Descripción', 'Descrição', 'Description', 'Descrizione', 'Beschreibung', 'Beschrijving', 'Descripció', 'Descrición', 'Deskribapena'],
	['kind', 'Kind', 'Tipo', 'Tipo', 'Type', 'Tipo', 'Art', 'Soort', 'Tipus', 'Tipo', 'Mota'],
	['schema', 'Schema', 'Esquema', 'Esquema', 'Schéma', 'Schema', 'Schema', 'Schema', 'Esquema', 'Esquema', 'Eskema'],
	['project', 'Project', 'Proyecto', 'Projeto', 'Projet', 'Progetto', 'Projekt', 'Project', 'Projecte', 'Proxecto', 'Proiektua'],
	['folder', 'Folder', 'Carpeta', 'Pasta', 'Dossier', 'Cartella', 'Ordner', 'Map', 'Carpeta', 'Cartafol', 'Karpeta'],
	['file', 'File', 'Archivo', 'Arquivo', 'Fichier', 'File', 'Datei', 'Bestand', 'Fitxer', 'Ficheiro', 'Fitxategia'],
	['version', 'Version', 'Versión', 'Versão', 'Version', 'Versione', 'Version', 'Versie', 'Versió', 'Versión', 'Bertsioa'],
	['created', 'Created', 'Creado', 'Criado', 'Créé', 'Creato', 'Erstellt', 'Gemaakt', 'Creat', 'Creado', 'Sortua'],
	['updated', 'Last change', 'Último cambio', 'Última alteração', 'Dernière modification', 'Ultima modifica', 'Letzte Änderung', 'Laatste wijziging', 'Darrer canvi', 'Último cambio', 'Azken aldaketa'],
	['usedBy', 'Used by', 'Usado por', 'Usado por', 'Utilisé par', 'Usato da', 'Verwendet von', 'Gebruikt door', 'Usat per', 'Usado por', 'Nork erabiltzen du'],
	['entities', 'Entities', 'Entidades', 'Entidades', 'Entités', 'Entità', 'Entitäten', 'Entiteiten', 'Entitats', 'Entidades', 'Entitateak'],
	['abstracts', 'Abstract entities', 'Entidades abstractas', 'Entidades abstratas', 'Entités abstraites', 'Entità astratte', 'Abstrakte Entitäten', 'Abstracte entiteiten', 'Entitats abstractes', 'Entidades abstractas', 'Entitate abstraktuak'],
	['enums', 'Enums', 'Enums', 'Enums', 'Enums', 'Enum', 'Enums', 'Enums', 'Enums', 'Enums', 'Enumak'],
	['properties', 'Properties', 'Propiedades', 'Propriedades', 'Propriétés', 'Proprietà', 'Eigenschaften', 'Eigenschappen', 'Propietats', 'Propiedades', 'Propietateak'],
	['relations', 'Relations', 'Relaciones', 'Relações', 'Relations', 'Relazioni', 'Beziehungen', 'Relaties', 'Relacions', 'Relacións', 'Erlazioak'],
	['values', 'Values', 'Valores', 'Valores', 'Valeurs', 'Valori', 'Werte', 'Waarden', 'Valors', 'Valores', 'Balioak'],
	['indexes', 'Indexes', 'Índices', 'Índices', 'Index', 'Indici', 'Indizes', 'Indexen', 'Índexs', 'Índices', 'Indizeak'],
	['constraints', 'Constraints', 'Restricciones', 'Restrições', 'Contraintes', 'Vincoli', 'Constraints', 'Beperkingen', 'Restriccions', 'Restricións', 'Murrizketak'],
	['primaryKey', 'Primary key', 'Clave primaria', 'Chave primária', 'Clé primaire', 'Chiave primaria', 'Primärschlüssel', 'Primaire sleutel', 'Clau primària', 'Clave primaria', 'Gako nagusia'],
	['uniqueKey', 'Unique key', 'Clave única', 'Chave única', 'Clé unique', 'Chiave univoca', 'Eindeutiger Schlüssel', 'Unieke sleutel', 'Clau única', 'Clave única', 'Gako bakarra'],
	['extends', 'Extends', 'Extiende', 'Estende', 'Étend', 'Estende', 'Erweitert', 'Breidt uit', 'Estén', 'Estende', 'Hedatzen du'],
	['extendedBy', 'Extended by', 'La extienden', 'Estendida por', 'Étendue par', 'Estesa da', 'Erweitert von', 'Uitgebreid door', "L'estenen", 'Esténdena', 'Hedatzen dutenak'],
	['referencedBy', 'Referenced by', 'La referencian', 'Referenciada por', 'Référencée par', 'Referenziata da', 'Referenziert von', 'Verwezen door', 'La referencien', 'Referénciana', 'Aipatzen dutenak'],
	['entity', 'Entity', 'Entidad', 'Entidade', 'Entité', 'Entità', 'Entität', 'Entiteit', 'Entitat', 'Entidade', 'Entitatea'],
	['abstractEntity', 'Abstract entity', 'Entidad abstracta', 'Entidade abstrata', 'Entité abstraite', 'Entità astratta', 'Abstrakte Entität', 'Abstracte entiteit', 'Entitat abstracta', 'Entidade abstracta', 'Entitate abstraktua'],
	['viewEntity', 'Entity that is a view', 'Entidad que es una vista', 'Entidade que é uma visão', 'Entité qui est une vue', 'Entità che è una vista', 'Entität, die eine Sicht ist', 'Entiteit die een view is', 'Entitat que és una vista', 'Entidade que é unha vista', 'Ikuspegi bat den entitatea'],
	['role', 'Role', 'Rol', 'Papel', 'Rôle', 'Ruolo', 'Rolle', 'Rol', 'Rol', 'Rol', 'Rola'],
	['roles', 'Roles', 'Roles', 'Papéis', 'Rôles', 'Ruoli', 'Rollen', 'Rollen', 'Rols', 'Roles', 'Rolak'],
	['projects', 'Projects', 'Proyectos', 'Projetos', 'Projets', 'Progetti', 'Projekte', 'Projecten', 'Projectes', 'Proxectos', 'Proiektuak'],
	['elements', 'Elements', 'Elementos', 'Elementos', 'Éléments', 'Elementi', 'Elemente', 'Elementen', 'Elements', 'Elementos', 'Elementuak'],
	['signature', 'Signature', 'Firma', 'Assinatura', 'Signature', 'Firma', 'Signatur', 'Signatuur', 'Signatura', 'Sinatura', 'Sinadura'],
	['tests', 'Tests', 'Tests', 'Testes', 'Tests', 'Test', 'Tests', 'Tests', 'Tests', 'Tests', 'Testak'],
	['dialects', 'Dialects', 'Dialectos', 'Dialetos', 'Dialectes', 'Dialetti', 'Dialekte', 'Dialecten', 'Dialectes', 'Dialectos', 'Dialektoak'],
	['on', 'When', 'Cuándo', 'Quando', 'Quand', 'Quando', 'Wann', 'Wanneer', 'Quan', 'Cando', 'Noiz'],
	['query', 'Query', 'Consulta', 'Consulta', 'Requête', 'Query', 'Abfrage', 'Query', 'Consulta', 'Consulta', 'Kontsulta'],
	['script', 'Script', 'Script', 'Script', 'Script', 'Script', 'Skript', 'Script', 'Script', 'Script', 'Scripta'],
	['diagram', 'Diagram', 'Diagrama', 'Diagrama', 'Diagramme', 'Diagramma', 'Diagramm', 'Diagram', 'Diagrama', 'Diagrama', 'Diagrama'],
	['stageDiagram', 'Diagram of a stage', 'Diagrama de un stage', 'Diagrama de um stage', "Diagramme d'un stage", 'Diagramma di uno stage', 'Diagramm eines Stage', 'Diagram van een stage', "Diagrama d'un stage", 'Diagrama dun stage', 'Stage baten diagrama'],
	['panel', 'Dashboard', 'Dashboard', 'Dashboard', 'Tableau de bord', 'Dashboard', 'Dashboard', 'Dashboard', 'Dashboard', 'Dashboard', 'Dashboarda'],
	['cards', 'Cards', 'Tarjetas', 'Cartões', 'Cartes', 'Schede', 'Karten', 'Kaarten', 'Targetes', 'Tarxetas', 'Txartelak'],
	['refresh', 'Refreshes every', 'Se actualiza cada', 'Atualiza a cada', 'Actualisé toutes les', 'Si aggiorna ogni', 'Aktualisiert alle', 'Ververst elke', "S'actualitza cada", 'Actualízase cada', 'Zenbatero freskatzen da'],
	['byHand', 'by hand', 'a mano', 'manualmente', 'à la main', 'a mano', 'von Hand', 'handmatig', 'a mà', 'a man', 'eskuz'],
	['lines', 'Lines', 'Líneas', 'Linhas', 'Lignes', 'Righe', 'Zeilen', 'Regels', 'Línies', 'Liñas', 'Lerroak'],
	['size', 'Size', 'Tamaño', 'Tamanho', 'Taille', 'Dimensione', 'Größe', 'Grootte', 'Mida', 'Tamaño', 'Tamaina'],
	['content', 'Content', 'Contenido', 'Conteúdo', 'Contenu', 'Contenuto', 'Inhalt', 'Inhoud', 'Contingut', 'Contido', 'Edukia'],
	['list', 'List', 'Lista', 'Lista', 'Liste', 'Elenco', 'Liste', 'Lijst', 'Llista', 'Lista', 'Zerrenda'],
	['defined', 'With a value', 'Con valor', 'Com valor', 'Avec une valeur', 'Con un valore', 'Mit Wert', 'Met waarde', 'Amb valor', 'Con valor', 'Balioarekin'],
	['notDefined', 'Without a value', 'Sin valor', 'Sem valor', 'Sans valeur', 'Senza valore', 'Ohne Wert', 'Zonder waarde', 'Sense valor', 'Sen valor', 'Baliorik gabe'],
	['definition', 'Definition', 'Definición', 'Definição', 'Définition', 'Definizione', 'Definition', 'Definitie', 'Definició', 'Definición', 'Definizioa']
]

const ORDER: Locale[] = ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']

const BY_LOCALE = Object.fromEntries(ORDER.map((locale, i) => [locale, Object.fromEntries(ROWS.map(row => [row[0], row[i + 1]])) as unknown as InformationMessages])) as Record<Locale, InformationMessages>

export const informationMessagesOf = (locale: string | undefined): InformationMessages =>
	BY_LOCALE[locale as Locale] ?? BY_LOCALE[(locale ?? '').slice(0, 2) as Locale] ?? BY_LOCALE.en
