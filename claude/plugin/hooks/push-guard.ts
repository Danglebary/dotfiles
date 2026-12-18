import { assertCondition, unreachable } from './assert'
import type { FilterReading } from './filter-programs'
import { awkReading, FilterReadingKind, sedReading } from './filter-programs'
import type { ShellSegment, ShellWord } from './shell-words'
import { programName, ShellReadingKind, shellReading } from './shell-words'

const PUSH_WORD = 'push'
const CONFIG_WORD = 'config'
const GIT_PROGRAM = 'git'
const NIX_PROGRAM = 'nix'
const GIT_DASHED_PREFIX = 'git-'
const GIT_ENVIRONMENT_PREFIX = 'GIT_'
const GIT_VARIABLE_PATTERN = /^(GIT_[A-Za-z0-9_]*)(=|$)/
const GIT_WORD_PATTERN = /\bgit\b/
const CONFIG_ENVIRONMENT_OPTION = '--config-env'
const CONFIG_REASON = '`git config` sets git configuration, which can change what a push does'
const CONFIG_SET_VERB = 'set'
const PIPELINE_LENGTH_MAX = 4096
const LONG_OPTION_ABBREVIATION_LENGTH_MIN = 3
const SHELL_OPTION_UNSET_PREFIX = '+'
const SHELL_COMMAND_FLAG = 'c'
const QUOTING_PATTERN = /['"\\]/g
const ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/
const WHITESPACE_PATTERN = /\s+/
const OPTION_PREFIX = '-'
const LONG_OPTION_PREFIX = '--'
const OPTION_END = '--'
const VALUE_SEPARATOR = '='
const PATTERN_CHARACTER = '*'
const FORCE_PREFIX = '+'
const REFSPEC_SEPARATOR = ':'
const MIRROR_OPTION = '--mirror'
const PRUNE_OPTION = '--prune'
const GIT_BUILTINS = `
add am annotate apply archive backfill bisect blame branch bugreport bundle cat-file check-attr check-ignore
check-mailmap check-ref-format checkout checkout--worker checkout-index cherry cherry-pick clean clone column commit
commit-graph commit-tree config count-objects credential credential-cache credential-cache--daemon credential-store
describe diagnose diff diff-files diff-index diff-pairs diff-tree difftool fast-export fast-import fetch fetch-pack
fmt-merge-msg for-each-ref format-patch fsck fsck-objects fsmonitor--daemon gc get-tar-commit-id grep hash-object help
history index-pack init init-db interpret-trailers last-modified log ls-files ls-remote ls-tree mailinfo mailsplit
maintenance merge merge-base merge-file merge-index merge-ours merge-recursive merge-recursive-ours
merge-recursive-theirs merge-subtree merge-tree mktag mktree multi-pack-index mv name-rev notes pack-objects
pack-redundant pack-refs patch-id pickaxe prune prune-packed pull range-diff read-tree rebase receive-pack reflog refs
remote repack replace replay repo rerere reset restore rev-list rev-parse revert rm shortlog show show-branch
show-index show-ref sparse-checkout stage stash status stripspace switch symbolic-ref tag unpack-file unpack-objects
update-index update-ref update-server-info upload-archive upload-archive--writer upload-pack var verify-commit
verify-pack verify-tag version whatchanged worktree write-tree
`

const gitBuiltins: ReadonlySet<string> = new Set(GIT_BUILTINS.trim().split(WHITESPACE_PATTERN))
const protectedBranches: readonly string[] = ['main', 'master']
const branchPrefixes: readonly string[] = ['refs/heads/', 'heads/']
const currentBranchNames: readonly string[] = ['HEAD', '@']
const prefixWords: readonly string[] = ['{', '!', 'if', 'then', 'else', 'elif', 'do', 'while', 'until']
const testWords: readonly string[] = ['[', '[[']
const SHELL_VALUED_FLAGS = 'oO'
const dataCommands: readonly string[] = [
  'cat',
  'tail',
  'head',
  'tee',
  'grep',
  'rg',
  'wc',
  'sort',
  'jq',
  'echo',
  'printf',
  'which',
  'whereis',
  'type',
]
const declarationCommands: readonly string[] = ['export', 'declare', 'typeset', 'local', 'readonly', 'env']
const gitInertVariables: readonly string[] = [
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_AUTHOR_DATE',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
  'GIT_COMMITTER_DATE',
  'GIT_CONFIG_NOSYSTEM',
]
const gitConfigRemovals: readonly string[] = ['GIT_CONFIG_GLOBAL=/dev/null', 'GIT_CONFIG_SYSTEM=/dev/null']
const gitPathOptions: readonly string[] = ['-C', '--git-dir', '--work-tree']
const nixShellVerbs: readonly string[] = ['develop', 'shell']
const nixCommandOptions: readonly string[] = ['--command', '-c']
const configOptions: readonly string[] = ['-c', CONFIG_ENVIRONMENT_OPTION]
const configWritingOptions: readonly string[] = [
  '--add',
  '--unset',
  '--unset-all',
  '--replace-all',
  '--rename-section',
  '--remove-section',
  '--edit',
  '-e',
]
const configReadingOptions: readonly string[] = [
  '--get',
  '--get-all',
  '--get-regexp',
  '--get-urlmatch',
  '--get-color',
  '--get-colorbool',
  '--list',
  '-l',
]
const configValuedOptions: readonly string[] = ['--file', '-f', '--blob', '--type', '--default', '--comment', '--value']
const configReadingVerbs: readonly string[] = ['get', 'list']
const configWritingVerbs: readonly string[] = ['unset', 'rename-section', 'remove-section', 'edit']
const configIdentityKeys: readonly string[] = ['user.name', 'user.email']
const forcingOptions: readonly string[] = ['-f', '--force', '--force-with-lease']
const deletingOptions: readonly string[] = ['-d', '--delete']
const everyBranchOptions: readonly string[] = ['--all', '--branches']

type OptionGrammar = {
  readonly flags: readonly string[]
  readonly valued: readonly string[]
  readonly isInterleaved: boolean
  readonly isAssigning: boolean
}

type Runner = { readonly grammar: OptionGrammar; readonly operandCount: number }

const runnerGrammar: OptionGrammar = { flags: [], valued: [], isInterleaved: false, isAssigning: false }
const runners: ReadonlyMap<string, Runner> = new Map([
  ['nohup', { grammar: runnerGrammar, operandCount: 0 }],
  ['exec', { grammar: { ...runnerGrammar, flags: ['-c', '-l'], valued: ['-a'] }, operandCount: 0 }],
  ['command', { grammar: { ...runnerGrammar, flags: ['-p', '-v', '-V'] }, operandCount: 0 }],
  ['nice', { grammar: { ...runnerGrammar, valued: ['-n', '--adjustment'] }, operandCount: 0 }],
  [
    'timeout',
    {
      grammar: {
        ...runnerGrammar,
        flags: ['-v', '--verbose', '--foreground', '--preserve-status'],
        valued: ['-s', '--signal', '-k', '--kill-after'],
      },
      operandCount: 1,
    },
  ],
  [
    'env',
    {
      grammar: {
        ...runnerGrammar,
        flags: ['-i', '--ignore-environment'],
        valued: ['-u', '--unset', '-C', '--chdir'],
        isAssigning: true,
      },
      operandCount: 0,
    },
  ],
])
const gitGlobalGrammar: OptionGrammar = {
  flags: [
    '-p',
    '-P',
    '--paginate',
    '--no-pager',
    '--bare',
    '--no-optional-locks',
    '--no-replace-objects',
    '--no-advice',
    '--literal-pathspecs',
    '--glob-pathspecs',
    '--noglob-pathspecs',
    '--icase-pathspecs',
    '-v',
    '--version',
    '-h',
    '--help',
    '--html-path',
    '--man-path',
    '--info-path',
  ],
  valued: ['-C', '--git-dir', '--work-tree', '--attr-source', ...configOptions],
  isInterleaved: false,
  isAssigning: false,
}
const pushGrammar: OptionGrammar = {
  flags: [
    ...forcingOptions,
    ...deletingOptions,
    ...everyBranchOptions,
    MIRROR_OPTION,
    PRUNE_OPTION,
    '--no-force-with-lease',
    '--force-if-includes',
    '--no-force-if-includes',
    '-u',
    '--set-upstream',
    '-n',
    '--dry-run',
    '-v',
    '--verbose',
    '-q',
    '--quiet',
    '--porcelain',
    '--progress',
    '--no-progress',
    '--verify',
    '--no-verify',
    '--tags',
    '--follow-tags',
    '--no-follow-tags',
    '--atomic',
    '--no-atomic',
    '--signed',
    '--no-signed',
    '--thin',
    '--no-thin',
    '-4',
    '--ipv4',
    '-6',
    '--ipv6',
  ],
  valued: ['-o', '--push-option', '--recurse-submodules'],
  isInterleaved: true,
  isAssigning: false,
}

const EvaluationKind = {
  options: 'options',
  always: 'always',
  shell: 'shell',
  sed: 'sed',
  awk: 'awk',
} as const

type Evaluation =
  | {
      readonly kind: typeof EvaluationKind.options
      readonly shortFlags: string
      readonly longOptions: readonly string[]
      readonly words: readonly string[]
    }
  | { readonly kind: typeof EvaluationKind.always }
  | { readonly kind: typeof EvaluationKind.shell }
  | { readonly kind: typeof EvaluationKind.sed }
  | { readonly kind: typeof EvaluationKind.awk }

type Evaluator = { readonly evaluation: Evaluation; readonly isStdinCode: boolean }

const optionsEvaluation = { kind: EvaluationKind.options, shortFlags: '', longOptions: [], words: [] } as const
const alwaysEvaluation: Evaluation = { kind: EvaluationKind.always }
const shellEvaluator: Evaluator = { evaluation: { kind: EvaluationKind.shell }, isStdinCode: true }
const commandRunnerEvaluator: Evaluator = { evaluation: alwaysEvaluation, isStdinCode: true }
const sedEvaluator: Evaluator = { evaluation: { kind: EvaluationKind.sed }, isStdinCode: false }
const awkEvaluator: Evaluator = { evaluation: { kind: EvaluationKind.awk }, isStdinCode: false }
const pythonEvaluator: Evaluator = { evaluation: { ...optionsEvaluation, shortFlags: 'c' }, isStdinCode: true }
const javascriptEvaluator: Evaluator = {
  evaluation: { ...optionsEvaluation, shortFlags: 'ep', longOptions: ['--eval', '--print'] },
  isStdinCode: true,
}
const programEvaluators: ReadonlyMap<string, Evaluator> = new Map([
  ['sh', shellEvaluator],
  [
    'su',
    {
      evaluation: { ...optionsEvaluation, shortFlags: 'c', longOptions: ['--command', '--session-command'] },
      isStdinCode: true,
    },
  ],
  ['script', { evaluation: { ...optionsEvaluation, shortFlags: 'c', longOptions: ['--command'] }, isStdinCode: true }],
  [
    'nix-shell',
    {
      evaluation: { ...optionsEvaluation, shortFlags: 'E', longOptions: ['--run', '--command', '--expr'] },
      isStdinCode: true,
    },
  ],
  ['flock', commandRunnerEvaluator],
  ['tmux', commandRunnerEvaluator],
  ['bash', shellEvaluator],
  ['zsh', shellEvaluator],
  ['dash', shellEvaluator],
  ['ksh', shellEvaluator],
  ['fish', shellEvaluator],
  ['eval', commandRunnerEvaluator],
  ['source', shellEvaluator],
  ['.', shellEvaluator],
  ['ssh', commandRunnerEvaluator],
  ['sudo', commandRunnerEvaluator],
  ['doas', commandRunnerEvaluator],
  ['watch', commandRunnerEvaluator],
  ['parallel', commandRunnerEvaluator],
  ['xargs', commandRunnerEvaluator],
  ['python', pythonEvaluator],
  ['python3', pythonEvaluator],
  ['node', javascriptEvaluator],
  ['bun', javascriptEvaluator],
  ['deno', { evaluation: { ...optionsEvaluation, words: ['eval'] }, isStdinCode: true }],
  ['perl', { evaluation: { ...optionsEvaluation, shortFlags: 'eE' }, isStdinCode: true }],
  ['ruby', { evaluation: { ...optionsEvaluation, shortFlags: 'e' }, isStdinCode: true }],
  ['find', { evaluation: { ...optionsEvaluation, words: ['-exec', '-execdir', '-ok', '-okdir'] }, isStdinCode: false }],
  ['man', { evaluation: { ...optionsEvaluation, shortFlags: 'PH', longOptions: ['--pager', '--html'] }, isStdinCode: false }],
  ['sed', sedEvaluator],
  ['gsed', sedEvaluator],
  ['awk', awkEvaluator],
  ['gawk', awkEvaluator],
  ['mawk', awkEvaluator],
  ['nawk', awkEvaluator],
])
const shellBuiltinEvaluators: readonly string[] = ['eval', 'source', '.']
const uploadPackEvaluator: Evaluator = {
  evaluation: { ...optionsEvaluation, longOptions: ['--upload-pack'] },
  isStdinCode: false,
}
const gitEvaluators: ReadonlyMap<string, Evaluator> = new Map([
  ['rebase', { evaluation: { ...optionsEvaluation, shortFlags: 'x', longOptions: ['--exec'] }, isStdinCode: false }],
  ['difftool', { evaluation: { ...optionsEvaluation, shortFlags: 'x', longOptions: ['--extcmd'] }, isStdinCode: false }],
  ['bisect', { evaluation: { ...optionsEvaluation, words: ['run'] }, isStdinCode: false }],
  ['filter-branch', { evaluation: alwaysEvaluation, isStdinCode: false }],
  ['submodule', { evaluation: { ...optionsEvaluation, words: ['foreach'] }, isStdinCode: false }],
  [
    'grep',
    { evaluation: { ...optionsEvaluation, shortFlags: 'O', longOptions: ['--open-files-in-pager'] }, isStdinCode: false },
  ],
  ['fetch', uploadPackEvaluator],
  ['pull', uploadPackEvaluator],
  ['ls-remote', uploadPackEvaluator],
  ['clone', { evaluation: { ...optionsEvaluation, shortFlags: 'u', longOptions: ['--upload-pack'] }, isStdinCode: false }],
  ['archive', { evaluation: { ...optionsEvaluation, longOptions: ['--exec'] }, isStdinCode: false }],
  ['fetch-pack', { evaluation: { ...optionsEvaluation, longOptions: ['--upload-pack', '--exec'] }, isStdinCode: false }],
])

export const PushVerdictKind = {
  clear: 'clear',
  refused: 'refused',
} as const
export type PushVerdictKind = (typeof PushVerdictKind)[keyof typeof PushVerdictKind]

type PushVerdictPayloads = {
  [PushVerdictKind.clear]: Record<never, never>
  [PushVerdictKind.refused]: { readonly reason: string }
}

type PushVerdictMember<K extends PushVerdictKind> = { readonly kind: K } & PushVerdictPayloads[K]

export type PushVerdict = { [K in PushVerdictKind]: PushVerdictMember<K> }[PushVerdictKind]

export const GuardFailureVerdictKind = {
  run: 'run',
  refused: 'refused',
} as const
export type GuardFailureVerdictKind = (typeof GuardFailureVerdictKind)[keyof typeof GuardFailureVerdictKind]

export type GuardFailureVerdict = { readonly kind: GuardFailureVerdictKind }

/**
 * Judges a Bash command: one that cannot push is clear, and one that can is clear only where every push in it
 * is read in literal words and neither force-updates nor deletes `main` or `master`.
 */
export function pushVerdict(command: string): PushVerdict {
  const reading = shellReading(command)
  const couldPush = isPushPossible(command)
  if (reading.kind === ShellReadingKind.unreadable) {
    if (couldPush) {
      return refusal(`it may push, and ${reading.reason}`)
    }
    return clearVerdict()
  }
  if (!isPushNamed(command)) {
    const isReachable = reading.segments.some((segment) => isPushReachable({ segment, couldPush }))
    if (!isReachable) {
      return clearVerdict()
    }
  }
  for (const segment of reading.segments) {
    assertCondition(segment.words.length > 0, 'a segment holds a word')
    const verdict = segmentVerdict({ segment, couldPush })
    if (verdict.kind === PushVerdictKind.refused) {
      return verdict
    }
  }
  return clearVerdict()
}

/** Judges whether a Bash command the guard failed to judge runs: only one that cannot push does. */
export function guardFailureVerdict(command: unknown) {
  if (typeof command === 'string') {
    if (!isPushPossible(command)) {
      const run: GuardFailureVerdict = { kind: GuardFailureVerdictKind.run }
      return run
    }
  }
  const refused: GuardFailureVerdict = { kind: GuardFailureVerdictKind.refused }
  return refused
}

function isPushPossible(command: string) {
  if (isPushNamed(command)) {
    return true
  }
  return GIT_WORD_PATTERN.test(command)
}

function isPushNamed(text: string) {
  const unquoted = text.replace(QUOTING_PATTERN, '')
  return unquoted.includes(PUSH_WORD)
}

function clearVerdict() {
  const clear: PushVerdict = { kind: PushVerdictKind.clear }
  return clear
}

function refusal(reason: string) {
  assertCondition(reason.length > 0, 'a refusal states its reason')
  const refused: PushVerdict = { kind: PushVerdictKind.refused, reason }
  return refused
}

function expandedWordVerdict(words: readonly ShellWord[]) {
  for (const word of words) {
    if (!word.isLiteral) {
      return refusal(`its word \`${word.text}\` is expanded by the shell, so what it runs cannot be read`)
    }
  }
  return clearVerdict()
}

function indirectionRefusal(name: string) {
  return refusal(`\`${name}\` runs commands this guard does not read`)
}

function isPushReachable(options: { readonly segment: ShellSegment; readonly couldPush: boolean }) {
  const words = options.segment.words
  const start = commandStart(words)
  switch (start.kind) {
    case StartKind.none:
      return false
    case StartKind.expanded:
      return options.couldPush
    case StartKind.refused:
      return true
    case StartKind.found:
      break
    default:
      start satisfies never
      return unreachable(start)
  }
  const call = gitCall({ words, index: start.index })
  switch (call.kind) {
    case GitCallKind.other:
    case GitCallKind.bare:
      return false
    case GitCallKind.refused:
      return true
    case GitCallKind.subcommand:
      if (!call.subcommand.isLiteral) {
        return true
      }
      return !isGitSubcommandKnown(call.subcommand.text)
    default:
      call satisfies never
      return unreachable(call)
  }
}

function isGitSubcommandKnown(subcommand: string) {
  if (gitBuiltins.has(subcommand)) {
    return true
  }
  return gitEvaluators.has(subcommand)
}

function segmentVerdict(options: { readonly segment: ShellSegment; readonly couldPush: boolean }): PushVerdict {
  const segment = options.segment
  const words = segment.words
  const start = commandStart(words)
  switch (start.kind) {
    case StartKind.none:
      return gitVariableVerdict(words)
    case StartKind.expanded:
      if (options.couldPush) {
        return refusal(start.reason)
      }
      return gitVariableVerdict(words)
    case StartKind.refused:
      return refusal(start.reason)
    case StartKind.found:
      break
    default:
      start satisfies never
      return unreachable(start)
  }
  const word = words[start.index]
  assertCondition(word !== undefined, 'a command word stands where the reading found it')
  assertCondition(word.isLiteral || testWords.includes(word.text), 'a found command word is literal or a test')
  const name = programName(word.text)
  let declared: readonly ShellWord[] = words.slice(0, start.index)
  if (declarationCommands.includes(name)) {
    declared = words
  }
  const variables = gitVariableVerdict(declared)
  if (variables.kind === PushVerdictKind.refused) {
    return variables
  }
  const operands = words.slice(start.index + 1)
  const evaluator = programEvaluators.get(name)
  if (evaluator !== undefined) {
    return evaluatorVerdict({ label: name, evaluator, operands, fed: fedText(segment) })
  }
  const call = gitCall({ words, index: start.index })
  switch (call.kind) {
    case GitCallKind.other:
      if (dataCommands.includes(name)) {
        return clearVerdict()
      }
      return unknownProgramVerdict({ name, operands, fed: fedText(segment) })
    case GitCallKind.bare:
      return clearVerdict()
    case GitCallKind.refused:
      return refusal(call.reason)
    case GitCallKind.subcommand:
      return gitVerdict({ call, fed: fedText(segment) })
    default:
      call satisfies never
      return unreachable(call)
  }
}

function gitVariableVerdict(words: readonly ShellWord[]) {
  for (const word of words) {
    const match = GIT_VARIABLE_PATTERN.exec(word.text)
    if (match !== null) {
      const variable = match[1]
      assertCondition(variable !== undefined, 'a git variable match captures its name')
      if (!gitInertVariables.includes(variable)) {
        if (!gitConfigRemovals.includes(word.text)) {
          return refusal(`it names a \`${GIT_ENVIRONMENT_PREFIX}\` environment variable, which can change what a push does`)
        }
      }
    }
  }
  return clearVerdict()
}

function fedText(segment: ShellSegment) {
  const texts: string[] = []
  for (const input of segment.inputs) {
    texts.push(input)
  }
  let sources = segment.pipeSources
  for (let length = 0; sources.length > 0; length += 1) {
    assertCondition(length < PIPELINE_LENGTH_MAX, 'a pipeline stays below its length bound')
    const source = sources[0]
    assertCondition(source !== undefined, 'a pipe has a source')
    assertCondition(sources.length === 1, 'a pipe has one source')
    texts.push(joinedText(source.words))
    for (const input of source.inputs) {
      texts.push(input)
    }
    sources = source.pipeSources
  }
  return texts.join('\n')
}

const EvaluationReadingKind = {
  evaluating: 'evaluating',
  inert: 'inert',
} as const

type EvaluationReading =
  | { readonly kind: typeof EvaluationReadingKind.evaluating; readonly words: readonly ShellWord[] }
  | { readonly kind: typeof EvaluationReadingKind.inert }

function evaluatorVerdict(options: {
  readonly label: string
  readonly evaluator: Evaluator
  readonly operands: readonly ShellWord[]
  readonly fed: string
}) {
  if (options.evaluator.isStdinCode) {
    if (isPushNamed(options.fed)) {
      return refusal(`\`${options.label}\` is fed text naming push`)
    }
  }
  const reading = evaluationReading({ evaluation: options.evaluator.evaluation, operands: options.operands })
  if (reading.kind === EvaluationReadingKind.inert) {
    return clearVerdict()
  }
  const expanded = expandedWordVerdict(reading.words)
  if (expanded.kind === PushVerdictKind.refused) {
    return expanded
  }
  const texts = Array.from(reading.words, wordText)
  texts.push(options.fed)
  if (isPushNamed(texts.join('\n'))) {
    return refusal(`\`${options.label}\` evaluates text naming push`)
  }
  return clearVerdict()
}

function evaluationReading(options: { readonly evaluation: Evaluation; readonly operands: readonly ShellWord[] }) {
  const evaluation = options.evaluation
  const operands = options.operands
  const texts = Array.from(operands, wordText)
  switch (evaluation.kind) {
    case EvaluationKind.always: {
      const evaluating: EvaluationReading = { kind: EvaluationReadingKind.evaluating, words: operands }
      return evaluating
    }
    case EvaluationKind.shell:
      return shellEvaluationReading(operands)
    case EvaluationKind.sed: {
      const reading = sedReading(texts)
      return filterEvaluationReading({ reading, operands })
    }
    case EvaluationKind.awk: {
      const reading = awkReading(texts)
      return filterEvaluationReading({ reading, operands })
    }
    case EvaluationKind.options:
      return optionEvaluationReading({ evaluation, operands })
    default:
      evaluation satisfies never
      return unreachable(evaluation)
  }
}

function optionEvaluationReading(options: {
  readonly evaluation: Extract<Evaluation, { readonly kind: typeof EvaluationKind.options }>
  readonly operands: readonly ShellWord[]
}): EvaluationReading {
  const evaluation = options.evaluation
  const operands = options.operands
  for (const [index, operand] of operands.entries()) {
    const text = operand.text
    if (evaluation.words.includes(text)) {
      return { kind: EvaluationReadingKind.evaluating, words: operands.slice(index + 1) }
    }
    if (!isOptionWord(text)) {
      continue
    }
    const following = operands.slice(index + 1, index + 2)
    if (text.startsWith(LONG_OPTION_PREFIX)) {
      const separatorIndex = text.indexOf(VALUE_SEPARATOR)
      const name = separatorIndex < 0 ? text : text.slice(0, separatorIndex)
      if (isLongOptionNamed({ name, candidates: evaluation.longOptions })) {
        if (separatorIndex < 0) {
          return { kind: EvaluationReadingKind.evaluating, words: following }
        }
        const value: ShellWord = {
          text: text.slice(separatorIndex + VALUE_SEPARATOR.length),
          isLiteral: operand.isLiteral,
          isOneField: operand.isOneField,
        }
        return { kind: EvaluationReadingKind.evaluating, words: [value] }
      }
      continue
    }
    const letters = Array.from(text.slice(OPTION_PREFIX.length))
    for (const [letterIndex, letter] of letters.entries()) {
      if (evaluation.shortFlags.includes(letter)) {
        const attached = letters.slice(letterIndex + 1).join('')
        if (attached === '') {
          return { kind: EvaluationReadingKind.evaluating, words: following }
        }
        const value: ShellWord = { text: attached, isLiteral: operand.isLiteral, isOneField: operand.isOneField }
        return { kind: EvaluationReadingKind.evaluating, words: [value] }
      }
    }
  }
  return { kind: EvaluationReadingKind.inert }
}

function filterEvaluationReading(options: {
  readonly reading: FilterReading
  readonly operands: readonly ShellWord[]
}): EvaluationReading {
  const reading = options.reading
  switch (reading.kind) {
    case FilterReadingKind.inert:
      return { kind: EvaluationReadingKind.inert }
    case FilterReadingKind.executing: {
      const words: ShellWord[] = []
      for (const programIndex of reading.programIndexes) {
        const word = options.operands[programIndex]
        assertCondition(word !== undefined, 'a program index names an operand')
        words.push(word)
      }
      return { kind: EvaluationReadingKind.evaluating, words }
    }
    default:
      reading satisfies never
      return unreachable(reading)
  }
}

function isLongOptionNamed(options: { readonly name: string; readonly candidates: readonly string[] }) {
  if (options.name.length < LONG_OPTION_ABBREVIATION_LENGTH_MIN) {
    return false
  }
  for (const candidate of options.candidates) {
    if (candidate.startsWith(options.name)) {
      return true
    }
  }
  return false
}

function shellEvaluationReading(operands: readonly ShellWord[]): EvaluationReading {
  let index = 0
  while (index < operands.length) {
    const operand = operands[index]
    assertCondition(operand !== undefined, 'an operand stands at every index below the length')
    const text = operand.text
    const isOption = isOptionWord(text) || text.startsWith(SHELL_OPTION_UNSET_PREFIX)
    if (!isOption) {
      break
    }
    if (!text.startsWith(LONG_OPTION_PREFIX)) {
      if (text.slice(OPTION_PREFIX.length).includes(SHELL_COMMAND_FLAG)) {
        return { kind: EvaluationReadingKind.evaluating, words: operands.slice(index + 1) }
      }
      if (SHELL_VALUED_FLAGS.includes(text.slice(-1))) {
        index += 2
        continue
      }
    }
    index += 1
  }
  return { kind: EvaluationReadingKind.evaluating, words: [] }
}

function isUnassigning(word: ShellWord) {
  return !ASSIGNMENT_PATTERN.test(word.text)
}

function joinedText(words: readonly ShellWord[]) {
  const texts = Array.from(words, wordText)
  return texts.join(' ')
}

function wordText(word: ShellWord) {
  return word.text
}

function unknownProgramVerdict(options: {
  readonly name: string
  readonly operands: readonly ShellWord[]
  readonly fed: string
}) {
  assertCondition(!programEvaluators.has(options.name), 'an unknown program is no evaluator')
  assertCondition(!dataCommands.includes(options.name), 'an unknown program is no data command')
  const hidden = hiddenGitVerdict({ name: options.name, words: options.operands })
  if (hidden.kind === PushVerdictKind.refused) {
    return hidden
  }
  for (const [index, word] of options.operands.entries()) {
    const label = programName(word.text)
    if (shellBuiltinEvaluators.includes(label)) {
      continue
    }
    const evaluator = programEvaluators.get(label)
    if (evaluator === undefined) {
      continue
    }
    const operands = options.operands.slice(index + 1)
    const verdict = evaluatorVerdict({ label, evaluator, operands, fed: options.fed })
    if (verdict.kind === PushVerdictKind.refused) {
      return verdict
    }
  }
  return clearVerdict()
}

function hiddenGitVerdict(options: { readonly name: string; readonly words: readonly ShellWord[] }) {
  for (const word of options.words) {
    if (word.isLiteral) {
      const name = programName(word.text)
      if (name === GIT_PROGRAM || name.startsWith(GIT_DASHED_PREFIX)) {
        return indirectionRefusal(options.name)
      }
    }
  }
  return clearVerdict()
}

const StartKind = {
  expanded: 'expanded',
  found: 'found',
  none: 'none',
  refused: 'refused',
} as const

type Start =
  | { readonly kind: typeof StartKind.expanded; readonly reason: string }
  | { readonly kind: typeof StartKind.found; readonly index: number }
  | { readonly kind: typeof StartKind.none }
  | { readonly kind: typeof StartKind.refused; readonly reason: string }

function commandStart(words: readonly ShellWord[]): Start {
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    if (ASSIGNMENT_PATTERN.test(word.text)) {
      index += 1
      continue
    }
    if (testWords.includes(word.text)) {
      return { kind: StartKind.found, index }
    }
    const expanded = expandedWordVerdict([word])
    if (expanded.kind === PushVerdictKind.refused) {
      return { kind: StartKind.expanded, reason: expanded.reason }
    }
    if (prefixWords.includes(word.text)) {
      index += 1
      continue
    }
    const name = programName(word.text)
    let commandIndex = index
    const runner = runners.get(name)
    if (runner !== undefined) {
      const reading = optionReading({ words, start: index + 1, grammar: runner.grammar, owner: name })
      if (reading.kind === OptionReadingKind.refused) {
        return { kind: StartKind.refused, reason: reading.reason }
      }
      commandIndex = reading.end + runner.operandCount
    }
    if (name === NIX_PROGRAM) {
      commandIndex = nixCommandIndex({ words, index })
    }
    if (commandIndex === index) {
      return { kind: StartKind.found, index }
    }
    assertCondition(commandIndex > index, 'a runner moves the reading forward')
    const skippedWords = words.slice(index + 1, commandIndex)
    const skippedOptions = skippedWords.filter(isUnassigning)
    const skipped = expandedWordVerdict(skippedOptions)
    if (skipped.kind === PushVerdictKind.refused) {
      return { kind: StartKind.refused, reason: skipped.reason }
    }
    index = commandIndex
  }
  return { kind: StartKind.none }
}

