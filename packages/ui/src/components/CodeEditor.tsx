import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { queryTokens } from '../domain/queryTokens'
import type * as Monaco from 'monaco-editor'
import { EditorMarker } from '../domain/workspace'
import { loadMonaco } from '../infrastructure/monaco/monacoSetup'
import { EXPRESSION_CONSTANTS, STAGE_SOURCE_VARIABLES } from '../domain/expressionTokens'
import type { LambdaKind } from '../domain/lambdaCompletion'
import { formatYaml } from '../domain/yamlFormat'
import { Check, ChevronsDownUp, ChevronsUpDown, Copy, ListOrdered, Map as MapIcon, Redo2, Search, TextWrap, Undo2 } from 'lucide-react'
import { fillHeightOf } from './fillHeight'
import { activeParameterOf, callAt, hoverOf, itemOf, parametersOf, wordAt } from '../domain/editorHelp'
import { saveText, useBarExports } from './Exports'
import { FindInText, TextSearch } from './TextSearch'

/** The undo and the redo of an editor, for buttons outside it */
export interface EditorHistory {
	undo: () => void
	redo: () => void
	/** all its text by another (formatted, written by the wizard), as an edit: undo takes it back */
	replace: (text: string) => void
}

export interface CodeEditorProps {
	value: string
	onChange: (value: string) => void
	/** 3xpr: an expression of λORM (its colors; its variables in expressionVariables) */
	language: 'typescript' | 'javascript' | 'json' | 'yaml' | 'sql' | 'plaintext' | 'markdown' | '3xpr'
	/** the variables of the context of a 3xpr expression, colored apart */
	expressionVariables?: string[]
	/** Shown, not edited */
	readOnly?: boolean
	/** λORM errors to mark in the text */
	markers?: EditorMarker[]
	/** parts of the text colored apart (1-based): the functions and the parameters of a query (queryTokens) */
	decorations?: { kind: 'clause' | 'function' | 'parameter', line: number, startColumn: number, endColumn: number }[]
	/** Ctrl/Cmd+Enter */
	onRun?: () => void
	/** its height; 'fill': down to the bottom of the window (again as the window or the page change), so that only the
	 * editor scrolls, not the page with it */
	height?: number | string | 'fill'
	/** The least of 'fill', when there is less room (what holds it scrolls then) */
	minHeight?: number
	theme?: 'light' | 'dark'
	ariaLabel: string
	/** Suggestions of its own at a position (1-based): keys and values of a lambdaORM.yaml */
	completion?: (text: string, line: number, column: number) => CompletionItem[]
	/** the markers listed under the text area while Monaco is not there (default: yes; no when the owner says them) */
	listMarkers?: boolean
	/** set to a function that inserts a text at the cursor (the editor, or the end of the text area) */
	inserter?: React.MutableRefObject<((text: string) => void) | undefined>
	/** set to its undo and redo (the ones of the editor, or of the text area while the editor is not there) */
	history?: React.MutableRefObject<EditorHistory | undefined>
	/** the main text of its view: the search box of the bar over the tabs looks in it */
	searchable?: boolean
	/** the Export of the bar has its text; by default, when it is searchable (false: its view gives it) */
	exportable?: boolean
	/** a query or a script of λORM: its suggestions show what each one is (the icons of the types, lw-lambda) */
	lambda?: boolean
	/** one short text (an expression): no line numbers, no folding */
	compact?: boolean
	/** characters that open the suggestions (besides typing a word) */
	triggerCharacters?: string[]
	/** a YAML that is edited: its button Format (and Shift+Alt+F) writes it well, its comments kept (default: yes) */
	formattable?: boolean
	/** the language of its button Format */
	locale?: string
}

