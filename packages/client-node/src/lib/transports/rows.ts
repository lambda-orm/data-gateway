/**
 * The rows of an answer in the binary format of the gateway (application/vnd.lambdaorm.rows, docs/ROWS_FORMAT.md): the same
 * values as JSON.parse of the JSON of the answer.
 */
export const ROWS_TYPE = 'application/vnd.lambdaorm.rows'

/** The read failed after its first rows: the error of the gateway, as its JSON says it */
export class RowsError extends Error {
	// eslint-disable-next-line no-useless-constructor
	constructor (public readonly fault: any) { super(fault?.message) }
}

type Read = () => any

const DAY_MS = 86400000
// a slice of a text keeps the whole text in memory: the ones of a row that a program keeps, this many bytes at most
const WINDOW = 32 * 1024
// what stays from one answer to the next: the texts of the days, and the reader of each shape
const MOST_DAYS = 20000
const MOST_READERS = 1000
const days = new Map<number, string>()
const midnights = new Map<number, string>()
const readers = new Map<string, Read>()

const double = new Float64Array(1)
const doubleBytes = new Uint8Array(double.buffer)
// the bytes of a double come with the lowest first
const [low, step] = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? [0, 1] : [7, -1]

// The answer that is being read. A read is synchronous, so there is only one at a time
let bytes: Buffer = Buffer.alloc(0)
let at = 0
let shapes: Read[] = []
let shared: number[] = []
let text = ''
let textFrom = 0

const broken = (what: string): Error => new Error(at > bytes.length ? 'the answer was cut before its end' : `the answer is not rows in binary: ${what}`)

const varint = (): number => {
	let byte = bytes[at++]
	if (byte < 0x80) return byte
	let n = byte & 0x7f
	let shift = 7
	do {
		byte = bytes[at++]
		// the operators of bits are of 32 bits
		if (shift < 28) n |= (byte & 0x7f) << shift
		else n += (byte & 0x7f) * 2 ** shift
		shift += 7
	} while (byte >= 0x80 && shift < 70)
	if (byte === undefined || byte >= 0x80) throw broken('a number')
	return n
}

const zigzag = (): number => {
	const from = at
	const n = varint()
	if (n > Number.MAX_SAFE_INTEGER) {
		let big = 0n
		for (let i = at - 1; i >= from; i--) big = big << 7n | BigInt(bytes[i] & 0x7f)
		return Number(big & 1n ? -(big >> 1n) - 1n : big >> 1n)
	}
	return n % 2 === 0 ? n / 2 : -(n + 1) / 2
}

/** Moves over a length of bytes that have to be there: where they start */
const take = (length: number): number => {
	const from = at
	at += length
	if (at > bytes.length) throw broken('a text')
	return from
}

/** Slices of a text are much faster than one call for each short text */
const ascii = (length: number): string => {
	const from = take(length)
	if (from < textFrom || length > WINDOW) return bytes.toString('latin1', from, at)
	if (at > textFrom + text.length) {
		textFrom = from
		text = bytes.toString('latin1', from, from + WINDOW)
	}
	return text.slice(from - textFrom, at - textFrom)
}

const utf8 = (length: number): string => {
	const from = take(length)
	return bytes.toString('utf8', from, at)
}

const day = (n: number): string => {
	let found = days.get(n)
	if (found === undefined) {
		if (days.size >= MOST_DAYS) days.clear()
		found = new Date(n * DAY_MS).toISOString().split('T')[0]
		days.set(n, found)
	}
	return found
}

const digits = (n: number, length: number): string => String(n).padStart(length, '0')

const instant = (ms: number): string => {
	const date = Math.floor(ms / DAY_MS)
	const rest = ms - date * DAY_MS
	if (rest !== 0) {
		return `${day(date)}T${digits(Math.floor(rest / 3600000), 2)}:${digits(Math.floor(rest / 60000) % 60, 2)}:${digits(Math.floor(rest / 1000) % 60, 2)}.${digits(rest % 1000, 3)}Z`
	}
	let found = midnights.get(date)
	if (found === undefined) {
		if (midnights.size >= MOST_DAYS) midnights.clear()
		found = `${day(date)}T00:00:00.000Z`
		midnights.set(date, found)
	}
	return found
}

