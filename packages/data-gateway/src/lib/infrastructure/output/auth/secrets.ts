import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'crypto'
import { SecretsPort } from '../../../application/ports/output/supportPorts'

/** Compares two secrets in constant time (no timing leak of how much matched). */
export const secretEquals = (sent: string, expected: string): boolean => {
	const a = Buffer.from(sent)
	const b = Buffer.from(expected)
	return a.length === b.length && timingSafeEqual(a, b)
}

const SCRYPT = { N: 16384, r: 8, p: 1, length: 32 }
const PASSWORD_HASH = /^scrypt\$([A-Za-z0-9_-]+)\$([A-Za-z0-9_-]+)$/

/**
 * The secrets of the users (docs/DATA_GATEWAY_AUTHORIZATION.md §8): an API key kept as its sha256 (a key is random and
 * long: a fast hash is enough), a password as scrypt with a salt of its own.
 */
export class NodeSecrets implements SecretsPort {
	public equals (sent: string, expected: string): boolean {
		return secretEquals(sent, expected)
	}

	public hashKey (value: string): string {
		return createHash('sha256').update(value).digest('base64url')
	}

	public hashPassword (password: string): string {
		const salt = randomBytes(16)
		const hash = scryptSync(password, salt, SCRYPT.length, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p })
		return `scrypt$${salt.toString('base64url')}$${hash.toString('base64url')}`
	}

	public verifyPassword (sent: string, kept: string): boolean {
		const match = PASSWORD_HASH.exec(kept)
		if (!match) {
			// a password of the YAML as it is (from a variable); its time doesn't say whether the user exists
			scryptSync(sent, 'data-gateway', SCRYPT.length, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p })
			return secretEquals(sent, kept)
		}
		const expected = Buffer.from(match[2], 'base64url')
		const hash = scryptSync(sent, Buffer.from(match[1], 'base64url'), expected.length || SCRYPT.length, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p })
		return expected.length === hash.length && timingSafeEqual(expected, hash)
	}

	public newKey (): string {
		return `dgk_${randomBytes(24).toString('base64url')}`
	}
}
