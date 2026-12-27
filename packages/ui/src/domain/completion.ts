import type { LambdaKind } from './lambdaCompletion'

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
