#!/usr/bin/env node
// Select moments in a local video and arrange them in a single PNG.
import { spawnSync } from 'node:child_process'
import { constants, copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const usage = 'Usage: node koma.mjs input.mp4 output.png seconds... (1-36)'

function run(bin, args) {
  const result = spawnSync(bin, ['-v', 'error', '-protocol_whitelist', 'file', ...args],
    { encoding: 'utf8' })
  if (result.error?.code === 'ENOENT') throw Error('Install ' + bin + ' and add it to PATH')
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(result.stderr.trim() || bin + ' failed')
  return result.stdout
}

export function sheet(file, out, seconds, cols = 3, width = 360) {
  if (!file || !out || !Array.isArray(seconds) || !seconds.length || seconds.length > 36) {
    throw Error(usage)
  }
  if (!/\.png$/i.test(out) || existsSync(out)) throw Error('Choose a new .png path')
  if (!Number.isInteger(cols) || cols < 1 || cols > 6 ||
      !Number.isInteger(width) || width < 96 || width > 1080) throw Error('Invalid grid')
  const times = seconds.map(value => {
    if (typeof value === 'number') return value
    if (typeof value !== 'string' || !/^(?:\d+\.?\d*|\.\d+)$/.test(value)) return NaN
    return Number(value)
  })
  if (times.some(t => !Number.isFinite(t) || t < 0)) throw Error('Time outside video')

  file = resolve(file)
  if (!statSync(file).isFile()) throw Error('Expected a local video file')
  const info = JSON.parse(run('ffprobe', [
    '-select_streams', 'V:0', '-show_entries', 'stream=duration,width,height:format=duration',
    '-of', 'json', file
  ]))
  const stream = info.streams?.[0]
  const duration = Number(stream?.duration ?? info.format?.duration)
  if (!stream?.width || !stream.height || !Number.isFinite(duration) || duration <= 0) {
    throw Error('Expected a video with a known duration')
  }
  if (times.some(t => t >= duration)) throw Error('Time outside video')

  cols = Math.min(cols, times.length)
  const dir = mkdtempSync(join(tmpdir(), 'koma-'))
  try {
    // Use sequential filenames to preserve the requested order, including repeats.
    for (const [i, t] of times.entries()) {
      const frame = join(dir, i + '.png')
      run('ffmpeg', [
        '-nostdin', '-ss', t.toFixed(6), '-i', file, '-map', '0:V:0',
        '-frames:v', '1', '-vf', 'scale=' + width + ':-2:flags=lanczos,setsar=1', frame
      ])
      if (!existsSync(frame)) throw Error('No frame at ' + t + 's. Try an earlier timestamp.')
    }
    const grid = cols + 'x' + Math.ceil(times.length / cols)
    const png = join(dir, 'sheet.png')
    run('ffmpeg', [
      '-nostdin', '-i', join(dir, '%d.png'),
      '-vf', 'tile=' + grid + ':padding=4:margin=4:color=0xFFFBEE', '-frames:v', '1', png
    ])
    // Avoid treating user-supplied output names as FFmpeg image sequence patterns.
    copyFileSync(png, resolve(out), constants.COPYFILE_EXCL)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    sheet(process.argv[2], process.argv[3], process.argv.slice(4))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
