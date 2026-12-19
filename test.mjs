import { sheet } from './koma.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'koma-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const src = join(dir, '短い test.mp4')
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i',
    'testsrc2=size=144x256:rate=24:duration=1', src])
  return [src, join(dir, 'proof-%d.png')]
}

test('vertical source, partial row, literal filename and no overwrite', t => {
  const [src, dst] = fixture(t)
  sheet(src, dst, [.1, .2, .5, .7], 3, 180)
  const dimensions = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0', dst], { encoding: 'utf8' })
  assert.equal(dimensions.trim(), '556,652')
  const before = readFileSync(dst)
  assert.throws(() => sheet(src, dst, [0]), /new .png/)
  assert.deepEqual(readFileSync(dst), before)
})

test('the CLI preserves order and repeated times', t => {
  const [src, dst] = fixture(t)
  const cli = fileURLToPath(new URL('./koma.mjs', import.meta.url))
  execFileSync(process.execPath, [cli, src, dst, '.75', '0', '0.75'])
  const crop = x => execFileSync('ffmpeg', ['-v', 'error', '-i', dst,
    '-vf', 'crop=360:640:' + x + ':4', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
  const first = crop(4)
  assert.deepEqual(first, crop(732))
  assert.notDeepEqual(first, crop(368))
})

test('invalid times and grids produce no output', t => {
  const [src, dst] = fixture(t)
  for (const value of [-1, 1, NaN, '', ' ', 'no', null, Infinity]) {
    assert.throws(() => sheet(src, dst, [value]), /outside/)
  }
  for (const times of [[], Array(37).fill(0)]) {
    assert.throws(() => sheet(src, dst, times), /Usage/)
  }
  assert.throws(() => sheet(src, dst, [0], 7), /Invalid grid/)
  assert.throws(() => sheet(src, dst, [0], 2, 1), /Invalid grid/)
  assert.equal(existsSync(dst), false)
})