/** Format, in the languages of the IDE */
const FORMAT: Record<string, { format: string, notYaml: string }> = {
	en: { format: 'Format', notYaml: 'It is not YAML yet: nothing to format' },
	es: { format: 'Formatear', notYaml: 'Todavía no es YAML: nada que formatear' },
	pt: { format: 'Formatar', notYaml: 'Ainda não é YAML: nada a formatar' },
	fr: { format: 'Formater', notYaml: 'Ce n’est pas encore du YAML : rien à formater' },
	it: { format: 'Formatta', notYaml: 'Non è ancora YAML: niente da formattare' },
	de: { format: 'Formatieren', notYaml: 'Noch kein YAML: nichts zu formatieren' },
	nl: { format: 'Opmaken', notYaml: 'Nog geen YAML: niets om op te maken' },
	ca: { format: 'Formata', notYaml: 'Encara no és YAML: res a formatar' },
	gl: { format: 'Formatar', notYaml: 'Aínda non é YAML: nada que formatar' },
	eu: { format: 'Formatu', notYaml: 'Oraindik ez da YAML: ez dago ezer formatzeko' }
}
const formatTexts = (locale?: string) => FORMAT[(locale ?? '').slice(0, 2)] ?? FORMAT.en

/** The toolbar of a YAML, in the languages of the IDE */
const YAML_TOOLS: Record<string, { expandAll: string, collapseAll: string, level: string, find: string, copy: string, copied: string, wrap: string, undo: string, redo: string, numbers: string, minimap: string }> = {
	en: { expandAll: 'Expand all', collapseAll: 'Collapse all', level: 'Collapse to level {n}', find: 'Find / replace', copy: 'Copy all', copied: 'Copied', wrap: 'Wrap long lines', undo: 'Undo', redo: 'Redo', numbers: 'Line numbers', minimap: 'Overview: the whole text in small' },
	es: { expandAll: 'Expandir todo', collapseAll: 'Contraer todo', level: 'Contraer al nivel {n}', find: 'Buscar / reemplazar', copy: 'Copiar todo', copied: 'Copiado', wrap: 'Ajustar las líneas largas', undo: 'Deshacer', redo: 'Rehacer', numbers: 'Números de línea', minimap: 'Vista general: todo el texto en miniatura' },
	pt: { expandAll: 'Expandir tudo', collapseAll: 'Recolher tudo', level: 'Recolher até o nível {n}', find: 'Localizar / substituir', copy: 'Copiar tudo', copied: 'Copiado', wrap: 'Quebrar as linhas longas', undo: 'Desfazer', redo: 'Refazer', numbers: 'Números de linha', minimap: 'Visão geral: todo o texto em miniatura' },
	fr: { expandAll: 'Tout déplier', collapseAll: 'Tout replier', level: 'Replier au niveau {n}', find: 'Rechercher / remplacer', copy: 'Tout copier', copied: 'Copié', wrap: 'Retour à la ligne', undo: 'Annuler', redo: 'Rétablir', numbers: 'Numéros de ligne', minimap: 'Vue d’ensemble : tout le texte en miniature' },
	it: { expandAll: 'Espandi tutto', collapseAll: 'Comprimi tutto', level: 'Comprimi al livello {n}', find: 'Trova / sostituisci', copy: 'Copia tutto', copied: 'Copiato', wrap: 'A capo automatico', undo: 'Annulla', redo: 'Ripeti', numbers: 'Numeri di riga', minimap: 'Panoramica: tutto il testo in miniatura' },
	de: { expandAll: 'Alles aufklappen', collapseAll: 'Alles zuklappen', level: 'Bis Ebene {n} zuklappen', find: 'Suchen / ersetzen', copy: 'Alles kopieren', copied: 'Kopiert', wrap: 'Zeilenumbruch', undo: 'Rückgängig', redo: 'Wiederholen', numbers: 'Zeilennummern', minimap: 'Übersicht: der ganze Text verkleinert' },
	nl: { expandAll: 'Alles uitvouwen', collapseAll: 'Alles samenvouwen', level: 'Samenvouwen tot niveau {n}', find: 'Zoeken / vervangen', copy: 'Alles kopiëren', copied: 'Gekopieerd', wrap: 'Lange regels afbreken', undo: 'Ongedaan maken', redo: 'Opnieuw', numbers: 'Regelnummers', minimap: 'Overzicht: de hele tekst in het klein' },
	ca: { expandAll: 'Expandeix-ho tot', collapseAll: 'Contrau-ho tot', level: 'Contrau fins al nivell {n}', find: 'Cerca / substitueix', copy: 'Copia-ho tot', copied: 'Copiat', wrap: 'Ajusta les línies llargues', undo: 'Desfés', redo: 'Refés', numbers: 'Números de línia', minimap: 'Vista general: tot el text en miniatura' },
	gl: { expandAll: 'Expandir todo', collapseAll: 'Contraer todo', level: 'Contraer ata o nivel {n}', find: 'Buscar / substituír', copy: 'Copiar todo', copied: 'Copiado', wrap: 'Axustar as liñas longas', undo: 'Desfacer', redo: 'Refacer', numbers: 'Números de liña', minimap: 'Vista xeral: todo o texto en miniatura' },
	eu: { expandAll: 'Zabaldu dena', collapseAll: 'Tolestu dena', level: 'Tolestu {n}. mailaraino', find: 'Bilatu / ordeztu', copy: 'Kopiatu dena', copied: 'Kopiatuta', wrap: 'Lerro luzeak egokitu', undo: 'Desegin', redo: 'Berregin', numbers: 'Lerro-zenbakiak', minimap: 'Ikuspegi orokorra: testu osoa txikian' }
}
const yamlToolTexts = (locale?: string) => YAML_TOOLS[(locale ?? '').slice(0, 2)] ?? YAML_TOOLS.en
/** the height of the toolbar of a YAML (the editor has the rest) */
const TOOLBAR = 30

