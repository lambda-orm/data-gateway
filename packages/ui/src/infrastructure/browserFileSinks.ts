import { FileSink, FileSinkPort } from '../application/ports'

/** what the browser lends: the File System Access API where there is (Chrome, Edge, Electron), else a download */
interface Browser {
	showSaveFilePicker?: (options: unknown) => Promise<{ name: string, createWritable: () => Promise<WritableFile> }>
	document?: Document
	URL?: typeof URL
}

/** the writable of a file handle (FileSystemWritableFileStream): close() writes it, abort() leaves the file as it was */
interface WritableFile extends WritableStream<Uint8Array> {
	write (data: Uint8Array | string): Promise<void>
	close (): Promise<void>
	abort (): Promise<void>
}

const TYPES = (gzip: boolean) => [gzip
	? { description: 'JSON Lines (gzip)', accept: { 'application/gzip': ['.gz'] } }
	: { description: 'JSON Lines', accept: { 'application/x-ndjson': ['.jsonl', '.ndjson'] } }]

/** text to the file through gzip: the compressed bytes go to the file as they come out */
const gzipped = (name: string, file: WritableFile): FileSink => {
	const gzip = new CompressionStream('gzip')
	const piped = gzip.readable.pipeTo(file)
	const writer = gzip.writable.getWriter()
	const encoder = new TextEncoder()
	return {
		name,
		write: async text => {
			await writer.ready
			await writer.write(encoder.encode(text))
		},
		close: async () => {
			await writer.close()
			await piped
		},
		abort: async () => {
			await writer.abort().catch(() => undefined)
			await piped.catch(() => undefined)
		}
	}
}

/** a download at the end: the text kept in memory (a browser without the File System Access API) */
const downloaded = (name: string, gzip: boolean, browser: Browser): FileSink => {
	let parts: string[] = []
	return {
		name,
		write: async text => { parts.push(text) },
		close: async () => {
			let blob = new Blob(parts, { type: gzip ? 'application/gzip' : 'application/x-ndjson' })
			parts = []
			if (gzip) blob = await new Response(new Response(blob).body!.pipeThrough(new CompressionStream('gzip'))).blob()
			const url = browser.URL!.createObjectURL(blob)
			const link = browser.document!.createElement('a')
			link.href = url
			link.download = name
			link.click()
			setTimeout(() => browser.URL!.revokeObjectURL(url), 1000)
		},
		abort: async () => { parts = [] }
	}
}

/**
 * The files of the browser for "save to file". With the File System Access API (Chrome, Edge, the desktop IDE) the user
 * chooses where and the rows are written as they come (direct: no limit, nothing kept in memory); without it (Firefox,
 * Safari) they are kept until the end and downloaded, so the workbench limits them.
 */
export class BrowserFileSinks implements FileSinkPort {
	// eslint-disable-next-line no-useless-constructor
	constructor (private readonly browser: Browser = globalThis as unknown as Browser) {}

	public get direct (): boolean {
		return typeof this.browser.showSaveFilePicker === 'function'
	}

	public async open (suggestedName: string, gzip: boolean): Promise<FileSink | undefined> {
		if (!this.direct) return downloaded(suggestedName, gzip, this.browser)
		let handle
		try {
			handle = await this.browser.showSaveFilePicker!({ suggestedName, types: TYPES(gzip) })
		} catch (error: any) {
			if (error?.name === 'AbortError') return undefined
			throw error
		}
		const file = await handle.createWritable()
		if (gzip) return gzipped(handle.name, file)
		return { name: handle.name, write: text => file.write(text), close: () => file.close(), abort: () => file.abort() }
	}
}