function nixCommandIndex(options: { readonly words: readonly ShellWord[]; readonly index: number }) {
  let isShellVerbSeen = false
  for (let position = options.index + 1; position < options.words.length; position += 1) {
    const word = options.words[position]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    if (nixShellVerbs.includes(word.text)) {
      isShellVerbSeen = true
      continue
    }
    if (isShellVerbSeen) {
      if (nixCommandOptions.includes(word.text)) {
        return position + 1
      }
    }
  }
  return options.index
}

const OptionReadingKind = {
  read: 'read',
  refused: 'refused',
} as const

type OptionReading =
  | {
      readonly kind: typeof OptionReadingKind.read
      readonly names: readonly string[]
      readonly operands: readonly ShellWord[]
      readonly end: number
    }
  | { readonly kind: typeof OptionReadingKind.refused; readonly reason: string }

function isOptionWord(text: string) {
  if (!text.startsWith(OPTION_PREFIX)) {
    return false
  }
  return text.length > OPTION_PREFIX.length
}

function optionReading(options: {
  readonly words: readonly ShellWord[]
  readonly start: number
  readonly grammar: OptionGrammar
  readonly owner: string
}): OptionReading {
  const words = options.words
  const grammar = options.grammar
  const names: string[] = []
  const operands: ShellWord[] = []
  let isOptionEnded = false
  let index = options.start
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    if (isOptionEnded || !isOptionWord(word.text)) {
      if (grammar.isAssigning) {
        if (ASSIGNMENT_PATTERN.test(word.text)) {
          index += 1
          continue
        }
      }
      if (!grammar.isInterleaved) {
        break
      }
      operands.push(word)
      index += 1
      continue
    }
    index += 1
    if (word.text === OPTION_END) {
      if (!grammar.isInterleaved) {
        break
      }
      isOptionEnded = true
      continue
    }
    const parsed = parsedOption({ text: word.text, grammar })
    if (parsed.kind === ParsedOptionKind.unknown) {
      return { kind: OptionReadingKind.refused, reason: `\`${options.owner} ${parsed.name}\` is an option this guard does not read` }
    }
    for (const name of parsed.names) {
      names.push(name)
    }
    if (parsed.isValueNext) {
      index += 1
    }
  }
  return { kind: OptionReadingKind.read, names, operands, end: Math.min(index, words.length) }
}

