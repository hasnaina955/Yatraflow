import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'
import { sourceFiles, sourceTree } from './uiSourceScan'

function nativeDates(file: string, source = readFileSync(file, 'utf8')) {
  if (!/['"\x60]date['"\x60]/i.test(source)) return []
  const { tree } = sourceTree(file, source, false)
  const errors: string[] = []
  function visit(node: ts.Node) {
    if ((ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) && node.tagName.getText(tree) === 'input') {
      for (const attr of node.attributes.properties) {
        if (!ts.isJsxAttribute(attr) || attr.name.getText(tree) !== 'type' || !attr.initializer) continue
        const value = ts.isJsxExpression(attr.initializer) ? attr.initializer.expression : attr.initializer
        if (value && ts.isStringLiteralLike(value) && value.text.toLowerCase() === 'date') {
          const line = tree.getLineAndCharacterOfPosition(attr.getStart(tree)).line + 1
          errors.push(file + ':' + line + ' Use the shared trip calendar.')
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return errors
}

it('detects native day fields and ignores comments and time controls', () => {
  const source = [
    '// <input type="date" />',
    'const a = <input type="date" />',
    "const b = <input onChange={() => {}} type={'date'} />",
    'const c = <input type="datetime-local" />',
  ].join('\n')
  expect(nativeDates('form.tsx', source)).toEqual([
    'form.tsx:2 Use the shared trip calendar.',
    'form.tsx:3 Use the shared trip calendar.',
  ])
})

it('reserves the native date input for signup birth dates (D2)', () => {
  const dateOfBirth = join('src', 'components', 'DobPicker.tsx')
  const forms = sourceFiles('src').filter(file => file.endsWith('.tsx') && file !== dateOfBirth)
  expect(forms.flatMap(file => nativeDates(file))).toEqual([])
}, 30000)
