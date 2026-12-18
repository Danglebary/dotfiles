import { expect, test } from 'claude-code/testing'

import { AssertionError } from '../hooks/assert'
import type { OptionEnd, OptionItem, OptionReading, OptionTable } from '../hooks/command-options'
import {
  dashPrefixes,
  OptionEndKind,
  OptionItemKind,
  OptionValueKind,
  optionReading,
  optionTable,
} from '../hooks/command-options'

const INTERLEAVED_TABLE = optionTable({
  flags: ['-a', '-b', '--all'],
  required: ['-v', '--value'],
  optional: ['-o', '--optional'],
  ending: [],
  prefixes: dashPrefixes,
  isInterleaved: true,
})
const LEADING_TABLE = optionTable({
  flags: ['-a', '-b', '--all'],
  required: ['-v', '--value'],
  optional: ['-o', '--optional'],
  ending: [],
  prefixes: dashPrefixes,
  isInterleaved: false,
})
const ENDING_TABLE = optionTable({
  flags: ['-a'],
  required: ['-e', '-v', '--eval'],
  optional: [],
  ending: ['-e', '--eval'],
  prefixes: dashPrefixes,
  isInterleaved: true,
})
const SIGNED_TABLE = optionTable({
  flags: ['-a', '+a', '--all'],
  required: ['-o', '+o'],
  optional: [],
  ending: [],
  prefixes: ['-', '+'],
  isInterleaved: false,
})
const PLUS_TABLE = optionTable({
  flags: ['+a'],
  required: [],
  optional: [],
  ending: [],
  prefixes: ['+'],
  isInterleaved: false,
})
const COMPLETE: OptionEnd = { kind: OptionEndKind.complete }

function flag(options: { readonly name: string; readonly wordIndex: number }) {
  const item: OptionItem = {
    kind: OptionItemKind.option,
    name: options.name,
    wordIndex: options.wordIndex,
    value: { kind: OptionValueKind.absent },
  }
  return item
}

function attached(options: { readonly name: string; readonly wordIndex: number; readonly text: string }) {
  const item: OptionItem = {
    kind: OptionItemKind.option,
    name: options.name,
    wordIndex: options.wordIndex,
    value: { kind: OptionValueKind.attached, text: options.text },
  }
  return item
}

function separate(options: { readonly name: string; readonly wordIndex: number; readonly text: string }) {
  const item: OptionItem = {
    kind: OptionItemKind.option,
    name: options.name,
    wordIndex: options.wordIndex,
    value: { kind: OptionValueKind.separate, text: options.text, wordIndex: options.wordIndex + 1 },
  }
  return item
}

function operand(wordIndex: number) {
  const item: OptionItem = { kind: OptionItemKind.operand, wordIndex }
  return item
}

function unknown(options: { readonly name: string; readonly wordIndex: number }) {
  const end: OptionEnd = { kind: OptionEndKind.unknown, name: options.name, wordIndex: options.wordIndex }
  return end
}

function valueMissing(options: { readonly name: string; readonly wordIndex: number }) {
  const end: OptionEnd = { kind: OptionEndKind.valueMissing, name: options.name, wordIndex: options.wordIndex }
  return end
}

