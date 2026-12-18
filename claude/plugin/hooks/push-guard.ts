import { assertCondition, unreachable } from './assert'
import type { OptionItem, OptionTable } from './command-options'
import {
  dashPrefixes,
  OptionEndKind,
  OptionItemKind,
  OptionValueKind,
  optionReading,
  optionTable,
} from './command-options'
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
const CONFIG_OWNER = 'git config'
const POSIX_FLAG_LETTERS = 'abCefhimnuvxcs'
const BASH_FLAG_LETTERS = 'abefhkmnptuvxBCEHPTilrsDc'
const DASH_FLAG_LETTERS = 'aCefnuvxIimqVEbcsl'
const ZSH_FLAG_LETTERS = '0123456789BCDEFGHIJKLMNOPQRSTUVWXYZaefghiklmnprstuvwxyc'
const KSH_FLAG_LETTERS = 'cilrsDEabefhkmnptuvxBCGH'
const QUOTING_PATTERN = /['"\\]/g
const ASSIGNMENT_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/
const WHITESPACE_PATTERN = /\s+/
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
const signPrefixes: readonly string[] = ['-', '+']
const shellCommandOptions: readonly string[] = ['-c', '+c']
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
const configReadingVerbs: readonly string[] = ['get', 'list']
const configTable = optionTable({
  flags: [
    ...configWritingOptions,
    ...configReadingOptions,
    '-h',
    '--global',
    '--no-global',
    '--system',
    '--no-system',
    '--local',
    '--no-local',
    '--worktree',
    '--no-worktree',
    '--no-file',
    '--no-blob',
    '--no-type',
    '--bool',
    '--int',
    '--bool-or-int',
    '--bool-or-str',
    '--path',
    '--expiry-date',
    '-z',
    '--null',
    '--no-null',
    '--name-only',
    '--no-name-only',
    '--show-names',
    '--no-show-names',
    '--show-origin',
    '--no-show-origin',
    '--show-scope',
    '--no-show-scope',
    '--includes',
    '--no-includes',
    '--all',
    '--no-all',
    '--append',
    '--no-append',
    '--regexp',
    '--no-regexp',
    '--fixed-value',
    '--no-fixed-value',
    '--no-default',
    '--no-comment',
    '--no-value',
    '--no-url',
  ],
  required: ['-f', '--file', '--blob', '-t', '--type', '--default', '--comment', '--value', '--url'],
  optional: [],
  ending: [],
  prefixes: dashPrefixes,
  isInterleaved: true,
})
const configWritingVerbs: readonly string[] = ['unset', 'rename-section', 'remove-section', 'edit']
const configIdentityKeys: readonly string[] = ['user.name', 'user.email']
const forcingOptions: readonly string[] = ['-f', '--force', '--force-with-lease']
const deletingOptions: readonly string[] = ['-d', '--delete']
const everyBranchOptions: readonly string[] = ['--all', '--branches']

type Runner = { readonly table: OptionTable; readonly operandCount: number }

const runners: ReadonlyMap<string, Runner> = new Map([
  [
    'nohup',
    {
      table: optionTable({ flags: [], required: [], optional: [], ending: [], prefixes: dashPrefixes, isInterleaved: false }),
      operandCount: 0,
    },
  ],
  [
    'exec',
    {
      table: optionTable({
        flags: ['-c', '-l'],
        required: ['-a'],
        optional: [],
        ending: [],
        prefixes: dashPrefixes,
        isInterleaved: false,
      }),
      operandCount: 0,
    },
  ],
  [
    'command',
    {
      table: optionTable({
        flags: ['-p', '-v', '-V'],
        required: [],
        optional: [],
        ending: [],
        prefixes: dashPrefixes,
        isInterleaved: false,
      }),
      operandCount: 0,
    },
  ],
  [
    'nice',
    {
      table: optionTable({
        flags: [],
        required: ['-n', '--adjustment'],
        optional: [],
        ending: [],
        prefixes: dashPrefixes,
        isInterleaved: false,
      }),
      operandCount: 0,
    },
  ],
  [
    'timeout',
    {
      table: optionTable({
        flags: ['-v', '--verbose', '--foreground', '--preserve-status'],
        required: ['-s', '--signal', '-k', '--kill-after'],
        optional: [],
        ending: [],
        prefixes: dashPrefixes,
        isInterleaved: false,
      }),
      operandCount: 1,
    },
  ],
  [
    'env',
    {
      table: optionTable({
        flags: ['-i', '--ignore-environment'],
        required: ['-u', '--unset', '-C', '--chdir'],
        optional: [],
        ending: [],
        prefixes: dashPrefixes,
        isInterleaved: false,
      }),
      operandCount: 0,
    },
  ],
])
const gitGlobalTable = optionTable({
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
  required: ['-C', '--git-dir', '--work-tree', '--attr-source', ...configOptions],
  optional: [],
  ending: [],
  prefixes: dashPrefixes,
  isInterleaved: false,
})
const pushTable = optionTable({
  flags: [
    '-f',
    '--force',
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
    '--no-signed',
    '--thin',
    '--no-thin',
    '-4',
    '--ipv4',
    '-6',
    '--ipv6',
  ],
  required: ['-o', '--push-option', '--recurse-submodules'],
  optional: ['--force-with-lease', '--signed'],
  ending: [],
  prefixes: dashPrefixes,
  isInterleaved: true,
})

const EvaluationKind = {
  options: 'options',
  words: 'words',
  always: 'always',
  shell: 'shell',
  sed: 'sed',
  awk: 'awk',
} as const

type Evaluation =
  | {
      readonly kind: typeof EvaluationKind.options
      readonly table: OptionTable
      readonly evaluating: readonly string[]
    }
  | { readonly kind: typeof EvaluationKind.words; readonly words: readonly string[] }
  | { readonly kind: typeof EvaluationKind.always }
  | { readonly kind: typeof EvaluationKind.shell; readonly table: OptionTable; readonly evaluating: readonly string[] }
  | { readonly kind: typeof EvaluationKind.sed }
  | { readonly kind: typeof EvaluationKind.awk }

type Evaluator = { readonly evaluation: Evaluation; readonly isStdinCode: boolean }

const alwaysEvaluation: Evaluation = { kind: EvaluationKind.always }
const shEvaluator: Evaluator = {
  evaluation: {
    kind: EvaluationKind.shell,
    table: optionTable({
      flags: signedOptionNames(POSIX_FLAG_LETTERS),
      required: signedOptionNames('o'),
      optional: [],
      ending: [],
      prefixes: signPrefixes,
      isInterleaved: false,
    }),
    evaluating: shellCommandOptions,
  },
  isStdinCode: true,
}
const bashEvaluator: Evaluator = {
  evaluation: {
    kind: EvaluationKind.shell,
    table: optionTable({
      flags: [
        ...signedOptionNames(BASH_FLAG_LETTERS),
        '--debug',
        '--debugger',
        '--dump-po-strings',
        '--dump-strings',
        '--help',
        '--login',
        '--noediting',
        '--noprofile',
        '--norc',
        '--posix',
        '--pretty-print',
        '--restricted',
        '--verbose',
        '--version',
      ],
      required: [...signedOptionNames('oO'), '--init-file', '--rcfile'],
      optional: [],
      ending: [],
      prefixes: signPrefixes,
      isInterleaved: false,
    }),
    evaluating: shellCommandOptions,
  },
  isStdinCode: true,
}
const dashEvaluator: Evaluator = {
  evaluation: {
    kind: EvaluationKind.shell,
    table: optionTable({
      flags: signedOptionNames(DASH_FLAG_LETTERS),
      required: signedOptionNames('o'),
      optional: [],
      ending: [],
      prefixes: signPrefixes,
      isInterleaved: false,
    }),
    evaluating: shellCommandOptions,
  },
  isStdinCode: true,
}
const zshEvaluator: Evaluator = {
  evaluation: {
    kind: EvaluationKind.shell,
    table: optionTable({
      flags: [...signedOptionNames(ZSH_FLAG_LETTERS), '--help', '--version'],
      required: [...signedOptionNames('o'), '--emulate'],
      optional: [],
      ending: [],
      prefixes: signPrefixes,
      isInterleaved: false,
    }),
    evaluating: shellCommandOptions,
  },
  isStdinCode: true,
}
const kshEvaluator: Evaluator = {
  evaluation: {
    kind: EvaluationKind.shell,
    table: optionTable({
      flags: signedOptionNames(KSH_FLAG_LETTERS),
      required: [...signedOptionNames('o'), '-R', '-T'],
      optional: [],
      ending: [],
      prefixes: signPrefixes,
      isInterleaved: false,
    }),
    evaluating: shellCommandOptions,
  },
  isStdinCode: true,
}
const fishEvaluator: Evaluator = {
  evaluation: {
    kind: EvaluationKind.shell,
    table: optionTable({
      flags: [
        '-i',
        '--interactive',
        '-l',
        '--login',
        '-N',
        '--no-config',
        '-n',
        '--no-execute',
        '-P',
        '--private',
        '--print-rusage-self',
        '--print-debug-categories',
        '-v',
        '--version',
        '-h',
        '--help',
      ],
      required: [
        '-c',
        '--command',
        '-C',
        '--init-command',
        '-d',
        '--debug',
        '-o',
        '--debug-output',
        '-p',
        '--profile',
        '--profile-startup',
        '-f',
        '--features',
      ],
      optional: [],
      ending: [],
      prefixes: dashPrefixes,
      isInterleaved: false,
    }),
    evaluating: ['-c', '--command', '-C', '--init-command'],
  },
  isStdinCode: true,
}
const sourceEvaluator: Evaluator = {
  evaluation: {
    kind: EvaluationKind.shell,
    table: optionTable({ flags: [], required: ['-p'], optional: [], ending: [], prefixes: dashPrefixes, isInterleaved: false }),
    evaluating: [],
  },
  isStdinCode: true,
}
const commandRunnerEvaluator: Evaluator = { evaluation: alwaysEvaluation, isStdinCode: true }
const sedEvaluator: Evaluator = { evaluation: { kind: EvaluationKind.sed }, isStdinCode: false }
const awkEvaluator: Evaluator = { evaluation: { kind: EvaluationKind.awk }, isStdinCode: false }
const pythonEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-b',
      '-B',
      '-d',
      '-E',
      '-h',
      '-?',
      '--help',
      '--help-env',
      '--help-xoptions',
      '--help-all',
      '-i',
      '-I',
      '-O',
      '-P',
      '-q',
      '-s',
      '-S',
      '-u',
      '-v',
      '-V',
      '--version',
      '-x',
    ],
    required: ['-c', '-m', '-W', '-X', '--check-hash-based-pycs'],
    optional: [],
    ending: ['-c', '-m'],
    prefixes: dashPrefixes,
    isInterleaved: false,
  }),
  evaluating: ['-c'],
}
const pythonEvaluator: Evaluator = { evaluation: pythonEvaluation, isStdinCode: true }
const nodeEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-i',
      '--interactive',
      '-c',
      '--check',
      '-v',
      '--version',
      '-h',
      '--help',
      '--watch',
      '--test',
      '--enable-source-maps',
      '--no-warnings',
      '--no-deprecation',
      '--trace-warnings',
      '--trace-deprecation',
      '--expose-gc',
      '--experimental-strip-types',
      '--experimental-vm-modules',
      '--preserve-symlinks',
      '--abort-on-uncaught-exception',
    ],
    required: [
      '-e',
      '--eval',
      '-p',
      '--print',
      '-r',
      '--require',
      '-C',
      '--conditions',
      '--import',
      '--input-type',
      '--loader',
      '--experimental-loader',
      '--env-file',
      '--max-old-space-size',
      '--stack-size',
      '--title',
      '--unhandled-rejections',
    ],
    optional: ['--inspect', '--inspect-brk', '--inspect-wait'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: false,
  }),
  evaluating: ['-e', '--eval', '-p', '--print'],
}
const bunEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: ['-b', '--bun', '--watch', '--hot', '--smol', '--silent', '-v', '--version', '-h', '--help', '--revision', '-i'],
    required: ['-e', '--eval', '-p', '--print', '-r', '--preload', '--cwd', '--env-file', '-c', '--config', '--install'],
    optional: ['--inspect', '--inspect-brk', '--inspect-wait'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: false,
  }),
  evaluating: ['-e', '--eval', '-p', '--print'],
}
const perlEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-0',
      '-a',
      '-C',
      '-c',
      '-d',
      '-D',
      '-f',
      '-F',
      '-g',
      '-h',
      '-i',
      '-l',
      '-m',
      '-M',
      '-n',
      '-p',
      '-s',
      '-S',
      '-t',
      '-T',
      '-u',
      '-U',
      '-v',
      '-V',
      '-w',
      '-W',
      '-x',
      '-X',
    ],
    required: ['-e', '-E', '-I'],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: false,
  }),
  evaluating: ['-e', '-E'],
}
const rubyEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-0',
      '-a',
      '-c',
      '-d',
      '--debug',
      '-F',
      '-h',
      '--help',
      '-i',
      '-l',
      '-n',
      '-p',
      '-s',
      '-S',
      '-v',
      '--verbose',
      '--version',
      '--copyright',
      '-w',
      '-W',
      '-x',
      '--yjit',
      '--jit',
    ],
    required: [
      '-e',
      '-E',
      '--encoding',
      '-C',
      '-I',
      '-r',
      '--disable',
      '--enable',
      '--external-encoding',
      '--internal-encoding',
      '--backtrace-limit',
      '--dump',
    ],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: false,
  }),
  evaluating: ['-e'],
}
const suEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: ['-f', '--fast', '-l', '--login', '-m', '-p', '--preserve-environment', '-P', '--pty', '-h', '--help', '-V', '--version'],
    required: ['-c', '--command', '--session-command', '-g', '--group', '-G', '--supp-group', '-s', '--shell', '-w', '--whitelist-environment'],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['-c', '--command', '--session-command'],
}
const scriptEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: ['-a', '--append', '-e', '--return', '-f', '--flush', '--force', '-q', '--quiet', '-h', '--help', '-V', '--version'],
    required: [
      '-c',
      '--command',
      '-I',
      '--log-in',
      '-O',
      '--log-out',
      '-B',
      '--log-io',
      '-T',
      '--log-timing',
      '-m',
      '--logging-format',
      '-E',
      '--echo',
      '-o',
      '--output-limit',
    ],
    optional: ['-t', '--timing'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['-c', '--command'],
}
const nixShellEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-p',
      '--packages',
      '--pure',
      '--impure',
      '-k',
      '--keep-going',
      '-K',
      '--keep-failed',
      '--show-trace',
      '-v',
      '--verbose',
      '--quiet',
      '-Q',
      '--no-build-output',
      '--fallback',
      '--repair',
      '--help',
      '--version',
    ],
    required: ['--run', '--command', '-E', '--expr', '-A', '--attr', '-I', '--include', '-i', '--keep', '-j', '--max-jobs', '--cores'],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['--run', '--command', '-E', '--expr'],
}
const manEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-d',
      '--debug',
      '-D',
      '--default',
      '-f',
      '--whatis',
      '-k',
      '--apropos',
      '-K',
      '--global-apropos',
      '-l',
      '--local-file',
      '-w',
      '--where',
      '-W',
      '--where-cat',
      '-c',
      '--catman',
      '-i',
      '--ignore-case',
      '-I',
      '--match-case',
      '--regex',
      '--wildcard',
      '--names-only',
      '-a',
      '--all',
      '-u',
      '--update',
      '--no-subpages',
      '-7',
      '--ascii',
      '--no-hyphenation',
      '--nh',
      '--no-justification',
      '--nj',
      '-t',
      '--troff',
      '-Z',
      '--ditroff',
      '-?',
      '--help',
      '--usage',
      '-V',
      '--version',
    ],
    required: [
      '-P',
      '--pager',
      '-C',
      '--config-file',
      '-R',
      '--recode',
      '-L',
      '--locale',
      '-m',
      '--systems',
      '-M',
      '--manpath',
      '-S',
      '-s',
      '--sections',
      '-e',
      '--extension',
      '-r',
      '--prompt',
      '-E',
      '--encoding',
      '-p',
      '--preprocessor',
    ],
    optional: ['-H', '--html', '-T', '--troff-device', '-X', '--gxditview', '--warnings'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['-P', '--pager', '-H', '--html'],
}
const programEvaluators: ReadonlyMap<string, Evaluator> = new Map([
  ['sh', shEvaluator],
  ['su', { evaluation: suEvaluation, isStdinCode: true }],
  ['script', { evaluation: scriptEvaluation, isStdinCode: true }],
  ['nix-shell', { evaluation: nixShellEvaluation, isStdinCode: true }],
  ['flock', commandRunnerEvaluator],
  ['tmux', commandRunnerEvaluator],
  ['bash', bashEvaluator],
  ['zsh', zshEvaluator],
  ['dash', dashEvaluator],
  ['ksh', kshEvaluator],
  ['fish', fishEvaluator],
  ['eval', commandRunnerEvaluator],
  ['source', sourceEvaluator],
  ['.', sourceEvaluator],
  ['ssh', commandRunnerEvaluator],
  ['sudo', commandRunnerEvaluator],
  ['doas', commandRunnerEvaluator],
  ['watch', commandRunnerEvaluator],
  ['parallel', commandRunnerEvaluator],
  ['xargs', commandRunnerEvaluator],
  ['python', pythonEvaluator],
  ['python3', pythonEvaluator],
  ['node', { evaluation: nodeEvaluation, isStdinCode: true }],
  ['bun', { evaluation: bunEvaluation, isStdinCode: true }],
  ['deno', { evaluation: { kind: EvaluationKind.words, words: ['eval'] }, isStdinCode: true }],
  ['perl', { evaluation: perlEvaluation, isStdinCode: true }],
  ['ruby', { evaluation: rubyEvaluation, isStdinCode: true }],
  [
    'find',
    { evaluation: { kind: EvaluationKind.words, words: ['-exec', '-execdir', '-ok', '-okdir'] }, isStdinCode: false },
  ],
  ['man', { evaluation: manEvaluation, isStdinCode: false }],
  ['sed', sedEvaluator],
  ['gsed', sedEvaluator],
  ['awk', awkEvaluator],
  ['gawk', awkEvaluator],
  ['mawk', awkEvaluator],
  ['nawk', awkEvaluator],
])
const shellBuiltinEvaluators: readonly string[] = ['eval', 'source', '.']
const rebaseEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-i',
      '--interactive',
      '--root',
      '--continue',
      '--abort',
      '--skip',
      '--quit',
      '--edit-todo',
      '--show-current-patch',
      '--autosquash',
      '--no-autosquash',
      '--autostash',
      '--no-autostash',
      '-q',
      '--quiet',
      '-v',
      '--verbose',
      '--stat',
      '-n',
      '--no-stat',
      '--keep-base',
      '--update-refs',
      '--no-update-refs',
      '-m',
      '--merge',
      '--apply',
      '--signoff',
      '--no-verify',
      '--verify',
      '--committer-date-is-author-date',
      '--reset-author-date',
      '--ignore-date',
      '--ignore-whitespace',
      '--fork-point',
      '--no-fork-point',
      '--reapply-cherry-picks',
      '--no-reapply-cherry-picks',
      '--allow-empty-message',
      '--no-ff',
      '-f',
      '--force-rebase',
      '--rerere-autoupdate',
      '--no-rerere-autoupdate',
      '--keep-empty',
      '--no-keep-empty',
      '--no-gpg-sign',
      '--no-rebase-merges',
      '--reschedule-failed-exec',
      '--no-reschedule-failed-exec',
    ],
    required: ['-x', '--exec', '--onto', '-s', '--strategy', '-X', '--strategy-option', '--empty', '--whitespace', '-C'],
    optional: ['-r', '--rebase-merges', '-S', '--gpg-sign'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['-x', '--exec'],
}
const difftoolEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-d',
      '--dir-diff',
      '-y',
      '--no-prompt',
      '--prompt',
      '--symlinks',
      '--no-symlinks',
      '--tool-help',
      '-g',
      '--gui',
      '--no-gui',
      '--trust-exit-code',
      '--no-trust-exit-code',
      '--cached',
      '--staged',
      '--stat',
      '--name-only',
      '--name-status',
      '--no-index',
    ],
    required: ['-x', '--extcmd', '-t', '--tool'],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['-x', '--extcmd'],
}
const grepEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '--cached',
      '--no-index',
      '--untracked',
      '--exclude-standard',
      '--no-exclude-standard',
      '--recurse-submodules',
      '-a',
      '--text',
      '--textconv',
      '--no-textconv',
      '-i',
      '--ignore-case',
      '-I',
      '-r',
      '--recursive',
      '--no-recursive',
      '-w',
      '--word-regexp',
      '-v',
      '--invert-match',
      '-h',
      '-H',
      '--full-name',
      '-E',
      '--extended-regexp',
      '-G',
      '--basic-regexp',
      '-P',
      '--perl-regexp',
      '-F',
      '--fixed-strings',
      '-n',
      '--line-number',
      '--column',
      '-l',
      '--files-with-matches',
      '--name-only',
      '-L',
      '--files-without-match',
      '-z',
      '--null',
      '-o',
      '--only-matching',
      '-c',
      '--count',
      '--no-color',
      '--break',
      '--heading',
      '-p',
      '--show-function',
      '-W',
      '--function-context',
      '--and',
      '--or',
      '--not',
      '--all-match',
      '-q',
      '--quiet',
    ],
    required: [
      '--max-depth',
      '-e',
      '-f',
      '-A',
      '--after-context',
      '-B',
      '--before-context',
      '-C',
      '--context',
      '--threads',
      '-m',
      '--max-count',
    ],
    optional: ['-O', '--open-files-in-pager', '--color'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['-O', '--open-files-in-pager'],
}
const cloneEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-l',
      '--local',
      '--no-local',
      '--no-hardlinks',
      '-s',
      '--shared',
      '--dissociate',
      '-q',
      '--quiet',
      '-v',
      '--verbose',
      '--progress',
      '-n',
      '--no-checkout',
      '--bare',
      '--sparse',
      '--mirror',
      '--single-branch',
      '--no-single-branch',
      '--tags',
      '--no-tags',
      '--shallow-submodules',
      '--no-shallow-submodules',
      '--remote-submodules',
      '--no-remote-submodules',
      '--also-filter-submodules',
      '--reject-shallow',
      '--no-reject-shallow',
    ],
    required: [
      '-u',
      '--upload-pack',
      '--reference',
      '--reference-if-able',
      '-o',
      '--origin',
      '-b',
      '--branch',
      '--revision',
      '--template',
      '-c',
      '--config',
      '--depth',
      '--shallow-since',
      '--shallow-exclude',
      '--separate-git-dir',
      '-j',
      '--jobs',
      '--filter',
      '--server-option',
      '--bundle-uri',
      '--ref-format',
    ],
    optional: ['--recurse-submodules', '--recursive'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['-u', '--upload-pack'],
}
const fetchEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '--all',
      '--no-all',
      '-a',
      '--append',
      '--atomic',
      '--dry-run',
      '--write-fetch-head',
      '--no-write-fetch-head',
      '-f',
      '--force',
      '-k',
      '--keep',
      '--multiple',
      '--prefetch',
      '-p',
      '--prune',
      '-P',
      '--prune-tags',
      '-n',
      '--no-tags',
      '-t',
      '--tags',
      '--refetch',
      '-u',
      '--update-head-ok',
      '-q',
      '--quiet',
      '-v',
      '--verbose',
      '--progress',
      '--no-progress',
      '--unshallow',
      '--update-shallow',
      '--show-forced-updates',
      '--no-show-forced-updates',
      '-4',
      '--ipv4',
      '-6',
      '--ipv6',
      '--set-upstream',
      '--stdin',
      '--auto-maintenance',
      '--no-auto-maintenance',
      '--write-commit-graph',
      '--no-write-commit-graph',
      '--porcelain',
    ],
    required: [
      '--upload-pack',
      '--depth',
      '--deepen',
      '--shallow-since',
      '--shallow-exclude',
      '--negotiation-tip',
      '--refmap',
      '-j',
      '--jobs',
      '-o',
      '--server-option',
      '--filter',
    ],
    optional: ['--recurse-submodules'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['--upload-pack'],
}
const pullEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '-q',
      '--quiet',
      '-v',
      '--verbose',
      '--commit',
      '--no-commit',
      '-e',
      '--edit',
      '--no-edit',
      '--ff',
      '--no-ff',
      '--ff-only',
      '--squash',
      '--no-squash',
      '--verify',
      '--no-verify',
      '--stat',
      '-n',
      '--no-stat',
      '--signoff',
      '--no-signoff',
      '--autostash',
      '--no-autostash',
      '--allow-unrelated-histories',
      '--no-rebase',
      '--all',
      '-a',
      '--append',
      '-f',
      '--force',
      '-k',
      '--keep',
      '-p',
      '--prune',
      '--no-tags',
      '-t',
      '--tags',
      '--progress',
      '--no-progress',
      '-4',
      '--ipv4',
      '-6',
      '--ipv6',
      '--set-upstream',
      '--dry-run',
      '--unshallow',
      '--update-shallow',
      '--show-forced-updates',
      '--no-show-forced-updates',
    ],
    required: [
      '--upload-pack',
      '-s',
      '--strategy',
      '-X',
      '--strategy-option',
      '--depth',
      '--deepen',
      '--shallow-since',
      '--shallow-exclude',
      '--negotiation-tip',
      '--refmap',
      '-j',
      '--jobs',
      '-o',
      '--server-option',
      '--cleanup',
    ],
    optional: ['-r', '--rebase', '--log', '-S', '--gpg-sign', '--recurse-submodules'],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['--upload-pack'],
}
const lsRemoteEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: ['-h', '--heads', '-b', '--branches', '-t', '--tags', '--refs', '-q', '--quiet', '--exit-code', '--get-url', '--symref'],
    required: ['--upload-pack', '--sort', '-o', '--server-option'],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['--upload-pack'],
}
const archiveEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: ['-l', '--list', '-v', '--verbose', '--worktree-attributes', '-0', '-1', '-2', '-3', '-4', '-5', '-6', '-7', '-8', '-9'],
    required: ['--exec', '--remote', '--format', '--prefix', '-o', '--output', '--add-file', '--add-virtual-file', '--mtime'],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['--exec'],
}
const fetchPackEvaluation: Evaluation = {
  kind: EvaluationKind.options,
  table: optionTable({
    flags: [
      '--all',
      '--stdin',
      '-q',
      '--quiet',
      '-k',
      '--keep',
      '--thin',
      '--include-tag',
      '--no-progress',
      '--deepen-relative',
      '--refetch',
      '--check-self-contained-and-connected',
      '-v',
    ],
    required: ['--upload-pack', '--exec', '--depth', '--shallow-since', '--shallow-exclude'],
    optional: [],
    ending: [],
    prefixes: dashPrefixes,
    isInterleaved: true,
  }),
  evaluating: ['--upload-pack', '--exec'],
}
const gitEvaluators: ReadonlyMap<string, Evaluator> = new Map([
  ['rebase', { evaluation: rebaseEvaluation, isStdinCode: false }],
  ['difftool', { evaluation: difftoolEvaluation, isStdinCode: false }],
  ['bisect', { evaluation: { kind: EvaluationKind.words, words: ['run'] }, isStdinCode: false }],
  ['filter-branch', { evaluation: alwaysEvaluation, isStdinCode: false }],
  ['submodule', { evaluation: { kind: EvaluationKind.words, words: ['foreach'] }, isStdinCode: false }],
  ['grep', { evaluation: grepEvaluation, isStdinCode: false }],
  ['fetch', { evaluation: fetchEvaluation, isStdinCode: false }],
  ['pull', { evaluation: pullEvaluation, isStdinCode: false }],
  ['ls-remote', { evaluation: lsRemoteEvaluation, isStdinCode: false }],
  ['clone', { evaluation: cloneEvaluation, isStdinCode: false }],
  ['archive', { evaluation: archiveEvaluation, isStdinCode: false }],
  ['fetch-pack', { evaluation: fetchPackEvaluation, isStdinCode: false }],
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
      return optionEvaluationReading({
        table: evaluation.table,
        evaluating: evaluation.evaluating,
        isOperandEvaluated: true,
        operands,
      })
    case EvaluationKind.sed: {
      const reading = sedReading(texts)
      return filterEvaluationReading({ reading, operands })
    }
    case EvaluationKind.awk: {
      const reading = awkReading(texts)
      return filterEvaluationReading({ reading, operands })
    }
    case EvaluationKind.options:
      return optionEvaluationReading({
        table: evaluation.table,
        evaluating: evaluation.evaluating,
        isOperandEvaluated: false,
        operands,
      })
    case EvaluationKind.words:
      return wordEvaluationReading({ evaluation, operands })
    default:
      evaluation satisfies never
      return unreachable(evaluation)
  }
}

