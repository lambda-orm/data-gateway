import { Locale } from './i18n'

/** The texts of the form of the options of a query (OptionsForm) */
export interface OptionsMessages {
	form: string
	json: string
	stage: string
	stageHint: string
	/** when it is chosen only for the query (not for its schema too) */
	stageHintQuery: string
	/** the view and the role in it, of those the credential has (data-gateway 4.4) */
	view: string
	viewHint: string
	role: string
	roleHint: string
	chunkSize: string
	chunkSizeHint: string
	tryAllCan: string
	tryAllCanHint: string
	includeNull: string
	includeNullHint: string
	includeEmpty: string
	includeEmptyHint: string
	byDefault: string
	yes: string
	no: string
	headers: string
	headersHint: string
	addHeader: string
	headerName: string
	headerValue: string
	removeHeader: string
	timeout: string
	timeoutHint: string
	maxIterations: string
	maxIterationsHint: string
	wholeNumber: string
	includeCacheSize: string
	includeCacheSizeHint: string
	maxRows: string
	maxRowsHint: string
	transactional: string
	transactionalHint: string
	maxConnections: string
	maxConnectionsHint: string
	maxConnectionsPerSource: string
	maxConnectionsPerSourceHint: string
	trace: string
	traceHint: string
	rollback: string
	rollbackHint: string
	wholeNumberOrZero: string
	invalid: string
	kept: string
	notInSchema: string
	none: string
	edit: string
	done: string
	invalidShort: string
	headersCount: string
}

const en: OptionsMessages = {
	form: 'form', json: 'JSON',
	stage: 'stage', stageHint: 'where it runs: a stage of the schema; empty, the one of the schema (next to its name, in its tab); choosing one chooses it in the schema too', stageHintQuery: 'where it runs; empty, the default stage',
	view: 'view', viewHint: 'what of the domain it sees: one of the views of your roles; empty, the one of your roles',
	role: 'role', roleHint: 'what it can read and write in that view: one of your roles in it',
	chunkSize: 'chunk size', chunkSizeHint: 'rows per batch of a bulk operation: a whole number greater than 0; empty, all at once',
	tryAllCan: 'try all it can', tryAllCanHint: 'go on when a sentence fails; empty, the default (stop)', includeNull: 'keep null', includeNullHint: 'a read keeps the properties whose value is null; empty, the default (left out)', includeEmpty: 'keep empty', includeEmptyHint: 'a read keeps the properties whose value is "" or [] (an include without rows); empty, the default (left out)',
	byDefault: '(default)', yes: 'yes', no: 'no',
	headers: 'headers', headersHint: 'pairs of name and value that go with the query',
	addHeader: 'add a header', headerName: 'name', headerValue: 'value', removeHeader: 'remove the header',
	timeout: 'timeout (ms)', timeoutHint: 'the script stops after this many milliseconds; empty, the limit of the gateway',
	maxIterations: 'max iterations', maxIterationsHint: 'loops of the script, all together; empty, the limit of the gateway',
	wholeNumber: 'a whole number greater than 0',
	includeCacheSize: 'include cache', includeCacheSizeHint: 'children of includes of one a read keeps so as not to read them again: a whole number (0, none); empty, 200 000',
	maxRows: 'max rows', maxRowsHint: 'a read gives at most these rows (one more is an error): a whole number greater than 0; empty, the limit of your role',
	transactional: 'transactional', transactionalHint: 'in a transaction (yes) or without one (no: each sentence commits on its own, a script too); empty, λORM decides (a write of an aggregate and a script, yes; a read, no)',
	maxConnections: 'max connections', maxConnectionsHint: 'connections it takes at once, of all its sources (more read the includes in parallel); empty, those the pools have free',
	maxConnectionsPerSource: 'max connections per source', maxConnectionsPerSourceHint: 'connections it takes at once of each source (1: its includes one after the other); empty, those the pool has free',
	trace: 'trace', traceHint: 'execute gives its trace too: the same as the check next to run',
	rollback: 'rollback', rollbackHint: 'what the script did is undone when it gives its value (to test it); empty, no',
	wholeNumberOrZero: 'a whole number, 0 or greater',
	invalid: 'The options are not a JSON object: fix them in JSON.',
	kept: 'Other options, kept as they are: {names}',
	notInSchema: 'not in this schema',
	none: 'none: the defaults', edit: 'edit', done: 'done', invalidShort: 'not a JSON object', headersCount: '{n} headers'
}

