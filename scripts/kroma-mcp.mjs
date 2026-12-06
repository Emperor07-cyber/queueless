#!/usr/bin/env node
/**
 * Kroma MCP launcher (stdio) for QueueLess.
 *
 * MCP hosts (Claude Code / Cursor / Freebuff / Claude Desktop) cannot expand
 * environment variables inside a JSON config, so this launcher reads the Serper
 * key from somewhere the repo can git-ignore, then starts `@kromamcp/server` on
 * stdio with the key in its environment.
 *
 * Key resolution order:
 *   1. SERPER_API_KEY in the host's environment
 *   2. first line of .kroma.key in the project root (git-ignored)
 *
 * Get a free key (2,500 credits) at https://serper.dev.
 */
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const keyFile = fileURLToPath(new URL('../.kroma.key', import.meta.url))

const fromEnv = (process.env.SERPER_API_KEY ?? '').trim()
const fromFile = existsSync(keyFile)
  ? (readFileSync(keyFile, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)[0] ?? '').trim()
  : ''

const key = fromEnv || fromFile
if (key) {
  process.env.SERPER_API_KEY = key
} else {
  console.error(
    '[kroma] No Serper key found. Put your serper.dev key on the first line of .kroma.key ' +
      '(git-ignored), or export SERPER_API_KEY. Search tools fail until then; ' +
      'kroma_list_sources works offline.',
  )
}

// Importing runs the server's stdio transport on this process's stdin/stdout.
try {
  await import('@kromamcp/server')
} catch (error) {
  if (error?.code !== 'ERR_MODULE_NOT_FOUND') throw error
  console.error('[kroma] @kromamcp/server is not installed. Run: bun add -d @kromamcp/server')
  process.exit(1)
}
