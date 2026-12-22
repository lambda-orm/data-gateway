import { Locale } from './i18n'

/** The texts of the diagram of a source while its model is edited (ModelPanel) */
export interface ModelEditMessages {
	title: string
	choose: string
	removeEntity: string
	removeProperty: string
	addProperty: string
	name: string
	type: string
	length: string
	required: string
	column: string
	/** the columns of its table that no property has */
	fromTable: string
	reading: string
	none: string
	changes: string
	/** what goes along with what was taken out */
	along: string
	undo: string
	/** saving changes the schema, not the database */
	note: string
	taken: string
	key: string
	inherited: string
	extended: string
	onlyInView: string
	onlyInRole: string
	add: string
	close: string
	/** several chosen: {n} */
	several: string
	removeSelected: string
	unselect: string
	hint: string
}

const en: ModelEditMessages = {
	title: 'Entity', choose: 'Choose an entity of the diagram to see its properties.', removeEntity: 'Remove entity', removeProperty: 'Remove {name}', addProperty: 'Add property',
	name: 'Name', type: 'Type', length: 'Length', required: 'Required', column: 'Column', fromTable: 'Column of the table', reading: 'Reading the table…', none: 'every column has its property',
	changes: 'Changes', along: 'They also go:', undo: 'Undo', note: 'Save changes the schema, not the database.', taken: '{name} already exists.',
	key: '{name} is the primary key of {of}: it can’t be removed.', inherited: '{name} is inherited by {of}: remove it where it is defined.', extended: '{of} extends {name}: it can’t be removed.',
	onlyInView: '{name} is the only entity of the view {of}; without it the view would show them all. Change the view first.', onlyInRole: '{name} is all that the role {of} names; without it the role would change what it allows. Change the role first.',
	add: 'Add', close: 'Close', several: '{n} entities selected', removeSelected: 'Remove the {n} selected', unselect: 'Unselect {name}',
	hint: 'click: see its properties · Ctrl/Shift+click or Shift+drag the background: select several · double click: open it · wheel: zoom · drag: move'
}