/** A suggestion of an editor: a key or value of a YAML, a function, a variable or a constant of an expression */
export interface CompletionItem {
	label: string
	kind: 'key' | 'value' | 'function' | 'variable' | 'constant' | LambdaKind
	insertText: string
	detail?: string
	documentation?: string
	/** insertText is a snippet ($1 where the cursor goes) */
	snippet?: boolean
}

let models = 0

/**
 * The kind of Monaco of a suggestion: its icon. Those of λORM take kinds TypeScript doesn't give in these editors (its
 * suggestions are off): styles.css draws each one with the glyph and color of its type (.lw-lambda).
 */
const kindOf = (monaco: typeof Monaco, kind: CompletionItem['kind']): Monaco.languages.CompletionItemKind => {
	const K = monaco.languages.CompletionItemKind
	return ({
		key: K.Property, value: K.Value, function: K.Function, variable: K.Variable, constant: K.Constant,
		string: K.Text, number: K.Unit, boolean: K.Constant, date: K.Event, json: K.Struct, uuid: K.Value, enum: K.Enum, any: K.Variable,
		relation: K.Class, relations: K.Module, entity: K.Interface, parameter: K.Variable, clause: K.Method,
		'fn-string': K.Field, 'fn-number': K.Property, 'fn-date': K.Operator, 'fn-boolean': K.TypeParameter, 'fn-list': K.Reference, 'fn-any': K.Function
	} as Record<string, Monaco.languages.CompletionItemKind>)[kind] ?? K.Text
}

let expressionsRegistered: string | undefined
/** 3xpr in Monaco: its colors, as expressionTokens reads them (the variables of the context apart) */
const registerExpressions = (monaco: typeof Monaco, given: string[]) => {
	const variables = given.length ? given : STAGE_SOURCE_VARIABLES
	const key = variables.join(',')
	if (expressionsRegistered === key) return
	if (expressionsRegistered === undefined) monaco.languages.register({ id: '3xpr' })
	expressionsRegistered = key
	monaco.languages.setMonarchTokensProvider('3xpr', {
		variables,
		constants: EXPRESSION_CONSTANTS,
		tokenizer: {
			root: [
				[/[A-Za-z_$][\w$]*(?=\s*\()/, 'keyword.flow'],
				[/[A-Za-z_$][\w$]*/, { cases: { '@constants': 'keyword', '@variables': 'variable.predefined', '@default': 'variable' } }],
				[/\d+(\.\d+)?/, 'number'],
				[/"([^"\\]|\\.)*"?/, 'string'],
				[/'([^'\\]|\\.)*'?/, 'string'],
				[/[-+*/%<>!=&|^~?:]+/, 'operator'],
				[/[()[\]{}.,;]/, 'delimiter']
			]
		}
	} as any)
	monaco.languages.setLanguageConfiguration('3xpr', {
		brackets: [['(', ')'], ['[', ']'], ['{', '}']],
		autoClosingPairs: [{ open: '(', close: ')' }, { open: '[', close: ']' }, { open: '{', close: '}' }, { open: '"', close: '"' }, { open: "'", close: "'" }]
	})
}