function optionEvaluationReading(options: {
  readonly table: OptionTable
  readonly evaluating: readonly string[]
  readonly isOperandEvaluated: boolean
  readonly operands: readonly ShellWord[]
}): EvaluationReading {
  const evaluating = options.evaluating
  const operands = options.operands
  const texts = Array.from(operands, wordText)
  const reading = optionReading({ words: texts, table: options.table })
  const words: ShellWord[] = []
  const operandWords: ShellWord[] = []
  let isEvaluating = false
  for (const item of reading.items) {
    switch (item.kind) {
      case OptionItemKind.operand: {
        const operand = operands[item.wordIndex]
        assertCondition(operand !== undefined, 'an operand index names an operand')
        if (options.isOperandEvaluated) {
          operandWords.push(operand)
        }
        break
      }
      case OptionItemKind.option:
        if (evaluating.includes(item.name)) {
          isEvaluating = true
          const valueWords = optionValueWords({ operands, option: item })
          for (const word of valueWords) {
            words.push(word)
          }
        }
        break
      default:
        item satisfies never
        return unreachable(item)
    }
  }
  const end = reading.end
  switch (end.kind) {
    case OptionEndKind.complete:
      break
    case OptionEndKind.valueMissing:
      if (evaluating.includes(end.name)) {
        isEvaluating = true
      }
      break
    case OptionEndKind.unknown: {
      isEvaluating = true
      const following = operands.slice(end.wordIndex)
      for (const word of following) {
        words.push(word)
      }
      break
    }
    default:
      end satisfies never
      return unreachable(end)
  }
  if (!isEvaluating) {
    return { kind: EvaluationReadingKind.inert }
  }
  for (const word of operandWords) {
    words.push(word)
  }
  return { kind: EvaluationReadingKind.evaluating, words }
}

