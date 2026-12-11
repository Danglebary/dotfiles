import { expect, test } from 'claude-code/testing'

import type { BranchVerdict, PushVerdict } from '../hooks/push-guard'
import { BranchVerdictKind, branchVerdict, PushVerdictKind, pushVerdict } from '../hooks/push-guard'

const BRANCH_ARGUMENTS = ['symbolic-ref', '--quiet', '--short', 'HEAD'] as const
const CLEAR: PushVerdict = { kind: PushVerdictKind.clear }
const MIRROR_REASON = '`--mirror` force-updates and deletes every branch on the remote, main and master included'
const PUSH_COUNT_PAST_LIMIT = 9
const CURRENT_BRANCH_QUERY: PushVerdict = {
  kind: PushVerdictKind.branchNeeded,
  queries: [{ argv: ['git', ...BRANCH_ARGUMENTS], environment: {} }],
}

function refusal(reason: string) {
  const refused: PushVerdict = { kind: PushVerdictKind.refused, reason }
  return refused
}

const CLEAR_ROWS: readonly { name: string; command: string }[] = [
  { name: 'a force push to another branch', command: 'git push --force origin my-branch' },
  { name: 'a short force flag pushing a renamed branch', command: 'git push -f origin feature:feature' },
  { name: 'an ordinary push of main', command: 'git push origin main' },
  { name: 'an ordinary push naming no refspec', command: 'git push origin' },
  { name: 'an upstream push of another branch', command: 'git push -u origin my-branch' },
  { name: 'a deletion of another branch', command: 'git push --delete origin my-branch' },
  { name: 'a plus refspec on another branch', command: 'git push origin +my-branch' },
  { name: 'a force push to a branch whose name starts with main', command: 'git push --force origin main-feature' },
  { name: 'a forced tag push', command: 'git push --force origin refs/tags/v1:refs/tags/v1' },
  { name: 'commands that push nothing', command: 'git status && git log --oneline | head' },
  { name: 'a forcing push quoted as one argument', command: 'echo "git push --force origin main"' },
  {
    name: 'a forcing push inside a heredoc commit message',
    command: "git commit -m \"$(cat <<'EOF'\nDon't push\n\ngit push --force origin main\nEOF\n)\"",
  },
  { name: 'a forcing push inside a comment', command: 'git status # git push --force origin main' },
  { name: 'an unclosed quote that mentions no push', command: "echo 'unclosed" },
]

const REFUSED_ROWS: readonly { name: string; command: string; reason: string }[] = [
  { name: '--force naming main', command: 'git push --force origin main', reason: 'it force-updates `main` through `main`' },
  { name: '-f naming master', command: 'git push -f origin master', reason: 'it force-updates `master` through `master`' },
  { name: 'f inside combined short flags', command: 'git push -uf origin main', reason: 'it force-updates `main` through `main`' },
  {
    name: '--force-with-lease naming main',
    command: 'git push --force-with-lease origin main',
    reason: 'it force-updates `main` through `main`',
  },
  {
    name: '--force-with-lease with an expected value',
    command: 'git push --force-with-lease=main:abc123 origin main',
    reason: 'it force-updates `main` through `main`',
  },
  { name: 'an abbreviated long option', command: 'git push --del origin main', reason: 'it deletes `main` through `main`' },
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
  {
    name: 'a push after git -C',
    command: 'git -C ../repo push -f origin main',
    reason: 'it force-updates `main` through `main`',
  },
  {
    name: 'a push after git -c',
    command: 'git -c push.default=current push --force origin main',
    reason: 'it force-updates `main` through `main`',
  },
  {
    name: 'a push behind an environment variable',
    command: 'GIT_TRACE=1 git push -f origin main',
    reason: 'it force-updates `main` through `main`',
  },
  {
    name: 'a push chained with &&',
    command: 'git fetch && git push -f origin main',
    reason: 'it force-updates `main` through `main`',
  },
  {
    name: 'a push chained with ||',
    command: 'false || git push -f origin main',
    reason: 'it force-updates `main` through `main`',
  },
  { name: 'a push chained with ;', command: 'true; git push -f origin main', reason: 'it force-updates `main` through `main`' },
  {
    name: 'a push piped into another command',
    command: 'git push -f origin main | tee push.log',
    reason: 'it force-updates `main` through `main`',
  },
  {
    name: 'a push whose output is redirected',
    command: 'git push --force origin main 2>&1',
    reason: 'it force-updates `main` through `main`',
  },
  {
    name: 'a push inside a command substitution',
    command: 'echo $(git push -f origin main)',
    reason: 'it force-updates `main` through `main`',
  },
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
  {
    name: 'a forced refspec the shell expands',
    command: 'git push --force origin "$BRANCH"',
    reason: 'its refspec `$BRANCH` is expanded by the shell, so the branch it reaches cannot be read',
  },
  {
    name: 'a forcing push with no refspec after cd',
    command: 'cd ../repo && git push --force',
    reason: 'it changes directory before a forcing push with no refspec, so the branch it targets cannot be read',
  },
  {
    name: 'a forcing push behind a command the guard does not read',
    command: 'sudo -u admin git push -f origin main',
    reason: 'a forcing `git push` stands behind a command this guard does not read',
  },
  {
    name: 'a push with an unclosed quote',
    command: "git push -f origin 'main",
    reason: 'it mentions push, and a single quote in it is never closed',
  },
]

