// reports/summary.md from a run of results/ (the last one when none is given): the curve of S1 and S2, the stages, the
// saturation of S3 and the backpressure of S4 (spec §5.3). What is kept in git is a copy: reports/RESULT_<date>_<what>.md.
//   npm run report [-- <run id>] [--out reports/RESULT_2026-12-08_lib-7.1.1.md]
import fs from 'fs'
import path from 'path'
import { LAB } from '../data/scripts/db'

const RESULTS = path.join(LAB, 'results')
const args = process.argv.slice(2)
const outIndex = args.indexOf('--out')
const out = outIndex >= 0 ? path.resolve(args[outIndex + 1]) : path.join(LAB, 'reports', 'summary.md')
const runs = fs.existsSync(RESULTS) ? fs.readdirSync(RESULTS).filter(p => fs.existsSync(path.join(RESULTS, p, 'run.json'))).sort() : []
const runId = args.find((p, i) => !p.startsWith('--') && (outIndex < 0 || i !== outIndex + 1)) ?? runs[runs.length - 1]
if (!runId) throw new Error('no run in results/: npm run stress')
const dir = path.join(RESULTS, runId)
const run = JSON.parse(fs.readFileSync(path.join(dir, 'run.json'), 'utf8'))
const results: any[] = fs.readdirSync(dir).filter(p => p.endsWith('.result.json')).sort()
	.map(p => JSON.parse(fs.readFileSync(path.join(dir, p), 'utf8')))

const n = (value: number | null | undefined, digits = 0): string => value === null || value === undefined || Number.isNaN(value)
	? '—'
	: value.toLocaleString('es-AR', { maximumFractionDigits: digits, minimumFractionDigits: digits })
