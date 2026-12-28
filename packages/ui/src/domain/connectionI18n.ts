import { format, Locale } from './i18n'

/**
 * The texts of the form of the connection of a source and its Test (docs/SOURCE.md §10); {name} is replaced. λORM's
 * names (source, dialect, connection, stage) and the keys of a connection that are the engine's are not translated.
 */
export interface ConnectionMessages {
	modeForm: string
	modeVariable: string
	modeRaw: string
	host: string
	port: string
	database: string
	user: string
	password: string
	file: string
	url: string
	service: string
	tls: string
	srv: string
	params: string
	timeout: string
	extra: string
	extraInvalid: string
	rawHint: string
	noForm: string
	variableName: string
	variableDefined: string
	variableNotDefined: string
	/** a file of the deployment gives it: it isn't changed here */
	variableGiven: string
	/** not in the .env, and yet Test connects: the gateway has it from its environment */
	variableFromEnvironment: string
	plainSecret: string
	keepInVariable: string
	setValue: string
	/** the button of a field: its value from a variable, or written */
	fromVariable: string
	saveVariable: string
	variableSaved: string
	test: string
	testing: string
	testOk: string
	testFailed: string
	testUnavailable: string
	testSaved: string
	testDraft: string
	chooseDialect: string
	/** where the backups of a source go */
	backupNone: string
	backupFile: string
	folder: string
}

type Row = [keyof ConnectionMessages, ...string[]]

const ORDER: Locale[] = ['en', 'es', 'pt', 'fr', 'it', 'de', 'nl', 'ca', 'gl', 'eu']

