import { expect, test } from 'claude-code/testing'

import type { GuardFailureVerdict, PushVerdict } from '../hooks/push-guard'
import { GuardFailureVerdictKind, guardFailureVerdict, PushVerdictKind, pushVerdict } from '../hooks/push-guard'

const CLEAR: PushVerdict = { kind: PushVerdictKind.clear }
const MIRROR_REASON = '`--mirror` force-updates and deletes every branch on the remote, main and master included'
const NO_REFSPEC_REASON = 'its push names no refspec, so configuration chooses what it sends'
const MAIN_REASON = 'it force-updates `main` through `main`'
const GIT_ENVIRONMENT_REASON = 'it names a `GIT_` environment variable, which can change what a push does'
const CONFIG_OPTION_REASON = '`git -c` sets git configuration, which can change what a push does'

function refusal(reason: string) {
  const refused: PushVerdict = { kind: PushVerdictKind.refused, reason }
  return refused
}

function expandedReason(word: string) {
  return `its word \`${word}\` is expanded by the shell, so what it runs cannot be read`
}

function indirectionReason(name: string) {
  return `\`${name}\` runs commands this guard does not read`
}

function fedReason(name: string) {
  return `\`${name}\` is fed text naming push`
}

const CLEAR_ROWS: readonly { name: string; command: string }[] = [
  { name: 'a command that names no push', command: 'ls -la' },
  { name: 'a force push to another branch', command: 'git push --force origin my-branch' },
  { name: 'a short force flag pushing a renamed branch', command: 'git push -f origin feature:feature' },
  { name: 'an ordinary push of main', command: 'git push origin main' },
  { name: 'an upstream push of another branch', command: 'git push -u origin feature' },
  { name: 'a lease push to another branch', command: 'git push --force-with-lease origin feature' },
  { name: 'a deletion of another branch', command: 'git push --delete origin my-branch' },
  { name: 'a plus refspec on another branch', command: 'git push origin +my-branch' },
  { name: 'a force push to a branch whose name starts with main', command: 'git push --force origin main-feature' },
  { name: 'a forced tag push', command: 'git push --force origin refs/tags/v1:refs/tags/v1' },
  { name: 'commands that push nothing', command: 'git status && git log --oneline | head' },
  { name: 'a pull', command: 'git pull' },
  { name: 'a log searching for push', command: 'git log --grep push' },
  { name: 'a commit message naming push', command: 'git commit -m "push main later"' },
  { name: 'a forcing push quoted as one argument', command: 'echo "git push --force origin main"' },
  { name: 'a forcing push inside a comment', command: 'git status # git push --force origin main' },
  { name: 'an unclosed quote that mentions no push', command: "echo 'unclosed" },
  { name: 'a force push to another branch behind timeout', command: 'timeout 60 git push -f origin my-branch' },
  {
    name: 'a force push to another branch inside nix develop',
    command: 'nix develop --command git push --force-with-lease origin my-branch',
  },
  {
    name: 'a force push to another branch behind env and nice',
    command: 'env LC_ALL=C nice -n 5 git push -f origin my-branch',
  },
  { name: 'a commit message naming push in ANSI-C quotes', command: "git commit -m $'Don\\'t push main'" },
]