const ParsedOptionKind = {
  known: 'known',
  unknown: 'unknown',
} as const

type ParsedOption =
  | { readonly kind: typeof ParsedOptionKind.known; readonly names: readonly string[]; readonly isValueNext: boolean }
  | { readonly kind: typeof ParsedOptionKind.unknown; readonly name: string }

function parsedOption(options: { readonly text: string; readonly grammar: OptionGrammar }): ParsedOption {
  const text = options.text
  const grammar = options.grammar
  if (text.startsWith(LONG_OPTION_PREFIX)) {
    const separatorIndex = text.indexOf(VALUE_SEPARATOR)
    let name = text
    if (separatorIndex >= 0) {
      name = text.slice(0, separatorIndex)
    }
    if (grammar.valued.includes(name)) {
      return { kind: ParsedOptionKind.known, names: [name], isValueNext: separatorIndex < 0 }
    }
    if (grammar.flags.includes(name)) {
      return { kind: ParsedOptionKind.known, names: [name], isValueNext: false }
    }
    return { kind: ParsedOptionKind.unknown, name }
  }
  const flags = Array.from(text.slice(OPTION_PREFIX.length))
  const names: string[] = []
  for (const [flagIndex, flag] of flags.entries()) {
    const name = `${OPTION_PREFIX}${flag}`
    names.push(name)
    if (grammar.valued.includes(name)) {
      return { kind: ParsedOptionKind.known, names, isValueNext: flagIndex === flags.length - 1 }
    }
    if (!grammar.flags.includes(name)) {
      return { kind: ParsedOptionKind.unknown, name }
    }
  }
  return { kind: ParsedOptionKind.known, names, isValueNext: false }
}