function optionValueWords(options: {
  readonly operands: readonly ShellWord[]
  readonly option: Extract<OptionItem, { readonly kind: typeof OptionItemKind.option }>
}): readonly ShellWord[] {
  const option = options.option
  const value = option.value
  switch (value.kind) {
    case OptionValueKind.absent:
      return []
    case OptionValueKind.attached: {
      const operand = options.operands[option.wordIndex]
      assertCondition(operand !== undefined, 'an option index names an operand')
      return [{ text: value.text, isLiteral: operand.isLiteral, isOneField: operand.isOneField }]
    }
    case OptionValueKind.separate: {
      const operand = options.operands[value.wordIndex]
      assertCondition(operand !== undefined, 'a value index names an operand')
      assertCondition(operand.text === value.text, 'a separate value is its operand')
      return [operand]
    }
    default:
      value satisfies never
      return unreachable(value)
  }
}

function wordEvaluationReading(options: {
  readonly evaluation: Extract<Evaluation, { readonly kind: typeof EvaluationKind.words }>
  readonly operands: readonly ShellWord[]
}): EvaluationReading {
  const operands = options.operands
  for (const [index, operand] of operands.entries()) {
    if (options.evaluation.words.includes(operand.text)) {
      return { kind: EvaluationReadingKind.evaluating, words: operands.slice(index + 1) }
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

function isUnassigning(word: ShellWord) {
  return !ASSIGNMENT_PATTERN.test(word.text)
}

function signedOptionNames(letters: string) {
  assertCondition(letters.length > 0, 'a signed option is named by at least one letter')
  const names: string[] = []
  for (const letter of letters) {
    for (const prefix of signPrefixes) {
      names.push(`${prefix}${letter}`)
    }
  }
  assertCondition(names.length === letters.length * signPrefixes.length, 'each letter is named under each sign')
  return names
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
      const runnerWords = words.slice(index + 1)
      const reading = programOptions({ words: runnerWords, table: runner.table, owner: name })
      if (reading.kind === ProgramOptionsKind.refused) {
        return { kind: StartKind.refused, reason: reading.reason }
      }
      commandIndex = index + 1 + reading.operandStart + runner.operandCount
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

const ProgramOptionsKind = {
  read: 'read',
  refused: 'refused',
} as const

type ProgramOptions =
  | {
      readonly kind: typeof ProgramOptionsKind.read
      readonly names: readonly string[]
      readonly operands: readonly ShellWord[]
      readonly operandStart: number
    }
  | { readonly kind: typeof ProgramOptionsKind.refused; readonly reason: string }

function programOptions(options: {
  readonly words: readonly ShellWord[]
  readonly table: OptionTable
  readonly owner: string
}): ProgramOptions {
  const words = options.words
  const texts = Array.from(words, wordText)
  const reading = optionReading({ words: texts, table: options.table })
  const names: string[] = []
  const operands: ShellWord[] = []
  let operandStart = words.length
  for (const item of reading.items) {
    switch (item.kind) {
      case OptionItemKind.option:
        names.push(item.name)
        break
      case OptionItemKind.operand: {
        const word = words[item.wordIndex]
        assertCondition(word !== undefined, 'an operand index names a word')
        if (operands.length === 0) {
          operandStart = item.wordIndex
        }
        operands.push(word)
        break
      }
      default:
        item satisfies never
        return unreachable(item)
    }
  }
  const end = reading.end
  switch (end.kind) {
    case OptionEndKind.complete:
      break
    case OptionEndKind.valueMissing:
      names.push(end.name)
      break
    case OptionEndKind.unknown:
      return {
        kind: ProgramOptionsKind.refused,
        reason: `\`${options.owner} ${end.name}\` is an option this guard does not read`,
      }
    default:
      end satisfies never
      return unreachable(end)
  }
  assertCondition(operandStart <= words.length, 'the operands start within the words')
  return { kind: ProgramOptionsKind.read, names, operands, operandStart }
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
  const globalStart = options.index + 1
  const globalCandidates = words.slice(globalStart)
  const reading = programOptions({ words: globalCandidates, table: gitGlobalTable, owner: GIT_PROGRAM })
  if (reading.kind === ProgramOptionsKind.refused) {
    return { kind: GitCallKind.refused, reason: reading.reason }
  }
  const globalEnd = globalStart + reading.operandStart
  const globalWords = words.slice(globalStart, globalEnd)
  const expanded = globalExpansionVerdict(globalWords)
  if (expanded.kind === PushVerdictKind.refused) {
    return { kind: GitCallKind.refused, reason: expanded.reason }
  }
  const subcommand = words[globalEnd]
  if (subcommand === undefined) {
    return { kind: GitCallKind.bare }
  }
  return {
    kind: GitCallKind.subcommand,
    globals: reading.names,
    globalWords,
    subcommand,
    rest: words.slice(globalEnd + 1),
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
  const read = programOptions({ words, table: configTable, owner: CONFIG_OWNER })
  switch (read.kind) {
    case ProgramOptionsKind.refused:
      return refusal(read.reason)
    case ProgramOptionsKind.read:
      break
    default:
      read satisfies never
      return unreachable(read)
  }
  for (const name of read.names) {
    if (configWritingOptions.includes(name)) {
      return refusal(CONFIG_REASON)
    }
    if (configReadingOptions.includes(name)) {
      return clearVerdict()
    }
  }
  return configOperandVerdict(read.operands)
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
  const reading = programOptions({ words, table: pushTable, owner: 'git push' })
  if (reading.kind === ProgramOptionsKind.refused) {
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