/** The reader of the objects with these names, by a literal: the engine makes it much faster than property by property */
const literal = (names: string[]): Read =>
	// the names go as texts of JSON, so nothing of the answer is run
	// eslint-disable-next-line no-new-func
	new Function('value', `return () => ({ ${names.map(name => `${name === '__proto__' ? '["__proto__"]' : JSON.stringify(name)}: value()`).join(', ')} })`)(value)

const byProperty = (names: string[]): Read => () => {
	const object: any = {}
	for (const name of names) {
		if (name === '__proto__') Object.defineProperty(object, name, { value: value(), enumerable: true, configurable: true, writable: true })
		else object[name] = value()
	}
	return object
}

const readerOf = (names: string[]): Read => {
	const key = JSON.stringify(names)
	let reader = readers.get(key)
	if (reader === undefined) {
		// a process can forbid code from texts (--disallow-code-generation-from-strings)
		try { reader = literal(names) } catch { reader = byProperty(names) }
		if (readers.size >= MOST_READERS) readers.clear()
		readers.set(key, reader)
	}
	return reader
}

const shape = (): void => {
	const number = varint()
	const names: string[] = []
	for (let left = varint(); left > 0; left--) names.push(utf8(varint()))
	shapes[number] = readerOf(names)
}

const list = (): any[] => {
	const rows: any[] = []
	for (;;) {
		switch (bytes[at]) {
		case 0x0b:
			at++
			return rows
		case 0x10: {
			at++
			const fault = value()
			let error: any
			try { error = JSON.parse(fault) } catch { error = { message: String(fault) } }
			throw new RowsError(error)
		}
		case 0x11:
			at++
			shapes = []
			shared = []
			break
		default:
			rows.push(value())
		}
	}
}

/** The object that came before: another one with the same values, as in the JSON */
const again = (number: number): any => {
	const from = shared[number]
	if (from === undefined) throw broken('a shared object is missing')
	const back = at
	at = from
	const object = value()
	at = back
	return object
}

function value (): any {
	const tag = bytes[at++]
	if (tag >= 0x80) return tag - 0x80
	if (tag >= 0x40) return ascii(tag - 0x40)
	switch (tag) {
	case 0x00: return null
	case 0x01: return false
	case 0x02: return true
	case 0x03: return zigzag()
	case 0x04: {
		const from = take(8)
		for (let i = 0, to = low; i < 8; i++, to += step) doubleBytes[to] = bytes[from + i]
		return double[0]
	}
	case 0x05: return utf8(varint())
	case 0x06: return ascii(varint())
	case 0x07: return instant(zigzag())
	case 0x08: return day(zigzag())
	case 0x09: {
		const rows: any[] = []
		for (let left = varint(); left > 0; left--) rows.push(value())
		return rows
	}
	case 0x0a: return list()
	case 0x0c:
		shape()
		return value()
	case 0x0d: {
		const read = shapes[varint()]
		if (read === undefined) throw broken('a shape is missing')
		return read()
	}
	case 0x0e: {
		const number = varint()
		shared[number] = at
		return value()
	}
	case 0x0f: return again(varint())
	}
	throw broken('a value was expected')
}

/** The value of a whole answer. A RowsError when the read failed after its first rows; an Error when it was cut or is not the format */
export const readRows = (answer: Buffer): any => {
	bytes = answer
	at = 3
	try {
		if (answer[0] !== 0x4c || answer[1] !== 0x52 || answer[2] !== 1) throw broken('another version')
		return value()
	} finally {
		bytes = Buffer.alloc(0)
		shapes = []
		shared = []
		text = ''
		textFrom = 0
	}
}