const GitCallKind = {
  other: 'other',
  bare: 'bare',
  refused: 'refused',
  subcommand: 'subcommand',
} as const

type GitSubcommand = {
  readonly kind: typeof GitCallKind.subcommand
  readonly globals: readonly string[]
  readonly globalWords: readonly ShellWord[]
  readonly subcommand: ShellWord
  readonly rest: readonly ShellWord[]
}

type GitCall =
  | { readonly kind: typeof GitCallKind.other }
  | { readonly kind: typeof GitCallKind.bare }
  | { readonly kind: typeof GitCallKind.refused; readonly reason: string }
  | GitSubcommand

function gitCall(options: { readonly words: readonly ShellWord[]; readonly index: number }): GitCall {
  const words = options.words
  const word = words[options.index]
  assertCondition(word !== undefined, 'a command word stands at the index')
  const name = programName(word.text)
  if (name.startsWith(GIT_DASHED_PREFIX)) {
    const subcommand: ShellWord = { text: name.slice(GIT_DASHED_PREFIX.length), isLiteral: true, isOneField: true }
    return { kind: GitCallKind.subcommand, globals: [], globalWords: [], subcommand, rest: words.slice(options.index + 1) }
  }
  if (name !== GIT_PROGRAM) {
    return { kind: GitCallKind.other }
  }
  const reading = optionReading({ words, start: options.index + 1, grammar: gitGlobalGrammar, owner: GIT_PROGRAM })
  if (reading.kind === OptionReadingKind.refused) {
    return { kind: GitCallKind.refused, reason: reading.reason }
  }
  const globalWords = words.slice(options.index + 1, reading.end)
  const expanded = globalExpansionVerdict(globalWords)
  if (expanded.kind === PushVerdictKind.refused) {
    return { kind: GitCallKind.refused, reason: expanded.reason }
  }
  const subcommand = words[reading.end]
  if (subcommand === undefined) {
    return { kind: GitCallKind.bare }
  }
  return {
    kind: GitCallKind.subcommand,
    globals: reading.names,
    globalWords,
    subcommand,
    rest: words.slice(reading.end + 1),
  }
}

