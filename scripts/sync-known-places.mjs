#!/usr/bin/env node
// Generates and checks the shared known-place list for public start coarsening.
// Source of truth: INDIA_STATES in src/data/indiaStates.ts and INDIAN_AIRPORTS
// in src/lib/air.ts. Run with --write to update src/data/knownPublicPlaces.json.

import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const STATES_PATH = resolve(ROOT, 'src/data/indiaStates.ts')
const AIR_PATH = resolve(ROOT, 'src/lib/air.ts')
const JSON_PATH = resolve(ROOT, 'src/data/knownPublicPlaces.json')
const MIGRATION_PATH = resolve(ROOT, 'supabase/migrations/20261201b_public_place_last_segment.sql')
const SCHEMA_PATH = resolve(ROOT, 'supabase/schema.sql')

export function extractKnownPlaces() {
  const statesSrc = readFileSync(STATES_PATH, 'utf8')
  const airSrc = readFileSync(AIR_PATH, 'utf8')
  const stateNames = [...statesSrc.matchAll(/name:\s*'([^']+)'/g)].map(m => m[1])
  const airportCities = [...airSrc.matchAll(/city:\s*'([^']+)'/g)].map(m => m[1])
  if (stateNames.length < 36 || airportCities.length < 90) {
    throw new Error(`Unexpected source counts: states=${stateNames.length}, airports=${airportCities.length}`)
  }
  const unique = new Set(
    [...stateNames, ...airportCities].map(name => name.trim().toLowerCase()).filter(Boolean),
  )
  return [...unique].sort()
}

export function extractSqlKnownPlaces(sql) {
  const match = sql.match(/v_known_places constant text\[\] := array\[([\s\S]*?)\];/)
  if (!match) return null
  return [...match[1].matchAll(/'((?:[^']|'')*)'/g)].map(m => m[1].replace(/''/g, "'"))
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const places = extractKnownPlaces()
  const write = process.argv.includes('--write')
  if (write) {
    writeFileSync(JSON_PATH, `${JSON.stringify(places, null, 2)}\n`, 'utf8')
    console.log(`Wrote ${places.length} known places to src/data/knownPublicPlaces.json`)
  } else {
    const jsonPlaces = JSON.parse(readFileSync(JSON_PATH, 'utf8'))
    const migPlaces = extractSqlKnownPlaces(readFileSync(MIGRATION_PATH, 'utf8'))
    const schemaPlaces = extractSqlKnownPlaces(readFileSync(SCHEMA_PATH, 'utf8'))
    const expected = JSON.stringify(places)
    if (
      JSON.stringify(jsonPlaces) !== expected ||
      JSON.stringify(migPlaces) !== expected ||
      JSON.stringify(schemaPlaces) !== expected
    ) {
      console.error('Known places list is out of sync.')
      process.exitCode = 1
    } else {
      console.log(`OK: ${places.length} known places match across JSON and SQL.`)
    }
  }
}