const REFUSED_ROWS: readonly { name: string; command: string; reason: string }[] = [
  { name: '--force naming main', command: 'git push --force origin main', reason: MAIN_REASON },
  { name: '-f naming master', command: 'git push -f origin master', reason: 'it force-updates `master` through `master`' },
  { name: 'f inside combined short flags', command: 'git push -uf origin main', reason: MAIN_REASON },
  { name: '--force-with-lease naming main', command: 'git push --force-with-lease origin main', reason: MAIN_REASON },
  {
    name: '--force-with-lease with an expected value',
    command: 'git push --force-with-lease=main:abc123 origin main',
    reason: MAIN_REASON,
  },
  {
    name: 'an abbreviated long option',
    command: 'git push --del origin main',
    reason: '`git push --del` is an option this guard does not read',
  },
  { name: '--mirror', command: 'git push --mirror origin', reason: MIRROR_REASON },
  { name: 'a plus refspec on main', command: 'git push origin +main', reason: 'it force-updates `main` through `+main`' },
  { name: 'a quoted plus refspec', command: 'git push origin "+main"', reason: 'it force-updates `main` through `+main`' },
  {
    name: 'a plus refspec from HEAD to main',
    command: 'git push origin +HEAD:main',
    reason: 'it force-updates `main` through `+HEAD:main`',
  },
  {
    name: 'a full destination reference',
    command: 'git push origin HEAD:refs/heads/main --force',
    reason: 'it force-updates `main` through `HEAD:refs/heads/main`',
  },
  { name: '--delete naming main', command: 'git push --delete origin main', reason: 'it deletes `main` through `main`' },
  { name: '-d naming master', command: 'git push -d origin master', reason: 'it deletes `master` through `master`' },
  { name: 'a colon refspec on main', command: 'git push origin :main', reason: 'it deletes `main` through `:main`' },
  { name: 'a push after git -C', command: 'git -C ../repo push -f origin main', reason: MAIN_REASON },
  { name: 'a push behind a git environment variable', command: 'GIT_TRACE=1 git push -f origin main', reason: GIT_ENVIRONMENT_REASON },
  {
    name: 'a push behind env setting a git environment variable',
    command: 'env GIT_TRACE=1 nice -n 5 git push -f origin my-branch',
    reason: GIT_ENVIRONMENT_REASON,
  },
  { name: 'a push chained with &&', command: 'git fetch && git push -f origin main', reason: MAIN_REASON },
  { name: 'a push chained with ||', command: 'false || git push -f origin main', reason: MAIN_REASON },
  { name: 'a push chained with ;', command: 'true; git push -f origin main', reason: MAIN_REASON },
  { name: 'a push piped into another command', command: 'git push -f origin main | tee push.log', reason: MAIN_REASON },
  { name: 'a push whose output is redirected', command: 'git push --force origin main 2>&1', reason: MAIN_REASON },
  { name: 'a push inside a command substitution', command: 'echo $(git push -f origin main)', reason: MAIN_REASON },
  {
    name: '--force with --all',
    command: 'git push --force --all origin',
    reason: 'it forces every branch on the remote, main and master included',
  },
  {
    name: 'a forced pattern refspec',
    command: "git push --force origin 'refs/heads/*:refs/heads/*'",
    reason: 'its refspec `refs/heads/*:refs/heads/*` is a pattern that reaches main and master',
  },
  { name: 'a forced refspec the shell expands', command: 'git push --force origin "$BRANCH"', reason: expandedReason('$BRANCH') },
  {
    name: 'an ordinary push of a branch the shell expands',
    command: 'git push -u origin "$(git branch --show-current)"',
    reason: expandedReason('$(git branch --show-current)'),
  },
  { name: 'a push behind sudo', command: 'sudo -u admin git push -f origin main', reason: indirectionReason('sudo') },
  {
    name: 'a push with an unclosed quote',
    command: "git push -f origin 'main",
    reason: 'it may push, and a single quote in it is never closed',
  },
  { name: 'an ordinary push naming no refspec', command: 'git push origin', reason: NO_REFSPEC_REASON },
  { name: '--force naming no remote', command: 'git push --force', reason: NO_REFSPEC_REASON },
  { name: '-f naming a remote alone', command: 'git push -f origin', reason: NO_REFSPEC_REASON },
  { name: 'a forcing push with no refspec after git -C', command: 'git -C ../other push --force-with-lease origin', reason: NO_REFSPEC_REASON },
  { name: 'a forcing push with no refspec after cd', command: 'cd ../repo && git push --force', reason: NO_REFSPEC_REASON },
  {
    name: 'a plus refspec on HEAD',
    command: 'git push origin +HEAD',
    reason: 'its refspec `+HEAD` targets the current branch, which the command does not show',
  },
  { name: 'a push inside bash -c', command: "bash -c 'git push -f origin main'", reason: indirectionReason('bash') },
  { name: 'a push to another branch inside bash -c', command: "bash -c 'git push -f origin my-branch'", reason: indirectionReason('bash') },
  { name: 'a push inside sh with combined flags', command: 'sh -lc "git push --force origin main"', reason: indirectionReason('sh') },
  { name: 'a push run by eval', command: 'eval git push -f origin main', reason: indirectionReason('eval') },
  { name: 'a quoted push run by eval', command: 'eval "git push -f origin main"', reason: indirectionReason('eval') },
  { name: 'a push run over ssh', command: "ssh build-host 'git push -f origin main'", reason: indirectionReason('ssh') },
  { name: 'a push run over ssh after options', command: 'ssh -p 22 -t build-host git push -f origin main', reason: indirectionReason('ssh') },
  { name: 'a push in a here-string fed to bash', command: "bash <<< 'git push -f origin main'", reason: indirectionReason('bash') },
  { name: 'a push in a heredoc fed to bash', command: "bash <<'EOF'\ngit push -f origin main\nEOF", reason: indirectionReason('bash') },
  { name: 'a forcing push echoed into a shell', command: 'echo "git push --force origin main" | sh', reason: indirectionReason('sh') },
  { name: 'a push run through a variable naming git', command: '$GIT push -f origin main', reason: expandedReason('$GIT') },
  {
    name: 'a push run through a substituted git',
    command: '"$(command -v git)" push -f origin main',
    reason: expandedReason('$(command -v git)'),
  },
  { name: 'a forced brace refspec', command: 'git push -f origin {main,x}', reason: expandedReason('{main,x}') },
  { name: 'a plus brace refspec', command: 'git push origin +{main,x}', reason: expandedReason('+{main,x}') },
  { name: 'a forced glob refspec', command: 'git push -f origin mai?', reason: expandedReason('mai?') },
  { name: 'a forced heads/ reference', command: 'git push -f origin heads/main', reason: 'it force-updates `main` through `heads/main`' },
  {
    name: 'a plus full reference on master',
    command: 'git push origin +refs/heads/master',
    reason: 'it force-updates `master` through `+refs/heads/master`',
  },
  {
    name: 'a forcing push under -c push.*',
    command: 'git -c push.default=current push --force origin my-branch',
    reason: CONFIG_OPTION_REASON,
  },
  { name: 'a forcing push under -c alias.*', command: 'git -c alias.p=push p -f origin my-branch', reason: CONFIG_OPTION_REASON },
  { name: 'an ordinary push through an alias set by -c', command: 'git -c alias.p=push p origin my-branch', reason: CONFIG_OPTION_REASON },
  {
    name: 'a deleting push under -c remote.*.push',
    command: 'git -c remote.origin.push=refs/heads/x push -d origin my-branch',
    reason: CONFIG_OPTION_REASON,
  },
  { name: 'a push under -c remote.*.mirror', command: 'git -c remote.origin.mirror=true push origin', reason: CONFIG_OPTION_REASON },
  {
    name: 'a forcing push under git configuration from the environment',
    command: "GIT_CONFIG_PARAMETERS=\"'push.default'='current'\" git push -f origin my-branch",
    reason: GIT_ENVIRONMENT_REASON,
  },
  {
    name: 'a push under git configuration counted in the environment',
    command: 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.origin.mirror GIT_CONFIG_VALUE_0=true git push origin',
    reason: GIT_ENVIRONMENT_REASON,
  },
  { name: 'a push after --attr-source and its value', command: 'git --attr-source HEAD push -f origin main', reason: MAIN_REASON },
  { name: 'a push after --git-dir and its value', command: 'git --git-dir ../repo/.git push -f origin main', reason: MAIN_REASON },
  {
    name: 'a shell alias set by -c that force-pushes main',
    command: "git -c 'alias.p=!git push -f origin main' p",
    reason: CONFIG_OPTION_REASON,
  },
  {
    name: 'an alias written by git config and run in the same command',
    command: 'git config alias.y "push --force" && git y origin main',
    reason: '`git config` sets git configuration, which can change what a push does',
  },
  {
    name: 'an unreadable command splitting push with quotes',
    command: "git p''ush -f origin main\necho '",
    reason: 'it may push, and a single quote in it is never closed',
  },
  { name: 'a force flag the shell brace-expands', command: 'git push origin main {--force,}', reason: expandedReason('{--force,}') },
  { name: 'a delete flag the shell brace-expands', command: 'git push {--delete,} origin main', reason: expandedReason('{--delete,}') },
  { name: 'a plus written as an ANSI-C escape', command: "git push origin $'\\x2bmain'", reason: expandedReason('\\x2bmain') },
  { name: 'a colon written as an ANSI-C escape', command: "git push origin $'\\x3amain'", reason: expandedReason('\\x3amain') },
  { name: 'a force flag held in a variable', command: 'F=--force; git push origin main $F', reason: expandedReason('$F') },
  { name: 'a deleting refspec held in a variable', command: 'R=:main; git push origin $R', reason: expandedReason('$R') },
  { name: 'a plus refspec given by a for loop', command: 'for b in +main; do git push origin $b; done', reason: expandedReason('$b') },
  { name: 'a push printed into sh', command: "printf 'git push -f origin main\\n' | sh", reason: indirectionReason('sh') },
  { name: 'a push echoed through cat into sh', command: "echo 'git push -f origin main' | cat | sh", reason: fedReason('cat') },
  { name: 'a push in a here-string fed to bash -', command: "bash - <<<'git push -f origin main'", reason: indirectionReason('bash') },
  {
    name: 'a push in a here-string read by bash from /dev/stdin',
    command: "bash /dev/stdin <<<'git push -f origin main'",
    reason: indirectionReason('bash'),
  },
  { name: 'a push in a process substitution run by bash', command: "bash <(echo 'git push -f origin main')", reason: indirectionReason('bash') },
  { name: 'a push in sh -c behind sudo', command: "sudo sh -c 'git push -f origin main'", reason: indirectionReason('sudo') },
  { name: 'a push run by find -exec', command: "find . -exec sh -c 'git push -f origin main' \\;", reason: indirectionReason('find') },
  { name: 'a push run by watch', command: "watch 'git push -f origin main'", reason: indirectionReason('watch') },
  { name: 'an alias run as a git subcommand', command: 'git y origin main', reason: '`git y` is not a git builtin, so what it runs cannot be read' },
  { name: 'a push run as the dashed git-push', command: 'git-push -f origin main', reason: MAIN_REASON },
  { name: 'a push behind a runner the guard does not read', command: 'time git push -f origin main', reason: indirectionReason('time') },
  {
    name: 'a push behind env splitting a string',
    command: "env -S 'git push -f origin main'",
    reason: '`env -S` is an option this guard does not read',
  },
  { name: 'an ordinary push piped into tail', command: 'git push -u origin feature 2>&1 | tail -5', reason: fedReason('tail') },
  {
    name: 'a commit message naming push read from a heredoc',
    command: "git commit -m \"$(cat <<'EOF'\nDon't push\n\ngit push --force origin main\nEOF\n)\"",
    reason: fedReason('cat'),
  },
]

for (const row of CLEAR_ROWS) {
  test(`when a command is judged, ${row.name} is clear`, () => {
    expect(pushVerdict(row.command)).toEqual(CLEAR)
  })
}

for (const row of REFUSED_ROWS) {
  test(`when a command is judged, ${row.name} is refused`, () => {
    expect(pushVerdict(row.command)).toEqual(refusal(row.reason))
  })
}

const GUARD_FAILURE_ROWS: readonly { name: string; command: unknown; verdict: GuardFailureVerdict }[] = [
  { name: 'a command that cannot push runs', command: 'ls -la', verdict: { kind: GuardFailureVerdictKind.run } },
  { name: 'a command naming push is refused', command: 'make push', verdict: { kind: GuardFailureVerdictKind.refused } },
  { name: 'a git command is refused', command: 'git status', verdict: { kind: GuardFailureVerdictKind.refused } },
  { name: 'a command that is not a string is refused', command: 0, verdict: { kind: GuardFailureVerdictKind.refused } },
]

for (const row of GUARD_FAILURE_ROWS) {
  test(`when the guard fails before judging, ${row.name}`, () => {
    expect(guardFailureVerdict(row.command)).toEqual(row.verdict)
  })
}