const BRANCH_NEEDED_ROWS: readonly { name: string; command: string; verdict: PushVerdict }[] = [
  { name: '--force naming no remote', command: 'git push --force', verdict: CURRENT_BRANCH_QUERY },
  { name: '-f naming a remote alone', command: 'git push -f origin', verdict: CURRENT_BRANCH_QUERY },
  { name: 'a plus refspec on HEAD', command: 'git push origin +HEAD', verdict: CURRENT_BRANCH_QUERY },
  {
    name: 'git -C before a forcing push',
    command: 'git -C ../other push --force-with-lease origin',
    verdict: {
      kind: PushVerdictKind.branchNeeded,
      queries: [{ argv: ['git', '-C', '../other', ...BRANCH_ARGUMENTS], environment: {} }],
    },
  },
  {
    name: 'an environment variable before a forcing push',
    command: 'GIT_DIR=../other/.git git push -f origin',
    verdict: {
      kind: PushVerdictKind.branchNeeded,
      queries: [{ argv: ['git', ...BRANCH_ARGUMENTS], environment: { GIT_DIR: '../other/.git' } }],
    },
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

for (const row of BRANCH_NEEDED_ROWS) {
  test(`when a command is judged, ${row.name} needs the current branch`, () => {
    expect(pushVerdict(row.command)).toEqual(row.verdict)
  })
}

const BRANCH_ROWS: readonly { name: string; exitCode: number; stdout: string; verdict: BranchVerdict }[] = [
  { name: 'another branch is clear', exitCode: 0, stdout: 'my-branch\n', verdict: { kind: BranchVerdictKind.clear } },
  {
    name: 'main is refused',
    exitCode: 0,
    stdout: 'main\n',
    verdict: {
      kind: BranchVerdictKind.refused,
      reason: 'it force-pushes with no refspec, which targets the current branch, and the current branch is `main`',
    },
  },
  {
    name: 'master is refused',
    exitCode: 0,
    stdout: 'master\n',
    verdict: {
      kind: BranchVerdictKind.refused,
      reason: 'it force-pushes with no refspec, which targets the current branch, and the current branch is `master`',
    },
  },
  {
    name: 'a failed read is refused',
    exitCode: 1,
    stdout: '',
    verdict: {
      kind: BranchVerdictKind.refused,
      reason: 'it force-pushes with no refspec, which targets the current branch, and the current branch could not be read',
    },
  },
  {
    name: 'an empty read is refused',
    exitCode: 0,
    stdout: '\n',
    verdict: {
      kind: BranchVerdictKind.refused,
      reason: 'it force-pushes with no refspec, which targets the current branch, and the current branch could not be read',
    },
  },
]

for (const row of BRANCH_ROWS) {
  test(`when the current branch is read, ${row.name}`, () => {
    expect(branchVerdict({ exitCode: row.exitCode, stdout: row.stdout })).toEqual(row.verdict)
  })
}

test('a command holding more forcing pushes with no refspec than the guard reads is refused', () => {
  const command = Array.from({ length: PUSH_COUNT_PAST_LIMIT }, forcingPushWithNoRefspec).join(' && ')

  expect(pushVerdict(command)).toEqual(refusal('it holds more than 8 forcing pushes with no refspec'))
})

function forcingPushWithNoRefspec() {
  return 'git push --force'
}
