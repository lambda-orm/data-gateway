import { existsSync, readdirSync, readFileSync, statSync } from 'fs'
import { basename, dirname, join, resolve } from 'path'

const TEXT = /^(licen[sc]e|copying|copyright|notice|thirdpartynotices)([-_.].*)?$/i
/** Licences whose code can go inside what is published under the Elastic License 2.0; of a choice, one of these is taken */
const ALLOWED = /^(MIT|MIT-0|ISC|0BSD|Apache-2\.0|BSD-[23]-Clause|BlueOak-1\.0\.0|Python-2\.0|CC0-1\.0|Unlicense|Zlib|EPL-2\.0|MPL-2\.0)$/
/** The copyleft of the file: the unmodified source has to be within reach */
const SOURCE = /^(EPL-2\.0|MPL-2\.0)$/

/** Those that don't say it in their package.json, only in their readme (its text, with it) */
const SAID = { 'format@0.2.2': { license: 'MIT', file: 'Readme.md' } }

const accepted = license => {
	const options = String(license ?? '').replace(/[()]/g, '').split(/\s+OR\s+/).map(option => option.split(/\s+AND\s+/))
	return options.filter(all => all.every(one => ALLOWED.test(one.trim())))
		.sort((a, b) => Number(a.some(l => SOURCE.test(l))) - Number(b.some(l => SOURCE.test(l))))[0]?.join(' AND ')
}

/** The package.json of a package (with its name and its version) above a file */
const packageOf = (file, known) => {
	const dir = dirname(file)
	if (known.has(dir)) return known.get(dir)
	const json = join(dir, 'package.json')
	const pkg = existsSync(json) ? JSON.parse(readFileSync(json, 'utf8')) : {}
	const found = pkg.name && pkg.version ? { dir, pkg } : dirname(dir) === dir ? undefined : packageOf(dir, known)
	known.set(dir, found)
	return found
}

/**
 * Writes THIRD_PARTY_LICENSES.txt in the build: the packages whose modules are in it (its workers included), with their
 * licences. The build fails with a licence that isn't one of ALLOWED, or with a package that has none.
 * files: others to add, by their name in the build (the LICENSE of the repository, the notices).
 */
export const thirdPartyLicenses = ({ what, files = {} }) => {
	const modules = new Set()
	const collect = {
		name: 'third-party-licenses-modules',
		generateBundle (_options, bundle) {
			for (const file of Object.values(bundle)) if (file.type === 'chunk') for (const id of Object.keys(file.modules)) modules.add(id)
		}
	}
	const write = {
		name: 'third-party-licenses',
		enforce: 'post',
		generateBundle (options, bundle) {
			collect.generateBundle(options, bundle)
			const known = new Map()
			const packages = new Map()
			const pending = [...modules]
			const seen = new Set()
			while (pending.length) {
				const id = pending.pop().replace(/^\0+/, '').split('?')[0]
				if (seen.has(id)) continue
				seen.add(id)
				if (!id.startsWith('/') && !/^[A-Za-z]:[\\/]/.test(id)) continue
				const found = packageOf(id, known)
				if (!found) continue
				if (found.pkg.name.startsWith('@lambdaorm/')) {
					// a build of this repository (@lambdaorm/ui) has others inside: those of its source map
					if (existsSync(`${id}.map`)) for (const source of JSON.parse(readFileSync(`${id}.map`, 'utf8')).sources) pending.push(resolve(dirname(id), source))
					continue
				}
				packages.set(`${found.pkg.name}@${found.pkg.version}`, found)
			}
			const line = '='.repeat(100)
			const index = []
			const texts = new Map()
			const refused = []
			for (const [name, { dir, pkg }] of [...packages].sort(([a], [b]) => a < b ? -1 : 1)) {
				const license = accepted(SAID[name]?.license ?? (typeof pkg.license === 'object' ? pkg.license?.type : pkg.license))
				if (!license) {
					refused.push(`${name}: ${JSON.stringify(pkg.license ?? pkg.licenses)}`)
					continue
				}
				const repository = (typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url) ?? pkg.homepage ?? ''
				const source = SOURCE.test(license) ? ` | unmodified; its source: https://registry.npmjs.org/${pkg.name}/-/${basename(pkg.name)}-${pkg.version}.tgz` : ''
				index.push(`${name} | ${license} | ${repository.replace(/^git\+/, '')}${source}`)
				const own = readdirSync(dir).filter(file => (TEXT.test(file) || file === SAID[name]?.file) && statSync(join(dir, file)).isFile())
				if (!own.length) {
					const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
					texts.set(`${name}: no text in its package; ${license}, Copyright (c) ${author ?? `the authors of ${pkg.name}`}`, [name])
				}
				for (const file of own) {
					const text = readFileSync(join(dir, file), 'utf8').replace(/\r\n/g, '\n').trim()
					texts.set(text, [...texts.get(text) ?? [], `${name} (${file})`])
				}
			}
			if (refused.length) this.error(`licenses that can't go in ${what}:\n  ${refused.join('\n  ')}`)
			const source = [
				'THIRD-PARTY LICENSES', '',
				`${what} contains the software listed here, each under its own license. ${what} itself is under the Elastic License 2.0,`,
				'which does not apply to this software. Where a license gives a choice, the one written here is taken.', '',
				line, 'SOFTWARE', line, '', ...index, '',
				...[...texts].flatMap(([text, users]) => [line, ...users, line, '', text, ''])
			].join('\n')
			this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_LICENSES.txt', source })
			for (const [fileName, from] of Object.entries(files)) this.emitFile({ type: 'asset', fileName, source: readFileSync(from, 'utf8') })
		}
	}
	return { write, collect }
}
