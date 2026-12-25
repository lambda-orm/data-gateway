/** The languages the components speak */
export type Locale = 'en' | 'es' | 'pt' | 'fr' | 'it' | 'de' | 'nl' | 'ca' | 'gl' | 'eu'

/** Each language with its own name, for a selector */
export const LOCALES: { code: Locale, name: string }[] = [
	{ code: 'en', name: 'English' },
	{ code: 'es', name: 'Español' },
	{ code: 'pt', name: 'Português' },
	{ code: 'fr', name: 'Français' },
	{ code: 'it', name: 'Italiano' },
	{ code: 'de', name: 'Deutsch' },
	{ code: 'nl', name: 'Nederlands' },
	{ code: 'ca', name: 'Català' },
	{ code: 'gl', name: 'Galego' },
	{ code: 'eu', name: 'Euskara' }
]

/** The texts of the components; {name} is replaced. Operation names (plan, execute…) are the API's and stay as they are. */
export interface Messages {
	schema: string
	choose: string
	mode: string
	query: string
	script: string
	data: string
	options: string
	topic: string
	chunk: string
	runShortcut: string
	history: string
	clearHistory: string
	runToSee: string
	useName: string
	didYouMean: string
	rows: string
	copy: string
	copied: string
	/** the tabs of a result (json and yaml are names) */
	viewTree: string
	viewTable: string
	export: string
	tsv: string
	/** the banner of a result larger than what its views show: First {shown} rows of {total} */
	showing: string
	/** a read in streaming (gateway ≥ 8.2): while it comes, stopping it, and how it ended */
	reading: string
	stop: string
	clearResult: string
	clearResultHint: string
	showMore: string
	stoppedAt: string
	cutAt: string
	tooLargeToShow: string
	/** the choice of how many rows the views show */
	rowsToShow: string
	allRows: string
	saveToFile: string
	saveToFileHint: string
	saving: string
	savedTo: string
	savedIncomplete: string
	savedCut: string
	firstRows: string
	total: string
	historyEmpty: string
	historyRestore: string
	colWhen: string
	colResult: string
	colRows: string
	colSize: string
	colTotal: string
	colFirstRows: string
	colFile: string
	savedRows: string
	savedIncompleteTo: string
	copyPath: string
	copyName: string
	fileNameOnly: string
	reasonNoCredential: string
	reasonScriptsDisabled: string
	reasonNoPermission: string
	noticeNoSchema: string
	noticeCredential: string
	newTab: string
	tabNamed: string
	close: string
	tabLimit: string
	tabName: string
	model: string
	entity: string
	/** how far around the entity a diagram goes */
	around: string
	depth1: string
	depth2: string
	wholeModel: string
	namesOnly: string
	fit: string
	summary: string
	loadingModel: string
	noDomain: string
	diagramHint: string
	relayout: string
	diagramEditHint: string
	relationNames: string
	/** the options of the diagram of an entity (several at once) */
	diagramOptions: string
	relatedEntities: string
	extendedEntities: string
	detail: string
	detailAll: string
	detailKeys: string
	detailPk: string
	detailName: string
	addRelated: string
	relatedTitle: string
	addChosen: string
	allNone: string
	cancelAdd: string
	exportAs: string
	toolSelect: string
	toolMove: string
	zoomIn: string
	zoomOut: string
	removeSelected: string
	copyQuery: string
	formatQueryText: string
	copiedQuery: string
	diagramQuery: string
	selectHint: string
	removeFromDiagram: string
	/** the whole diagram small, with what the view shows: shown or hidden */
	outline: string
	findEntity: string
	forbiddenTitle: string
	forbiddenRole: string
	forbiddenHint: string
	notInRole: string
	notInRoleUnknown: string
	/** The tab of run and of its views: the rows of the last run (result), plan, metadata, model… */
	executeTab: string
	dockFold: string
	dockUnfold: string
	dockResize: string
	arrange: string
	arrangeLayered: string
	arrangeLayeredDown: string
	arrangeForce: string
	arrangeStress: string
	arrangeTree: string
	arrangeGrid: string
	filterProperties: string
	noEntityFound: string
	/** the dialog of "save to file…" and the first rows of a large result */
	firstRowsHint: string
	downloadAll: string
	saveAllToFiles: string
	saveTitle: string
	saveFormat: string
	saveGzip: string
	saveSplit: string
	saveByRows: string
	saveBySize: string
	saveSizeHint: string
	saveNames: string
	saveFolderHint: string
	saveNoFile: string
	saveDownload: string
	save: string
	saveCancel: string
	saveInvalid: string
	savedRowsParts: string
}

const en: Messages = {
	schema: 'schema', choose: 'choose…', mode: 'mode', query: 'query', script: 'script', data: 'data', options: 'options', topic: 'topic', chunk: 'chunk',
	viewTree: 'tree', viewTable: 'table', runShortcut: 'Ctrl+Enter', history: 'history', clearHistory: 'clear history', runToSee: 'Run an action to see its result.', useName: 'use {name}', didYouMean: 'Did you mean', rows: '{n} rows', copy: 'copy', copied: 'copied', export: 'export', tsv: 'TXT (tab-separated)',
	showing: 'First {shown} rows of {total}',
	reading: 'reading… {n} rows', stop: 'stop', clearResult: 'clear', clearResultHint: 'Let go of the results kept in the browser: a large read takes hundreds of MB until another replaces it', showMore: 'show {n} more', stoppedAt: 'Stopped: the {n} rows read until then.',
	cutAt: 'Stopped at {n} rows, the most the workbench keeps: page the query (.page(1, n)) or filter it more.',
	tooLargeToShow: 'The text is {size}: too large to show here. Show fewer rows, use the tree or the table, or export it.',
	rowsToShow: 'rows to show', allRows: 'all',
	saveToFile: 'save to file…', saveToFileHint: 'Runs the query writing its rows to a JSON Lines file (a row per line) as they come, without keeping them here', saving: 'saving… {n} rows',
	savedTo: 'Saved {n} rows to {file}.', savedIncomplete: 'Incomplete: {n} rows saved to {file} before the error.',
	savedCut: 'Stopped at {n} rows: this browser keeps the file in memory until its end. For more, use Chrome, Edge or the desktop IDE, which write it to the disk as it comes.',
	firstRows: 'first rows {t}', total: 'total {t}', historyEmpty: 'No execution yet.', historyRestore: 'load in the editor',
	colWhen: 'when', colResult: 'result', colRows: 'rows', colSize: 'size', colTotal: 'total', colFirstRows: 'first rows', colFile: 'file',
	savedRows: 'Saved {n} rows to', savedIncompleteTo: 'Incomplete: {n} rows saved before the error to', copyPath: 'copy the path', copyName: 'copy the name',
	fileNameOnly: 'The browser tells the page only the name of the file, not its folder: it is where you chose to save it. The desktop IDE keeps the whole path.',
	reasonNoCredential: 'no credential yet', reasonScriptsDisabled: 'scripts are disabled on this schema',
	reasonNoPermission: '"{name}" has no {permission} permission', noticeNoSchema: 'no schema is ready',
	noticeCredential: 'the credential is not valid for this schema', newTab: 'new tab', tabNamed: 'Query', close: 'close', tabLimit: 'at most {n} tabs', tabName: 'tab name', model: 'Model', entity: 'entity', around: 'around', depth1: 'neighbours', depth2: '2 levels', wholeModel: 'whole model', namesOnly: 'names only', fit: 'fit', summary: 'entities: {entities} · relations: {relations}', loadingModel: 'Drawing the model…', noDomain: 'this gateway gives no domain', diagramHint: 'click: center on it · double click: query it · wheel: zoom · drag: move', relayout: 'lay out again', diagramEditHint: 'drag a box or a line: move it · double click on a line: put it back · on a box: open it · × or Delete: remove the box · wheel: zoom · drag the background: move', relationNames: 'relation names', diagramOptions: 'options', relatedEntities: 'related entities', extendedEntities: 'extended entities', detail: 'show', detailAll: 'all properties', detailKeys: 'keys (PK and FK)', detailPk: 'primary key', detailName: 'table name only', addRelated: 'add the related tables', relatedTitle: 'Related tables of {name} not in the diagram', addChosen: 'add', allNone: 'all / none', cancelAdd: 'cancel', exportAs: 'export', toolSelect: 'select', toolMove: 'move', zoomIn: 'zoom in', zoomOut: 'zoom out', removeSelected: 'remove the selected ({n})', copyQuery: 'copy the query', formatQueryText: 'format the query', copiedQuery: 'copied', diagramQuery: 'query of the diagram: its data', selectHint: 'Shift/Ctrl+click or Shift+drag the background: select several (drag one to move them, Delete to remove them) · Ctrl+A: all · Esc: none', removeFromDiagram: 'remove from the diagram', outline: 'outline: the whole diagram', findEntity: 'Find an entity', forbiddenTitle: 'Not allowed for your role', forbiddenRole: 'the role {role} can\'t {action} {what}', forbiddenHint: 'Choose another role in the tab of the schema, or ask for one that allows it.', notInRole: 'Not in what your role {role} sees: {names}. Choose another role in the tab of the schema, or ask for one that has them.', notInRoleUnknown: 'Not in what your role sees: {names}. Choose another role in the tab of the schema, or ask for one that has them.', executeTab: 'execute', dockFold: 'fold', dockUnfold: 'unfold', dockResize: 'height (drag, or the arrows)', arrange: 'Arrange', arrangeLayered: 'Layers, left to right', arrangeLayeredDown: 'Layers, top to bottom', arrangeForce: 'Forces', arrangeStress: 'Spread out', arrangeTree: 'Tree', arrangeGrid: 'Grid', filterProperties: 'Filter properties', noEntityFound: 'no entity with that name',
	firstRowsHint: 'only these are shown here; to have all of them:', downloadAll: 'download all', saveAllToFiles: 'save to file(s)…', saveTitle: 'Save to file', saveFormat: 'JSON Lines: a row per line, written as they come', saveGzip: 'compress (gzip)', saveSplit: 'split into several files', saveByRows: 'rows per file', saveBySize: 'MB per file', saveSizeHint: 'the size before gzip', saveNames: 'file names', saveNoFile: 'Nothing was saved: no file or folder was chosen.', saveDownload: 'download it', saveFolderHint: 'With several files you choose a folder once; a browser that can\'t writes each one as a download.', save: 'save', saveCancel: 'cancel', saveInvalid: 'a whole number greater than 0', savedRowsParts: 'Saved {n} rows in {parts} files to'
}

