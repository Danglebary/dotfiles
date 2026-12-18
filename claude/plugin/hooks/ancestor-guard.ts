import { assertCondition, unreachable } from './assert'
import type { ShellSegment, ShellWord } from './shell-words'
import { programName, ShellReadingKind, shellReading } from './shell-words'

const LOOKUP_NAME_PATTERN = /\b(?:pgrep|pkill|pidwait)\b/
const ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/
const SIGNAL_NUMBER_PATTERN = /^[0-9]+$/
const REAL_TIME_SIGNAL_PATTERN = /^RTM(?:IN|AX)(?:[+-][0-9]+)?$/
const KILL_PROGRAM = 'pkill'
const OPTION_PREFIX = '-'
const LONG_OPTION_PREFIX = '--'
const OPTION_END = '--'
const VALUE_SEPARATOR = '='
const ANCESTORS_FLAG = 'A'
const ANCESTORS_OPTION = 'ignore-ancestors'
const ANCESTORS_HELP_TEXT = '--ignore-ancestors'
const SIGNAL_PREFIX = 'SIG'
const READING_COUNT_MAX = 64
const READING_DEPTH_MAX = 8
const PIPELINE_LENGTH_MAX = 4096

const lookupPrograms: readonly string[] = ['pgrep', 'pkill', 'pidwait']
const valuedFlags: readonly string[] = ['d', 'g', 'G', 'O', 'p', 'P', 's', 't', 'u', 'U', 'F', 'r', 'q']
const informationFlags: readonly string[] = ['h', 'V']
const longOptionNames: readonly string[] = [
  'cgroup',
  'count',
  'delimiter',
  'echo',
  'env',
  'euid',
  'exact',
  'full',
  'group',
  'help',
  'ignore-ancestors',
  'ignore-case',
  'inverse',
  'lightweight',
  'list-full',
  'list-name',
  'logpidfile',
  'mrelease',
  'newest',
  'ns',
  'nslist',
  'oldest',
  'older',
  'parent',
  'pgroup',
  'pid',
  'pidfile',
  'queue',
  'quiet',
  'require-handler',
  'runstates',
  'session',
  'shell-quote',
  'signal',
  'terminal',
  'uid',
  'version',
]
const valuedLongOptions: readonly string[] = [
  'cgroup',
  'delimiter',
  'env',
  'euid',
  'group',
  'ns',
  'nslist',
  'older',
  'parent',
  'pgroup',
  'pid',
  'pidfile',
  'queue',
  'runstates',
  'session',
  'signal',
  'terminal',
  'uid',
]
const informationOptions: readonly string[] = ['help', 'version']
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

const OptionReadingKind = {
  ancestorsSpared: 'ancestorsSpared',
  valueFollowing: 'valueFollowing',
  plain: 'plain',
} as const
type OptionReadingKind = (typeof OptionReadingKind)[keyof typeof OptionReadingKind]

type OptionReading = { readonly kind: OptionReadingKind }

const LongOptionResolutionKind = {
  resolved: 'resolved',
  unresolved: 'unresolved',
} as const
type LongOptionResolutionKind = (typeof LongOptionResolutionKind)[keyof typeof LongOptionResolutionKind]

type LongOptionResolutionPayloads = {
  [LongOptionResolutionKind.resolved]: { readonly name: string }
  [LongOptionResolutionKind.unresolved]: Record<never, never>
}

type LongOptionResolutionMember<K extends LongOptionResolutionKind> = {
  readonly kind: K
} & LongOptionResolutionPayloads[K]

