import { assertCondition, unreachable } from './assert'
import { dashPrefixes, isOptionWord, OptionItemKind, optionBody, optionReading, optionTable } from './command-options'
import type { ShellSegment, ShellWord } from './shell-words'
import { programName, ShellReadingKind, shellReading } from './shell-words'

const LOOKUP_NAME_PATTERN = /\b(?:pgrep|pkill|pidwait)\b/
const ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/
const SIGNAL_NUMBER_PATTERN = /^[0-9]+$/
const REAL_TIME_SIGNAL_PATTERN = /^RTM(?:IN|AX)(?:[+-][0-9]+)?$/
const KILL_PROGRAM = 'pkill'
const ANCESTORS_HELP_TEXT = '--ignore-ancestors'
const SIGNAL_PREFIX = 'SIG'
const READING_COUNT_MAX = 64
const READING_DEPTH_MAX = 8
const PIPELINE_LENGTH_MAX = 4096

const lookupPrograms: readonly string[] = ['pgrep', 'pkill', 'pidwait']
const ancestorsOptions: readonly string[] = ['-A', '--ignore-ancestors']
const informationOptions: readonly string[] = ['-h', '--help', '-V', '--version']
const lookupTable = optionTable({
  flags: [
    ...ancestorsOptions,
    ...informationOptions,
    '-a',
    '--list-full',
    '-c',
    '--count',
    '-e',
    '--echo',
    '-f',
    '--full',
    '-H',
    '--require-handler',
    '-i',
    '--ignore-case',
    '-l',
    '--list-name',
    '-L',
    '--logpidfile',
    '-m',
    '--mrelease',
    '-n',
    '--newest',
    '-o',
    '--oldest',
    '-Q',
    '--shell-quote',
    '--quiet',
    '-v',
    '--inverse',
    '-w',
    '--lightweight',
    '-x',
    '--exact',
  ],
  required: [
    '-d',
    '--delimiter',
    '-F',
    '--pidfile',
    '-g',
    '--pgroup',
    '-G',
    '--group',
    '-O',
    '--older',
    '-p',
    '--pid',
    '-P',
    '--parent',
    '-q',
    '--queue',
    '-r',
    '--runstates',
    '-s',
    '--session',
    '-t',
    '--terminal',
    '-u',
    '--euid',
    '-U',
    '--uid',
    '--cgroup',
    '--env',
    '--ns',
    '--nslist',
    '--signal',
  ],
  optional: [],
  ending: [],
  prefixes: dashPrefixes,
  isInterleaved: true,
})
const signalNames: readonly string[] = [
  'ABRT',
  'ALRM',
  'BUS',
  'CHLD',
  'CLD',
  'CONT',
  'FPE',
  'HUP',
  'ILL',
  'INT',
  'IO',
  'IOT',
  'KILL',
  'PIPE',
  'POLL',
  'PROF',
  'PWR',
  'QUIT',
  'SEGV',
  'STKFLT',
  'STOP',
  'SYS',
  'TERM',
  'TRAP',
  'TSTP',
  'TTIN',
  'TTOU',
  'URG',
  'USR1',
  'USR2',
  'VTALRM',
  'WINCH',
  'XCPU',
  'XFSZ',
]
const prefixWords: readonly string[] = ['{', '!', 'if', 'then', 'else', 'elif', 'do', 'while', 'until']
const dataPrograms: readonly string[] = [
  'apropos',
  'cat',
  'echo',
  'grep',
  'head',
  'help',
  'info',
  'jq',
  'man',
  'printf',
  'rg',
  'sort',
  'tail',
  'type',
  'wc',
  'whatis',
  'whereis',
  'which',
]
const evaluatingPrograms: readonly string[] = [
  'bash',
  'dash',
  'doas',
  'env',
  'eval',
  'fish',
  'flock',
  'ksh',
  'nix-shell',
  'parallel',
  'script',
  'sh',
  'ssh',
  'su',
  'sudo',
  'tmux',
  'watch',
  'xargs',
  'zsh',
]

