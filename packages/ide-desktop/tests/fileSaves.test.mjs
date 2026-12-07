// The files the page saves results to: written at the chosen path as the text comes, gzipped when asked; abort
// removes it; an id that isn't open is refused (the page only writes to what the user chose).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { FileSaves } from '../src/fileSaves.mjs'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ide-file-saves-'))

test('JSON Lines as they come; gzipped; a big text waits for the disk', async () => {
	const saves = new FileSaves()
	const plain = path.join(dir, 'a.jsonl')
	const id = saves.open(plain, false)
	await saves.write(id, '{"id":1}\n')
	await saves.write(id, '{"id":2}\n')
	await saves.close(id)
	assert.equal(fs.readFileSync(plain, 'utf8'), '{"id":1}\n{"id":2}\n')
	const zipped = path.join(dir, 'a.jsonl.gz')
	const zid = saves.open(zipped, true)
	const big = '{"name":"x"}\n'.repeat(200000)
	await saves.write(zid, big)
	await saves.write(zid, '{"id":3}\n')
	await saves.close(zid)
	assert.equal(zlib.gunzipSync(fs.readFileSync(zipped)).toString('utf8'), big + '{"id":3}\n')
})

test('abort removes the file; an id not open is refused', async () => {
	const saves = new FileSaves()
	const file = path.join(dir, 'b.jsonl')
	const id = saves.open(file, false)
	await saves.write(id, 'x\n')
	await saves.abort(id)
	assert.equal(fs.existsSync(file), false)
	await assert.rejects(saves.write(id, 'y\n'), /no such file open/)
	await assert.rejects(saves.write('made-up', 'y\n'), /no such file open/)
})

test('a folder that can\'t be written: the error reaches the page', async () => {
	const saves = new FileSaves()
	const id = saves.open(path.join(dir, 'missing', 'c.jsonl'), false)
	await assert.rejects(saves.close(id), /ENOENT/)
})