const ROWS: Row[] = [
	['modeForm', 'Form', 'Formulario', 'Formulário', 'Formulaire', 'Modulo', 'Formular', 'Formulier', 'Formulari', 'Formulario', 'Formularioa'],
	['modeVariable', 'Variable', 'Variable', 'Variável', 'Variable', 'Variabile', 'Variable', 'Variabele', 'Variable', 'Variable', 'Aldagaia'],
	['modeRaw', 'JSON', 'JSON', 'JSON', 'JSON', 'JSON', 'JSON', 'JSON', 'JSON', 'JSON', 'JSON'],
	['backupNone', 'Not set', 'Sin definir', 'Não definido', 'Non défini', 'Non definito', 'Nicht festgelegt', 'Niet ingesteld', 'Sense definir', 'Sen definir', 'Zehaztu gabe'],
	['backupFile', 'Folder or volume of the gateway', 'Carpeta o volumen del gateway', 'Pasta ou volume do gateway', 'Dossier ou volume du gateway', 'Cartella o volume del gateway', 'Ordner oder Volume des Gateways', 'Map of volume van de gateway', 'Carpeta o volum del gateway', 'Cartafol ou volume do gateway', 'Gatewayaren karpeta edo bolumena'],
	['folder', 'Folder', 'Carpeta', 'Pasta', 'Dossier', 'Cartella', 'Ordner', 'Map', 'Carpeta', 'Cartafol', 'Karpeta'],
	['host', 'Host', 'Host', 'Host', 'Hôte', 'Host', 'Host', 'Host', 'Amfitrió', 'Servidor', 'Ostalaria'],
	['port', 'Port', 'Puerto', 'Porta', 'Port', 'Porta', 'Port', 'Poort', 'Port', 'Porto', 'Ataka'],
	['database', 'Database', 'Base de datos', 'Banco de dados', 'Base de données', 'Database', 'Datenbank', 'Database', 'Base de dades', 'Base de datos', 'Datu-basea'],
	['user', 'User', 'Usuario', 'Usuário', 'Utilisateur', 'Utente', 'Benutzer', 'Gebruiker', 'Usuari', 'Usuario', 'Erabiltzailea'],
	['password', 'Password', 'Contraseña', 'Senha', 'Mot de passe', 'Password', 'Passwort', 'Wachtwoord', 'Contrasenya', 'Contrasinal', 'Pasahitza'],
	['file', 'File', 'Archivo', 'Arquivo', 'Fichier', 'File', 'Datei', 'Bestand', 'Fitxer', 'Ficheiro', 'Fitxategia'],
	['url', 'URL', 'URL', 'URL', 'URL', 'URL', 'URL', 'URL', 'URL', 'URL', 'URLa'],
	['service', 'Service', 'Servicio', 'Serviço', 'Service', 'Servizio', 'Dienst', 'Service', 'Servei', 'Servizo', 'Zerbitzua'],
	['tls', 'TLS/SSL', 'TLS/SSL', 'TLS/SSL', 'TLS/SSL', 'TLS/SSL', 'TLS/SSL', 'TLS/SSL', 'TLS/SSL', 'TLS/SSL', 'TLS/SSL'],
	['srv', 'DNS seed list (mongodb+srv)', 'Lista de semillas DNS (mongodb+srv)', 'Lista de sementes DNS (mongodb+srv)', 'Liste de départ DNS (mongodb+srv)', 'Elenco seed DNS (mongodb+srv)', 'DNS-Seed-Liste (mongodb+srv)', 'DNS-seedlijst (mongodb+srv)', 'Llista de llavors DNS (mongodb+srv)', 'Lista de sementes DNS (mongodb+srv)', 'DNS hazi-zerrenda (mongodb+srv)'],
	['params', 'Other parameters', 'Otros parámetros', 'Outros parâmetros', 'Autres paramètres', 'Altri parametri', 'Weitere Parameter', 'Andere parameters', 'Altres paràmetres', 'Outros parámetros', 'Beste parametro batzuk'],
	['timeout', 'Timeout (ms)', 'Tiempo de espera (ms)', 'Tempo limite (ms)', 'Délai (ms)', 'Timeout (ms)', 'Zeitlimit (ms)', 'Time-out (ms)', 'Temps d’espera (ms)', 'Tempo de espera (ms)', 'Denbora-muga (ms)'],
	['extra', 'Extra parameters (JSON)', 'Parámetros extra (JSON)', 'Parâmetros extras (JSON)', 'Paramètres supplémentaires (JSON)', 'Parametri aggiuntivi (JSON)', 'Zusätzliche Parameter (JSON)', 'Extra parameters (JSON)', 'Paràmetres addicionals (JSON)', 'Parámetros adicionais (JSON)', 'Parametro gehigarriak (JSON)'],
	['extraInvalid', 'Not valid JSON: it is not applied yet', 'No es un JSON válido: todavía no se aplica', 'Não é um JSON válido: ainda não é aplicado', 'JSON non valide : pas encore appliqué', 'JSON non valido: non ancora applicato', 'Kein gültiges JSON: noch nicht übernommen', 'Geen geldige JSON: nog niet toegepast', 'No és un JSON vàlid: encara no s’aplica', 'Non é un JSON válido: aínda non se aplica', 'Ez da JSON baliozkoa: oraindik ez da aplikatzen'],
	['rawHint', 'An object (JSON), or ${VARIABLE} with one', 'Un objeto (JSON), o ${VARIABLE} que lo tenga', 'Um objeto (JSON), ou ${VARIABLE} que o tenha', 'Un objet (JSON), ou ${VARIABLE} qui le contient', 'Un oggetto (JSON), o ${VARIABLE} che lo contiene', 'Ein Objekt (JSON) oder ${VARIABLE}, die eines enthält', 'Een object (JSON), of ${VARIABLE} die er een bevat', 'Un objecte (JSON), o ${VARIABLE} que el tingui', 'Un obxecto (JSON), ou ${VARIABLE} que o teña', 'Objektu bat (JSON), edo hura duen ${VARIABLE}'],
	['noForm', 'This connection can’t be shown as a form: edit its JSON.', 'Esta conexión no se puede mostrar como formulario: editá su JSON.', 'Esta conexão não pode ser mostrada como formulário: edite seu JSON.', 'Cette connexion ne peut pas être affichée en formulaire : modifiez son JSON.', 'Questa connessione non può essere mostrata come modulo: modifica il suo JSON.', 'Diese Verbindung lässt sich nicht als Formular zeigen: bearbeite ihr JSON.', 'Deze verbinding kan niet als formulier worden getoond: bewerk haar JSON.', 'Aquesta connexió no es pot mostrar com a formulari: edita’n el JSON.', 'Esta conexión non se pode amosar como formulario: edita o seu JSON.', 'Konexio hau ezin da formulario gisa erakutsi: editatu bere JSONa.'],
	['variableName', 'Variable of the .env', 'Variable del .env', 'Variável do .env', 'Variable du .env', 'Variabile del .env', 'Variable der .env', 'Variabele van de .env', 'Variable del .env', 'Variable do .env', '.env-eko aldagaia'],
	['variableDefined', 'defined in the .env', 'definida en el .env', 'definida no .env', 'définie dans le .env', 'definita nel .env', 'in der .env definiert', 'gedefinieerd in de .env', 'definida al .env', 'definida no .env', '.env-en definituta'],
	['variableGiven', 'given by the deployment: it is changed there', 'la da el despliegue: se cambia ahí', 'dada pela implantação: muda-se lá', 'donnée par le déploiement : elle se change là', 'data dal deployment: si cambia lì', 'vom Deployment vorgegeben: dort wird sie geändert', 'gegeven door de deployment: ze wordt daar gewijzigd', 'la dona el desplegament: es canvia allà', 'dáa o despregamento: cámbiase alí', 'hedapenak ematen du: han aldatzen da'],
	['variableFromEnvironment', 'not in the .env: the gateway has it from its environment', 'no está en el .env: el gateway la tiene de su entorno', 'não está no .env: o gateway a tem do seu ambiente', 'absente du .env : le gateway l’a dans son environnement', 'non è nel .env: il gateway la ha dal suo ambiente', 'nicht in der .env: das Gateway hat sie aus seiner Umgebung', 'niet in de .env: de gateway heeft hem uit zijn omgeving', 'no és al .env: el gateway la té del seu entorn', 'non está no .env: o gateway tena do seu contorno', 'ez dago .env-en: gatewayak bere ingurunetik du'],
	['variableNotDefined', 'not defined in the .env (unless the gateway has it from its environment)', 'no definida en el .env', 'não definida no .env', 'non définie dans le .env', 'non definita nel .env', 'nicht in der .env definiert', 'niet gedefinieerd in de .env', 'no definida al .env', 'non definida no .env', 'ez dago .env-en definituta'],
	['plainSecret', 'The password will be written in lambdaORM.yaml as it is. Keep the connection in a variable of the .env instead.', 'La contraseña se va a escribir tal cual en lambdaORM.yaml. Mejor guardá la conexión en una variable del .env.', 'A senha será escrita como está no lambdaORM.yaml. Prefira guardar a conexão em uma variável do .env.', 'Le mot de passe sera écrit tel quel dans lambdaORM.yaml. Gardez plutôt la connexion dans une variable du .env.', 'La password verrà scritta così com’è in lambdaORM.yaml. Meglio tenere la connessione in una variabile del .env.', 'Das Passwort wird unverändert in lambdaORM.yaml geschrieben. Lege die Verbindung besser in einer Variable der .env ab.', 'Het wachtwoord wordt zo in lambdaORM.yaml geschreven. Bewaar de verbinding liever in een variabele van de .env.', 'La contrasenya s’escriurà tal qual a lambdaORM.yaml. Millor desa la connexió en una variable del .env.', 'O contrasinal escribirase tal cal en lambdaORM.yaml. Mellor garda a conexión nunha variable do .env.', 'Pasahitza dagoen bezala idatziko da lambdaORM.yaml-en. Hobe da konexioa .env-eko aldagai batean gordetzea.'],
	['keepInVariable', 'Keep in a variable', 'Guardar en una variable', 'Guardar em uma variável', 'Garder dans une variable', 'Tieni in una variabile', 'In einer Variable ablegen', 'In een variabele bewaren', 'Desar en una variable', 'Gardar nunha variable', 'Aldagai batean gorde'],
	['setValue', 'Set its value', 'Darle un valor', 'Definir seu valor', 'Définir sa valeur', 'Imposta il suo valore', 'Wert setzen', 'Waarde instellen', 'Donar-li un valor', 'Darlle un valor', 'Balioa ezarri'],
	['fromVariable', 'From a variable', 'Desde una variable', 'De uma variável', 'Depuis une variable', 'Da una variabile', 'Aus einer Variable', 'Uit een variabele', 'Des d’una variable', 'Desde unha variable', 'Aldagai batetik'],
	['saveVariable', 'Save in the .env', 'Guardar en el .env', 'Salvar no .env', 'Enregistrer dans le .env', 'Salva nel .env', 'In der .env speichern', 'Opslaan in de .env', 'Desar al .env', 'Gardar no .env', '.env-en gorde'],
	['variableSaved', '{name} saved in the .env: the source uses it', '{name} guardada en el .env: el source la usa', '{name} salva no .env: o source a usa', '{name} enregistrée dans le .env : le source l’utilise', '{name} salvata nel .env: il source la usa', '{name} in der .env gespeichert: die source verwendet sie', '{name} opgeslagen in de .env: de source gebruikt haar', '{name} desada al .env: el source la fa servir', '{name} gardada no .env: o source úsaa', '{name} .env-en gordeta: source-ak erabiltzen du'],
	['test', 'Test', 'Probar', 'Testar', 'Tester', 'Prova', 'Testen', 'Testen', 'Provar', 'Probar', 'Probatu'],
	['testing', 'Testing…', 'Probando…', 'Testando…', 'Test en cours…', 'Prova in corso…', 'Wird getestet…', 'Bezig met testen…', 'Provant…', 'Probando…', 'Probatzen…'],
	['testOk', 'Connected in {ms} ms', 'Conectó en {ms} ms', 'Conectou em {ms} ms', 'Connecté en {ms} ms', 'Connesso in {ms} ms', 'Verbunden in {ms} ms', 'Verbonden in {ms} ms', 'Connectat en {ms} ms', 'Conectou en {ms} ms', '{ms} ms-tan konektatua'],
	['testFailed', 'Failed after {ms} ms: {error}', 'Falló tras {ms} ms: {error}', 'Falhou após {ms} ms: {error}', 'Échec après {ms} ms : {error}', 'Fallito dopo {ms} ms: {error}', 'Fehlgeschlagen nach {ms} ms: {error}', 'Mislukt na {ms} ms: {error}', 'Ha fallat després de {ms} ms: {error}', 'Fallou tras {ms} ms: {error}', 'Huts egin du {ms} ms-ren ondoren: {error}'],
	['testUnavailable', 'This gateway can’t test connections (data-gateway ≥ 9.7)', 'Esta gateway no puede probar conexiones (data-gateway ≥ 9.7)', 'Esta gateway não pode testar conexões (data-gateway ≥ 9.7)', 'Cette passerelle ne peut pas tester les connexions (data-gateway ≥ 9.7)', 'Questo gateway non può provare le connessioni (data-gateway ≥ 9.7)', 'Dieses Gateway kann keine Verbindungen testen (data-gateway ≥ 9.7)', 'Deze gateway kan geen verbindingen testen (data-gateway ≥ 9.7)', 'Aquesta passarel·la no pot provar connexions (data-gateway ≥ 9.7)', 'Esta pasarela non pode probar conexións (data-gateway ≥ 9.7)', 'Pasabide honek ezin ditu konexioak probatu (data-gateway ≥ 9.7)'],
	['testSaved', 'Opens a connection of the source as the schema serves it', 'Abre una conexión del source como la sirve el esquema', 'Abre uma conexão do source como o esquema a serve', 'Ouvre une connexion du source telle que le schéma la sert', 'Apre una connessione del source come la serve lo schema', 'Öffnet eine Verbindung der source, wie das Schema sie bedient', 'Opent een verbinding van de source zoals het schema haar bedient', 'Obre una connexió del source tal com la serveix l’esquema', 'Abre unha conexión do source como a serve o esquema', 'Source-aren konexio bat irekitzen du eskemak zerbitzatzen duen bezala'],
	['testDraft', 'Opens once the connection being edited, without saving it', 'Abre una vez la conexión que se está editando, sin guardarla', 'Abre uma vez a conexão em edição, sem salvá-la', 'Ouvre une fois la connexion en cours d’édition, sans l’enregistrer', 'Apre una volta la connessione in modifica, senza salvarla', 'Öffnet die bearbeitete Verbindung einmal, ohne sie zu speichern', 'Opent de verbinding die wordt bewerkt één keer, zonder haar op te slaan', 'Obre un cop la connexió que s’està editant, sense desar-la', 'Abre unha vez a conexión que se está editando, sen gardala', 'Editatzen ari den konexioa behin irekitzen du, gorde gabe'],
	['chooseDialect', 'Choose its dialect to fill in its connection.', 'Elegí su dialect para completar su conexión.', 'Escolha seu dialect para preencher sua conexão.', 'Choisissez son dialect pour remplir sa connexion.', 'Scegli il suo dialect per compilare la connessione.', 'Wähle ihren dialect, um die Verbindung auszufüllen.', 'Kies haar dialect om de verbinding in te vullen.', 'Tria el seu dialect per omplir-ne la connexió.', 'Escolle o seu dialect para encher a súa conexión.', 'Aukeratu bere dialect-a konexioa betetzeko.']
]