export const AncestorVerdictKind = {
  clear: 'clear',
  refused: 'refused',
} as const
export type AncestorVerdictKind = (typeof AncestorVerdictKind)[keyof typeof AncestorVerdictKind]

type AncestorVerdictPayloads = {
  [AncestorVerdictKind.clear]: Record<never, never>
  [AncestorVerdictKind.refused]: { readonly reason: string }
}

type AncestorVerdictMember<K extends AncestorVerdictKind> = { readonly kind: K } & AncestorVerdictPayloads[K]

export type AncestorVerdict = { [K in AncestorVerdictKind]: AncestorVerdictMember<K> }[AncestorVerdictKind]

export const AncestorGuardFailureVerdictKind = {
  run: 'run',
  refused: 'refused',
} as const
export type AncestorGuardFailureVerdictKind =
  (typeof AncestorGuardFailureVerdictKind)[keyof typeof AncestorGuardFailureVerdictKind]

export type AncestorGuardFailureVerdict = { readonly kind: AncestorGuardFailureVerdictKind }

type PendingText = { readonly text: string; readonly depth: number }

export const AncestorOptionKind = {
  offered: 'offered',
  absent: 'absent',
  unknown: 'unknown',
} as const
export type AncestorOptionKind = (typeof AncestorOptionKind)[keyof typeof AncestorOptionKind]

export type AncestorOption = { readonly kind: AncestorOptionKind }

export function ancestorVerdict(command: string) {
  if (!LOOKUP_NAME_PATTERN.test(command)) {
    return clearVerdict()
  }
  const pending: PendingText[] = [{ text: command, depth: 0 }]
  for (let readCount = 0; pending.length > 0; readCount += 1) {
    if (readCount >= READING_COUNT_MAX) {
      return refusal(`it evaluates more than ${READING_COUNT_MAX} texts naming a process lookup`)
    }
    const next = pending.pop()
    assertCondition(next !== undefined, 'a pending text stands while the list holds one')
    assertCondition(LOOKUP_NAME_PATTERN.test(next.text), 'a pending text names a process lookup')
    const reading = shellReading(next.text)
    if (reading.kind === ShellReadingKind.unreadable) {
      return refusal(`it names a process lookup, and ${reading.reason}`)
    }
    for (const segment of reading.segments) {
      const verdict = segmentVerdict(segment)
      if (verdict.kind === AncestorVerdictKind.refused) {
        return verdict
      }
      const evaluated = evaluatedTexts(segment)
      if (evaluated.length > 0) {
        if (next.depth >= READING_DEPTH_MAX) {
          return refusal(`it evaluates text naming a process lookup more than ${READING_DEPTH_MAX} levels deep`)
        }
      }
      for (const text of evaluated) {
        pending.push({ text, depth: next.depth + 1 })
      }
    }
  }
  return clearVerdict()
}

export function ancestorGuardFailureVerdict(command: unknown) {
  if (typeof command === 'string') {
    if (!LOOKUP_NAME_PATTERN.test(command)) {
      const run: AncestorGuardFailureVerdict = { kind: AncestorGuardFailureVerdictKind.run }
      return run
    }
  }
  const refused: AncestorGuardFailureVerdict = { kind: AncestorGuardFailureVerdictKind.refused }
  return refused
}

export function ancestorOption(help: Readonly<{ stdout: string }>) {
  if (help.stdout.includes(ANCESTORS_HELP_TEXT)) {
    const offered: AncestorOption = { kind: AncestorOptionKind.offered }
    return offered
  }
  const absent: AncestorOption = { kind: AncestorOptionKind.absent }
  return absent
}

function clearVerdict() {
  const clear: AncestorVerdict = { kind: AncestorVerdictKind.clear }
  return clear
}

function refusal(reason: string) {
  assertCondition(reason.length > 0, 'a refusal states its reason')
  const refused: AncestorVerdict = { kind: AncestorVerdictKind.refused, reason }
  return refused
}

