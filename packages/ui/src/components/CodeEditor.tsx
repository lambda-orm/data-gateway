import React, { useEffect, useMemo, useRef, useState } from 'react'
import { queryTokens } from '../domain/queryTokens'
import type * as Monaco from 'monaco-editor'
import { EditorMarker } from '../domain/workspace'
import { loadMonaco } from '../infrastructure/monaco/monacoSetup'
import { EXPRESSION_CONSTANTS, STAGE_SOURCE_VARIABLES } from '../domain/expressionTokens'
import type { LambdaKind } from '../domain/lambdaCompletion'
import { formatYaml } from '../domain/yamlFormat'

export interface CodeEditorProps {
	value: string
	onChange: (value: string) => void
	/** 3xpr: an expression of λORM (its colors; its variables in expressionVariables) */
	language: 'typescript' | 'javascript' | 'json' | 'yaml' | 'sql' | 'plaintext' | '3xpr'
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
	theme?: 'light' | 'dark'
	ariaLabel: string
	/** Suggestions of its own at a position (1-based): keys and values of a lambdaORM.yaml */
	completion?: (text: string, line: number, column: number) => CompletionItem[]
	/** the markers listed under the text area while Monaco is not there (default: yes; no when the owner says them) */
	listMarkers?: boolean
	/** set to a function that inserts a text at the cursor (the editor, or the end of the text area) */
	inserter?: React.MutableRefObject<((text: string) => void) | undefined>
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
export const CodeEditor: React.FC<CodeEditorProps> = ({ value, onChange, language, readOnly = false, markers = [], decorations, onRun, height = 160, theme = 'light', ariaLabel, completion, triggerCharacters = [' ', ':'], compact = false, expressionVariables = STAGE_SOURCE_VARIABLES, inserter, listMarkers = true, lambda = false, formattable = true, locale }) => {
	const host = useRef<HTMLDivElement>(null)
	const editor = useRef<Monaco.editor.IStandaloneCodeEditor>()
	const monacoRef = useRef<typeof Monaco>()
	const completionProvider = useRef<Monaco.IDisposable>()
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

	useEffect(() => {
		let disposed = false
		loadMonaco().then(monaco => {
			if (disposed || !host.current) return
			monacoRef.current = monaco
			if (language === '3xpr') registerExpressions(monaco, expressionVariables)
			const extension = ({ json: 'json', yaml: 'yaml', typescript: 'ts', javascript: 'js', sql: 'sql', plaintext: 'txt', '3xpr': 'txt' } as const)[language]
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
				wordWrap: compact || language === '3xpr' ? 'on' : 'off',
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
			editor.current = instance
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

	// 'fill': from the top of the editor to the bottom of the window
	const box = useRef<HTMLDivElement>(null)
	const [fillHeight, setFillHeight] = useState<number>()
	useEffect(() => {
		if (height !== 'fill') return
		const update = () => {
			const el = box.current
			if (!el || !el.offsetParent) return
			setFillHeight(Math.max(200, Math.floor(window.innerHeight - el.getBoundingClientRect().top - 12)))
		}
		update()
		window.addEventListener('resize', update)
		const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
		if (box.current?.parentElement) observer?.observe(box.current.parentElement)
		observer?.observe(document.body)
		return () => { window.removeEventListener('resize', update); observer?.disconnect() }
	}, [height])
	const size = height === 'fill' ? (fillHeight ?? 400) : height
	return (
		<div ref={box} className={lambda ? 'lw-editor lw-lambda' : 'lw-editor'} style={{ height: size }}>
			<div ref={host} className="lw-editor-host" style={{ height: size, display: ready ? 'block' : 'none' }} />
			{!ready && (
				<textarea
					className="lw-editor-fallback"
					aria-label={ariaLabel}
					value={value}
					spellCheck={false}
					readOnly={readOnly}
					style={{ height: size }}
					onChange={e => onChange(e.target.value)}
					onKeyDown={e => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); onRun?.() } }}
				/>
			)}
			{!ready && !compact && listMarkers && markers.length > 0 && <ul className="lw-markers">{markers.map((m, i) => <li key={i}>{m.message}</li>)}</ul>}
			{formats && (
				<div className="lw-editor-tools">
					{formatProblem && <span className="lw-editor-tool-problem" role="status">{formatProblem}</span>}
					<button type="button" className="lw-editor-format" onClick={() => formatRef.current()} title={`${texts.format} (Shift+Alt+F)`}>{texts.format}</button>
				</div>
			)}
		</div>
	)
}