function gitVerdict(options: { readonly call: GitSubcommand; readonly fed: string }) {
  const call = options.call
  const configured = configOptionVerdict(call)
  if (configured.kind === PushVerdictKind.refused) {
    return configured
  }
  const expanded = expandedWordVerdict([call.subcommand])
  if (expanded.kind === PushVerdictKind.refused) {
    return expanded
  }
  const subcommand = call.subcommand.text
  if (subcommand === PUSH_WORD) {
    return gitPushVerdict(call.rest)
  }
  if (subcommand === CONFIG_WORD) {
    return configVerdict(call.rest)
  }
  const evaluator = gitEvaluators.get(subcommand)
  if (evaluator !== undefined) {
    return evaluatorVerdict({ label: `git ${subcommand}`, evaluator, operands: call.rest, fed: options.fed })
  }
  if (gitBuiltins.has(subcommand)) {
    return clearVerdict()
  }
  return refusal(`\`git ${subcommand}\` is not a git builtin, so what it runs cannot be read`)
}

function globalExpansionVerdict(words: readonly ShellWord[]) {
  for (const [index, word] of words.entries()) {
    if (word.isLiteral) {
      continue
    }
    const previous = words[index - 1]
    let isPathValue = false
    if (previous !== undefined) {
      isPathValue = gitPathOptions.includes(previous.text)
    }
    if (!isPathValue) {
      return expandedWordVerdict([word])
    }
    if (!word.isOneField) {
      return expandedWordVerdict([word])
    }
  }
  return clearVerdict()
}