const MESSAGES: Record<Locale, ModelEditMessages> = {
	en,
	es: {
		title: 'Entidad', choose: 'Elegí una entidad del diagrama para ver sus propiedades.', removeEntity: 'Eliminar entidad', removeProperty: 'Eliminar {name}', addProperty: 'Agregar propiedad',
		name: 'Nombre', type: 'Tipo', length: 'Largo', required: 'Requerida', column: 'Columna', fromTable: 'Columna de la tabla', reading: 'Leyendo la tabla…', none: 'todas las columnas tienen su propiedad',
		changes: 'Cambios', along: 'También se van:', undo: 'Deshacer', note: 'Guardar cambia el esquema, no la base.', taken: '{name} ya existe.',
		key: '{name} es la clave primaria de {of}: no se puede eliminar.', inherited: '{of} hereda {name}: eliminala donde está definida.', extended: '{of} extiende {name}: no se puede eliminar.',
		onlyInView: '{name} es la única entidad de la vista {of}; sin ella la vista las mostraría todas. Cambiá antes la vista.', onlyInRole: '{name} es todo lo que nombra el rol {of}; sin eso cambiaría lo que el rol permite. Cambiá antes el rol.',
		add: 'Agregar', close: 'Cerrar', several: '{n} entidades seleccionadas', removeSelected: 'Eliminar las {n} seleccionadas', unselect: 'Quitar {name} de la selección',
		hint: 'clic: ver sus propiedades · Ctrl/Shift+clic o Shift+arrastrar el fondo: seleccionar varias · doble clic: abrirla · rueda: zoom · arrastrar: mover'
	},
	pt: {
		title: 'Entidade', choose: 'Escolha uma entidade do diagrama para ver suas propriedades.', removeEntity: 'Remover entidade', removeProperty: 'Remover {name}', addProperty: 'Adicionar propriedade',
		name: 'Nome', type: 'Tipo', length: 'Comprimento', required: 'Obrigatória', column: 'Coluna', fromTable: 'Coluna da tabela', reading: 'Lendo a tabela…', none: 'todas as colunas têm sua propriedade',
		changes: 'Alterações', along: 'Também saem:', undo: 'Desfazer', note: 'Salvar altera o esquema, não o banco.', taken: '{name} já existe.',
		key: '{name} é a chave primária de {of}: não pode ser removida.', inherited: '{of} herda {name}: remova-a onde está definida.', extended: '{of} estende {name}: não pode ser removida.',
		onlyInView: '{name} é a única entidade da view {of}; sem ela a view mostraria todas. Altere antes a view.', onlyInRole: '{name} é tudo o que o papel {of} nomeia; sem isso mudaria o que ele permite. Altere antes o papel.',
		add: 'Adicionar', close: 'Fechar', several: '{n} entidades selecionadas', removeSelected: 'Remover as {n} selecionadas', unselect: 'Tirar {name} da seleção',
		hint: 'clique: ver suas propriedades · Ctrl/Shift+clique ou Shift+arrastar o fundo: selecionar várias · clique duplo: abri-la · roda: zoom · arrastar: mover'
	},
	fr: {
		title: 'Entité', choose: 'Choisissez une entité du diagramme pour voir ses propriétés.', removeEntity: 'Supprimer l’entité', removeProperty: 'Supprimer {name}', addProperty: 'Ajouter une propriété',
		name: 'Nom', type: 'Type', length: 'Longueur', required: 'Obligatoire', column: 'Colonne', fromTable: 'Colonne de la table', reading: 'Lecture de la table…', none: 'chaque colonne a sa propriété',
		changes: 'Modifications', along: 'Partent aussi :', undo: 'Annuler', note: 'Enregistrer modifie le schéma, pas la base.', taken: '{name} existe déjà.',
		key: '{name} est la clé primaire de {of} : elle ne peut pas être supprimée.', inherited: '{of} hérite de {name} : supprimez-la là où elle est définie.', extended: '{of} étend {name} : elle ne peut pas être supprimée.',
		onlyInView: '{name} est la seule entité de la vue {of} ; sans elle la vue les montrerait toutes. Modifiez d’abord la vue.', onlyInRole: '{name} est tout ce que nomme le rôle {of} ; sans cela, ce qu’il permet changerait. Modifiez d’abord le rôle.',
		add: 'Ajouter', close: 'Fermer', several: '{n} entités sélectionnées', removeSelected: 'Supprimer les {n} sélectionnées', unselect: 'Retirer {name} de la sélection',
		hint: 'clic : voir ses propriétés · Ctrl/Maj+clic ou Maj+glisser le fond : en sélectionner plusieurs · double clic : l’ouvrir · molette : zoom · glisser : déplacer'
	},
	it: {
		title: 'Entità', choose: 'Scegli un’entità del diagramma per vederne le proprietà.', removeEntity: 'Rimuovi entità', removeProperty: 'Rimuovi {name}', addProperty: 'Aggiungi proprietà',
		name: 'Nome', type: 'Tipo', length: 'Lunghezza', required: 'Obbligatoria', column: 'Colonna', fromTable: 'Colonna della tabella', reading: 'Lettura della tabella…', none: 'ogni colonna ha la sua proprietà',
		changes: 'Modifiche', along: 'Se ne vanno anche:', undo: 'Annulla', note: 'Salvare cambia lo schema, non il database.', taken: '{name} esiste già.',
		key: '{name} è la chiave primaria di {of}: non si può rimuovere.', inherited: '{of} eredita {name}: rimuovila dove è definita.', extended: '{of} estende {name}: non si può rimuovere.',
		onlyInView: '{name} è l’unica entità della vista {of}; senza di essa la vista le mostrerebbe tutte. Cambia prima la vista.', onlyInRole: '{name} è tutto ciò che nomina il ruolo {of}; senza, cambierebbe ciò che permette. Cambia prima il ruolo.',
		add: 'Aggiungi', close: 'Chiudi', several: '{n} entità selezionate', removeSelected: 'Rimuovi le {n} selezionate', unselect: 'Togli {name} dalla selezione',
		hint: 'clic: vedere le sue proprietà · Ctrl/Maiusc+clic o Maiusc+trascinare lo sfondo: selezionarne varie · doppio clic: aprirla · rotella: zoom · trascinare: spostare'
	},
	de: {
		title: 'Entität', choose: 'Wählen Sie eine Entität im Diagramm, um ihre Eigenschaften zu sehen.', removeEntity: 'Entität entfernen', removeProperty: '{name} entfernen', addProperty: 'Eigenschaft hinzufügen',
		name: 'Name', type: 'Typ', length: 'Länge', required: 'Pflicht', column: 'Spalte', fromTable: 'Spalte der Tabelle', reading: 'Tabelle wird gelesen…', none: 'jede Spalte hat ihre Eigenschaft',
		changes: 'Änderungen', along: 'Entfällt ebenfalls:', undo: 'Rückgängig', note: 'Speichern ändert das Schema, nicht die Datenbank.', taken: '{name} gibt es bereits.',
		key: '{name} ist der Primärschlüssel von {of} und kann nicht entfernt werden.', inherited: '{of} erbt {name}: dort entfernen, wo sie definiert ist.', extended: '{of} erweitert {name}: kann nicht entfernt werden.',
		onlyInView: '{name} ist die einzige Entität der View {of}; ohne sie würde die View alle zeigen. Ändern Sie zuerst die View.', onlyInRole: '{name} ist alles, was die Rolle {of} nennt; ohne es würde sich ändern, was sie erlaubt. Ändern Sie zuerst die Rolle.',
		add: 'Hinzufügen', close: 'Schließen', several: '{n} Entitäten ausgewählt', removeSelected: 'Die {n} ausgewählten entfernen', unselect: '{name} abwählen',
		hint: 'Klick: Eigenschaften ansehen · Strg/Umschalt+Klick oder Umschalt+Ziehen des Hintergrunds: mehrere auswählen · Doppelklick: öffnen · Rad: Zoom · Ziehen: verschieben'
	},
	nl: {
		title: 'Entiteit', choose: 'Kies een entiteit van het diagram om de eigenschappen te zien.', removeEntity: 'Entiteit verwijderen', removeProperty: '{name} verwijderen', addProperty: 'Eigenschap toevoegen',
		name: 'Naam', type: 'Type', length: 'Lengte', required: 'Verplicht', column: 'Kolom', fromTable: 'Kolom van de tabel', reading: 'Tabel wordt gelezen…', none: 'elke kolom heeft een eigenschap',
		changes: 'Wijzigingen', along: 'Verdwijnt ook:', undo: 'Ongedaan maken', note: 'Opslaan wijzigt het schema, niet de database.', taken: '{name} bestaat al.',
		key: '{name} is de primaire sleutel van {of} en kan niet worden verwijderd.', inherited: '{of} erft {name}: verwijder die waar ze is gedefinieerd.', extended: '{of} breidt {name} uit: kan niet worden verwijderd.',
		onlyInView: '{name} is de enige entiteit van de view {of}; zonder toont de view ze allemaal. Wijzig eerst de view.', onlyInRole: '{name} is alles wat de rol {of} noemt; zonder verandert wat ze toestaat. Wijzig eerst de rol.',
		add: 'Toevoegen', close: 'Sluiten', several: '{n} entiteiten geselecteerd', removeSelected: 'De {n} geselecteerde verwijderen', unselect: '{name} deselecteren',
		hint: 'klik: eigenschappen zien · Ctrl/Shift+klik of Shift+achtergrond slepen: meerdere selecteren · dubbelklik: openen · wiel: zoom · slepen: verplaatsen'
	},
	ca: {
		title: 'Entitat', choose: 'Tria una entitat del diagrama per veure’n les propietats.', removeEntity: 'Elimina l’entitat', removeProperty: 'Elimina {name}', addProperty: 'Afegeix una propietat',
		name: 'Nom', type: 'Tipus', length: 'Longitud', required: 'Obligatòria', column: 'Columna', fromTable: 'Columna de la taula', reading: 'Llegint la taula…', none: 'cada columna té la seva propietat',
		changes: 'Canvis', along: 'També se’n van:', undo: 'Desfés', note: 'Desar canvia l’esquema, no la base.', taken: '{name} ja existeix.',
		key: '{name} és la clau primària de {of}: no es pot eliminar.', inherited: '{of} hereta {name}: elimina-la on està definida.', extended: '{of} estén {name}: no es pot eliminar.',
		onlyInView: '{name} és l’única entitat de la vista {of}; sense ella la vista les mostraria totes. Canvia abans la vista.', onlyInRole: '{name} és tot el que anomena el rol {of}; sense això canviaria el que permet. Canvia abans el rol.',
		add: 'Afegeix', close: 'Tanca', several: '{n} entitats seleccionades', removeSelected: 'Elimina les {n} seleccionades', unselect: 'Treu {name} de la selecció',
		hint: 'clic: veure’n les propietats · Ctrl/Maj+clic o Maj+arrossegar el fons: seleccionar-ne diverses · doble clic: obrir-la · roda: zoom · arrossegar: moure'
	},
	gl: {
		title: 'Entidade', choose: 'Escolle unha entidade do diagrama para ver as súas propiedades.', removeEntity: 'Eliminar entidade', removeProperty: 'Eliminar {name}', addProperty: 'Engadir propiedade',
		name: 'Nome', type: 'Tipo', length: 'Lonxitude', required: 'Obrigatoria', column: 'Columna', fromTable: 'Columna da táboa', reading: 'Lendo a táboa…', none: 'todas as columnas teñen a súa propiedade',
		changes: 'Cambios', along: 'Tamén marchan:', undo: 'Desfacer', note: 'Gardar cambia o esquema, non a base.', taken: '{name} xa existe.',
		key: '{name} é a clave primaria de {of}: non se pode eliminar.', inherited: '{of} herda {name}: elimínaa onde está definida.', extended: '{of} estende {name}: non se pode eliminar.',
		onlyInView: '{name} é a única entidade da vista {of}; sen ela a vista amosaríaas todas. Cambia antes a vista.', onlyInRole: '{name} é todo o que nomea o rol {of}; sen iso cambiaría o que permite. Cambia antes o rol.',
		add: 'Engadir', close: 'Pechar', several: '{n} entidades seleccionadas', removeSelected: 'Eliminar as {n} seleccionadas', unselect: 'Quitar {name} da selección',
		hint: 'clic: ver as súas propiedades · Ctrl/Maiús+clic ou Maiús+arrastrar o fondo: seleccionar varias · dobre clic: abrila · roda: zoom · arrastrar: mover'
	},
	eu: {
		title: 'Entitatea', choose: 'Aukeratu diagramako entitate bat bere propietateak ikusteko.', removeEntity: 'Kendu entitatea', removeProperty: 'Kendu {name}', addProperty: 'Gehitu propietatea',
		name: 'Izena', type: 'Mota', length: 'Luzera', required: 'Beharrezkoa', column: 'Zutabea', fromTable: 'Taularen zutabea', reading: 'Taula irakurtzen…', none: 'zutabe guztiek dute propietatea',
		changes: 'Aldaketak', along: 'Hauek ere kentzen dira:', undo: 'Desegin', note: 'Gordetzeak eskema aldatzen du, ez datu-basea.', taken: '{name} badago lehendik.',
		key: '{name} da {of} entitatearen gako nagusia: ezin da kendu.', inherited: '{of} entitateak {name} heredatzen du: kendu definituta dagoen lekuan.', extended: '{of} entitateak {name} hedatzen du: ezin da kendu.',
		onlyInView: '{name} da {of} bistako entitate bakarra; hori gabe bistak denak erakutsiko lituzke. Aldatu lehenik bista.', onlyInRole: '{name} da {of} rolak izendatzen duen guztia; hori gabe baimentzen duena aldatuko litzateke. Aldatu lehenik rola.',
		add: 'Gehitu', close: 'Itxi', several: '{n} entitate hautatuta', removeSelected: 'Kendu hautatutako {n}ak', unselect: 'Kendu {name} hautapenetik',
		hint: 'klik: propietateak ikusi · Ktrl/Maius+klik edo Maius+hondoa arrastatu: hainbat hautatu · klik bikoitza: ireki · gurpila: zoom · arrastatu: mugitu'
	}
}

export const modelEditMessagesOf = (locale: string | undefined): ModelEditMessages => MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