type LongOptionResolution = {
  [K in LongOptionResolutionKind]: LongOptionResolutionMember<K>
}[LongOptionResolutionKind]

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
  const operands = options.operands
  let isSignalTaken = options.program !== KILL_PROGRAM
  let index = 0
  while (index < operands.length) {
    const word = operands[index]
    assertCondition(word !== undefined, 'an operand stands at every index below the length')
    index += 1
    if (word.text === OPTION_END) {
      return true
    }
    if (!isOptionWord(word)) {
      continue
    }
    if (!isSignalTaken) {
      if (isSignalOption(word.text)) {
        isSignalTaken = true
        continue
      }
    }
    const reading = optionReading(word.text)
    switch (reading.kind) {
      case OptionReadingKind.ancestorsSpared:
        return false
      case OptionReadingKind.valueFollowing:
        index += 1
        break
      case OptionReadingKind.plain:
        break
      default:
        reading.kind satisfies never
        return unreachable(reading.kind)
    }
  }
  return true
}

function isOptionWord(word: ShellWord) {
  if (!word.isLiteral) {
    return false
  }
  if (!word.text.startsWith(OPTION_PREFIX)) {
    return false
  }
  return word.text.length > OPTION_PREFIX.length
}

function isSignalOption(text: string) {
  const written = text.slice(OPTION_PREFIX.length).toUpperCase()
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

function optionReading(text: string) {
  if (text.startsWith(LONG_OPTION_PREFIX)) {
    return longOptionReading(text.slice(LONG_OPTION_PREFIX.length))
  }
  return clusterReading(text.slice(OPTION_PREFIX.length))
}

function clusterReading(cluster: string) {
  for (let index = 0; index < cluster.length; index += 1) {
    const flag = cluster.charAt(index)
    if (flag === ANCESTORS_FLAG) {
      return optionReadingOf(OptionReadingKind.ancestorsSpared)
    }
    if (informationFlags.includes(flag)) {
      return optionReadingOf(OptionReadingKind.ancestorsSpared)
    }
    if (valuedFlags.includes(flag)) {
      const isValueAttached = index < cluster.length - 1
      if (isValueAttached) {
        return optionReadingOf(OptionReadingKind.plain)
      }
      return optionReadingOf(OptionReadingKind.valueFollowing)
    }
  }
  return optionReadingOf(OptionReadingKind.plain)
}

function longOptionReading(body: string) {
  const separatorIndex = body.indexOf(VALUE_SEPARATOR)
  const isValueAttached = separatorIndex >= 0
  let written = body
  if (isValueAttached) {
    written = body.slice(0, separatorIndex)
  }
  const resolution = longOptionResolution(written)
  switch (resolution.kind) {
    case LongOptionResolutionKind.unresolved:
      return optionReadingOf(OptionReadingKind.plain)
    case LongOptionResolutionKind.resolved:
      break
    default:
      resolution satisfies never
      return unreachable(resolution)
  }
  if (resolution.name === ANCESTORS_OPTION) {
    return optionReadingOf(OptionReadingKind.ancestorsSpared)
  }
  if (informationOptions.includes(resolution.name)) {
    return optionReadingOf(OptionReadingKind.ancestorsSpared)
  }
  if (valuedLongOptions.includes(resolution.name)) {
    if (!isValueAttached) {
      return optionReadingOf(OptionReadingKind.valueFollowing)
    }
  }
  return optionReadingOf(OptionReadingKind.plain)
}

function longOptionResolution(written: string) {
  if (longOptionNames.includes(written)) {
    const exact: LongOptionResolution = { kind: LongOptionResolutionKind.resolved, name: written }
    return exact
  }
  const candidates: string[] = []
  for (const name of longOptionNames) {
    if (name.startsWith(written)) {
      candidates.push(name)
    }
  }
  const candidate = candidates[0]
  if (candidates.length === 1) {
    assertCondition(candidate !== undefined, 'a single candidate stands first')
    const abbreviated: LongOptionResolution = { kind: LongOptionResolutionKind.resolved, name: candidate }
    return abbreviated
  }
  const unresolved: LongOptionResolution = { kind: LongOptionResolutionKind.unresolved }
  return unresolved
}

function optionReadingOf(kind: OptionReadingKind) {
  const reading: OptionReading = { kind }
  return reading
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