function configOptionVerdict(call: GitSubcommand) {
  let configName = ''
  for (const name of call.globals) {
    if (name === CONFIG_ENVIRONMENT_OPTION) {
      return configOptionRefusal(name)
    }
    if (configOptions.includes(name)) {
      configName = name
    }
  }
  if (configName === '') {
    return clearVerdict()
  }
  const subcommand = call.subcommand.text
  if (subcommand === PUSH_WORD) {
    return configOptionRefusal(configName)
  }
  if (!call.subcommand.isLiteral) {
    return configOptionRefusal(configName)
  }
  if (!isGitSubcommandKnown(subcommand)) {
    return configOptionRefusal(configName)
  }
  if (isPushNamed(joinedText(call.globalWords))) {
    return configOptionRefusal(configName)
  }
  return clearVerdict()
}

function configOptionRefusal(name: string) {
  return refusal(`\`git ${name}\` sets git configuration, which can change what a push does`)
}

function configVerdict(words: readonly ShellWord[]) {
  const operands: ShellWord[] = []
  let index = 0
  while (index < words.length) {
    const word = words[index]
    assertCondition(word !== undefined, 'a word stands at every index below the length')
    index += 1
    if (!isOptionWord(word.text)) {
      operands.push(word)
      continue
    }
    const separatorIndex = word.text.indexOf(VALUE_SEPARATOR)
    const name = separatorIndex < 0 ? word.text : word.text.slice(0, separatorIndex)
    if (configWritingOptions.includes(name)) {
      return refusal(CONFIG_REASON)
    }
    if (configReadingOptions.includes(name)) {
      return clearVerdict()
    }
    if (configValuedOptions.includes(name)) {
      if (separatorIndex < 0) {
        index += 1
      }
    }
  }
  return configOperandVerdict(operands)
}

