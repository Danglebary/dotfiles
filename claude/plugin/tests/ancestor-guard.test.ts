import { expect, test } from 'claude-code/testing'

import type { AncestorGuardFailureVerdict, AncestorVerdict } from '../hooks/ancestor-guard'
import {
  AncestorGuardFailureVerdictKind,
  AncestorOptionKind,
  AncestorVerdictKind,
  ancestorGuardFailureVerdict,
  ancestorOption,
  ancestorVerdict,
} from '../hooks/ancestor-guard'
import { assertCondition } from '../hooks/assert'
import { ShellReadingKind, shellReading } from '../hooks/shell-words'

const CLEAR: AncestorVerdict = { kind: AncestorVerdictKind.clear }
const UNCLOSED_COMMAND = "pgrep -fA 'unclosed"

function refusal(reason: string) {
  const refused: AncestorVerdict = { kind: AncestorVerdictKind.refused, reason }
  return refused
}

function unscopedReason(program: string) {
  return `\`${program}\` runs without \`-A\`, so it matches the shells and processes running this command`
}

function unreadableReason(command: string) {
  const reading = shellReading(command)
  assertCondition(reading.kind === ShellReadingKind.unreadable, 'the unreadable fixture cannot be read')
  return `it names a process lookup, and ${reading.reason}`
}

const CLEAR_ROWS: readonly { name: string; command: string }[] = [
  { name: 'a command naming no process lookup', command: 'ls -la' },
  { name: 'a full-pattern wait excluding its ancestors', command: "until ! pgrep -fA 'cargo test'; do sleep 10; done" },
  { name: 'long options excluding ancestors', command: "pgrep --full --ignore-ancestors 'cargo test'" },
  { name: 'an exclusion given after the pattern', command: "pgrep -f 'cargo test' -A" },
  { name: 'a kill excluding its ancestors', command: "pkill -fA 'target/debug/server'" },
  { name: 'a kill naming its signal before the exclusion', command: 'pkill -TERM -fA server' },
  { name: 'a pidwait excluding its ancestors behind timeout', command: "timeout 600 pidwait -fA 'cargo test'" },
  { name: 'a listing excluding its ancestors piped into a filter', command: "pgrep -afA 'cargo|rustc' | rg -v pgrep" },
  { name: 'a lookup excluding its ancestors piped into xargs', command: 'pgrep -fA server | xargs kill' },
  { name: 'a lookup excluding its ancestors sent over ssh', command: 'ssh host pgrep -fA server' },
  { name: 'a lookup whose pattern is a lookup program', command: 'pgrep -fA pgrep' },
  { name: 'a lookup at a path excluding its ancestors', command: '/run/current-system/sw/bin/pgrep -fA server' },
  {
    name: 'a shell string whose lookup excludes its ancestors',
    command: "timeout 120 bash -c 'until pgrep -fA server; do sleep 1; done'",
  },
  { name: 'a search for the text of a lookup', command: "rg 'pgrep -f' ~/.claude/projects" },
  { name: 'a commit message naming a lookup', command: 'git commit -m "Wait with pgrep -f"' },
  { name: 'an echo of a lookup', command: 'echo "pgrep -f server"' },
  { name: "a lookup program's manual", command: 'man pgrep' },
  { name: "a lookup program's version", command: 'pgrep --version' },
  { name: 'a heredoc naming a lookup written to a file', command: "cat <<'EOF' > notes.md\npgrep -f server\nEOF" },
  { name: 'an unclosed quote naming no lookup', command: "echo 'unclosed" },
]