const READING_ROWS: readonly {
  name: string
  table: OptionTable
  words: readonly string[]
  reading: OptionReading
}[] = [
  { name: 'no words read as no items', table: INTERLEAVED_TABLE, words: [], reading: { items: [], end: COMPLETE } },
  {
    name: 'a cluster of flags reads each letter',
    table: INTERLEAVED_TABLE,
    words: ['-ab'],
    reading: { items: [flag({ name: '-a', wordIndex: 0 }), flag({ name: '-b', wordIndex: 0 })], end: COMPLETE },
  },
  {
    name: 'a valued letter takes the rest of its cluster',
    table: INTERLEAVED_TABLE,
    words: ['-avb'],
    reading: {
      items: [flag({ name: '-a', wordIndex: 0 }), attached({ name: '-v', wordIndex: 0, text: 'b' })],
      end: COMPLETE,
    },
  },
  {
    name: 'a valued letter ending its cluster takes the next word',
    table: INTERLEAVED_TABLE,
    words: ['-av', 'x', 'y'],
    reading: {
      items: [flag({ name: '-a', wordIndex: 0 }), separate({ name: '-v', wordIndex: 0, text: 'x' }), operand(2)],
      end: COMPLETE,
    },
  },
  {
    name: 'a valued letter takes a next word that reads as an option',
    table: INTERLEAVED_TABLE,
    words: ['-v', '-a'],
    reading: { items: [separate({ name: '-v', wordIndex: 0, text: '-a' })], end: COMPLETE },
  },
  {
    name: 'a valued letter takes a next word that ends options',
    table: INTERLEAVED_TABLE,
    words: ['-v', '--', '-a'],
    reading: {
      items: [separate({ name: '-v', wordIndex: 0, text: '--' }), flag({ name: '-a', wordIndex: 2 })],
      end: COMPLETE,
    },
  },
  {
    name: 'a valued long option takes an attached value',
    table: INTERLEAVED_TABLE,
    words: ['--value=x', 'y'],
    reading: { items: [attached({ name: '--value', wordIndex: 0, text: 'x' }), operand(1)], end: COMPLETE },
  },
  {
    name: 'a valued long option takes an empty attached value',
    table: INTERLEAVED_TABLE,
    words: ['--value='],
    reading: { items: [attached({ name: '--value', wordIndex: 0, text: '' })], end: COMPLETE },
  },
  {
    name: 'a valued long option takes the next word',
    table: INTERLEAVED_TABLE,
    words: ['--value', 'x', 'y'],
    reading: { items: [separate({ name: '--value', wordIndex: 0, text: 'x' }), operand(2)], end: COMPLETE },
  },
  {
    name: 'an optional letter takes the rest of its cluster',
    table: INTERLEAVED_TABLE,
    words: ['-aox'],
    reading: {
      items: [flag({ name: '-a', wordIndex: 0 }), attached({ name: '-o', wordIndex: 0, text: 'x' })],
      end: COMPLETE,
    },
  },
  {
    name: 'an optional letter alone leaves the next word unread',
    table: INTERLEAVED_TABLE,
    words: ['-o', 'x'],
    reading: { items: [flag({ name: '-o', wordIndex: 0 }), operand(1)], end: COMPLETE },
  },
  {
    name: 'an optional long option takes an attached value',
    table: INTERLEAVED_TABLE,
    words: ['--optional=x'],
    reading: { items: [attached({ name: '--optional', wordIndex: 0, text: 'x' })], end: COMPLETE },
  },
  {
    name: 'an optional long option alone leaves the next word unread',
    table: INTERLEAVED_TABLE,
    words: ['--optional', 'x'],
    reading: { items: [flag({ name: '--optional', wordIndex: 0 }), operand(1)], end: COMPLETE },
  },
  {
    name: 'options interleave with operands',
    table: INTERLEAVED_TABLE,
    words: ['x', '-a', 'y', '--value', 'z'],
    reading: {
      items: [
        operand(0),
        flag({ name: '-a', wordIndex: 1 }),
        operand(2),
        separate({ name: '--value', wordIndex: 3, text: 'z' }),
      ],
      end: COMPLETE,
    },
  },
  {
    name: 'options end at the first operand without interleaving',
    table: LEADING_TABLE,
    words: ['-a', 'x', '-b', '--zeta'],
    reading: { items: [flag({ name: '-a', wordIndex: 0 }), operand(1), operand(2), operand(3)], end: COMPLETE },
  },
  {
    name: 'the end of options makes every later word an operand',
    table: INTERLEAVED_TABLE,
    words: ['-a', '--', '-b', '--zeta'],
    reading: { items: [flag({ name: '-a', wordIndex: 0 }), operand(2), operand(3)], end: COMPLETE },
  },
  {
    name: 'the end of options without interleaving makes every later word an operand',
    table: LEADING_TABLE,
    words: ['--', '-a'],
    reading: { items: [operand(1)], end: COMPLETE },
  },
  {
    name: 'a lone dash is an operand',
    table: INTERLEAVED_TABLE,
    words: ['-', '-a'],
    reading: { items: [operand(0), flag({ name: '-a', wordIndex: 1 })], end: COMPLETE },
  },
  {
    name: 'an unknown letter ends the reading after the letters before it',
    table: INTERLEAVED_TABLE,
    words: ['-az', '-b'],
    reading: { items: [flag({ name: '-a', wordIndex: 0 })], end: unknown({ name: '-z', wordIndex: 0 }) },
  },
  {
    name: 'an unknown long option ends the reading',
    table: INTERLEAVED_TABLE,
    words: ['-a', '--zeta', 'x', '-b'],
    reading: { items: [flag({ name: '-a', wordIndex: 0 })], end: unknown({ name: '--zeta', wordIndex: 1 }) },
  },
  {
    name: 'an unknown long option with an attached value is named without it',
    table: INTERLEAVED_TABLE,
    words: ['--zeta=x'],
    reading: { items: [], end: unknown({ name: '--zeta', wordIndex: 0 }) },
  },
  {
    name: 'an abbreviation of a long option is unknown',
    table: INTERLEAVED_TABLE,
    words: ['--val', 'x'],
    reading: { items: [], end: unknown({ name: '--val', wordIndex: 0 }) },
  },
  {
    name: 'a value attached to a long flag is unknown',
    table: INTERLEAVED_TABLE,
    words: ['--all=x'],
    reading: { items: [], end: unknown({ name: '--all', wordIndex: 0 }) },
  },
  {
    name: 'an unknown option after an operand ends the reading under interleaving',
    table: INTERLEAVED_TABLE,
    words: ['x', '-z'],
    reading: { items: [operand(0)], end: unknown({ name: '-z', wordIndex: 1 }) },
  },
  {
    name: 'a valued letter at the end has no value',
    table: INTERLEAVED_TABLE,
    words: ['-a', '-v'],
    reading: { items: [flag({ name: '-a', wordIndex: 0 })], end: valueMissing({ name: '-v', wordIndex: 1 }) },
  },
  {
    name: 'a valued long option at the end has no value',
    table: INTERLEAVED_TABLE,
    words: ['--value'],
    reading: { items: [], end: valueMissing({ name: '--value', wordIndex: 0 }) },
  },
  {
    name: 'an ending option ends the reading after its next word',
    table: ENDING_TABLE,
    words: ['-a', '-e', 'x', '-a', '--zeta'],
    reading: {
      items: [flag({ name: '-a', wordIndex: 0 }), separate({ name: '-e', wordIndex: 1, text: 'x' }), operand(3), operand(4)],
      end: COMPLETE,
    },
  },
  {
    name: 'an ending option ends the reading after the rest of its cluster',
    table: ENDING_TABLE,
    words: ['-aex', '-a'],
    reading: {
      items: [flag({ name: '-a', wordIndex: 0 }), attached({ name: '-e', wordIndex: 0, text: 'x' }), operand(1)],
      end: COMPLETE,
    },
  },
  {
    name: 'an ending long option ends the reading after its attached value',
    table: ENDING_TABLE,
    words: ['--eval=x', '-a'],
    reading: { items: [attached({ name: '--eval', wordIndex: 0, text: 'x' }), operand(1)], end: COMPLETE },
  },
  {
    name: 'a valued option not marked ending leaves the reading going',
    table: ENDING_TABLE,
    words: ['-v', 'x', '-a'],
    reading: { items: [separate({ name: '-v', wordIndex: 0, text: 'x' }), flag({ name: '-a', wordIndex: 2 })], end: COMPLETE },
  },
  {
    name: 'an ending option at the end has no value',
    table: ENDING_TABLE,
    words: ['-a', '-e'],
    reading: { items: [flag({ name: '-a', wordIndex: 0 })], end: valueMissing({ name: '-e', wordIndex: 1 }) },
  },
  {
    name: 'a plus option is read under a table naming the plus prefix',
    table: SIGNED_TABLE,
    words: ['+o', 'x', '-a', 'y'],
    reading: {
      items: [separate({ name: '+o', wordIndex: 0, text: 'x' }), flag({ name: '-a', wordIndex: 2 }), operand(3)],
      end: COMPLETE,
    },
  },
  {
    name: 'a plus cluster names each letter with the plus prefix',
    table: SIGNED_TABLE,
    words: ['+ao', 'x'],
    reading: { items: [flag({ name: '+a', wordIndex: 0 }), separate({ name: '+o', wordIndex: 0, text: 'x' })], end: COMPLETE },
  },
  {
    name: 'a plus letter known only under the dash is unknown',
    table: SIGNED_TABLE,
    words: ['+z', 'x'],
    reading: { items: [], end: unknown({ name: '+z', wordIndex: 0 }) },
  },
  {
    name: 'a long option is read beside the plus prefix',
    table: SIGNED_TABLE,
    words: ['--all', '+a'],
    reading: { items: [flag({ name: '--all', wordIndex: 0 }), flag({ name: '+a', wordIndex: 1 })], end: COMPLETE },
  },
  {
    name: 'a lone plus is an operand',
    table: SIGNED_TABLE,
    words: ['+', '-a'],
    reading: { items: [operand(0), operand(1)], end: COMPLETE },
  },
  {
    name: 'a plus word is an operand under a table naming only the dash prefix',
    table: LEADING_TABLE,
    words: ['+a', '-a'],
    reading: { items: [operand(0), operand(1)], end: COMPLETE },
  },
  {
    name: 'a dash word is an operand under a table naming only the plus prefix',
    table: PLUS_TABLE,
    words: ['-a', '+a'],
    reading: { items: [operand(0), operand(1)], end: COMPLETE },
  },
  {
    name: 'a double dash word is an operand under a table naming only the plus prefix',
    table: PLUS_TABLE,
    words: ['--all'],
    reading: { items: [operand(0)], end: COMPLETE },
  },
]