const BY_LOCALE = Object.fromEntries(ORDER.map((locale, i) => [locale, Object.fromEntries(ROWS.map(row => [row[0], row[i + 1]])) as unknown as ConnectionMessages])) as Record<Locale, ConnectionMessages>

export const connectionMessagesOf = (locale: string | undefined): ConnectionMessages =>
	BY_LOCALE[locale as Locale] ?? BY_LOCALE[(locale ?? '').slice(0, 2) as Locale] ?? BY_LOCALE.en

/** the same for a variable of the gateway itself, that is not in the .env of a schema: its value is given by the deployment */
const OF_THE_GATEWAY: [keyof ConnectionMessages, ...string[]][] = [
	['variableDefined', 'it has a value', 'tiene un valor', 'tem um valor', 'elle a une valeur', 'ha un valore', 'sie hat einen Wert', 'ze heeft een waarde', 'té un valor', 'ten un valor', 'balio bat du'],
	['variableNotDefined', 'it has no value yet', 'todavía no tiene un valor', 'ainda não tem um valor', 'elle n’a pas encore de valeur', 'non ha ancora un valore', 'sie hat noch keinen Wert', 'ze heeft nog geen waarde', 'encara no té un valor', 'aínda non ten un valor', 'oraindik ez du baliorik'],
	['variableName', 'Variable', 'Variable', 'Variável', 'Variable', 'Variabile', 'Variable', 'Variabele', 'Variable', 'Variable', 'Aldagaia']
]

export const gatewayVariableMessagesOf = (locale: string | undefined): ConnectionMessages => {
	const messages = connectionMessagesOf(locale)
	const at = Math.max(0, ORDER.findIndex(l => BY_LOCALE[l] === messages))
	return { ...messages, ...Object.fromEntries(OF_THE_GATEWAY.map(row => [row[0], row[at + 1]])) }
}

export { format }