function segmentVerdict(segment: ShellSegment) {
  const words = segment.words
  if (isDataSegment(words)) {
    return clearVerdict()
  }
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    if (isLookupWord(word)) {
      const program = programName(word.text)
      const operands = words.slice(index + 1)
      if (matchesAncestors({ program, operands })) {
        return refusal(
          `\`${program}\` runs without \`-A\`, so it matches the shells and processes running this command`,
        )
      }
      return clearVerdict()
    }
  }
  return clearVerdict()
}

function isDataSegment(words: readonly ShellWord[]) {
  for (const word of words) {
    if (ASSIGNMENT_PATTERN.test(word.text)) {
      continue
    }
    if (prefixWords.includes(word.text)) {
      continue
    }
    return dataPrograms.includes(programName(word.text))
  }
  return false
}

function isLookupWord(word: ShellWord) {
  if (!word.isLiteral) {
    return false
  }
  return lookupPrograms.includes(programName(word.text))
}

function isEvaluatingWord(word: ShellWord) {
  if (!word.isLiteral) {
    return false
  }
  return evaluatingPrograms.includes(programName(word.text))
}

function matchesAncestors(options: { readonly program: string; readonly operands: readonly ShellWord[] }) {
  const words = lookupWords(options)
  const reading = optionReading({ words, table: lookupTable })
  for (const item of reading.items) {
    switch (item.kind) {
      case OptionItemKind.operand:
        break
      case OptionItemKind.option:
        if (ancestorsOptions.includes(item.name)) {
          return false
        }
        if (informationOptions.includes(item.name)) {
          return false
        }
        break
      default:
        item satisfies never
        return unreachable(item)
    }
  }
  return true
}

function lookupWords(options: { readonly program: string; readonly operands: readonly ShellWord[] }) {
  const texts = Array.from(options.operands, wordText)
  if (options.program !== KILL_PROGRAM) {
    return texts
  }
  const signalIndex = options.operands.findIndex(isSignalWord)
  if (signalIndex < 0) {
    return texts
  }
  const unsignaled = texts.filter((_text, index) => index !== signalIndex)
  assertCondition(unsignaled.length === texts.length - 1, 'one signal word leaves the lookup words')
  return unsignaled
}

function wordText(word: ShellWord) {
  return word.text
}

function isSignalWord(word: ShellWord) {
  if (!word.isLiteral) {
    return false
  }
  if (!isOptionWord(word.text)) {
    return false
  }
  const written = optionBody(word.text).toUpperCase()
  if (SIGNAL_NUMBER_PATTERN.test(written)) {
    return true
  }
  let name = written
  if (written.startsWith(SIGNAL_PREFIX)) {
    name = written.slice(SIGNAL_PREFIX.length)
  }
  if (signalNames.includes(name)) {
    return true
  }
  return REAL_TIME_SIGNAL_PATTERN.test(name)
}

function evaluatedTexts(segment: ShellSegment) {
  const texts: string[] = []
  if (isDataSegment(segment.words)) {
    return texts
  }
  if (!segment.words.some(isEvaluatingWord)) {
    return texts
  }
  for (const word of segment.words) {
    if (isLookupWord(word)) {
      continue
    }
    if (LOOKUP_NAME_PATTERN.test(word.text)) {
      texts.push(word.text)
    }
  }
  for (const text of fedTexts(segment)) {
    if (LOOKUP_NAME_PATTERN.test(text)) {
      texts.push(text)
    }
  }
  return texts
}

function fedTexts(segment: ShellSegment) {
  const texts: string[] = []
  for (const input of segment.inputs) {
    texts.push(input)
  }
  let sources = segment.pipeSources
  for (let length = 0; sources.length > 0; length += 1) {
    assertCondition(length < PIPELINE_LENGTH_MAX, 'a pipeline stays below its length bound')
    assertCondition(sources.length === 1, 'a pipe has one source')
    const source = sources[0]
    assertCondition(source !== undefined, 'a pipe has a source')
    for (const word of source.words) {
      if (!isLookupWord(word)) {
        texts.push(word.text)
      }
    }
    for (const input of source.inputs) {
      texts.push(input)
    }
    sources = source.pipeSources
  }
  return texts
}
