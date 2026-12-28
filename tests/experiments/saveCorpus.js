import { readFileSync } from 'node:fs'
import { readAsset } from '../../scripts/saveAsset.mjs'

export function* corpus() {
  const { receipts } = JSON.parse(readFileSync('tests/fixtures/save-migration.json'))
  for (const { file } of receipts) {
    const raw = readAsset(file)
    yield [JSON.parse(raw).id || file.split('/').pop().split('.')[0], raw, readFileSync(file).subarray(9, -32)]
  }
}
