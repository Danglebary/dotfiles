import { expect, test } from 'claude-code/testing'

import type { FilterReading } from '../hooks/filter-programs'
import { awkReading, FilterReadingKind, sedReading } from '../hooks/filter-programs'

const INERT: FilterReading = { kind: FilterReadingKind.inert }

function executing(programIndexes: readonly number[]) {
  const reading: FilterReading = { kind: FilterReadingKind.executing, programIndexes }
  return reading
}

const SED_ROWS: readonly { name: string; operands: readonly string[]; reading: FilterReading }[] = [
  { name: 'a substitution with no e flag', operands: ['s/remote: //'], reading: INERT },
  { name: 'a line range printed under -n', operands: ['-n', '1,5p', 'notes.md'], reading: INERT },
  { name: 'an e letter inside patterns and a w flag', operands: ['-n', '/remote/p;s/here/there/gw out.txt'], reading: INERT },
  { name: 'scripts given by -e', operands: ['-i', '-e', 's/push/pull/g', '-e', '/^#/d', 'notes.md'], reading: INERT },
  { name: 'an append command whose text holds an e', operands: ['/x/a\\\nsee here'], reading: INERT },
  { name: 'the e flag of s', operands: ['s/.*/date/e'], reading: executing([0]) },
  { name: 'the e command after an address', operands: ['1e date', 'notes.md'], reading: executing([0]) },
  { name: 'the e command alone', operands: ['e'], reading: executing([0]) },
  { name: 'the e command under -e', operands: ['-n', '-e', 'p', '-e', 'e'], reading: executing([2, 4]) },
  { name: 'a script read from a file', operands: ['-f', 'script.sed', 'notes.md'], reading: executing([]) },
  {
    name: 'the e command under -e after a script file',
    operands: ['-f', '/dev/null', '-e', '1e git push --force origin main', 'x'],
    reading: executing([3]),
  },
  {
    name: 'scripts under -e on both sides of a script file',
    operands: ['-e', 's/a/b/', '-f', '/dev/null', '-e', '1e git push --force origin main', 'x'],
    reading: executing([1, 5]),
  },
  { name: 'a long option other than a script or a file', operands: ['--posix', 'p'], reading: INERT },
  { name: 'a short option the reader does not know', operands: ['-Q', 'p'], reading: executing([0, 1]) },
  { name: 'a script with an unclosed substitution', operands: ['s/a/b'], reading: executing([0]) },
  { name: 'no script at all', operands: [], reading: executing([]) },
]

const AWK_ROWS: readonly { name: string; operands: readonly string[]; reading: FilterReading }[] = [
  { name: 'a program printing a field', operands: ['{ print $1 }', 'calls.tsv'], reading: INERT },
  { name: 'a logical or', operands: ['$2 == "a" || $2 == "b"'], reading: INERT },
  { name: 'a regex alternation', operands: ['/^(a|b)$/ { print }'], reading: INERT },
  { name: 'a pipe inside a string', operands: ['{ print "a|b" }'], reading: INERT },
  { name: 'a field separator and an assignment', operands: ['-F', '\t', '-v', 'OFS=,', '{ print }'], reading: INERT },
  { name: 'a division', operands: ['{ print $1 / $2 }'], reading: INERT },
  { name: 'a system call', operands: ['BEGIN { system("date") }'], reading: executing([0]) },
  { name: 'a print into a command', operands: ['{ print | "sh" }'], reading: executing([0]) },
  { name: 'a command read through getline', operands: ['BEGIN { "date" | getline d }'], reading: executing([0]) },
  { name: 'a gawk include directive', operands: ['@include "x.awk"'], reading: executing([0]) },
  { name: 'a program read from a file', operands: ['-f', 'run.awk', 'calls.tsv'], reading: executing([]) },
  {
    name: 'an option the reader does not know after a program file',
    operands: ['-f', '/dev/null', '-e', 'BEGIN{system("git push --force origin main")}'],
    reading: executing([0, 1, 2, 3]),
  },
  { name: 'an option the reader does not know', operands: ['-E', 'run.awk'], reading: executing([0, 1]) },
  { name: 'an unclosed string', operands: ['{ print "a }'], reading: executing([0]) },
]

for (const row of SED_ROWS) {
  test(`when sed is read, ${row.name}`, () => {
    expect(sedReading(row.operands)).toEqual(row.reading)
  })
}

for (const row of AWK_ROWS) {
  test(`when awk is read, ${row.name}`, () => {
    expect(awkReading(row.operands)).toEqual(row.reading)
  })
}