const REFUSED_ROWS: readonly { name: string; command: string; reason: string }[] = [
  {
    name: 'a full-pattern wait that matches its own shell',
    command: "until ! pgrep -f 'cargo test'; do sleep 10; done",
    reason: unscopedReason('pgrep'),
  },
  { name: 'a kill aimed at waiting loops', command: "pkill -f 'until ! pgrep'", reason: unscopedReason('pkill') },
  { name: 'a kill by a name Claude Code carries', command: 'pkill claude', reason: unscopedReason('pkill') },
  { name: 'a lookup by exact name', command: 'pgrep -x cargo', reason: unscopedReason('pgrep') },
  { name: 'a pidwait on a pattern', command: "pidwait -f 'cargo test'", reason: unscopedReason('pidwait') },
  { name: 'a signal whose name holds an A', command: 'pkill -ALRM -f server', reason: unscopedReason('pkill') },
  { name: 'an A given as an attached value', command: 'pgrep -uA -f server', reason: unscopedReason('pgrep') },
  { name: 'an exclusion taken as the value of the option before it', command: 'pgrep -d -A server', reason: unscopedReason('pgrep') },
  {
    name: 'an abbreviated long option excluding ancestors',
    command: 'pgrep -f --ignore-a cargo',
    reason: unscopedReason('pgrep'),
  },
  {
    name: 'a long option prefix naming two options',
    command: 'pgrep -f --ignore server',
    reason: unscopedReason('pgrep'),
  },
  {
    name: 'an exclusion after the end of options',
    command: 'pgrep -f -- server -A',
    reason: unscopedReason('pgrep'),
  },
  { name: 'a lookup inside a command substitution', command: 'pid=$(pgrep -f -n server)', reason: unscopedReason('pgrep') },
  {
    name: 'a lookup inside a shell string behind timeout',
    command: "timeout 120 bash -c 'until p=$(pgrep -f -n server); do sleep 0.2; done'",
    reason: unscopedReason('pgrep'),
  },
  { name: 'a lookup inside a watch string', command: "watch 'pgrep -f server'", reason: unscopedReason('pgrep') },
  { name: 'a kill sent over ssh', command: "ssh host 'pkill -f server'", reason: unscopedReason('pkill') },
  { name: 'a lookup in a heredoc fed to a shell', command: "bash <<'EOF'\npgrep -f server\nEOF", reason: unscopedReason('pgrep') },
  { name: 'a kill piped into a shell', command: "echo 'pkill -f server' | sh", reason: unscopedReason('pkill') },
  { name: 'a lookup at a path', command: '/run/current-system/sw/bin/pgrep -f server', reason: unscopedReason('pgrep') },
  { name: 'a lookup behind timeout', command: 'timeout 5 pgrep -f server', reason: unscopedReason('pgrep') },
  { name: 'a lookup the guard cannot read', command: UNCLOSED_COMMAND, reason: unreadableReason(UNCLOSED_COMMAND) },
]

for (const row of CLEAR_ROWS) {
  test(`when a command is judged for process lookups, ${row.name} is clear`, () => {
    expect(ancestorVerdict(row.command)).toEqual(CLEAR)
  })
}

for (const row of REFUSED_ROWS) {
  test(`when a command is judged for process lookups, ${row.name} is refused`, () => {
    expect(ancestorVerdict(row.command)).toEqual(refusal(row.reason))
  })
}

const GUARD_FAILURE_ROWS: readonly { name: string; command: unknown; verdict: AncestorGuardFailureVerdict }[] = [
  {
    name: 'a command naming no process lookup runs',
    command: 'ls -la',
    verdict: { kind: AncestorGuardFailureVerdictKind.run },
  },
  {
    name: 'a command naming a process lookup is refused',
    command: 'pgrep -fA server',
    verdict: { kind: AncestorGuardFailureVerdictKind.refused },
  },
  {
    name: 'a command that is not a string is refused',
    command: 0,
    verdict: { kind: AncestorGuardFailureVerdictKind.refused },
  },
]

for (const row of GUARD_FAILURE_ROWS) {
  test(`when the ancestor guard fails before judging, ${row.name}`, () => {
    expect(ancestorGuardFailureVerdict(row.command)).toEqual(row.verdict)
  })
}

const PROCPS_HELP =
  'Usage:\n pgrep [options] <pattern>\n\nOptions:\n -f, --full                use full command line to match\n -A, --ignore-ancestors    exclude our ancestors from results\n'
const OLDER_PROCPS_HELP = 'Usage:\n pgrep [options] <pattern>\n\nOptions:\n -f, --full                use full command line to match\n'

const HELP_ROWS: readonly { name: string; stdout: string; kind: AncestorOptionKind }[] = [
  { name: 'help listing --ignore-ancestors offers it', stdout: PROCPS_HELP, kind: AncestorOptionKind.offered },
  { name: 'help listing no --ignore-ancestors lacks it', stdout: OLDER_PROCPS_HELP, kind: AncestorOptionKind.absent },
  { name: 'help printed only to stderr lacks it', stdout: '', kind: AncestorOptionKind.absent },
]

for (const row of HELP_ROWS) {
  test(`when pgrep's help is read, ${row.name}`, () => {
    expect(ancestorOption({ stdout: row.stdout })).toEqual({ kind: row.kind })
  })
}