/**
 * Monaco when it loads; a plain text area before (and if it can't load, e.g. no browser workers). The text area keeps
 * the workbench usable and is what the tests type in.
 */
/** how the text of each language is saved: what the menu says, its extension */
const FILE_OF: Record<CodeEditorProps['language'], [string, string]> = {
	typescript: ['TypeScript', 'ts'], javascript: ['JavaScript', 'js'], json: ['JSON', 'json'], yaml: ['YAML', 'yaml'], sql: ['SQL', 'sql'], markdown: ['Markdown', 'md'], plaintext: ['TXT', 'txt'], '3xpr': ['TXT', 'txt']
}

/** The text of the editor, in the Export of the bar (a query, as a plain text) */
const TextExport: React.FC<{ text: string, language: CodeEditorProps['language'], query: boolean }> = ({ text, language, query }) => {
	const [label, extension] = FILE_OF[query ? 'plaintext' : language]
	useBarExports([{ of: 'text', label, disabled: !text.trim(), run: name => saveText(text, name ?? 'text', extension) }])
	return null
}

export const CodeEditor: React.FC<CodeEditorProps> = ({ value, onChange, language, readOnly = false, markers = [], decorations, onRun, height = 160, minHeight = 200, theme = 'light', ariaLabel, completion, triggerCharacters = [' ', ':'], compact = false, expressionVariables = STAGE_SOURCE_VARIABLES, inserter, history, listMarkers = true, lambda = false, formattable = true, searchable = false, exportable = searchable, locale }) => {
	const host = useRef<HTMLDivElement>(null)
	const editor = useRef<Monaco.editor.IStandaloneCodeEditor>()
	const monacoRef = useRef<typeof Monaco>()
	const completionProvider = useRef<Monaco.IDisposable>()
	// the tooltip of a name and the parameters of a call, from its own suggestions (TypeScript gives its own)
	const helpProviders = useRef<Monaco.IDisposable[]>([])
	const handlers = useRef({ onChange, onRun, completion })
	handlers.current = { onChange, onRun, completion }
	const [ready, setReady] = useState(false)
	// Format: a YAML that is edited
	const formats = language === 'yaml' && !readOnly && formattable
	const texts = formatTexts(locale)
	const [formatProblem, setFormatProblem] = useState<string>()
	const formatRef = useRef<() => void>(() => undefined)
	formatRef.current = () => {
		const current = editor.current?.getValue() ?? value
		const formatted = formatYaml(current)
		if (formatted === undefined) { setFormatProblem(texts.notYaml); return }
		setFormatProblem(undefined)
		if (formatted === current) return
		const model = editor.current?.getModel()
		// in the editor as an edit of its own: Ctrl+Z takes it back
		if (editor.current && model) {
			editor.current.pushUndoStop()
			editor.current.executeEdits('format', [{ range: model.getFullModelRange(), text: formatted }])
			editor.current.pushUndoStop()
		} else onChange(formatted)
	}
	// without Monaco (before it loads, or in tests): what is inserted goes at the end of the text
	useEffect(() => { if (inserter && !ready) inserter.current = (text: string) => handlers.current.onChange(value + text) }, [inserter, ready, value])
	// the text area keeps its own: the texts it had, and the ones undone
	const typed = useRef<{ past: string[], future: string[] }>({ past: [], future: [] })
	const typeText = (text: string) => { typed.current = { past: [...typed.current.past, value].slice(-200), future: [] }; onChange(text) }
	useEffect(() => {
		if (!history || ready) return
		history.current = {
			undo: () => { const t = typed.current; const last = t.past[t.past.length - 1]; if (last === undefined) return; typed.current = { past: t.past.slice(0, -1), future: [value, ...t.future] }; handlers.current.onChange(last) },
			redo: () => { const t = typed.current; const next = t.future[0]; if (next === undefined) return; typed.current = { past: [...t.past, value], future: t.future.slice(1) }; handlers.current.onChange(next) },
			replace: text => { if (text !== value) typeText(text) }
		}
	}, [history, ready, value])

	useEffect(() => {
		let disposed = false
		loadMonaco().then(monaco => {
			if (disposed || !host.current) return
			monacoRef.current = monaco
			if (language === '3xpr') registerExpressions(monaco, expressionVariables)
			const extension = ({ json: 'json', yaml: 'yaml', typescript: 'ts', javascript: 'js', sql: 'sql', plaintext: 'txt', markdown: 'md', '3xpr': 'txt' } as const)[language]
			const model = monaco.editor.createModel(value, language, monaco.Uri.parse(`file:///lambdaorm-${++models}.${extension}`))
			const instance = monaco.editor.create(host.current, {
				model,
				minimap: { enabled: false },
				automaticLayout: true,
				scrollBeyondLastLine: false,
				fontSize: 13,
				lineNumbers: compact ? 'off' : 'on',
				glyphMargin: false,
				lineDecorationsWidth: compact ? 4 : undefined,
				lineNumbersMinChars: compact ? 0 : undefined,
				wordWrap: compact || language === '3xpr' || language === 'markdown' ? 'on' : 'off',
				renderLineHighlight: compact ? 'none' : 'line',
				overviewRulerLanes: compact ? 0 : undefined,
				// at its top or its end, the wheel scrolls the page (not three scrolls inside each other)
				scrollbar: compact ? { vertical: 'auto', horizontal: 'hidden', alwaysConsumeMouseWheel: false } : { alwaysConsumeMouseWheel: false },
				wordBasedSuggestions: compact ? 'off' : undefined,
				tabSize: 2,
				theme: theme === 'dark' ? 'vs-dark' : 'vs',
				ariaLabel,
				readOnly,
				domReadOnly: readOnly,
				folding: !compact,
				// a short editor (in a box, a dialog): its suggestions float over what is around, not cut by its box
				fixedOverflowWidgets: compact
			})
			instance.onDidChangeModelContent(() => handlers.current.onChange(instance.getValue()))
			instance.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => handlers.current.onRun?.())
			if (language === 'yaml' && !readOnly) instance.addCommand(monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF, () => formatRef.current())
			// suggestions of its own, only for this editor's model (the provider of a language is global)
			if (handlers.current.completion) {
				completionProvider.current = monaco.languages.registerCompletionItemProvider(language, {
					triggerCharacters,
					provideCompletionItems: (target, position) => {
						if (target !== model || !handlers.current.completion) return { suggestions: [] }
						const word = target.getWordUntilPosition(position)
						const range = { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: word.startColumn, endColumn: word.endColumn }
						return {
							suggestions: handlers.current.completion(target.getValue(), position.lineNumber, position.column).map(s => ({
								label: s.label,
								kind: kindOf(monaco, s.kind),
								insertText: s.insertText,
								insertTextRules: s.snippet ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
								detail: s.detail,
								documentation: s.documentation,
								sortText: (s as any).sortText,
								range
							}))
						}
					}
				})
			}
			if (handlers.current.completion && language !== 'typescript') {
				const suggested = (target: Monaco.editor.ITextModel, line: number, column: number) => handlers.current.completion?.(target.getValue(), line, column) ?? []
				helpProviders.current = [
					monaco.languages.registerHoverProvider(language, {
						provideHover: (target, position) => {
							if (target !== model) return null
							const found = wordAt(target.getLineContent(position.lineNumber), position.column)
							if (!found) return null
							// the whole name (geo.distance), else its last part where it is (person.firstName: what follows person.)
							const last = found.word.split('.').pop()!
							const item = itemOf(suggested(target, position.lineNumber, found.startColumn), found.word) ??
								(last !== found.word ? itemOf(suggested(target, position.lineNumber, found.endColumn - last.length), last) : undefined)
							if (!item) return null
							return {
								range: { startLineNumber: position.lineNumber, endLineNumber: position.lineNumber, startColumn: found.startColumn, endColumn: found.endColumn },
								contents: hoverOf(item).map(value => ({ value }))
							}
						}
					}),
					monaco.languages.registerSignatureHelpProvider(language, {
						signatureHelpTriggerCharacters: ['(', ','],
						signatureHelpRetriggerCharacters: [','],
						provideSignatureHelp: (target, position) => {
							if (target !== model) return null
							const before = target.getValueInRange({ startLineNumber: 1, startColumn: 1, endLineNumber: position.lineNumber, endColumn: position.column })
							const call = callAt(before)
							if (!call) return null
							const item = itemOf(suggested(target, call.line, call.column), call.name)
							if (!item?.detail?.includes('(')) return null
							const params = parametersOf(item.detail)
							return {
								value: {
									signatures: [{ label: item.detail, documentation: item.documentation ? { value: item.documentation } : undefined, parameters: params.map(label => ({ label })) }],
									activeSignature: 0,
									activeParameter: activeParameterOf(params, call.argument)
								},
								dispose: () => undefined
							}
						}
					})
				]
			}
			editor.current = instance
			if (history) {
				history.current = {
					undo: () => { instance.focus(); instance.trigger('toolbar', 'undo', null) },
					redo: () => { instance.focus(); instance.trigger('toolbar', 'redo', null) },
					replace: text => {
						const range = instance.getModel()?.getFullModelRange()
						if (!range || instance.getValue() === text) return
						instance.pushUndoStop()
						instance.executeEdits('replace', [{ range, text }])
						instance.pushUndoStop()
					}
				}
			}
			if (inserter) {
				inserter.current = (text: string) => {
					const selection = instance.getSelection()
					if (selection) instance.executeEdits('insert', [{ range: selection, text, forceMoveMarkers: true }])
					instance.focus()
				}
			}
			setReady(true)
		}).catch(() => { /* the text area stays */ })
		return () => {
			disposed = true
			completionProvider.current?.dispose()
			for (const provider of helpProviders.current) provider.dispose()
			helpProviders.current = []
			const model = editor.current?.getModel()
			editor.current?.dispose()
			model?.dispose()
			editor.current = undefined
		}
	// the editor is created once; value and markers are synchronized below
	}, [language])

	useEffect(() => {
		const instance = editor.current
		if (instance && instance.getValue() !== value) instance.setValue(value)
	}, [value, ready])

	useEffect(() => {
		const model = editor.current?.getModel()
		const monaco = monacoRef.current
		if (!model || !monaco) return
		monaco.editor.setModelMarkers(model, 'lambdaorm', markers.map(m => ({ ...m, severity: m.severity === 'warning' ? monaco.MarkerSeverity.Warning : monaco.MarkerSeverity.Error })))
	}, [markers, ready])

	// the functions and the parameters of a query in their colors (styles.css: lw-tok-function, lw-tok-parameter)
	// a query or a script of λORM without its own: its clauses and functions (and the parameters of a query) as they are
	const decorated = useRef<string[]>([])
	const lambdaText = lambda && (language === 'typescript' || language === 'javascript')
	const shown = useMemo(() => decorations ?? (lambdaText ? queryTokens(value, [], language === 'typescript') : undefined), [decorations, lambdaText, value, language])
	useEffect(() => {
		const instance = editor.current
		const monaco = monacoRef.current
		if (!instance || !monaco || !shown) return
		decorated.current = instance.deltaDecorations(decorated.current, shown.map(d => ({
			range: new monaco.Range(d.line, d.startColumn, d.line, d.endColumn),
			options: { inlineClassName: d.kind === 'clause' ? 'lw-tok-clause' : d.kind === 'function' ? 'lw-tok-function lw-tok-strong' : 'lw-tok-parameter' }
		})))
	}, [shown, ready])

	useEffect(() => {
		monacoRef.current?.editor.setTheme(theme === 'dark' ? 'vs-dark' : 'vs')
	}, [theme, ready])

	// 'fill': from the top of the editor to the bottom of the window, less what goes under it (the paddings and borders of
	// what holds it, what follows it), so that nothing scrolls but the editor
	const box = useRef<HTMLDivElement>(null)
	const [fillHeight, setFillHeight] = useState<number>()
	// before it is painted: it opens at its height, it doesn't grow to it
	useLayoutEffect(() => {
		if (height !== 'fill') return
		const update = () => {
			const el = box.current
			if (!el || !el.offsetParent) return
			setFillHeight(Math.max(minHeight, fillHeightOf(el)))
		}
		update()
		window.addEventListener('resize', update)
		const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
		if (box.current?.parentElement) observer?.observe(box.current.parentElement)
		observer?.observe(document.body)
		return () => { window.removeEventListener('resize', update); observer?.disconnect() }
	}, [height, minHeight])
	const size = height === 'fill' ? (fillHeight ?? 400) : height
	// a YAML (not a line of a form) has a toolbar above it: expand, collapse (all, to a level), find, copy, wrap, format
	const tooled = language === 'yaml' && !compact
	const tools = yamlToolTexts(locale)
	const [wrapped, setWrapped] = useState(false)
	const [copied, setCopied] = useState(false)
	const run = (action: string) => { const e = editor.current; if (!e) return; e.focus(); void e.getAction(action)?.run() }
	const copyAll = () => {
		const text = editor.current?.getValue() ?? value
		void navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => undefined)
	}
	const [numbered, setNumbered] = useState(true)
	const [overview, setOverview] = useState(false)
	const toggleNumbers = () => { const on = !numbered; setNumbered(on); editor.current?.updateOptions({ lineNumbers: on ? 'on' : 'off' }) }
	// the minimap of Monaco: the whole text in small on the right, as the outline of a diagram (a button shows it)
	const toggleOverview = () => { const on = !overview; setOverview(on); editor.current?.updateOptions({ minimap: { enabled: on } }) }
	const toggleWrap = () => { const on = !wrapped; setWrapped(on); editor.current?.updateOptions({ wordWrap: on ? 'on' : 'off' }) }
	const inner = tooled && typeof size === 'number' ? size - TOOLBAR : tooled ? `calc(${typeof size === 'string' ? size : `${size}px`} - ${TOOLBAR}px)` : size
	const area = useRef<HTMLTextAreaElement>(null)
	const marks = useRef<Monaco.editor.IEditorDecorationsCollection>()
	const find: FindInText = (text, n) => {
		const instance = editor.current
		const model = instance?.getModel()
		if (instance && model) {
			const ranges = text ? model.findMatches(text, false, false, false, null, false).map(x => x.range) : []
			const at = ranges.length ? (n + ranges.length) % ranges.length : 0
			marks.current ??= instance.createDecorationsCollection()
			marks.current.set(ranges.map((range, i) => ({ range, options: { inlineClassName: i === at ? 'lw-found lw-found-at' : 'lw-found' } })))
			if (ranges[at]) { instance.setSelection(ranges[at]); instance.revealRangeInCenterIfOutsideViewport(ranges[at]) }
			return { at, total: ranges.length }
		}
		const places: number[] = []
		const looked = text.toLowerCase()
		if (looked) for (let i = value.toLowerCase().indexOf(looked); i >= 0; i = value.toLowerCase().indexOf(looked, i + looked.length)) places.push(i)
		const at = places.length ? (n + places.length) % places.length : 0
		if (places.length) area.current?.setSelectionRange(places[at], places[at] + text.length)
		return { at, total: places.length }
	}
	return (
		<div ref={box} className={lambda ? 'lw-editor lw-lambda' : 'lw-editor'} style={{ height: size }}>
			{tooled && (
				<div className="lw-editor-toolbar" role="toolbar" aria-label={ariaLabel ? `${ariaLabel}: tools` : 'tools'} style={{ height: TOOLBAR }}>
					<button type="button" onClick={() => run('editor.unfoldAll')} disabled={!ready} title={tools.expandAll} aria-label={tools.expandAll}><ChevronsUpDown size={15} /></button>
					<button type="button" onClick={() => run('editor.foldAll')} disabled={!ready} title={tools.collapseAll} aria-label={tools.collapseAll}><ChevronsDownUp size={15} /></button>
					{[1, 2, 3, 4, 5].map(n => (
						<button key={n} type="button" className="lw-editor-level" onClick={() => { run('editor.unfoldAll'); run(`editor.foldLevel${n}`) }} disabled={!ready}
							title={tools.level.replace('{n}', String(n))} aria-label={tools.level.replace('{n}', String(n))}>{n}</button>
					))}
					{!readOnly && (
						<>
							<span className="lw-editor-toolbar-sep" />
							<button type="button" onClick={() => { editor.current?.focus(); editor.current?.trigger('toolbar', 'undo', null) }} disabled={!ready} title={`${tools.undo} (Ctrl+Z)`} aria-label={tools.undo}><Undo2 size={15} /></button>
							<button type="button" onClick={() => { editor.current?.focus(); editor.current?.trigger('toolbar', 'redo', null) }} disabled={!ready} title={`${tools.redo} (Ctrl+Y)`} aria-label={tools.redo}><Redo2 size={15} /></button>
						</>
					)}
					<span className="lw-editor-toolbar-gap" />
					<button type="button" onClick={() => run(readOnly ? 'actions.find' : 'editor.action.startFindReplaceAction')} disabled={!ready} title={`${tools.find} (Ctrl+F)`} aria-label={tools.find}><Search size={15} /></button>
					<button type="button" onClick={copyAll} title={copied ? tools.copied : tools.copy} aria-label={tools.copy}>{copied ? <Check size={15} /> : <Copy size={15} />}</button>
					<button type="button" onClick={toggleNumbers} disabled={!ready} aria-pressed={numbered} className={numbered ? 'lw-active' : ''} title={tools.numbers} aria-label={tools.numbers}><ListOrdered size={15} /></button>
					<button type="button" onClick={toggleOverview} disabled={!ready} aria-pressed={overview} className={overview ? 'lw-active' : ''} title={tools.minimap} aria-label={tools.minimap}><MapIcon size={15} /></button>
					<button type="button" onClick={toggleWrap} disabled={!ready} aria-pressed={wrapped} className={wrapped ? 'lw-active' : ''} title={tools.wrap} aria-label={tools.wrap}><TextWrap size={15} /></button>
					{formats && (
						<>
							{formatProblem && <span className="lw-editor-tool-problem" role="status">{formatProblem}</span>}
							<button type="button" className="lw-editor-format" onClick={() => formatRef.current()} title={`${texts.format} (Shift+Alt+F)`}>{texts.format}</button>
						</>
					)}
				</div>
			)}
			{exportable && <TextExport text={value} language={language} query={lambda && language === 'typescript'} />}
			{searchable && <TextSearch find={find} locale={locale} />}
			<div ref={host} className="lw-editor-host" style={{ height: inner, display: ready ? 'block' : 'none' }} />
			{!ready && (
				<textarea
					ref={area}
					className="lw-editor-fallback"
					aria-label={ariaLabel}
					value={value}
					spellCheck={false}
					readOnly={readOnly}
					style={{ height: inner }}
					onChange={e => typeText(e.target.value)}
					onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); onRun?.() } }}
				/>
			)}
			{!ready && !compact && listMarkers && markers.length > 0 && <ul className="lw-markers">{markers.map((m, i) => <li key={i}>{m.message}</li>)}</ul>}
			{formats && !tooled && (
				<div className="lw-editor-tools">
					{formatProblem && <span className="lw-editor-tool-problem" role="status">{formatProblem}</span>}
					<button type="button" className="lw-editor-format" onClick={() => formatRef.current()} title={`${texts.format} (Shift+Alt+F)`}>{texts.format}</button>
				</div>
			)}
		</div>
	)
}