function configOperandVerdict(operands: readonly ShellWord[]) {
  const verb = operands[0]
  if (verb === undefined) {
    return clearVerdict()
  }
  if (!verb.isLiteral) {
    return refusal(CONFIG_REASON)
  }
  if (configReadingVerbs.includes(verb.text)) {
    return clearVerdict()
  }
  if (configWritingVerbs.includes(verb.text)) {
    return refusal(CONFIG_REASON)
  }
  let keyIndex = 0
  if (verb.text === CONFIG_SET_VERB) {
    keyIndex = 1
  }
  const key = operands[keyIndex]
  const valueCount = operands.length - keyIndex - 1
  if (key === undefined) {
    return clearVerdict()
  }
  if (valueCount <= 0) {
    return clearVerdict()
  }
  if (!key.isLiteral) {
    return refusal(CONFIG_REASON)
  }
  if (configIdentityKeys.includes(key.text.toLowerCase())) {
    return clearVerdict()
  }
  return refusal(CONFIG_REASON)
}

type PushReading = {
  readonly isForced: boolean
  readonly isDeleting: boolean
  readonly isMirror: boolean
  readonly isEveryBranch: boolean
  readonly isPruning: boolean
  readonly refspecs: readonly string[]
}

function gitPushVerdict(words: readonly ShellWord[]) {
  const expanded = expandedWordVerdict(words)
  if (expanded.kind === PushVerdictKind.refused) {
    return expanded
  }
  const reading = optionReading({ words, start: 0, grammar: pushGrammar, owner: 'git push' })
  if (reading.kind === OptionReadingKind.refused) {
    return refusal(reading.reason)
  }
  const names = reading.names
  const refspecWords = reading.operands.slice(1)
  const push: PushReading = {
    isForced: isAnyNamed({ names, candidates: forcingOptions }),
    isDeleting: isAnyNamed({ names, candidates: deletingOptions }),
    isMirror: names.includes(MIRROR_OPTION),
    isEveryBranch: isAnyNamed({ names, candidates: everyBranchOptions }),
    isPruning: names.includes(PRUNE_OPTION),
    refspecs: Array.from(refspecWords, wordText),
  }
  return pushTargetVerdict(push)
}