const s = (ms: number): string => n(ms / 1000, 1)
const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]
const ok = (r: any): any[] => r.streams.filter((p: any) => !p.error)
const first = (r: any): any => ok(r)[0] ?? {}
const table = (head: string[], rows: string[][]): string =>
	[`| ${head.join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map(p => `| ${p.join(' | ')} |`)].join('\n')
const of = (scenario: string, part?: string): any[] => results.filter(p => p.job.scenario === scenario && (!part || p.job.vary.part === part))
const lines: string[] = []

lines.push(`# Lab TPC-H: λORM a millones de filas (${run.id})`, '')
if (run.label) lines.push(`> ${run.label}`, '')
lines.push(table(['', ''], [
	['λORM', `@lambdaorm/lib ${run.lambdaorm}, pg ${run.pg}`],
	['Base', `${run.database.name} (SF=${run.sf}, ${n(run.database.sizeMb)} MB), ${run.postgres.split(' on ')[0]}`],
	['Postgres', Object.entries(run.postgresSettings).map(([k, v]) => `${k} ${v}`).join(', ')],
	['Máquina', `${run.machine.cpu}, ${run.machine.cores} hilos, ${run.machine.memoryGb} GB, ${run.machine.platform}`],
	['Node', `${run.node}, --max-old-space-size=4096, un proceso por medida`],
	['Perfil', `${run.profile}, commit ${run.commit}, ${run.startedAt} → ${run.endedAt ?? '(no terminó)'}`],
	['Fallaron', run.failed.length > 0 ? run.failed.join(', ') : 'ninguna']
]), '')

const memory = (r: any): string[] => [n(r.summary.peakRssMb), n(r.summary.peakHeapUsedMb), `${n(r.summary.heapTrendMb, 1)}${r.summary.heapFlat ? '' : ' ⚠'}`]
const memoryHead = ['RSS pico MB', 'Heap pico MB', 'Tendencia heap MB']

const curve = of('s1', 'curve')
if (curve.length > 0) {
	lines.push('## S1. Streaming plano: la curva', '',
		'`LineItems.page(1, n)` con `executeStream` (lotes de 1 000). jsonl: a `/dev/null`; gzip 1: a `.jsonl.gz`. ' +
		'Tendencia del heap: la mediana del último cuarto menos la del segundo (⚠: crece más de 20 MB o 20 %).', '',
		table(['Filas', 'Salida', 'Total s', 'Primeras filas ms', 'Filas/s', 'MB/s JSON', ...memoryHead, 'Pausas GC ms', 'Event loop p99 máx ms'],
			curve.map(r => [n(r.job.size), r.job.sink, s(r.summary.durationMs), n(first(r).firstRowsMs), n(r.rowsPerSecond), n(r.jsonMbPerSecond, 1),
				...memory(r), n(r.summary.gc.pauseMs), n(r.summary.maxEventLoopDelayP99Ms, 1)])), '')
}

const stages = [...of('s1', 'stages'), ...curve.filter(r => r.job.size === of('s1', 'stages')[0]?.job.size)]
if (stages.length > 0) {
	const order = ['count', 'jsonl', 'gzip:1', 'gzip:4', 'gzip:6']
	stages.sort((a, b) => order.indexOf(a.job.sink) - order.indexOf(b.job.sink))
	const base = stages.find(r => r.job.sink === 'count')
	const jsonl = stages.find(r => r.job.sink === 'jsonl')
	lines.push(`## S1. Las etapas (${n(stages[0].job.size)} filas)`, '',
		'Por ablación: la misma lectura con más trabajo detrás. Leer = `count`; serializar = `jsonl` − `count`; gzip = `gzip:N` − `jsonl`. ' +
		'Además, dentro del loop: el tiempo esperando un lote (consulta, FETCH, λORM) y el de `JSON.stringify`.', '',
		table(['Salida', 'Total s', 'Filas/s', 'Costo de la etapa s', 'Esperando lotes s', 'JSON.stringify s', 'Bytes salida MB'],
			stages.map(r => {
				const prev = r.job.sink === 'count' ? null : r.job.sink === 'jsonl' ? base : jsonl
				return [r.job.sink, s(r.summary.durationMs), n(r.rowsPerSecond), prev ? s(r.summary.durationMs - prev.summary.durationMs) : s(r.summary.durationMs),
					s(first(r).readMs), s(first(r).serializeMs), n((first(r).outputBytes ?? 0) / 1024 / 1024)]
			})), '')
}

const batch = of('s1', 'batch')
if (batch.length > 0) {
	const same = curve.find(r => r.job.size === batch[0].job.size && r.job.sink === 'jsonl')
	lines.push('## S1. El tamaño del lote', '',
		table(['Lote', 'Total s', 'Filas/s', 'Primeras filas ms', ...memoryHead],
			[same, ...batch].filter(Boolean).map(r => [n(r.job.batchSize), s(r.summary.durationMs), n(r.rowsPerSecond), n(first(r).firstRowsMs), ...memory(r)])), '')
}

const baseline = of('s1', 'baseline')
if (baseline.length > 0) {
	const lambda = [...curve, ...of('s1', 'stages')]
	lines.push('## S1. λORM contra pg solo', '',
		'pg solo: el mismo SQL que arma λORM, con el mismo cursor, sin parsers (cada valor el texto de Postgres): el techo del driver. ' +
		'La diferencia es lo que agrega λORM (parsers de tipos, el resultado).', '',
		table(['Filas', 'Salida', 'pg filas/s', 'λORM filas/s', 'λORM / pg', 'pg RSS MB', 'λORM RSS MB'],
			baseline.map(r => {
				const l = lambda.find(p => p.job.size === r.job.size && p.job.sink === r.job.sink)
				return [n(r.job.size), r.job.sink, n(r.rowsPerSecond), n(l?.rowsPerSecond), l ? `${n(l.rowsPerSecond / r.rowsPerSecond * 100)} %` : '—',
					n(r.summary.peakRssMb), n(l?.summary.peakRssMb)]
			})), '')
}

const dates = of('s1', 'dates')
if (dates.length > 0) {
	// the median of the rounds of each sink and each variant
	const pick = (sink: string, textDates: string): any[] => dates.filter(r => r.job.sink === sink && r.job.vary.textDates === textDates)
	const med = (rows: any[], value: (r: any) => number): number => median(rows.map(value))
	const total = (rows: any[]): number => med(rows, r => r.summary.durationMs)
	const rounds = Math.max(...dates.map(r => Number(r.job.vary.round)))
	lines.push(`## S1. Las fechas como texto (PF20, ${n(dates[0].job.size)} filas)`, '',
		'`textDates: true` en la conexión de la fuente (lib 7.2.0): un `DATE` llega como su texto `YYYY-MM-DD` en vez de un `Date`. ' +
		`\`LineItems\` tiene tres (\`shipDate\`, \`commitDate\`, \`receiptDate\`). La mediana de ${rounds} rondas alternadas, sin y con la opción. ` +
		'Leer = `count`; serializar = `jsonl` − `count`.', '',
		table(['Salida', 'Fechas', 'Total s', 'Filas/s', 'Esperando lotes s', 'JSON.stringify s', 'Serializar s', 'RSS pico MB', 'Pausas GC ms', 'Rondas s'],
			['count', 'jsonl'].flatMap(sink => ['no', 'yes'].map(textDates => {
				const rows = pick(sink, textDates)
				const count = pick('count', textDates)
				return [sink, textDates === 'yes' ? 'texto' : '`Date`', s(total(rows)), n(med(rows, r => r.rowsPerSecond)), s(med(rows, r => first(r).readMs)),
					sink === 'jsonl' ? s(med(rows, r => first(r).serializeMs)) : '—', sink === 'jsonl' ? s(total(rows) - total(count)) : '—',
					n(med(rows, r => r.summary.peakRssMb)), n(med(rows, r => r.summary.gc.pauseMs)), rows.map(r => s(r.summary.durationMs)).join(' / ')]
			}))), '')
	const gain = (sink: string): string => {
		const off = total(pick(sink, 'no'))
		const on = total(pick(sink, 'yes'))
		return `${sink} ${s(off)} → ${s(on)} s (${n((1 - on / off) * 100)} % menos)`
	}
	lines.push(`Con texto: ${gain('count')}; ${gain('jsonl')}.`, '')
}

const s2 = of('s2')
if (s2.length > 0) {
	lines.push('## S2. El grafo en streaming', '',
		'`Orders.include(p => [p.customer.include(c => c.nation), p.lineItems.include(l => l.part)]).page(1, n)` a `.jsonl.gz` (gzip 1, lotes de 1 000 pedidos). ' +
		'Filas/s cuenta pedidos (cada uno con ~4 líneas).', '',
		table(['Pedidos', 'Total s', 'Primeras filas ms', 'Pedidos/s', 'MB/s JSON', 'JSON MB', 'gz MB', ...memoryHead, 'Pausas GC ms'],
			s2.map(r => [n(r.job.size), s(r.summary.durationMs), n(first(r).firstRowsMs), n(r.rowsPerSecond), n(r.jsonMbPerSecond, 1),
				n(first(r).jsonBytes / 1024 / 1024), n(first(r).outputBytes / 1024 / 1024), ...memory(r), n(r.summary.gc.pauseMs)])), '')
}

const s3 = of('s3')
if (s3.length > 0) {
	const pool10 = s3.filter(r => r.job.poolMax === 10)
	let saturation: number | null = null
	for (let i = 1; i < pool10.length; i++) {
		if (pool10[i].rowsPerSecond < pool10[i - 1].rowsPerSecond * 1.1) { saturation = pool10[i - 1].job.vary.streams; break }
	}
	lines.push('## S3. Streams a la vez', '',
		`N streams de ${n(s3[0].job.size)} pedidos con sus includes (cada uno su página) a \`.jsonl.gz\`, en el mismo proceso. ` +
		'Cada stream tiene una conexión mientras vive su cursor, y sus includes piden más (con lib 7.1.1, siempre; con el arreglo del pool, solo las que corren en paralelo): con más de las que da el pool, los demás esperan, o vencen los 10 s de connectionTimeoutMillis.', '',
		table(['N', 'Pool', 'Fallaron', 'Primeras filas p50 / máx ms', 'Total por stream p50 / máx s', 'Pedidos/s (todos)', 'RSS pico MB', 'Event loop p99 máx ms', 'CPU %', 'Conexiones pg'],
			s3.map(r => {
				const good = ok(r)
				const firsts = good.map((p: any) => p.firstRowsMs)
				const totals = good.map((p: any) => p.totalMs)
				return [n(r.job.vary.streams), n(r.job.poolMax), n(r.errors),
					good.length ? `${n(median(firsts))} / ${n(Math.max(...firsts))}` : '—',
					good.length ? `${s(median(totals))} / ${s(Math.max(...totals))}` : '—',
					n(r.rowsPerSecond), n(r.summary.peakRssMb), n(r.summary.maxEventLoopDelayP99Ms, 1), n(r.summary.avgCpuPercent), n(r.summary.maxPgConnections)]
			})), '')
	// the message without the query (λORM adds SOURCE, ENTITY, QUERY): the same error of every stream once
	const errors = [...new Set(s3.flatMap(r => r.streams.filter((p: any) => p.error).map((p: any) => String(p.error).split(' SOURCE:')[0].replace(/^ERROR: /, ''))))]
	if (errors.length > 0) lines.push(`Errores: ${errors.map(p => `\`${p}\``).join(', ')}.`, '')
	lines.push(saturation !== null
		? `Saturación (pool 10): el total deja de subir más de 10 % después de **${saturation} streams**.`
		: 'Saturación (pool 10): el total sube en todos los N medidos.', '')
}

const s4 = of('s4')
if (s4.length > 0) {
	lines.push('## S4. Backpressure', '',
		'Un consumidor lento (los bytes por segundo del job) de pedidos con sus includes. Con backpressure (`pipeline`): el lote siguiente se lee cuando el consumidor drena. ' +
		'Sin (el control): se escribe sin esperar `drain`. "Cursor parado" es la parte de las muestras de `pg_stat_activity` (cada 1 s) con la conexión `idle in transaction`.', '',
		table(['', 'Total s', 'Esperando lotes s', 'Cursor parado', 'RSS pico MB', 'Heap pico MB', 'External pico MB', 'Tendencia heap MB', 'JSON MB'],
			s4.map(r => [r.job.vary.backpressure === 'yes' ? 'con backpressure' : 'sin (control)', s(r.summary.durationMs), s(first(r).readMs),
				r.summary.pgIdleInTransactionShare === null ? '—' : `${n(r.summary.pgIdleInTransactionShare * 100)} %`,
				n(r.summary.peakRssMb), n(r.summary.peakHeapUsedMb), n(r.summary.peakExternalMb), n(r.summary.heapTrendMb, 1), n(first(r).jsonBytes / 1024 / 1024)])), '')
}

lines.push('## Los datos', '', `Cada medida con su serie (cada ${results[0]?.job.sampleMs ?? 200} ms: filas, RSS, heap, external, event loop, CPU) y ` +
	`\`pg_stat_activity\` (cada 1 s) en \`results/${run.id}/<job>.result.json\` (no va a git).`, '')

fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, lines.join('\n'))
console.log(`${path.relative(process.cwd(), out)}: ${results.length} measures of ${run.id}`)
