// Monaco's workers, inside the package: the page that uses the elements configures nothing. One that has its own
// MonacoEnvironment keeps it.
import editorUrl from 'monaco-editor/esm/vs/editor/editor.worker?worker&url'
import jsonUrl from 'monaco-editor/esm/vs/language/json/json.worker?worker&url'
import tsUrl from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker&url'

/** A browser starts no worker of another origin (the package from a CDN): one of this page imports it */
export const workerSource = (url: string, page: string): { url: string, imported: boolean } => {
	const absolute = new URL(url, page)
	return { url: absolute.href, imported: absolute.origin !== new URL(page).origin }
}

const start = (url: string): Worker => {
	const source = workerSource(url, location.href)
	if (!source.imported) return new Worker(source.url, { type: 'module' })
	const blob = URL.createObjectURL(new Blob([`import ${JSON.stringify(source.url)}`], { type: 'text/javascript' }))
	return new Worker(blob, { type: 'module' })
}

export const provideWorkers = (): void => {
	const scope = globalThis as { MonacoEnvironment?: unknown }
	scope.MonacoEnvironment ??= {
		getWorker: (_id: string, label: string) => start(label === 'typescript' || label === 'javascript' ? tsUrl : label === 'json' ? jsonUrl : editorUrl)
	}
}