function isAnyNamed(options: { readonly names: readonly string[]; readonly candidates: readonly string[] }) {
  for (const name of options.names) {
    if (options.candidates.includes(name)) {
      return true
    }
  }
  return false
}

function pushTargetVerdict(push: PushReading) {
  if (push.isMirror) {
    return refusal('`--mirror` force-updates and deletes every branch on the remote, main and master included')
  }
  if (push.isEveryBranch) {
    if (push.isForced) {
      return refusal('it forces every branch on the remote, main and master included')
    }
    if (push.isPruning) {
      return refusal('it prunes every branch on the remote, main and master included')
    }
  }
  if (push.refspecs.length === 0) {
    const isTargetRewritten = push.isForced || push.isDeleting || push.isPruning
    if (isTargetRewritten) {
      return refusal('it forces, deletes, or prunes with no refspec, so configuration chooses the branches it rewrites')
    }
    return clearVerdict()
  }
  for (const refspec of push.refspecs) {
    const verdict = refspecVerdict({ refspec, push })
    if (verdict.kind === PushVerdictKind.refused) {
      return verdict
    }
  }
  return clearVerdict()
}

function refspecVerdict(options: { readonly refspec: string; readonly push: PushReading }) {
  const text = options.refspec
  const isPlusForced = text.startsWith(FORCE_PREFIX)
  let body = text
  if (isPlusForced) {
    body = text.slice(FORCE_PREFIX.length)
  }
  const separatorIndex = body.indexOf(REFSPEC_SEPARATOR)
  const isSeparated = separatorIndex >= 0
  let source = body
  let destination = body
  if (isSeparated) {
    source = body.slice(0, separatorIndex)
    destination = body.slice(separatorIndex + REFSPEC_SEPARATOR.length)
  }
  if (destination === '') {
    destination = source
  }
  let isDeleting = options.push.isDeleting
  if (isSeparated) {
    if (source === '') {
      isDeleting = true
    }
  }
  const isPattern = destination.includes(PATTERN_CHARACTER)
  let isPrunedPattern = false
  if (options.push.isPruning) {
    isPrunedPattern = isPattern
  }
  const isTargetRewritten = options.push.isForced || isPlusForced || isDeleting || isPrunedPattern
  if (!isTargetRewritten) {
    return clearVerdict()
  }
  if (isPattern) {
    return refusal(`its refspec \`${text}\` is a pattern that reaches main and master`)
  }
  if (!isSeparated) {
    if (currentBranchNames.includes(source)) {
      return refusal(`its refspec \`${text}\` targets the current branch, which the command does not show`)
    }
  }
  const branch = branchName(destination)
  if (!protectedBranches.includes(branch)) {
    return clearVerdict()
  }
  if (isDeleting) {
    return refusal(`it deletes \`${branch}\` through \`${text}\``)
  }
  return refusal(`it force-updates \`${branch}\` through \`${text}\``)
}

function branchName(destination: string) {
  for (const prefix of branchPrefixes) {
    if (destination.startsWith(prefix)) {
      return destination.slice(prefix.length)
    }
  }
  return destination
}
