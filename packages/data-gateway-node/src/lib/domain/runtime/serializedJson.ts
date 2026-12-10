/**
 * A result already serialized as JSON (UTF-8 bytes), as the schema worker made it: a transport that only sends it
 * (HTTP, WebSocket) writes these bytes without parsing them and serializing them again (PERFORMANCE.md PF2). Whoever
 * needs the value reads `value`, parsed once and only then; `JSON.stringify` of an object that contains it gives the
 * same JSON as the value itself.
 */
export class SerializedJson {
	private parsed = false
	private parsedValue: unknown

	// eslint-disable-next-line no-useless-constructor
	constructor (public readonly bytes: Uint8Array) {}

	public get value (): unknown {
		if (!this.parsed) {
			this.parsedValue = JSON.parse(new TextDecoder().decode(this.bytes))
			this.parsed = true
		}
		return this.parsedValue
	}

	public get byteLength (): number {
		return this.bytes.byteLength
	}

	public toJSON (): unknown {
		return this.value
	}
}

/** The value of a result that may come serialized */
export const valueOf = (result: unknown): unknown => result instanceof SerializedJson ? result.value : result