for (const row of READING_ROWS) {
  test(`when options are read, ${row.name}`, () => {
    expect(optionReading({ words: row.words, table: row.table })).toEqual(row.reading)
  })
}

const INVALID_TABLE_ROWS: readonly {
  name: string
  flags: readonly string[]
  required: readonly string[]
  optional: readonly string[]
  ending: readonly string[]
  prefixes: readonly string[]
}[] = [
  { name: 'a name with no dash', flags: ['a'], required: [], optional: [], ending: [], prefixes: dashPrefixes },
  { name: 'a short name of two letters', flags: ['-ab'], required: [], optional: [], ending: [], prefixes: dashPrefixes },
  { name: 'a bare dash', flags: ['-'], required: [], optional: [], ending: [], prefixes: dashPrefixes },
  { name: 'the end of options', flags: ['--'], required: [], optional: [], ending: [], prefixes: dashPrefixes },
  {
    name: 'a long name holding a value separator',
    flags: [],
    required: ['--value=x'],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
  },
  { name: 'a name listed twice', flags: ['-a'], required: [], optional: ['-a'], ending: [], prefixes: dashPrefixes },
  { name: 'a plus name under a table naming only the dash', flags: ['+a'], required: [], optional: [], ending: [], prefixes: dashPrefixes },
  { name: 'a long name under a table naming only the plus', flags: ['--all'], required: [], optional: [], ending: [], prefixes: ['+'] },
  { name: 'a prefix of two characters', flags: [], required: [], optional: [], ending: [], prefixes: ['--'] },
  { name: 'an ending option taking no value', flags: ['-a'], required: [], optional: [], ending: ['-a'], prefixes: dashPrefixes },
  { name: 'an ending option taking an optional value', flags: [], required: [], optional: ['-o'], ending: ['-o'], prefixes: dashPrefixes },
  { name: 'an ending option the table does not name', flags: [], required: [], optional: [], ending: ['-e'], prefixes: dashPrefixes },
  { name: 'an ending option listed twice', flags: [], required: ['-e'], optional: [], ending: ['-e', '-e'], prefixes: dashPrefixes },
]

for (const row of INVALID_TABLE_ROWS) {
  test(`when an option table is built, ${row.name} fails its assertion`, () => {
    expect(() =>
      optionTable({
        flags: row.flags,
        required: row.required,
        optional: row.optional,
        ending: row.ending,
        prefixes: row.prefixes,
        isInterleaved: true,
      }),
    ).toThrow(AssertionError)
  })
}