const MESSAGES: Record<Locale, OptionsMessages> = {
	en,
	es: {
		form: 'formulario', json: 'JSON',
		stage: 'stage', stageHint: 'dónde se ejecuta: un stage del esquema; vacío, el del esquema (junto a su nombre, en su pestaña); elegir uno lo elige también en el esquema', stageHintQuery: 'dónde se ejecuta; vacío, el stage por defecto',
		view: 'view', viewHint: 'qué ve del dominio: una de las vistas de tus roles; vacío, la de tus roles',
		role: 'rol', roleHint: 'qué puede leer y escribir en esa vista: uno de tus roles en ella',
		chunkSize: 'tamaño de lote', chunkSizeHint: 'filas por lote de una operación masiva: un entero mayor que 0; vacío, todo junto',
		tryAllCan: 'intentar todo lo posible', tryAllCanHint: 'seguir cuando falla una sentencia; vacío, lo de por defecto (frenar)', includeNull: 'conservar null', includeNullHint: 'una lectura conserva las propiedades con null; vacío, lo de por defecto (se omiten)', includeEmpty: 'conservar vacíos', includeEmptyHint: 'una lectura conserva las propiedades con "" o [] (un include sin filas); vacío, lo de por defecto (se omiten)',
		byDefault: '(por defecto)', yes: 'sí', no: 'no',
		headers: 'cabeceras', headersHint: 'pares de nombre y valor que viajan con la consulta',
		addHeader: 'agregar una cabecera', headerName: 'nombre', headerValue: 'valor', removeHeader: 'quitar la cabecera',
		timeout: 'tiempo máximo (ms)', timeoutHint: 'el script se corta después de tantos milisegundos; vacío, el límite de la gateway',
		maxIterations: 'iteraciones máximas', maxIterationsHint: 'vueltas de los bucles del script, todas juntas; vacío, el límite de la gateway',
		wholeNumber: 'un entero mayor que 0',
		includeCacheSize: 'caché de includes', includeCacheSizeHint: 'hijos de los includes de uno que una lectura guarda para no volver a leerlos: un entero (0, ninguno); vacío, 200 000',
		maxRows: 'filas máximas', maxRowsHint: 'una lectura da como mucho estas filas (una más es un error): un entero mayor que 0; vacío, el límite de tu rol',
		transactional: 'transaccional', transactionalHint: 'en una transacción (sí) o sin ella (no: cada sentencia se confirma sola, también en un script); vacío, decide λORM (una escritura de un agregado y un script, sí; una lectura, no)',
		maxConnections: 'conexiones máximas', maxConnectionsHint: 'conexiones que toma a la vez, de todas sus fuentes (las de más leen los includes en paralelo); vacío, las que los pools tengan libres',
		maxConnectionsPerSource: 'conexiones máximas por fuente', maxConnectionsPerSourceHint: 'conexiones que toma a la vez de cada fuente (1: sus includes uno tras otro); vacío, las que el pool tenga libres',
		trace: 'trace', traceHint: 'execute da también su trace: lo mismo que el check junto a ejecutar',
		rollback: 'rollback', rollbackHint: 'lo que hizo el script se deshace cuando da su valor (para probarlo); vacío, no',
		wholeNumberOrZero: 'un entero, 0 o mayor',
		invalid: 'Las opciones no son un objeto JSON: corregilas en JSON.',
		kept: 'Otras opciones, que se mantienen como están: {names}',
		notInSchema: 'no está en este esquema',
	none: 'ninguna: las de por defecto', edit: 'editar', done: 'listo', invalidShort: 'no es un objeto JSON', headersCount: '{n} cabeceras'
	},
	pt: {
		form: 'formulário', json: 'JSON',
		stage: 'stage', stageHint: 'onde roda: um stage do esquema; vazio, o do esquema (ao lado do seu nome, na sua aba); escolher um o escolhe também no esquema', stageHintQuery: 'onde é executada; vazio, o stage padrão',
		view: 'view', viewHint: 'o que vê do domínio: uma das views dos seus papéis; vazio, a dos seus papéis',
		role: 'papel', roleHint: 'o que pode ler e escrever nessa view: um dos seus papéis nela',
		chunkSize: 'tamanho do lote', chunkSizeHint: 'linhas por lote de uma operação em massa: um inteiro maior que 0; vazio, tudo de uma vez',
		tryAllCan: 'tentar tudo o possível', tryAllCanHint: 'continuar quando uma sentença falha; vazio, o padrão (parar)', includeNull: 'manter null', includeNullHint: 'uma leitura mantém as propriedades com null; vazio, o padrão (omitidas)', includeEmpty: 'manter vazios', includeEmptyHint: 'uma leitura mantém as propriedades com "" ou [] (um include sem linhas); vazio, o padrão (omitidas)',
		byDefault: '(padrão)', yes: 'sim', no: 'não',
		headers: 'cabeçalhos', headersHint: 'pares de nome e valor que vão com a consulta',
		addHeader: 'adicionar um cabeçalho', headerName: 'nome', headerValue: 'valor', removeHeader: 'remover o cabeçalho',
		timeout: 'tempo máximo (ms)', timeoutHint: 'o script para depois de tantos milissegundos; vazio, o limite do gateway',
		maxIterations: 'iterações máximas', maxIterationsHint: 'voltas dos laços do script, todas juntas; vazio, o limite do gateway',
		wholeNumber: 'um inteiro maior que 0',
		includeCacheSize: 'cache de includes', includeCacheSizeHint: 'filhos dos includes de um que uma leitura guarda para não lê-los de novo: um inteiro (0, nenhum); vazio, 200 000',
		maxRows: 'máximo de linhas', maxRowsHint: 'uma leitura dá no máximo estas linhas (uma a mais é um erro): um inteiro maior que 0; vazio, o limite do seu papel',
		transactional: 'transacional', transactionalHint: 'em uma transação (sim) ou sem ela (não: cada sentença é confirmada sozinha, também num script); vazio, o λORM decide (uma escrita de um agregado e um script, sim; uma leitura, não)',
		maxConnections: 'máximo de conexões', maxConnectionsHint: 'conexões que toma ao mesmo tempo, de todas as suas fontes (as a mais leem os includes em paralelo); vazio, as que os pools tiverem livres',
		maxConnectionsPerSource: 'máximo de conexões por fonte', maxConnectionsPerSourceHint: 'conexões que toma ao mesmo tempo de cada fonte (1: seus includes um após o outro); vazio, as que o pool tiver livres',
		trace: 'trace', traceHint: 'execute dá também o seu trace: o mesmo que o check ao lado de executar',
		rollback: 'rollback', rollbackHint: 'o que o script fez é desfeito quando ele dá seu valor (para testá-lo); vazio, não',
		wholeNumberOrZero: 'um inteiro, 0 ou maior',
		invalid: 'As opções não são um objeto JSON: corrija-as em JSON.',
		kept: 'Outras opções, mantidas como estão: {names}',
		notInSchema: 'não está neste esquema',
	none: 'nenhuma: as padrão', edit: 'editar', done: 'pronto', invalidShort: 'não é um objeto JSON', headersCount: '{n} cabeçalhos'
	},
	fr: {
		form: 'formulaire', json: 'JSON',
		stage: 'stage', stageHint: 'où elle s’exécute : un stage du schéma ; vide, celui du schéma (à côté de son nom, dans son onglet) ; en choisir un le choisit aussi dans le schéma', stageHintQuery: 'où elle s’exécute ; vide, le stage par défaut',
		view: 'view', viewHint: 'ce qu’elle voit du domaine : une des vues de vos rôles ; vide, celle de vos rôles',
		role: 'rôle', roleHint: 'ce qu’elle peut lire et écrire dans cette view : un de vos rôles dans celle-ci',
		chunkSize: 'taille de lot', chunkSizeHint: 'lignes par lot d’une opération en masse : un entier supérieur à 0 ; vide, tout d’un coup',
		tryAllCan: 'tenter tout le possible', tryAllCanHint: 'continuer quand une instruction échoue ; vide, par défaut (s’arrêter)', includeNull: 'garder null', includeNullHint: 'une lecture garde les propriétés à null ; vide, le défaut (omises)', includeEmpty: 'garder les vides', includeEmptyHint: 'une lecture garde les propriétés à "" ou [] (un include sans lignes) ; vide, le défaut (omises)',
		byDefault: '(par défaut)', yes: 'oui', no: 'non',
		headers: 'en-têtes', headersHint: 'paires de nom et valeur qui accompagnent la requête',
		addHeader: 'ajouter un en-tête', headerName: 'nom', headerValue: 'valeur', removeHeader: 'retirer l’en-tête',
		timeout: 'délai (ms)', timeoutHint: 'le script s’arrête après autant de millisecondes ; vide, la limite de la gateway',
		maxIterations: 'itérations max', maxIterationsHint: 'tours des boucles du script, toutes ensemble ; vide, la limite de la gateway',
		wholeNumber: 'un entier supérieur à 0',
		includeCacheSize: 'cache des includes', includeCacheSizeHint: 'enfants des includes à un qu’une lecture garde pour ne pas les relire : un entier (0, aucun) ; vide, 200 000',
		maxRows: 'lignes max', maxRowsHint: 'une lecture donne au plus ces lignes (une de plus est une erreur) : un entier supérieur à 0 ; vide, la limite de votre rôle',
		transactional: 'transactionnel', transactionalHint: 'dans une transaction (oui) ou sans (non : chaque instruction est validée seule, un script aussi) ; vide, λORM décide (une écriture d’un agrégat et un script, oui ; une lecture, non)',
		maxConnections: 'connexions max', maxConnectionsHint: 'connexions prises à la fois, de toutes ses sources (celles en plus lisent les includes en parallèle) ; vide, celles que les pools ont de libres',
		maxConnectionsPerSource: 'connexions max par source', maxConnectionsPerSourceHint: 'connexions prises à la fois de chaque source (1 : ses includes l’un après l’autre) ; vide, celles que le pool a de libres',
		trace: 'trace', traceHint: 'execute donne aussi sa trace : la même chose que la case à côté d’exécuter',
		rollback: 'rollback', rollbackHint: 'ce que le script a fait est annulé quand il donne sa valeur (pour le tester) ; vide, non',
		wholeNumberOrZero: 'un entier, 0 ou plus',
		invalid: 'Les options ne sont pas un objet JSON : corrigez-les en JSON.',
		kept: 'Autres options, gardées telles quelles : {names}',
		notInSchema: 'absent de ce schéma',
	none: 'aucune : celles par défaut', edit: 'modifier', done: 'terminé', invalidShort: 'pas un objet JSON', headersCount: '{n} en-têtes'
	},
	it: {
		form: 'modulo', json: 'JSON',
		stage: 'stage', stageHint: 'dove viene eseguita: uno stage dello schema; vuoto, quello dello schema (accanto al suo nome, nella sua scheda); sceglierne uno lo sceglie anche nello schema', stageHintQuery: 'dove viene eseguita; vuoto, lo stage predefinito',
		view: 'view', viewHint: 'cosa vede del dominio: una delle viste dei tuoi ruoli; vuoto, quella dei tuoi ruoli',
		role: 'ruolo', roleHint: 'cosa può leggere e scrivere in quella view: uno dei tuoi ruoli in essa',
		chunkSize: 'dimensione del blocco', chunkSizeHint: 'righe per blocco di un’operazione massiva: un intero maggiore di 0; vuoto, tutto insieme',
		tryAllCan: 'tentare tutto il possibile', tryAllCanHint: 'continuare quando un’istruzione fallisce; vuoto, il predefinito (fermarsi)', includeNull: 'mantieni null', includeNullHint: 'una lettura mantiene le proprietà con null; vuoto, il predefinito (omesse)', includeEmpty: 'mantieni vuoti', includeEmptyHint: 'una lettura mantiene le proprietà con "" o [] (un include senza righe); vuoto, il predefinito (omesse)',
		byDefault: '(predefinito)', yes: 'sì', no: 'no',
		headers: 'intestazioni', headersHint: 'coppie di nome e valore che accompagnano la query',
		addHeader: 'aggiungi un’intestazione', headerName: 'nome', headerValue: 'valore', removeHeader: 'rimuovi l’intestazione',
		timeout: 'timeout (ms)', timeoutHint: 'lo script si ferma dopo tanti millisecondi; vuoto, il limite del gateway',
		maxIterations: 'iterazioni massime', maxIterationsHint: 'giri dei cicli dello script, tutti insieme; vuoto, il limite del gateway',
		wholeNumber: 'un intero maggiore di 0',
		includeCacheSize: 'cache degli include', includeCacheSizeHint: 'figli degli include a uno che una lettura conserva per non rileggerli: un intero (0, nessuno); vuoto, 200 000',
		maxRows: 'righe massime', maxRowsHint: 'una lettura dà al massimo queste righe (una in più è un errore): un intero maggiore di 0; vuoto, il limite del tuo ruolo',
		transactional: 'transazionale', transactionalHint: 'in una transazione (sì) o senza (no: ogni istruzione si conferma da sola, anche in uno script); vuoto, decide λORM (una scrittura di un aggregato e uno script, sì; una lettura, no)',
		maxConnections: 'connessioni massime', maxConnectionsHint: 'connessioni prese insieme, di tutte le sue sorgenti (quelle in più leggono gli include in parallelo); vuoto, quelle libere nei pool',
		maxConnectionsPerSource: 'connessioni massime per sorgente', maxConnectionsPerSourceHint: 'connessioni prese insieme di ogni sorgente (1: i suoi include uno dopo l’altro); vuoto, quelle libere nel pool',
		trace: 'trace', traceHint: 'execute dà anche il suo trace: lo stesso della casella accanto a esegui',
		rollback: 'rollback', rollbackHint: 'ciò che lo script ha fatto si annulla quando dà il suo valore (per provarlo); vuoto, no',
		wholeNumberOrZero: 'un intero, 0 o maggiore',
		invalid: 'Le opzioni non sono un oggetto JSON: correggile in JSON.',
		kept: 'Altre opzioni, mantenute così come sono: {names}',
		notInSchema: 'non è in questo schema',
	none: 'nessuna: quelle predefinite', edit: 'modifica', done: 'fatto', invalidShort: 'non è un oggetto JSON', headersCount: '{n} intestazioni'
	},
	de: {
		form: 'Formular', json: 'JSON',
		stage: 'Stage', stageHint: 'wo sie läuft: eine Stage des Schemas; leer, die des Schemas (neben seinem Namen, in seinem Tab); eine zu wählen wählt sie auch im Schema', stageHintQuery: 'wo sie ausgeführt wird; leer, die Standard-Stage',
		view: 'View', viewHint: 'was sie von der Domäne sieht: eine der Views Ihrer Rollen; leer, die Ihrer Rollen',
		role: 'Rolle', roleHint: 'was sie in dieser View lesen und schreiben kann: eine Ihrer Rollen darin',
		chunkSize: 'Blockgröße', chunkSizeHint: 'Zeilen pro Block einer Massenoperation: eine ganze Zahl größer als 0; leer, alles auf einmal',
		tryAllCan: 'so viel wie möglich versuchen', tryAllCanHint: 'weitermachen, wenn eine Anweisung fehlschlägt; leer, der Standard (anhalten)', includeNull: 'null behalten', includeNullHint: 'ein Lesen behält die Eigenschaften mit null; leer, der Standard (weggelassen)', includeEmpty: 'Leere behalten', includeEmptyHint: 'ein Lesen behält die Eigenschaften mit "" oder [] (ein include ohne Zeilen); leer, der Standard (weggelassen)',
		byDefault: '(Standard)', yes: 'ja', no: 'nein',
		headers: 'Header', headersHint: 'Paare aus Name und Wert, die mit der Abfrage gesendet werden',
		addHeader: 'Header hinzufügen', headerName: 'Name', headerValue: 'Wert', removeHeader: 'Header entfernen',
		timeout: 'Zeitlimit (ms)', timeoutHint: 'das Skript stoppt nach so vielen Millisekunden; leer, das Limit des Gateways',
		maxIterations: 'max. Iterationen', maxIterationsHint: 'Durchläufe der Schleifen des Skripts, alle zusammen; leer, das Limit des Gateways',
		wholeNumber: 'eine ganze Zahl größer als 0',
		includeCacheSize: 'Include-Cache', includeCacheSizeHint: 'Kinder von Includes zu einem, die ein Lesevorgang behält, um sie nicht erneut zu lesen: eine ganze Zahl (0, keine); leer, 200 000',
		maxRows: 'max. Zeilen', maxRowsHint: 'ein Lesevorgang liefert höchstens diese Zeilen (eine mehr ist ein Fehler): eine ganze Zahl größer als 0; leer, das Limit deiner Rolle',
		transactional: 'transaktional', transactionalHint: 'in einer Transaktion (ja) oder ohne (nein: jede Anweisung wird einzeln bestätigt, auch in einem Skript); leer, λORM entscheidet (ein Schreiben eines Aggregats und ein Skript, ja; ein Lesen, nein)',
		maxConnections: 'max. Verbindungen', maxConnectionsHint: 'Verbindungen, die es gleichzeitig nimmt, aus allen Quellen (weitere lesen die Includes parallel); leer, die freien der Pools',
		maxConnectionsPerSource: 'max. Verbindungen pro Quelle', maxConnectionsPerSourceHint: 'Verbindungen, die es gleichzeitig aus jeder Quelle nimmt (1: die Includes nacheinander); leer, die freien des Pools',
		trace: 'Trace', traceHint: 'execute liefert auch seinen Trace: dasselbe wie das Kästchen neben Ausführen',
		rollback: 'Rollback', rollbackHint: 'was das Skript getan hat, wird rückgängig gemacht, wenn es seinen Wert liefert (zum Testen); leer, nein',
		wholeNumberOrZero: 'eine ganze Zahl, 0 oder größer',
		invalid: 'Die Optionen sind kein JSON-Objekt: korrigiere sie im JSON.',
		kept: 'Weitere Optionen, unverändert beibehalten: {names}',
		notInSchema: 'nicht in diesem Schema',
	none: 'keine: die Standardwerte', edit: 'bearbeiten', done: 'fertig', invalidShort: 'kein JSON-Objekt', headersCount: '{n} Header'
	},
	nl: {
		form: 'formulier', json: 'JSON',
		stage: 'stage', stageHint: 'waar ze draait: een stage van het schema; leeg, die van het schema (naast zijn naam, in zijn tabblad); er een kiezen kiest hem ook in het schema', stageHintQuery: 'waar ze wordt uitgevoerd; leeg, de standaard-stage',
		view: 'view', viewHint: 'wat ze van het domein ziet: een van de views van je rollen; leeg, die van je rollen',
		role: 'rol', roleHint: 'wat ze in die view kan lezen en schrijven: een van je rollen erin',
		chunkSize: 'blokgrootte', chunkSizeHint: 'rijen per blok van een bulkbewerking: een geheel getal groter dan 0; leeg, alles tegelijk',
		tryAllCan: 'alles proberen wat kan', tryAllCanHint: 'doorgaan als een opdracht mislukt; leeg, de standaard (stoppen)', includeNull: 'null behouden', includeNullHint: 'een lezing behoudt de eigenschappen met null; leeg, de standaard (weggelaten)', includeEmpty: 'lege behouden', includeEmptyHint: 'een lezing behoudt de eigenschappen met "" of [] (een include zonder rijen); leeg, de standaard (weggelaten)',
		byDefault: '(standaard)', yes: 'ja', no: 'nee',
		headers: 'headers', headersHint: 'paren van naam en waarde die met de query meegaan',
		addHeader: 'een header toevoegen', headerName: 'naam', headerValue: 'waarde', removeHeader: 'de header verwijderen',
		timeout: 'time-out (ms)', timeoutHint: 'het script stopt na zoveel milliseconden; leeg, de limiet van de gateway',
		maxIterations: 'max. iteraties', maxIterationsHint: 'rondes van de lussen van het script, allemaal samen; leeg, de limiet van de gateway',
		wholeNumber: 'een geheel getal groter dan 0',
		includeCacheSize: 'include-cache', includeCacheSizeHint: 'kinderen van includes naar één die een lezing bewaart om ze niet opnieuw te lezen: een geheel getal (0, geen); leeg, 200 000',
		maxRows: 'max. rijen', maxRowsHint: 'een lezing geeft hoogstens deze rijen (één meer is een fout): een geheel getal groter dan 0; leeg, de limiet van je rol',
		transactional: 'transactioneel', transactionalHint: 'in een transactie (ja) of zonder (nee: elke opdracht wordt apart bevestigd, ook in een script); leeg, λORM beslist (een schrijfactie van een aggregaat en een script, ja; een lezing, nee)',
		maxConnections: 'max. verbindingen', maxConnectionsHint: 'verbindingen die het tegelijk neemt, van al zijn bronnen (extra lezen de includes parallel); leeg, de vrije van de pools',
		maxConnectionsPerSource: 'max. verbindingen per bron', maxConnectionsPerSourceHint: 'verbindingen die het tegelijk neemt van elke bron (1: de includes na elkaar); leeg, de vrije van de pool',
		trace: 'trace', traceHint: 'execute geeft ook zijn trace: hetzelfde als het vakje naast uitvoeren',
		rollback: 'rollback', rollbackHint: 'wat het script deed wordt ongedaan gemaakt als het zijn waarde geeft (om het te testen); leeg, nee',
		wholeNumberOrZero: 'een geheel getal, 0 of groter',
		invalid: 'De opties zijn geen JSON-object: corrigeer ze in JSON.',
		kept: 'Andere opties, ongewijzigd bewaard: {names}',
		notInSchema: 'niet in dit schema',
	none: 'geen: de standaard', edit: 'bewerken', done: 'klaar', invalidShort: 'geen JSON-object', headersCount: '{n} headers'
	},
	ca: {
		form: 'formulari', json: 'JSON',
		stage: 'stage', stageHint: 'on s’executa: un stage de l’esquema; buit, el de l’esquema (al costat del seu nom, a la seva pestanya); triar-ne un el tria també a l’esquema', stageHintQuery: 'on s’executa; buit, el stage per defecte',
		view: 'view', viewHint: 'què veu del domini: una de les vistes dels teus rols; buit, la dels teus rols',
		role: 'rol', roleHint: 'què pot llegir i escriure en aquesta vista: un dels teus rols en ella',
		chunkSize: 'mida del lot', chunkSizeHint: 'files per lot d’una operació massiva: un enter més gran que 0; buit, tot de cop',
		tryAllCan: 'intentar tot el possible', tryAllCanHint: 'continuar quan falla una sentència; buit, el per defecte (aturar-se)', includeNull: 'conservar null', includeNullHint: 'una lectura conserva les propietats amb null; buit, el per defecte (s’ometen)', includeEmpty: 'conservar buits', includeEmptyHint: 'una lectura conserva les propietats amb "" o [] (un include sense files); buit, el per defecte (s’ometen)',
		byDefault: '(per defecte)', yes: 'sí', no: 'no',
		headers: 'capçaleres', headersHint: 'parells de nom i valor que viatgen amb la consulta',
		addHeader: 'afegir una capçalera', headerName: 'nom', headerValue: 'valor', removeHeader: 'treure la capçalera',
		timeout: 'temps màxim (ms)', timeoutHint: 'l’script s’atura després de tants mil·lisegons; buit, el límit de la gateway',
		maxIterations: 'iteracions màximes', maxIterationsHint: 'voltes dels bucles de l’script, totes juntes; buit, el límit de la gateway',
		wholeNumber: 'un enter més gran que 0',
		includeCacheSize: 'memòria cau d’includes', includeCacheSizeHint: 'fills dels includes a un que una lectura guarda per no tornar-los a llegir: un enter (0, cap); buit, 200 000',
		maxRows: 'files màximes', maxRowsHint: 'una lectura dona com a molt aquestes files (una més és un error): un enter més gran que 0; buit, el límit del teu rol',
		transactional: 'transaccional', transactionalHint: 'en una transacció (sí) o sense (no: cada sentència es confirma sola, també en un script); buit, decideix λORM (una escriptura d’un agregat i un script, sí; una lectura, no)',
		maxConnections: 'connexions màximes', maxConnectionsHint: 'connexions que pren alhora, de totes les seves fonts (les de més llegeixen els includes en paral·lel); buit, les que els pools tinguin lliures',
		maxConnectionsPerSource: 'connexions màximes per font', maxConnectionsPerSourceHint: 'connexions que pren alhora de cada font (1: els seus includes un darrere l’altre); buit, les que el pool tingui lliures',
		trace: 'trace', traceHint: 'execute dona també el seu trace: el mateix que la casella al costat d’executar',
		rollback: 'rollback', rollbackHint: 'el que ha fet el script es desfà quan dona el seu valor (per provar-lo); buit, no',
		wholeNumberOrZero: 'un enter, 0 o més gran',
		invalid: 'Les opcions no són un objecte JSON: corregeix-les en JSON.',
		kept: 'Altres opcions, mantingudes tal com són: {names}',
		notInSchema: 'no és en aquest esquema',
	none: 'cap: les per defecte', edit: 'editar', done: 'fet', invalidShort: 'no és un objecte JSON', headersCount: '{n} capçaleres'
	},
	gl: {
		form: 'formulario', json: 'JSON',
		stage: 'stage', stageHint: 'onde se executa: un stage do esquema; baleiro, o do esquema (xunto ao seu nome, na súa lapela); escoller un escólleo tamén no esquema', stageHintQuery: 'onde se executa; baleiro, o stage por defecto',
		view: 'view', viewHint: 'que ve do dominio: unha das vistas dos teus roles; baleiro, a dos teus roles',
		role: 'rol', roleHint: 'que pode ler e escribir nesa vista: un dos teus roles nela',
		chunkSize: 'tamaño do lote', chunkSizeHint: 'filas por lote dunha operación masiva: un enteiro maior que 0; baleiro, todo xunto',
		tryAllCan: 'intentar todo o posible', tryAllCanHint: 'seguir cando falla unha sentenza; baleiro, o predeterminado (parar)', includeNull: 'conservar null', includeNullHint: 'unha lectura conserva as propiedades con null; baleiro, o predeterminado (omítense)', includeEmpty: 'conservar baleiros', includeEmptyHint: 'unha lectura conserva as propiedades con "" ou [] (un include sen filas); baleiro, o predeterminado (omítense)',
		byDefault: '(predeterminado)', yes: 'si', no: 'non',
		headers: 'cabeceiras', headersHint: 'pares de nome e valor que van coa consulta',
		addHeader: 'engadir unha cabeceira', headerName: 'nome', headerValue: 'valor', removeHeader: 'quitar a cabeceira',
		timeout: 'tempo máximo (ms)', timeoutHint: 'o script detense despois de tantos milisegundos; baleiro, o límite da gateway',
		maxIterations: 'iteracións máximas', maxIterationsHint: 'voltas dos bucles do script, todas xuntas; baleiro, o límite da gateway',
		wholeNumber: 'un enteiro maior que 0',
		includeCacheSize: 'caché de includes', includeCacheSizeHint: 'fillos dos includes a un que unha lectura garda para non lelos de novo: un enteiro (0, ningún); baleiro, 200 000',
		maxRows: 'filas máximas', maxRowsHint: 'unha lectura dá como moito estas filas (unha máis é un erro): un enteiro maior que 0; baleiro, o límite do teu rol',
		transactional: 'transaccional', transactionalHint: 'nunha transacción (si) ou sen ela (non: cada sentenza confírmase soa, tamén nun script); baleiro, decide λORM (unha escritura dun agregado e un script, si; unha lectura, non)',
		maxConnections: 'conexións máximas', maxConnectionsHint: 'conexións que toma á vez, de todas as súas fontes (as de máis len os includes en paralelo); baleiro, as que os pools teñan libres',
		maxConnectionsPerSource: 'conexións máximas por fonte', maxConnectionsPerSourceHint: 'conexións que toma á vez de cada fonte (1: os seus includes un tras outro); baleiro, as que o pool teña libres',
		trace: 'trace', traceHint: 'execute dá tamén o seu trace: o mesmo que a caixa xunto a executar',
		rollback: 'rollback', rollbackHint: 'o que fixo o script desfaise cando dá o seu valor (para probalo); baleiro, non',
		wholeNumberOrZero: 'un enteiro, 0 ou maior',
		invalid: 'As opcións non son un obxecto JSON: corríxeas en JSON.',
		kept: 'Outras opcións, mantidas como están: {names}',
		notInSchema: 'non está neste esquema',
	none: 'ningunha: as predeterminadas', edit: 'editar', done: 'listo', invalidShort: 'non é un obxecto JSON', headersCount: '{n} cabeceiras'
	},
	eu: {
		form: 'formularioa', json: 'JSON',
		stage: 'stage', stageHint: 'non exekutatzen den: eskemaren stage bat; hutsik, eskemarena (bere izenaren ondoan, bere fitxan); bat aukeratzeak eskeman ere aukeratzen du', stageHintQuery: 'non exekutatzen den; hutsik, stage lehenetsia',
		view: 'view', viewHint: 'domeinutik zer ikusten duen: zure rolen view bat; hutsik, zure rolena',
		role: 'rola', roleHint: 'view horretan zer irakur eta idatz dezakeen: bertan duzun roletako bat',
		chunkSize: 'sortaren tamaina', chunkSizeHint: 'eragiketa masibo baten sorta bakoitzeko errenkadak: 0 baino handiagoa den zenbaki oso bat; hutsik, dena batera',
		tryAllCan: 'ahal den guztia saiatu', tryAllCanHint: 'jarraitu sententzia batek huts egiten duenean; hutsik, lehenetsia (gelditu)', includeNull: 'null mantendu', includeNullHint: 'irakurketak null duten propietateak mantentzen ditu; hutsik, lehenetsia (kendu egiten dira)', includeEmpty: 'hutsak mantendu', includeEmptyHint: 'irakurketak "" edo [] duten propietateak mantentzen ditu (errenkadarik gabeko include bat); hutsik, lehenetsia (kendu egiten dira)',
		byDefault: '(lehenetsia)', yes: 'bai', no: 'ez',
		headers: 'goiburuak', headersHint: 'kontsultarekin doazen izen eta balio bikoteak',
		addHeader: 'gehitu goiburu bat', headerName: 'izena', headerValue: 'balioa', removeHeader: 'kendu goiburua',
		timeout: 'denbora-muga (ms)', timeoutHint: 'scripta gelditzen da hainbat milisegundoren ondoren; hutsik, gateway-aren muga',
		maxIterations: 'gehienezko iterazioak', maxIterationsHint: 'scriptaren begizten itzuliak, guztiak batera; hutsik, gateway-aren muga',
		wholeNumber: '0 baino handiagoa den zenbaki oso bat',
		includeCacheSize: 'include-en cachea', includeCacheSizeHint: 'irakurketa batek berriro ez irakurtzeko gordetzen dituen bateko include-en umeak: zenbaki oso bat (0, bat ere ez); hutsik, 200 000',
		maxRows: 'gehienezko errenkadak', maxRowsHint: 'irakurketak gehienez errenkada hauek ematen ditu (bat gehiago errorea da): 0 baino handiagoa den zenbaki oso bat; hutsik, zure rolaren muga',
		transactional: 'transakzionala', transactionalHint: 'transakzio batean (bai) edo gabe (ez: sententzia bakoitza bere kabuz berresten da, script batean ere); hutsik, λORM-k erabakitzen du (agregatu baten idazketa eta script bat, bai; irakurketa bat, ez)',
		maxConnections: 'gehienezko konexioak', maxConnectionsHint: 'aldi berean hartzen dituen konexioak, iturri guztietakoak (gehigarriek include-ak paraleloan irakurtzen dituzte); hutsik, pool-ek libre dituztenak',
		maxConnectionsPerSource: 'iturriko gehienezko konexioak', maxConnectionsPerSourceHint: 'iturri bakoitzetik aldi berean hartzen dituen konexioak (1: include-ak bata bestearen atzetik); hutsik, pool-ak libre dituenak',
		trace: 'trace', traceHint: 'execute-k bere trace-a ere ematen du: exekutatu ondoko laukiaren gauza bera',
		rollback: 'rollback', rollbackHint: 'scriptak egindakoa desegiten da bere balioa ematen duenean (probatzeko); hutsik, ez',
		wholeNumberOrZero: 'zenbaki oso bat, 0 edo handiagoa',
		invalid: 'Aukerak ez dira JSON objektu bat: zuzendu JSONean.',
		kept: 'Beste aukera batzuk, dauden bezala gordeta: {names}',
		notInSchema: 'ez dago eskema honetan',
	none: 'bat ere ez: lehenetsiak', edit: 'editatu', done: 'eginda', invalidShort: 'ez da JSON objektu bat', headersCount: '{n} goiburu'
	}
}

export const optionsMessagesOf = (locale: string | undefined): OptionsMessages =>
	MESSAGES[(locale as Locale)] ?? MESSAGES[(locale ?? '').slice(0, 2) as Locale] ?? en