const MESSAGES: Record<Locale, Messages> = {
	en,
	es: {
		schema: 'esquema', choose: 'elegir…', mode: 'modo', query: 'consulta', script: 'script', data: 'datos', options: 'opciones', topic: 'tópico', chunk: 'lote',
		viewTree: 'árbol', viewTable: 'tabla', runShortcut: 'Ctrl+Enter', history: 'historial', clearHistory: 'borrar historial', runToSee: 'Ejecutá una acción para ver su resultado.', useName: 'usar {name}', didYouMean: '¿Quisiste decir', rows: '{n} filas', copy: 'copiar', copied: 'copiado', export: 'exportar', tsv: 'TXT (separado por tabulaciones)',
		showing: 'Primeras {shown} filas de {total}',
		reading: 'leyendo… {n} filas', stop: 'parar', clearResult: 'liberar', clearResultHint: 'Soltar los resultados que guarda el navegador: una lectura grande ocupa cientos de MB hasta que otra la reemplaza', showMore: 'mostrar {n} más', stoppedAt: 'Parado: las {n} filas leídas hasta ahí.',
		cutAt: 'Se paró en {n} filas, lo más que guarda el área de trabajo: paginá la consulta (.page(1, n)) o filtrala más.',
		tooLargeToShow: 'El texto tiene {size}: demasiado grande para mostrarlo acá. Mostrá menos filas, usá el árbol o la tabla, o exportalo.',
		rowsToShow: 'filas a mostrar', allRows: 'todas',
		saveToFile: 'grabar en archivo…', saveToFileHint: 'Ejecuta la consulta grabando sus filas en un archivo JSON Lines (una fila por línea) a medida que llegan, sin guardarlas acá', saving: 'grabando… {n} filas',
		savedTo: 'Se grabaron {n} filas en {file}.', savedIncomplete: 'Incompleto: se grabaron {n} filas en {file} antes del error.',
		savedCut: 'Se paró en {n} filas: este navegador guarda el archivo en memoria hasta el final. Para más, usá Chrome, Edge o el IDE de escritorio, que lo escriben en el disco a medida que llega.',
		firstRows: 'primeras filas {t}', total: 'total {t}', historyEmpty: 'Todavía no hay ejecuciones.', historyRestore: 'cargar en el editor',
		colWhen: 'cuándo', colResult: 'resultado', colRows: 'filas', colSize: 'tamaño', colTotal: 'total', colFirstRows: 'primeras filas', colFile: 'archivo',
		savedRows: 'Se grabaron {n} filas en', savedIncompleteTo: 'Incompleto: se grabaron {n} filas antes del error en', copyPath: 'copiar la ruta', copyName: 'copiar el nombre',
		fileNameOnly: 'El navegador le da a la página solo el nombre del archivo, no su carpeta: está donde elegiste guardarlo. El IDE de escritorio guarda la ruta completa.',
		reasonNoCredential: 'todavía no hay credencial', reasonScriptsDisabled: 'los scripts están deshabilitados en este esquema',
		reasonNoPermission: '"{name}" no tiene el permiso {permission}', noticeNoSchema: 'ningún esquema está listo',
		noticeCredential: 'la credencial no es válida para este esquema', newTab: 'nueva pestaña', tabNamed: 'Consulta', close: 'cerrar', tabLimit: 'como máximo {n} pestañas', tabName: 'nombre de la pestaña', model: 'Modelo', entity: 'entidad', around: 'alrededor', depth1: 'vecinas', depth2: '2 niveles', wholeModel: 'todo el modelo', namesOnly: 'solo nombres', fit: 'ajustar', summary: 'entidades: {entities} · relaciones: {relations}', loadingModel: 'Dibujando el modelo…', noDomain: 'este gateway no da el dominio', diagramHint: 'clic: centrar · doble clic: consultar · rueda: zoom · arrastrar: mover', relayout: 'acomodar de nuevo', diagramEditHint: 'arrastrar una caja o una línea: moverla · doble clic en una línea: volverla a su lugar · en una caja: abrirla · × o Supr: quitar la caja · rueda: zoom · arrastrar el fondo: mover', relationNames: 'nombres de relaciones', diagramOptions: 'opciones', relatedEntities: 'entidades relacionadas', extendedEntities: 'entidades que extiende', detail: 'mostrar', detailAll: 'todas las propiedades', detailKeys: 'claves (PK y FK)', detailPk: 'clave primaria', detailName: 'solo el nombre de la tabla', addRelated: 'agregar las tablas relacionadas', relatedTitle: 'Tablas relacionadas con {name} que no están en el diagrama', addChosen: 'agregar', allNone: 'todas / ninguna', cancelAdd: 'cancelar', exportAs: 'exportar', toolSelect: 'seleccionar', toolMove: 'mover', zoomIn: 'acercar', zoomOut: 'alejar', removeSelected: 'quitar las seleccionadas ({n})', copyQuery: 'copiar la consulta', formatQueryText: 'formatear la consulta', copiedQuery: 'copiada', diagramQuery: 'consulta del diagrama: sus datos', selectHint: 'Shift/Ctrl+clic o Shift+arrastrar el fondo: seleccionar varias (arrastrá una para moverlas, Supr para quitarlas) · Ctrl+A: todas · Esc: ninguna', removeFromDiagram: 'quitar del diagrama', outline: 'outline: el diagrama completo', findEntity: 'Buscar una entidad', forbiddenTitle: 'Tu rol no lo permite', forbiddenRole: 'el rol {role} no puede {action} {what}', forbiddenHint: 'Elegí otro rol en la pestaña del schema, o pedí uno que lo permita.', notInRole: 'No está en lo que ve tu rol {role}: {names}. Elegí otro rol en la pestaña del schema, o pedí uno que lo tenga.', notInRoleUnknown: 'No está en lo que ve tu rol: {names}. Elegí otro rol en la pestaña del schema, o pedí uno que lo tenga.', executeTab: 'ejecutar', dockFold: 'contraer', dockUnfold: 'expandir', dockResize: 'alto (arrastrar, o las flechas)', arrange: 'Acomodar', arrangeLayered: 'Capas, de izquierda a derecha', arrangeLayeredDown: 'Capas, de arriba hacia abajo', arrangeForce: 'Fuerzas', arrangeStress: 'Distribuido', arrangeTree: 'Árbol', arrangeGrid: 'Grilla', filterProperties: 'Filtrar propiedades', noEntityFound: 'ninguna entidad con ese nombre',
		firstRowsHint: 'acá se muestran solo estas; para tenerlas todas:', downloadAll: 'descargar todo', saveAllToFiles: 'grabar en archivo(s)…', saveTitle: 'Grabar en archivo', saveFormat: 'JSON Lines: una fila por línea, grabadas a medida que llegan', saveGzip: 'comprimir (gzip)', saveSplit: 'dividir en varios archivos', saveByRows: 'filas por archivo', saveBySize: 'MB por archivo', saveSizeHint: 'el tamaño antes de gzip', saveNames: 'nombres de los archivos', saveNoFile: 'No se guardó nada: no se eligió un archivo o una carpeta.', saveDownload: 'descargarlo', saveFolderHint: 'Con varios archivos elegís una carpeta una sola vez; un navegador que no puede los descarga uno a uno.', save: 'grabar', saveCancel: 'cancelar', saveInvalid: 'un número entero mayor que 0', savedRowsParts: 'Se grabaron {n} filas en {parts} archivos en'
	},
	pt: {
		schema: 'esquema', choose: 'escolher…', mode: 'modo', query: 'consulta', script: 'script', data: 'dados', options: 'opções', topic: 'tópico', chunk: 'lote',
		viewTree: 'árvore', viewTable: 'tabela', runShortcut: 'Ctrl+Enter', history: 'histórico', clearHistory: 'limpar histórico', runToSee: 'Execute uma ação para ver o resultado.', useName: 'usar {name}', didYouMean: 'Você quis dizer', rows: '{n} linhas', copy: 'copiar', copied: 'copiado', export: 'exportar', tsv: 'TXT (separado por tabulações)',
		showing: 'Primeiras {shown} linhas de {total}',
		reading: 'lendo… {n} linhas', stop: 'parar', clearResult: 'liberar', clearResultHint: 'Soltar os resultados guardados no navegador: uma leitura grande ocupa centenas de MB até outra a substituir', showMore: 'mostrar mais {n}', stoppedAt: 'Parado: as {n} linhas lidas até então.',
		cutAt: 'Parou em {n} linhas, o máximo que a área de trabalho guarda: pagine a consulta (.page(1, n)) ou filtre mais.',
		tooLargeToShow: 'O texto tem {size}: grande demais para mostrar aqui. Mostre menos linhas, use a árvore ou a tabela, ou exporte-o.',
		rowsToShow: 'linhas a mostrar', allRows: 'todas',
		saveToFile: 'gravar em arquivo…', saveToFileHint: 'Executa a consulta gravando suas linhas num arquivo JSON Lines (uma linha por registro) à medida que chegam, sem guardá-las aqui', saving: 'gravando… {n} linhas',
		savedTo: '{n} linhas gravadas em {file}.', savedIncomplete: 'Incompleto: {n} linhas gravadas em {file} antes do erro.',
		savedCut: 'Parou em {n} linhas: este navegador guarda o arquivo na memória até o fim. Para mais, use Chrome, Edge ou o IDE desktop, que o escrevem no disco à medida que chega.',
		firstRows: 'primeiras linhas {t}', total: 'total {t}', historyEmpty: 'Nenhuma execução ainda.', historyRestore: 'carregar no editor',
		colWhen: 'quando', colResult: 'resultado', colRows: 'linhas', colSize: 'tamanho', colTotal: 'total', colFirstRows: 'primeiras linhas', colFile: 'arquivo',
		savedRows: '{n} linhas gravadas em', savedIncompleteTo: 'Incompleto: {n} linhas gravadas antes do erro em', copyPath: 'copiar o caminho', copyName: 'copiar o nome',
		fileNameOnly: 'O navegador dá à página só o nome do arquivo, não a pasta: está onde você escolheu salvá-lo. O IDE desktop guarda o caminho completo.',
		reasonNoCredential: 'ainda sem credencial', reasonScriptsDisabled: 'os scripts estão desativados neste esquema',
		reasonNoPermission: '"{name}" não tem a permissão {permission}', noticeNoSchema: 'nenhum esquema está pronto',
		noticeCredential: 'a credencial não é válida para este esquema', newTab: 'nova aba', tabNamed: 'Consulta', close: 'fechar', tabLimit: 'no máximo {n} abas', tabName: 'nome da aba', model: 'Modelo', entity: 'entidade', around: 'ao redor', depth1: 'vizinhas', depth2: '2 níveis', wholeModel: 'modelo inteiro', namesOnly: 'só nomes', fit: 'ajustar', summary: 'entidades: {entities} · relações: {relations}', loadingModel: 'Desenhando o modelo…', noDomain: 'este gateway não fornece o domínio', diagramHint: 'clique: centralizar · duplo clique: consultar · roda: zoom · arrastar: mover', relayout: 'reorganizar', diagramEditHint: 'arrastar uma caixa: movê-la · duplo clique: abri-la · roda: zoom · arrastar o fundo: mover', relationNames: 'nomes das relações', diagramOptions: 'opções', relatedEntities: 'entidades relacionadas', extendedEntities: 'entidades que estende', detail: 'mostrar', detailAll: 'todas as propriedades', detailKeys: 'chaves (PK e FK)', detailPk: 'chave primária', detailName: 'só o nome da tabela', addRelated: 'adicionar as tabelas relacionadas', relatedTitle: 'Tabelas relacionadas com {name} que não estão no diagrama', addChosen: 'adicionar', allNone: 'todas / nenhuma', cancelAdd: 'cancelar', exportAs: 'exportar', toolSelect: 'selecionar', toolMove: 'mover', zoomIn: 'aproximar', zoomOut: 'afastar', removeSelected: 'remover as selecionadas ({n})', copyQuery: 'copiar a consulta', formatQueryText: 'formatar a consulta', copiedQuery: 'copiada', diagramQuery: 'consulta do diagrama: seus dados', selectHint: 'Shift/Ctrl+clique ou Shift+arrastar o fundo: selecionar várias (arraste uma para movê-las, Delete para removê-las) · Ctrl+A: todas · Esc: nenhuma', removeFromDiagram: 'tirar do diagrama', outline: 'outline: o diagrama completo', findEntity: 'Procurar uma entidade', forbiddenTitle: 'Seu papel não permite', forbiddenRole: 'o papel {role} não pode {action} {what}', forbiddenHint: 'Escolha outro papel na aba do schema, ou peça um que o permita.', notInRole: 'Não está no que seu papel {role} vê: {names}. Escolha outro papel na aba do schema, ou peça um que o tenha.', notInRoleUnknown: 'Não está no que seu papel vê: {names}. Escolha outro papel na aba do schema, ou peça um que o tenha.', executeTab: 'executar', dockFold: 'recolher', dockUnfold: 'expandir', dockResize: 'altura (arrastar, ou as setas)', arrange: 'Organizar', arrangeLayered: 'Camadas, da esquerda para a direita', arrangeLayeredDown: 'Camadas, de cima para baixo', arrangeForce: 'Forças', arrangeStress: 'Distribuído', arrangeTree: 'Árvore', arrangeGrid: 'Grade', filterProperties: 'Filtrar propriedades', noEntityFound: 'nenhuma entidade com esse nome',
		firstRowsHint: 'aqui só se mostram estas; para ter todas:', downloadAll: 'baixar tudo', saveAllToFiles: 'gravar em arquivo(s)…', saveTitle: 'Gravar em arquivo', saveFormat: 'JSON Lines: uma linha por registro, gravadas à medida que chegam', saveGzip: 'comprimir (gzip)', saveSplit: 'dividir em vários arquivos', saveByRows: 'linhas por arquivo', saveBySize: 'MB por arquivo', saveSizeHint: 'o tamanho antes do gzip', saveNames: 'nomes dos arquivos', saveNoFile: 'Nada foi salvo: nenhum arquivo ou pasta foi escolhido.', saveDownload: 'baixar', saveFolderHint: 'Com vários arquivos você escolhe uma pasta uma só vez; um navegador que não pode os baixa um a um.', save: 'gravar', saveCancel: 'cancelar', saveInvalid: 'um número inteiro maior que 0', savedRowsParts: '{n} linhas gravadas em {parts} arquivos em'
	},
	fr: {
		schema: 'schéma', choose: 'choisir…', mode: 'mode', query: 'requête', script: 'script', data: 'données', options: 'options', topic: 'topic', chunk: 'lot',
		viewTree: 'arbre', viewTable: 'tableau', runShortcut: 'Ctrl+Entrée', history: 'historique', clearHistory: "effacer l'historique", runToSee: 'Lancez une action pour voir son résultat.', useName: 'utiliser {name}', didYouMean: 'Vouliez-vous dire', rows: '{n} lignes', copy: 'copier', copied: 'copié', export: 'exporter', tsv: 'TXT (séparé par des tabulations)',
		showing: 'Les {shown} premières lignes sur {total}',
		reading: 'lecture… {n} lignes', stop: 'arrêter', clearResult: 'libérer', clearResultHint: "Libérer les résultats gardés par le navigateur : une grande lecture occupe des centaines de Mo jusqu'à ce qu'une autre la remplace", showMore: 'afficher {n} de plus', stoppedAt: 'Arrêté : les {n} lignes lues jusque-là.',
		cutAt: 'Arrêté à {n} lignes, le maximum que garde l\'espace de travail : paginez la requête (.page(1, n)) ou filtrez-la davantage.',
		tooLargeToShow: 'Le texte fait {size} : trop grand pour l\'afficher ici. Affichez moins de lignes, utilisez l\'arbre ou le tableau, ou exportez-le.',
		rowsToShow: 'lignes à afficher', allRows: 'toutes',
		saveToFile: 'enregistrer dans un fichier…', saveToFileHint: 'Exécute la requête en écrivant ses lignes dans un fichier JSON Lines (une ligne par enregistrement) au fur et à mesure, sans les garder ici', saving: 'enregistrement… {n} lignes',
		savedTo: '{n} lignes enregistrées dans {file}.', savedIncomplete: 'Incomplet : {n} lignes enregistrées dans {file} avant l\'erreur.',
		savedCut: 'Arrêté à {n} lignes : ce navigateur garde le fichier en mémoire jusqu\'à la fin. Pour plus, utilisez Chrome, Edge ou l\'IDE de bureau, qui l\'écrivent sur le disque au fur et à mesure.',
		firstRows: 'premières lignes {t}', total: 'total {t}', historyEmpty: 'Aucune exécution pour l\'instant.', historyRestore: 'charger dans l\'éditeur',
		colWhen: 'quand', colResult: 'résultat', colRows: 'lignes', colSize: 'taille', colTotal: 'total', colFirstRows: 'premières lignes', colFile: 'fichier',
		savedRows: '{n} lignes enregistrées dans', savedIncompleteTo: 'Incomplet : {n} lignes enregistrées avant l\'erreur dans', copyPath: 'copier le chemin', copyName: 'copier le nom',
		fileNameOnly: 'Le navigateur ne donne à la page que le nom du fichier, pas son dossier : il est là où vous avez choisi de l\'enregistrer. L\'IDE de bureau garde le chemin complet.',
		reasonNoCredential: "pas encore d'identifiant", reasonScriptsDisabled: 'les scripts sont désactivés sur ce schéma',
		reasonNoPermission: "« {name} » n'a pas la permission {permission}", noticeNoSchema: "aucun schéma n'est prêt",
		noticeCredential: "l'identifiant n'est pas valide pour ce schéma", newTab: 'nouvel onglet', tabNamed: 'Requête', close: 'fermer', tabLimit: '{n} onglets au maximum', tabName: "nom de l'onglet", model: 'Modèle', entity: 'entité', around: 'autour', depth1: 'voisines', depth2: '2 niveaux', wholeModel: 'modèle entier', namesOnly: 'noms seulement', fit: 'ajuster', summary: 'entités : {entities} · relations : {relations}', loadingModel: 'Dessin du modèle…', noDomain: 'cette passerelle ne fournit pas le domaine', diagramHint: 'clic : centrer · double clic : interroger · molette : zoom · glisser : déplacer', relayout: 'réorganiser', diagramEditHint: 'glisser une boîte : la déplacer · double clic : l’ouvrir · molette : zoom · glisser le fond : déplacer', relationNames: 'noms des relations', diagramOptions: 'options', relatedEntities: 'entités liées', extendedEntities: 'entités étendues', detail: 'afficher', detailAll: 'toutes les propriétés', detailKeys: 'clés (PK et FK)', detailPk: 'clé primaire', detailName: 'nom de la table seulement', addRelated: 'ajouter les tables liées', relatedTitle: 'Tables liées à {name} absentes du diagramme', addChosen: 'ajouter', allNone: 'toutes / aucune', cancelAdd: 'annuler', exportAs: 'exporter', toolSelect: 'sélectionner', toolMove: 'déplacer', zoomIn: 'zoom avant', zoomOut: 'zoom arrière', removeSelected: 'retirer la sélection ({n})', copyQuery: 'copier la requête', formatQueryText: 'mettre en forme la requête', copiedQuery: 'copiée', diagramQuery: 'requête du diagramme : ses données', selectHint: 'Maj/Ctrl+clic ou Maj+glisser le fond : en sélectionner plusieurs (glissez-en une pour les déplacer, Suppr pour les retirer) · Ctrl+A : toutes · Échap : aucune', removeFromDiagram: 'retirer du diagramme', outline: 'aperçu : le diagramme entier', findEntity: 'Chercher une entité', forbiddenTitle: 'Votre rôle ne le permet pas', forbiddenRole: 'le rôle {role} ne peut pas {action} {what}', forbiddenHint: 'Choisissez un autre rôle dans l’onglet du schéma, ou demandez-en un qui le permet.', notInRole: 'Pas dans ce que voit votre rôle {role} : {names}. Choisissez un autre rôle dans l’onglet du schéma, ou demandez-en un qui les a.', notInRoleUnknown: 'Pas dans ce que voit votre rôle : {names}. Choisissez un autre rôle dans l’onglet du schéma, ou demandez-en un qui les a.', executeTab: 'exécuter', dockFold: 'replier', dockUnfold: 'déplier', dockResize: 'hauteur (glisser, ou les flèches)', arrange: 'Disposer', arrangeLayered: 'Couches, de gauche à droite', arrangeLayeredDown: 'Couches, de haut en bas', arrangeForce: 'Forces', arrangeStress: 'Réparti', arrangeTree: 'Arbre', arrangeGrid: 'Grille', filterProperties: 'Filtrer les propriétés', noEntityFound: 'aucune entité de ce nom',
		firstRowsHint: 'seules celles-ci sont affichées ici ; pour les avoir toutes :', downloadAll: 'tout télécharger', saveAllToFiles: 'enregistrer dans un ou plusieurs fichiers…', saveTitle: 'Enregistrer dans un fichier', saveFormat: 'JSON Lines : une ligne par enregistrement, écrites au fur et à mesure', saveGzip: 'compresser (gzip)', saveSplit: 'diviser en plusieurs fichiers', saveByRows: 'lignes par fichier', saveBySize: 'Mo par fichier', saveSizeHint: 'la taille avant gzip', saveNames: 'noms des fichiers', saveNoFile: 'Rien n’a été enregistré : aucun fichier ni dossier choisi.', saveDownload: 'le télécharger', saveFolderHint: 'Avec plusieurs fichiers, vous choisissez un dossier une seule fois ; un navigateur qui ne le peut pas les télécharge un par un.', save: 'enregistrer', saveCancel: 'annuler', saveInvalid: 'un nombre entier supérieur à 0', savedRowsParts: '{n} lignes enregistrées dans {parts} fichiers dans'
	},
	it: {
		schema: 'schema', choose: 'scegli…', mode: 'modalità', query: 'query', script: 'script', data: 'dati', options: 'opzioni', topic: 'topic', chunk: 'blocco',
		viewTree: 'albero', viewTable: 'tabella', runShortcut: 'Ctrl+Invio', history: 'cronologia', clearHistory: 'cancella cronologia', runToSee: "Esegui un'azione per vederne il risultato.", useName: 'usa {name}', didYouMean: 'Intendevi', rows: '{n} righe', copy: 'copia', copied: 'copiato', export: 'esporta', tsv: 'TXT (separato da tabulazioni)',
		showing: 'Prime {shown} righe di {total}',
		reading: 'lettura… {n} righe', stop: 'ferma', clearResult: 'libera', clearResultHint: "Rilascia i risultati tenuti dal browser: una lettura grande occupa centinaia di MB finché un'altra non la sostituisce", showMore: 'mostra altri {n}', stoppedAt: 'Fermato: le {n} righe lette fino ad allora.',
		cutAt: 'Fermato a {n} righe, il massimo che l\'area di lavoro conserva: pagina la query (.page(1, n)) o filtrala di più.',
		tooLargeToShow: 'Il testo è di {size}: troppo grande per mostrarlo qui. Mostra meno righe, usa l\'albero o la tabella, o esportalo.',
		rowsToShow: 'righe da mostrare', allRows: 'tutte',
		saveToFile: 'salva su file…', saveToFileHint: 'Esegue la query scrivendo le sue righe in un file JSON Lines (una riga per record) man mano che arrivano, senza tenerle qui', saving: 'salvataggio… {n} righe',
		savedTo: '{n} righe salvate in {file}.', savedIncomplete: 'Incompleto: {n} righe salvate in {file} prima dell\'errore.',
		savedCut: 'Fermato a {n} righe: questo browser tiene il file in memoria fino alla fine. Per di più, usa Chrome, Edge o l\'IDE desktop, che lo scrivono sul disco man mano.',
		firstRows: 'prime righe {t}', total: 'totale {t}', historyEmpty: 'Ancora nessuna esecuzione.', historyRestore: 'carica nell\'editor',
		colWhen: 'quando', colResult: 'risultato', colRows: 'righe', colSize: 'dimensione', colTotal: 'totale', colFirstRows: 'prime righe', colFile: 'file',
		savedRows: '{n} righe salvate in', savedIncompleteTo: 'Incompleto: {n} righe salvate prima dell\'errore in', copyPath: 'copia il percorso', copyName: 'copia il nome',
		fileNameOnly: 'Il browser dà alla pagina solo il nome del file, non la cartella: è dove hai scelto di salvarlo. L\'IDE desktop conserva il percorso completo.',
		reasonNoCredential: 'ancora nessuna credenziale', reasonScriptsDisabled: 'gli script sono disattivati in questo schema',
		reasonNoPermission: '"{name}" non ha il permesso {permission}', noticeNoSchema: 'nessuno schema è pronto',
		noticeCredential: 'la credenziale non è valida per questo schema', newTab: 'nuova scheda', tabNamed: 'Query', close: 'chiudi', tabLimit: 'al massimo {n} schede', tabName: 'nome della scheda', model: 'Modello', entity: 'entità', around: 'intorno', depth1: 'vicine', depth2: '2 livelli', wholeModel: 'modello intero', namesOnly: 'solo nomi', fit: 'adatta', summary: 'entità: {entities} · relazioni: {relations}', loadingModel: 'Disegno del modello…', noDomain: 'questo gateway non fornisce il dominio', diagramHint: 'clic: centra · doppio clic: interroga · rotellina: zoom · trascina: sposta', relayout: 'riorganizza', diagramEditHint: 'trascina un riquadro: spostalo · doppio clic: aprilo · rotellina: zoom · trascina lo sfondo: sposta', relationNames: 'nomi delle relazioni', diagramOptions: 'opzioni', relatedEntities: 'entità correlate', extendedEntities: 'entità estese', detail: 'mostra', detailAll: 'tutte le proprietà', detailKeys: 'chiavi (PK e FK)', detailPk: 'chiave primaria', detailName: 'solo il nome della tabella', addRelated: 'aggiungi le tabelle correlate', relatedTitle: 'Tabelle correlate a {name} non presenti nel diagramma', addChosen: 'aggiungi', allNone: 'tutte / nessuna', cancelAdd: 'annulla', exportAs: 'esporta', toolSelect: 'seleziona', toolMove: 'sposta', zoomIn: 'ingrandisci', zoomOut: 'riduci', removeSelected: 'rimuovi le selezionate ({n})', copyQuery: 'copia la query', formatQueryText: 'formatta la query', copiedQuery: 'copiata', diagramQuery: 'query del diagramma: i suoi dati', selectHint: 'Maiusc/Ctrl+clic o Maiusc+trascina lo sfondo: selezionarne diverse (trascinane una per spostarle, Canc per rimuoverle) · Ctrl+A: tutte · Esc: nessuna', removeFromDiagram: 'togli dal diagramma', outline: 'panoramica: il diagramma intero', findEntity: 'Cerca un’entità', forbiddenTitle: 'Il tuo ruolo non lo consente', forbiddenRole: 'il ruolo {role} non può {action} {what}', forbiddenHint: 'Scegli un altro ruolo nella scheda dello schema, o chiedine uno che lo consenta.', notInRole: 'Non è in ciò che vede il tuo ruolo {role}: {names}. Scegli un altro ruolo nella scheda dello schema, o chiedine uno che le abbia.', notInRoleUnknown: 'Non è in ciò che vede il tuo ruolo: {names}. Scegli un altro ruolo nella scheda dello schema, o chiedine uno che le abbia.', executeTab: 'esegui', dockFold: 'comprimi', dockUnfold: 'espandi', dockResize: 'altezza (trascina, o le frecce)', arrange: 'Disponi', arrangeLayered: 'Livelli, da sinistra a destra', arrangeLayeredDown: 'Livelli, dall’alto in basso', arrangeForce: 'Forze', arrangeStress: 'Distribuito', arrangeTree: 'Albero', arrangeGrid: 'Griglia', filterProperties: 'Filtra le proprietà', noEntityFound: 'nessuna entità con quel nome',
		firstRowsHint: 'qui si mostrano solo queste; per averle tutte:', downloadAll: 'scarica tutto', saveAllToFiles: 'salva su file…', saveTitle: 'Salva su file', saveFormat: 'JSON Lines: una riga per record, scritte man mano che arrivano', saveGzip: 'comprimi (gzip)', saveSplit: 'dividi in più file', saveByRows: 'righe per file', saveBySize: 'MB per file', saveSizeHint: 'la dimensione prima di gzip', saveNames: 'nomi dei file', saveNoFile: 'Non è stato salvato nulla: nessun file o cartella scelto.', saveDownload: 'scaricarlo', saveFolderHint: 'Con più file scegli una cartella una sola volta; un browser che non può li scarica uno alla volta.', save: 'salva', saveCancel: 'annulla', saveInvalid: 'un numero intero maggiore di 0', savedRowsParts: '{n} righe salvate in {parts} file in'
	},
	de: {
		schema: 'Schema', choose: 'auswählen…', mode: 'Modus', query: 'Abfrage', script: 'Skript', data: 'Daten', options: 'Optionen', topic: 'Topic', chunk: 'Block',
		viewTree: 'Baum', viewTable: 'Tabelle', runShortcut: 'Strg+Enter', history: 'Verlauf', clearHistory: 'Verlauf löschen', runToSee: 'Führe eine Aktion aus, um ihr Ergebnis zu sehen.', useName: '{name} verwenden', didYouMean: 'Meintest du', rows: '{n} Zeilen', copy: 'kopieren', copied: 'kopiert', export: 'exportieren', tsv: 'TXT (tabulatorgetrennt)',
		showing: 'Erste {shown} Zeilen von {total}',
		reading: 'lese… {n} Zeilen', stop: 'stoppen', clearResult: 'freigeben', clearResultHint: 'Die im Browser gehaltenen Ergebnisse freigeben: ein großer Abruf belegt Hunderte MB, bis ein anderer ihn ersetzt', showMore: '{n} weitere anzeigen', stoppedAt: 'Gestoppt: die {n} bis dahin gelesenen Zeilen.',
		cutAt: 'Bei {n} Zeilen gestoppt, dem Maximum des Arbeitsbereichs: die Abfrage seitenweise lesen (.page(1, n)) oder stärker filtern.',
		tooLargeToShow: 'Der Text hat {size}: zu groß, um ihn hier zu zeigen. Zeige weniger Zeilen, nutze den Baum oder die Tabelle, oder exportiere ihn.',
		rowsToShow: 'Zeilen anzeigen', allRows: 'alle',
		saveToFile: 'in Datei speichern…', saveToFileHint: 'Führt die Abfrage aus und schreibt ihre Zeilen laufend in eine JSON-Lines-Datei (eine Zeile pro Datensatz), ohne sie hier zu behalten', saving: 'speichere… {n} Zeilen',
		savedTo: '{n} Zeilen in {file} gespeichert.', savedIncomplete: 'Unvollständig: {n} Zeilen vor dem Fehler in {file} gespeichert.',
		savedCut: 'Bei {n} Zeilen gestoppt: dieser Browser hält die Datei bis zum Ende im Speicher. Für mehr Chrome, Edge oder die Desktop-IDE verwenden, die sie laufend auf die Festplatte schreiben.',
		firstRows: 'erste Zeilen {t}', total: 'gesamt {t}', historyEmpty: 'Noch keine Ausführung.', historyRestore: 'in den Editor laden',
		colWhen: 'wann', colResult: 'Ergebnis', colRows: 'Zeilen', colSize: 'Größe', colTotal: 'gesamt', colFirstRows: 'erste Zeilen', colFile: 'Datei',
		savedRows: '{n} Zeilen gespeichert in', savedIncompleteTo: 'Unvollständig: {n} Zeilen vor dem Fehler gespeichert in', copyPath: 'Pfad kopieren', copyName: 'Namen kopieren',
		fileNameOnly: 'Der Browser gibt der Seite nur den Namen der Datei, nicht ihren Ordner: sie liegt dort, wo Sie sie gespeichert haben. Die Desktop-IDE behält den ganzen Pfad.',
		reasonNoCredential: 'noch keine Anmeldedaten', reasonScriptsDisabled: 'Skripte sind in diesem Schema deaktiviert',
		reasonNoPermission: '„{name}“ hat die Berechtigung {permission} nicht', noticeNoSchema: 'kein Schema ist bereit',
		noticeCredential: 'die Anmeldedaten sind für dieses Schema nicht gültig', newTab: 'neuer Tab', tabNamed: 'Abfrage', close: 'schließen', tabLimit: 'höchstens {n} Tabs', tabName: 'Name des Tabs', model: 'Modell', entity: 'Entität', around: 'Umgebung', depth1: 'Nachbarn', depth2: '2 Ebenen', wholeModel: 'ganzes Modell', namesOnly: 'nur Namen', fit: 'einpassen', summary: 'Entitäten: {entities} · Beziehungen: {relations}', loadingModel: 'Modell wird gezeichnet…', noDomain: 'dieses Gateway liefert keine Domäne', diagramHint: 'Klick: zentrieren · Doppelklick: abfragen · Mausrad: Zoom · Ziehen: verschieben', relayout: 'neu anordnen', diagramEditHint: 'Box ziehen: verschieben · Doppelklick: öffnen · Mausrad: Zoom · Hintergrund ziehen: verschieben', relationNames: 'Beziehungsnamen', diagramOptions: 'Optionen', relatedEntities: 'verbundene Entitäten', extendedEntities: 'erweiterte Entitäten', detail: 'anzeigen', detailAll: 'alle Eigenschaften', detailKeys: 'Schlüssel (PK und FK)', detailPk: 'Primärschlüssel', detailName: 'nur der Tabellenname', addRelated: 'verwandte Tabellen hinzufügen', relatedTitle: 'Mit {name} verwandte Tabellen, die nicht im Diagramm sind', addChosen: 'hinzufügen', allNone: 'alle / keine', cancelAdd: 'abbrechen', exportAs: 'exportieren', toolSelect: 'auswählen', toolMove: 'verschieben', zoomIn: 'vergrößern', zoomOut: 'verkleinern', removeSelected: 'ausgewählte entfernen ({n})', copyQuery: 'Abfrage kopieren', formatQueryText: 'Abfrage formatieren', copiedQuery: 'kopiert', diagramQuery: 'Abfrage des Diagramms: seine Daten', selectHint: 'Umschalt/Strg+Klick oder Umschalt+Hintergrund ziehen: mehrere auswählen (eine ziehen verschiebt sie, Entf entfernt sie) · Strg+A: alle · Esc: keine', removeFromDiagram: 'aus dem Diagramm entfernen', outline: 'Übersicht: das ganze Diagramm', findEntity: 'Entität suchen', forbiddenTitle: 'Deine Rolle erlaubt es nicht', forbiddenRole: 'die Rolle {role} darf nicht {action} {what}', forbiddenHint: 'Wähle im Tab des Schemas eine andere Rolle oder frag nach einer, die es erlaubt.', notInRole: 'Nicht in dem, was deine Rolle {role} sieht: {names}. Wähle im Tab des Schemas eine andere Rolle oder frag nach einer, die sie hat.', notInRoleUnknown: 'Nicht in dem, was deine Rolle sieht: {names}. Wähle im Tab des Schemas eine andere Rolle oder frag nach einer, die sie hat.', executeTab: 'ausführen', dockFold: 'einklappen', dockUnfold: 'ausklappen', dockResize: 'Höhe (ziehen, oder die Pfeile)', arrange: 'Anordnen', arrangeLayered: 'Ebenen, von links nach rechts', arrangeLayeredDown: 'Ebenen, von oben nach unten', arrangeForce: 'Kräfte', arrangeStress: 'Verteilt', arrangeTree: 'Baum', arrangeGrid: 'Raster', filterProperties: 'Eigenschaften filtern', noEntityFound: 'keine Entität mit diesem Namen',
		firstRowsHint: 'hier werden nur diese angezeigt; um alle zu erhalten:', downloadAll: 'alles herunterladen', saveAllToFiles: 'in Datei(en) speichern…', saveTitle: 'In Datei speichern', saveFormat: 'JSON Lines: eine Zeile pro Datensatz, laufend geschrieben', saveGzip: 'komprimieren (gzip)', saveSplit: 'auf mehrere Dateien aufteilen', saveByRows: 'Zeilen pro Datei', saveBySize: 'MB pro Datei', saveSizeHint: 'die Größe vor gzip', saveNames: 'Dateinamen', saveNoFile: 'Nichts gespeichert: keine Datei und kein Ordner gewählt.', saveDownload: 'herunterladen', saveFolderHint: 'Bei mehreren Dateien wählen Sie einmal einen Ordner; ein Browser, der das nicht kann, lädt jede einzeln herunter.', save: 'speichern', saveCancel: 'abbrechen', saveInvalid: 'eine ganze Zahl größer als 0', savedRowsParts: '{n} Zeilen in {parts} Dateien gespeichert in'
	},
	nl: {
		schema: 'schema', choose: 'kies…', mode: 'modus', query: 'query', script: 'script', data: 'gegevens', options: 'opties', topic: 'topic', chunk: 'blok',
		viewTree: 'boom', viewTable: 'tabel', runShortcut: 'Ctrl+Enter', history: 'geschiedenis', clearHistory: 'geschiedenis wissen', runToSee: 'Voer een actie uit om het resultaat te zien.', useName: '{name} gebruiken', didYouMean: 'Bedoelde je', rows: '{n} rijen', copy: 'kopiëren', copied: 'gekopieerd', export: 'exporteren', tsv: 'TXT (tabgescheiden)',
		showing: 'Eerste {shown} rijen van {total}',
		reading: 'lezen… {n} rijen', stop: 'stoppen', clearResult: 'vrijgeven', clearResultHint: 'De resultaten in de browser vrijgeven: een grote lezing neemt honderden MB in tot een andere die vervangt', showMore: '{n} meer tonen', stoppedAt: 'Gestopt: de {n} rijen die tot dan gelezen waren.',
		cutAt: 'Gestopt bij {n} rijen, het maximum dat de werkruimte bewaart: pagineer de query (.page(1, n)) of filter meer.',
		tooLargeToShow: 'De tekst is {size}: te groot om hier te tonen. Toon minder rijen, gebruik de boom of de tabel, of exporteer hem.',
		rowsToShow: 'rijen tonen', allRows: 'alle',
		saveToFile: 'opslaan in bestand…', saveToFileHint: 'Voert de query uit en schrijft de rijen gaandeweg naar een JSON Lines-bestand (een rij per regel), zonder ze hier te bewaren', saving: 'opslaan… {n} rijen',
		savedTo: '{n} rijen opgeslagen in {file}.', savedIncomplete: 'Onvolledig: {n} rijen opgeslagen in {file} vóór de fout.',
		savedCut: 'Gestopt bij {n} rijen: deze browser houdt het bestand tot het einde in het geheugen. Gebruik voor meer Chrome, Edge of de desktop-IDE, die het gaandeweg naar de schijf schrijven.',
		firstRows: 'eerste rijen {t}', total: 'totaal {t}', historyEmpty: 'Nog geen uitvoeringen.', historyRestore: 'laden in de editor',
		colWhen: 'wanneer', colResult: 'resultaat', colRows: 'rijen', colSize: 'grootte', colTotal: 'totaal', colFirstRows: 'eerste rijen', colFile: 'bestand',
		savedRows: '{n} rijen opgeslagen in', savedIncompleteTo: 'Onvolledig: {n} rijen opgeslagen vóór de fout in', copyPath: 'pad kopiëren', copyName: 'naam kopiëren',
		fileNameOnly: 'De browser geeft de pagina alleen de naam van het bestand, niet de map: het staat waar je het hebt opgeslagen. De desktop-IDE bewaart het volledige pad.',
		reasonNoCredential: 'nog geen inloggegevens', reasonScriptsDisabled: 'scripts zijn uitgeschakeld in dit schema',
		reasonNoPermission: '"{name}" heeft de machtiging {permission} niet', noticeNoSchema: 'geen enkel schema is klaar',
		noticeCredential: 'de inloggegevens zijn niet geldig voor dit schema', newTab: 'nieuw tabblad', tabNamed: 'Query', close: 'sluiten', tabLimit: 'hoogstens {n} tabbladen', tabName: 'naam van het tabblad', model: 'Model', entity: 'entiteit', around: 'eromheen', depth1: 'buren', depth2: '2 niveaus', wholeModel: 'heel het model', namesOnly: 'alleen namen', fit: 'passend maken', summary: 'entiteiten: {entities} · relaties: {relations}', loadingModel: 'Het model wordt getekend…', noDomain: 'deze gateway geeft geen domein', diagramHint: 'klik: centreren · dubbelklik: opvragen · scrollwiel: zoom · slepen: verplaatsen', relayout: 'opnieuw schikken', diagramEditHint: 'sleep een vak: verplaatsen · dubbelklik: openen · scrollwiel: zoom · sleep de achtergrond: verplaatsen', relationNames: 'namen van relaties', diagramOptions: 'opties', relatedEntities: 'gerelateerde entiteiten', extendedEntities: 'uitgebreide entiteiten', detail: 'tonen', detailAll: 'alle eigenschappen', detailKeys: 'sleutels (PK en FK)', detailPk: 'primaire sleutel', detailName: 'alleen de tabelnaam', addRelated: 'gerelateerde tabellen toevoegen', relatedTitle: 'Met {name} gerelateerde tabellen die niet in het diagram staan', addChosen: 'toevoegen', allNone: 'alle / geen', cancelAdd: 'annuleren', exportAs: 'exporteren', toolSelect: 'selecteren', toolMove: 'verplaatsen', zoomIn: 'inzoomen', zoomOut: 'uitzoomen', removeSelected: 'geselecteerde verwijderen ({n})', copyQuery: 'query kopiëren', formatQueryText: 'query opmaken', copiedQuery: 'gekopieerd', diagramQuery: 'query van het diagram: de gegevens', selectHint: 'Shift/Ctrl+klik of Shift+achtergrond slepen: meerdere selecteren (sleep er een om ze te verplaatsen, Delete om ze te verwijderen) · Ctrl+A: alle · Esc: geen', removeFromDiagram: 'uit het diagram halen', outline: 'overzicht: het hele diagram', findEntity: 'Entiteit zoeken', forbiddenTitle: 'Je rol staat het niet toe', forbiddenRole: 'de rol {role} mag niet {action} {what}', forbiddenHint: 'Kies een andere rol in het tabblad van het schema, of vraag er een die het toestaat.', notInRole: 'Niet in wat je rol {role} ziet: {names}. Kies een andere rol in het tabblad van het schema, of vraag er een die ze heeft.', notInRoleUnknown: 'Niet in wat je rol ziet: {names}. Kies een andere rol in het tabblad van het schema, of vraag er een die ze heeft.', executeTab: 'uitvoeren', dockFold: 'inklappen', dockUnfold: 'uitklappen', dockResize: 'hoogte (slepen, of de pijlen)', arrange: 'Schikken', arrangeLayered: 'Lagen, van links naar rechts', arrangeLayeredDown: 'Lagen, van boven naar beneden', arrangeForce: 'Krachten', arrangeStress: 'Verspreid', arrangeTree: 'Boom', arrangeGrid: 'Raster', filterProperties: 'Eigenschappen filteren', noEntityFound: 'geen entiteit met die naam',
		firstRowsHint: 'hier worden alleen deze getoond; om ze allemaal te hebben:', downloadAll: 'alles downloaden', saveAllToFiles: 'opslaan in bestand(en)…', saveTitle: 'Opslaan in bestand', saveFormat: 'JSON Lines: een rij per regel, gaandeweg geschreven', saveGzip: 'comprimeren (gzip)', saveSplit: 'splitsen in meerdere bestanden', saveByRows: 'rijen per bestand', saveBySize: 'MB per bestand', saveSizeHint: 'de grootte vóór gzip', saveNames: 'bestandsnamen', saveNoFile: 'Er is niets opgeslagen: geen bestand of map gekozen.', saveDownload: 'downloaden', saveFolderHint: 'Bij meerdere bestanden kiest u één keer een map; een browser die dat niet kan, downloadt ze een voor een.', save: 'opslaan', saveCancel: 'annuleren', saveInvalid: 'een geheel getal groter dan 0', savedRowsParts: '{n} rijen opgeslagen in {parts} bestanden in'
	},
	ca: {
		schema: 'esquema', choose: 'tria…', mode: 'mode', query: 'consulta', script: 'script', data: 'dades', options: 'opcions', topic: 'tòpic', chunk: 'lot',
		viewTree: 'arbre', viewTable: 'taula', runShortcut: 'Ctrl+Retorn', history: 'historial', clearHistory: "esborra l'historial", runToSee: "Executa una acció per veure'n el resultat.", useName: 'fes servir {name}', didYouMean: 'Volies dir', rows: '{n} files', copy: 'copia', copied: 'copiat', export: 'exporta', tsv: 'TXT (separat per tabulacions)',
		showing: 'Primeres {shown} files de {total}',
		reading: 'llegint… {n} files', stop: 'atura', clearResult: 'allibera', clearResultHint: 'Allibera els resultats que guarda el navegador: una lectura gran ocupa centenars de MB fins que una altra la substitueix', showMore: "mostra'n {n} més", stoppedAt: 'Aturat: les {n} files llegides fins aleshores.',
		cutAt: 'S\'ha aturat a {n} files, el màxim que guarda l\'àrea de treball: pagina la consulta (.page(1, n)) o filtra-la més.',
		tooLargeToShow: 'El text fa {size}: massa gran per mostrar-lo aquí. Mostra menys files, fes servir l\'arbre o la taula, o exporta\'l.',
		rowsToShow: 'files a mostrar', allRows: 'totes',
		saveToFile: 'desa en un fitxer…', saveToFileHint: 'Executa la consulta desant-ne les files en un fitxer JSON Lines (una fila per línia) a mesura que arriben, sense guardar-les aquí', saving: 'desant… {n} files',
		savedTo: 'S\'han desat {n} files a {file}.', savedIncomplete: 'Incomplet: s\'han desat {n} files a {file} abans de l\'error.',
		savedCut: 'S\'ha aturat a {n} files: aquest navegador guarda el fitxer en memòria fins al final. Per a més, fes servir Chrome, Edge o l\'IDE d\'escriptori, que l\'escriuen al disc a mesura que arriba.',
		firstRows: 'primeres files {t}', total: 'total {t}', historyEmpty: 'Encara no hi ha cap execució.', historyRestore: 'carrega a l\'editor',
		colWhen: 'quan', colResult: 'resultat', colRows: 'files', colSize: 'mida', colTotal: 'total', colFirstRows: 'primeres files', colFile: 'fitxer',
		savedRows: 'S\'han desat {n} files a', savedIncompleteTo: 'Incomplet: s\'han desat {n} files abans de l\'error a', copyPath: 'copia el camí', copyName: 'copia el nom',
		fileNameOnly: 'El navegador només dona a la pàgina el nom del fitxer, no la carpeta: és on vas triar desar-lo. L\'IDE d\'escriptori guarda el camí complet.',
		reasonNoCredential: 'encara no hi ha credencial', reasonScriptsDisabled: 'els scripts estan desactivats en aquest esquema',
		reasonNoPermission: '"{name}" no té el permís {permission}', noticeNoSchema: 'cap esquema no està a punt',
		noticeCredential: 'la credencial no és vàlida per a aquest esquema', newTab: 'pestanya nova', tabNamed: 'Consulta', close: 'tanca', tabLimit: 'com a màxim {n} pestanyes', tabName: 'nom de la pestanya', model: 'Model', entity: 'entitat', around: 'al voltant', depth1: 'veïnes', depth2: '2 nivells', wholeModel: 'tot el model', namesOnly: 'només noms', fit: 'ajusta', summary: 'entitats: {entities} · relacions: {relations}', loadingModel: 'Dibuixant el model…', noDomain: 'aquest gateway no dona el domini', diagramHint: 'clic: centra · doble clic: consulta · roda: zoom · arrossega: mou', relayout: 'reorganitza', diagramEditHint: 'arrossega una caixa: mou-la · doble clic: obre-la · roda: zoom · arrossega el fons: mou', relationNames: 'noms de les relacions', diagramOptions: 'opcions', relatedEntities: 'entitats relacionades', extendedEntities: 'entitats que estén', detail: 'mostra', detailAll: 'totes les propietats', detailKeys: 'claus (PK i FK)', detailPk: 'clau primària', detailName: 'només el nom de la taula', addRelated: 'afegeix les taules relacionades', relatedTitle: 'Taules relacionades amb {name} que no són al diagrama', addChosen: 'afegeix', allNone: 'totes / cap', cancelAdd: 'cancel·la', exportAs: 'exporta', toolSelect: 'selecciona', toolMove: 'mou', zoomIn: 'apropa', zoomOut: 'allunya', removeSelected: 'treu les seleccionades ({n})', copyQuery: 'copia la consulta', formatQueryText: 'formata la consulta', copiedQuery: 'copiada', diagramQuery: 'consulta del diagrama: les seves dades', selectHint: 'Maj/Ctrl+clic o Maj+arrossega el fons: selecciona’n diverses (arrossega’n una per moure-les, Supr per treure-les) · Ctrl+A: totes · Esc: cap', removeFromDiagram: 'treu del diagrama', outline: 'outline: el diagrama sencer', findEntity: 'Cercar una entitat', forbiddenTitle: 'El teu rol no ho permet', forbiddenRole: 'el rol {role} no pot {action} {what}', forbiddenHint: 'Tria un altre rol a la pestanya del schema, o demana’n un que ho permeti.', notInRole: 'No és en el que veu el teu rol {role}: {names}. Tria un altre rol a la pestanya del schema, o demana’n un que les tingui.', notInRoleUnknown: 'No és en el que veu el teu rol: {names}. Tria un altre rol a la pestanya del schema, o demana’n un que les tingui.', executeTab: 'executar', dockFold: 'plegar', dockUnfold: 'desplegar', dockResize: 'alçada (arrossegar, o les fletxes)', arrange: 'Endreçar', arrangeLayered: 'Capes, d’esquerra a dreta', arrangeLayeredDown: 'Capes, de dalt a baix', arrangeForce: 'Forces', arrangeStress: 'Distribuït', arrangeTree: 'Arbre', arrangeGrid: 'Graella', filterProperties: 'Filtrar propietats', noEntityFound: 'cap entitat amb aquest nom',
		firstRowsHint: 'aquí només es mostren aquestes; per tenir-les totes:', downloadAll: 'baixa-ho tot', saveAllToFiles: 'desa en fitxer(s)…', saveTitle: 'Desa en un fitxer', saveFormat: 'JSON Lines: una fila per línia, desades a mesura que arriben', saveGzip: 'comprimeix (gzip)', saveSplit: 'divideix en diversos fitxers', saveByRows: 'files per fitxer', saveBySize: 'MB per fitxer', saveSizeHint: 'la mida abans de gzip', saveNames: 'noms dels fitxers', saveNoFile: 'No s’ha desat res: no s’ha triat cap fitxer ni carpeta.', saveDownload: 'descarrega-ho', saveFolderHint: 'Amb diversos fitxers tries una carpeta un sol cop; un navegador que no pot els baixa un a un.', save: 'desa', saveCancel: 'cancel·la', saveInvalid: 'un nombre enter més gran que 0', savedRowsParts: 'S\'han desat {n} files en {parts} fitxers a'
	},
	gl: {
		schema: 'esquema', choose: 'escoller…', mode: 'modo', query: 'consulta', script: 'script', data: 'datos', options: 'opcións', topic: 'tópico', chunk: 'lote',
		viewTree: 'árbore', viewTable: 'táboa', runShortcut: 'Ctrl+Intro', history: 'historial', clearHistory: 'borrar o historial', runToSee: 'Executa unha acción para ver o seu resultado.', useName: 'usar {name}', didYouMean: 'Quixeches dicir', rows: '{n} filas', copy: 'copiar', copied: 'copiado', export: 'exportar', tsv: 'TXT (separado por tabulacións)',
		showing: 'Primeiras {shown} filas de {total}',
		reading: 'lendo… {n} filas', stop: 'parar', clearResult: 'liberar', clearResultHint: 'Liberar os resultados que garda o navegador: unha lectura grande ocupa centos de MB ata que outra a substitúe', showMore: 'amosar {n} máis', stoppedAt: 'Parado: as {n} filas lidas ata entón.',
		cutAt: 'Parouse en {n} filas, o máximo que garda a área de traballo: pagina a consulta (.page(1, n)) ou fíltraa máis.',
		tooLargeToShow: 'O texto ten {size}: demasiado grande para amosalo aquí. Amosa menos filas, usa a árbore ou a táboa, ou expórtao.',
		rowsToShow: 'filas a amosar', allRows: 'todas',
		saveToFile: 'gardar nun ficheiro…', saveToFileHint: 'Executa a consulta gardando as súas filas nun ficheiro JSON Lines (unha fila por liña) a medida que chegan, sen gardalas aquí', saving: 'gardando… {n} filas',
		savedTo: 'Gardáronse {n} filas en {file}.', savedIncomplete: 'Incompleto: gardáronse {n} filas en {file} antes do erro.',
		savedCut: 'Parouse en {n} filas: este navegador garda o ficheiro en memoria ata o final. Para máis, usa Chrome, Edge ou o IDE de escritorio, que o escriben no disco a medida que chega.',
		firstRows: 'primeiras filas {t}', total: 'total {t}', historyEmpty: 'Aínda non hai execucións.', historyRestore: 'cargar no editor',
		colWhen: 'cando', colResult: 'resultado', colRows: 'filas', colSize: 'tamaño', colTotal: 'total', colFirstRows: 'primeiras filas', colFile: 'ficheiro',
		savedRows: 'Gardáronse {n} filas en', savedIncompleteTo: 'Incompleto: gardáronse {n} filas antes do erro en', copyPath: 'copiar a ruta', copyName: 'copiar o nome',
		fileNameOnly: 'O navegador só lle dá á páxina o nome do ficheiro, non o cartafol: está onde escolliches gardalo. O IDE de escritorio garda a ruta completa.',
		reasonNoCredential: 'aínda non hai credencial', reasonScriptsDisabled: 'os scripts están desactivados neste esquema',
		reasonNoPermission: '"{name}" non ten o permiso {permission}', noticeNoSchema: 'ningún esquema está listo',
		noticeCredential: 'a credencial non é válida para este esquema', newTab: 'nova lapela', tabNamed: 'Consulta', close: 'pechar', tabLimit: 'como máximo {n} lapelas', tabName: 'nome da lapela', model: 'Modelo', entity: 'entidade', around: 'arredor', depth1: 'veciñas', depth2: '2 niveis', wholeModel: 'todo o modelo', namesOnly: 'só nomes', fit: 'axustar', summary: 'entidades: {entities} · relacións: {relations}', loadingModel: 'Debuxando o modelo…', noDomain: 'este gateway non dá o dominio', diagramHint: 'clic: centrar · dobre clic: consultar · roda: zoom · arrastrar: mover', relayout: 'reorganizar', diagramEditHint: 'arrastrar unha caixa: movela · dobre clic: abrila · roda: zoom · arrastrar o fondo: mover', relationNames: 'nomes das relacións', diagramOptions: 'opcións', relatedEntities: 'entidades relacionadas', extendedEntities: 'entidades que estende', detail: 'mostrar', detailAll: 'todas as propiedades', detailKeys: 'claves (PK e FK)', detailPk: 'clave primaria', detailName: 'só o nome da táboa', addRelated: 'engadir as táboas relacionadas', relatedTitle: 'Táboas relacionadas con {name} que non están no diagrama', addChosen: 'engadir', allNone: 'todas / ningunha', cancelAdd: 'cancelar', exportAs: 'exportar', toolSelect: 'seleccionar', toolMove: 'mover', zoomIn: 'achegar', zoomOut: 'afastar', removeSelected: 'quitar as seleccionadas ({n})', copyQuery: 'copiar a consulta', formatQueryText: 'formatar a consulta', copiedQuery: 'copiada', diagramQuery: 'consulta do diagrama: os seus datos', selectHint: 'Maiús/Ctrl+clic ou Maiús+arrastrar o fondo: seleccionar varias (arrastra unha para movelas, Supr para quitalas) · Ctrl+A: todas · Esc: ningunha', removeFromDiagram: 'quitar do diagrama', outline: 'outline: o diagrama enteiro', findEntity: 'Buscar unha entidade', forbiddenTitle: 'O teu rol non o permite', forbiddenRole: 'o rol {role} non pode {action} {what}', forbiddenHint: 'Escolle outro rol na pestana do schema, ou pide un que o permita.', notInRole: 'Non está no que ve o teu rol {role}: {names}. Escolle outro rol na pestana do schema, ou pide un que as teña.', notInRoleUnknown: 'Non está no que ve o teu rol: {names}. Escolle outro rol na pestana do schema, ou pide un que as teña.', executeTab: 'executar', dockFold: 'contraer', dockUnfold: 'expandir', dockResize: 'altura (arrastrar, ou as frechas)', arrange: 'Ordenar', arrangeLayered: 'Capas, de esquerda a dereita', arrangeLayeredDown: 'Capas, de arriba abaixo', arrangeForce: 'Forzas', arrangeStress: 'Distribuído', arrangeTree: 'Árbore', arrangeGrid: 'Grella', filterProperties: 'Filtrar propiedades', noEntityFound: 'ningunha entidade con ese nome',
		firstRowsHint: 'aquí só se amosan estas; para telas todas:', downloadAll: 'descargar todo', saveAllToFiles: 'gardar en ficheiro(s)…', saveTitle: 'Gardar nun ficheiro', saveFormat: 'JSON Lines: unha fila por liña, gardadas a medida que chegan', saveGzip: 'comprimir (gzip)', saveSplit: 'dividir en varios ficheiros', saveByRows: 'filas por ficheiro', saveBySize: 'MB por ficheiro', saveSizeHint: 'o tamaño antes de gzip', saveNames: 'nomes dos ficheiros', saveNoFile: 'Non se gardou nada: non se escolleu ningún ficheiro nin cartafol.', saveDownload: 'descargalo', saveFolderHint: 'Con varios ficheiros escolles un cartafol unha soa vez; un navegador que non pode descárgaos un a un.', save: 'gardar', saveCancel: 'cancelar', saveInvalid: 'un número enteiro maior ca 0', savedRowsParts: 'Gardáronse {n} filas en {parts} ficheiros en'
	},
	eu: {
		schema: 'eskema', choose: 'aukeratu…', mode: 'modua', query: 'kontsulta', script: 'scripta', data: 'datuak', options: 'aukerak', topic: 'gaia', chunk: 'sorta',
		viewTree: 'zuhaitza', viewTable: 'taula', runShortcut: 'Ctrl+Sartu', history: 'historia', clearHistory: 'garbitu historia', runToSee: 'Exekutatu ekintza bat emaitza ikusteko.', useName: 'erabili {name}', didYouMean: 'Hau esan nahi zenuen', rows: '{n} errenkada', copy: 'kopiatu', copied: 'kopiatuta', export: 'esportatu', tsv: 'TXT (tabulazioz bereizia)',
		showing: 'Lehen {shown} errenkadak, {total}(e)tik',
		reading: 'irakurtzen… {n} errenkada', stop: 'gelditu', clearResult: 'askatu', clearResultHint: 'Nabigatzaileak gordetzen dituen emaitzak askatu: irakurketa handi batek ehunka MB hartzen ditu beste batek ordeztu arte', showMore: 'erakutsi beste {n}', stoppedAt: 'Geldituta: ordura arte irakurritako {n} errenkadak.',
		cutAt: '{n} errenkadatan gelditu da, lan-eremuak gordetzen duen gehienekoa: orrikatu kontsulta (.page(1, n)) edo iragazi gehiago.',
		tooLargeToShow: 'Testuak {size} ditu: handiegia hemen erakusteko. Erakutsi errenkada gutxiago, erabili zuhaitza edo taula, edo esportatu.',
		rowsToShow: 'erakutsi beharreko errenkadak', allRows: 'guztiak',
		saveToFile: 'gorde fitxategian…', saveToFileHint: 'Kontsulta exekutatzen du eta errenkadak JSON Lines fitxategi batean idazten ditu iritsi ahala (errenkada bat lerroko), hemen gorde gabe', saving: 'gordetzen… {n} errenkada',
		savedTo: '{n} errenkada gorde dira {file} fitxategian.', savedIncomplete: 'Osatu gabe: {n} errenkada gorde dira {file} fitxategian errorearen aurretik.',
		savedCut: '{n} errenkadatan gelditu da: nabigatzaile honek fitxategia memorian gordetzen du amaierara arte. Gehiagorako, erabili Chrome, Edge edo mahaigaineko IDEa, iritsi ahala diskoan idazten baitute.',
		firstRows: 'lehen errenkadak {t}', total: 'guztira {t}', historyEmpty: 'Oraindik ez dago exekuziorik.', historyRestore: 'kargatu editorean',
		colWhen: 'noiz', colResult: 'emaitza', colRows: 'errenkadak', colSize: 'tamaina', colTotal: 'guztira', colFirstRows: 'lehen errenkadak', colFile: 'fitxategia',
		savedRows: '{n} errenkada gorde dira hemen:', savedIncompleteTo: 'Osatu gabe: {n} errenkada gorde dira errorearen aurretik hemen:', copyPath: 'kopiatu bidea', copyName: 'kopiatu izena',
		fileNameOnly: 'Nabigatzaileak fitxategiaren izena bakarrik ematen dio orriari, ez karpeta: gordetzeko aukeratu zenuen tokian dago. Mahaigaineko IDEak bide osoa gordetzen du.',
		reasonNoCredential: 'oraindik ez dago kredentzialik', reasonScriptsDisabled: 'scriptak desgaituta daude eskema honetan',
		reasonNoPermission: '"{name}"(e)k ez du {permission} baimena', noticeNoSchema: 'eskema bat ere ez dago prest',
		noticeCredential: 'kredentziala ez da baliozkoa eskema honetarako', newTab: 'fitxa berria', tabNamed: 'Kontsulta', close: 'itxi', tabLimit: 'gehienez {n} fitxa', tabName: 'fitxaren izena', model: 'Eredua', entity: 'entitatea', around: 'inguruan', depth1: 'auzokideak', depth2: '2 maila', wholeModel: 'eredu osoa', namesOnly: 'izenak bakarrik', fit: 'doitu', summary: 'entitateak: {entities} · erlazioak: {relations}', loadingModel: 'Eredua marrazten…', noDomain: 'gateway honek ez du domeinua ematen', diagramHint: 'klik: erdiratu · klik bikoitza: kontsultatu · gurpila: zooma · arrastatu: mugitu', relayout: 'berrantolatu', diagramEditHint: 'arrastatu kutxa bat: mugitu · klik bikoitza: ireki · gurpila: zooma · arrastatu atzealdea: mugitu', relationNames: 'erlazioen izenak', diagramOptions: 'aukerak', relatedEntities: 'erlazionatutako entitateak', extendedEntities: 'hedatutako entitateak', detail: 'erakutsi', detailAll: 'propietate guztiak', detailKeys: 'gakoak (PK eta FK)', detailPk: 'gako nagusia', detailName: 'taularen izena soilik', addRelated: 'gehitu erlazionatutako taulak', relatedTitle: '{name}-rekin erlazionatutako taulak, diagraman ez daudenak', addChosen: 'gehitu', allNone: 'denak / bat ere ez', cancelAdd: 'utzi', exportAs: 'esportatu', toolSelect: 'hautatu', toolMove: 'mugitu', zoomIn: 'handiagotu', zoomOut: 'txikiagotu', removeSelected: 'kendu hautatuak ({n})', copyQuery: 'kopiatu kontsulta', formatQueryText: 'formateatu kontsulta', copiedQuery: 'kopiatuta', diagramQuery: 'diagramaren kontsulta: bere datuak', selectHint: 'Maius/Ktrl+klik edo Maius+hondoa arrastatu: hainbat hautatu (arrastatu bat mugitzeko, Ezabatu kentzeko) · Ktrl+A: denak · Esc: bat ere ez', removeFromDiagram: 'kendu diagramatik', outline: 'outline: diagrama osoa', findEntity: 'Bilatu entitate bat', forbiddenTitle: 'Zure rolak ez du baimentzen', forbiddenRole: '{role} rolak ezin du {what} {action}', forbiddenHint: 'Aukeratu beste rol bat schemaren fitxan, edo eskatu baimentzen duen bat.', notInRole: 'Ez dago zure {role} rolak ikusten duenean: {names}. Aukeratu beste rol bat schemaren fitxan, edo eskatu dituen bat.', notInRoleUnknown: 'Ez dago zure rolak ikusten duenean: {names}. Aukeratu beste rol bat schemaren fitxan, edo eskatu dituen bat.', executeTab: 'exekutatu', dockFold: 'tolestu', dockUnfold: 'zabaldu', dockResize: 'altuera (arrastatu, edo geziak)', arrange: 'Antolatu', arrangeLayered: 'Geruzak, ezkerretik eskuinera', arrangeLayeredDown: 'Geruzak, goitik behera', arrangeForce: 'Indarrak', arrangeStress: 'Banatua', arrangeTree: 'Zuhaitza', arrangeGrid: 'Sareta', filterProperties: 'Propietateak iragazi', noEntityFound: 'izen horretako entitaterik ez',
		firstRowsHint: 'hemen hauek bakarrik erakusten dira; denak izateko:', downloadAll: 'deskargatu dena', saveAllToFiles: 'gorde fitxategi(et)an…', saveTitle: 'Gorde fitxategian', saveFormat: 'JSON Lines: errenkada bat lerroko, iritsi ahala idatzita', saveGzip: 'konprimatu (gzip)', saveSplit: 'zatitu hainbat fitxategitan', saveByRows: 'errenkada fitxategiko', saveBySize: 'MB fitxategiko', saveSizeHint: 'tamaina gzip aurretik', saveNames: 'fitxategien izenak', saveNoFile: 'Ez da ezer gorde: ez da fitxategirik edo karpetarik aukeratu.', saveDownload: 'deskargatu', saveFolderHint: 'Hainbat fitxategirekin karpeta bat behin aukeratzen duzu; ezin duen nabigatzaile batek banan-banan deskargatzen ditu.', save: 'gorde', saveCancel: 'utzi', saveInvalid: '0 baino handiagoa den zenbaki oso bat', savedRowsParts: '{n} errenkada gorde dira {parts} fitxategitan hemen:'
	}
}

/** The texts of a language (English for one it doesn't know) */
export const messagesOf = (locale: string | undefined): Messages => MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en

/** A text with its {placeholders} replaced */
export const format = (text: string, values: Record<string, string | number> = {}): string =>
	text.replace(/\{(\w+)\}/g, (all, key) => values[key] !== undefined ? String(values[key]) : all)

/** A text of the domain or the controller (English) in a language: the ones it knows, else as it is */
export const localize = (text: string | undefined, m: Messages): string | undefined => {
	if (text === undefined || m === en) return text
	switch (text) {
	case en.reasonNoCredential: return m.reasonNoCredential
	case en.reasonScriptsDisabled: return m.reasonScriptsDisabled
	case en.noticeNoSchema: return m.noticeNoSchema
	case en.noticeCredential: return m.noticeCredential
	}
	const permission = /^"(.*)" has no (\w+) permission$/.exec(text)
	return permission ? format(m.reasonNoPermission, { name: permission[1], permission: permission[2] }) : text
}
