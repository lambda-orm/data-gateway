// The declarations of @lambdaorm/ui/elements must not reach those of the React components: a portal without React would need
// @types/react to compile. Followed from its entry, file by file, after the build.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const lib = path.join(path.dirname(fileURLToPath(import.meta.url)), '../build/lib')
const seen = new Set()
const problems = []

const follow = file => {
	if (seen.has(file)) return
	seen.add(file)
	for (const [, name] of fs.readFileSync(file, 'utf8').matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) {
		const target = path.resolve(path.dirname(file), name)
		const found = name.startsWith('.') ? [`${target}.d.ts`, path.join(target, 'index.d.ts')].find(f => fs.existsSync(f)) : undefined
		const inside = found && path.relative(lib, found)
		if (!inside || inside === 'index.d.ts' || inside.startsWith('components')) problems.push(`${path.relative(lib, file)} → ${name}`)
		else follow(found)
	}
}

follow(path.join(lib, 'elements/index.d.ts'))
if (problems.length) {
	console.error(`the declarations of the elements bring those of React:\n${problems.join('\n')}`)
	process.exit(1)
}
console.log(`the declarations of the elements: ${seen.size} files, without React`)
