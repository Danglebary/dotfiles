import { expect, test } from 'claude-code/testing'

import type { CommitLineOutcome } from '../hooks/commit-line'
import { CommitLineKind, commitLineRewrite } from '../hooks/commit-line'
import { COMMIT_LINE_REPLACEMENT } from '../hooks/replacement'

const COMMIT_LINE = '- Commit or push only when the user asks. If on the default branch, branch first.'
const gitSection = [
  '# Git',
  '- Interactive flags (`-i`, e.g. `git rebase -i`, `git add -i`) are not supported in this environment.',
  '- Use the `gh` CLI for GitHub operations (PRs, issues, API).',
  COMMIT_LINE,
  "- End git commit messages and PR bodies with the attribution lines given in the conversation's system-reminder, when one is present.",
].join('\n')
const rewrittenGitSection = gitSection.replace(
  COMMIT_LINE,
  `- ${COMMIT_LINE_REPLACEMENT} If on the default branch, branch first.`,
)
const rewordedGitSection = gitSection.replace(
  COMMIT_LINE,
  '- Create commits or push only when the user asks. If on the default branch, branch first.',
)
const unanchoredGitSection = gitSection.replace(`${COMMIT_LINE}\n`, '')

const rows: readonly { name: string; description: string; outcome: CommitLineOutcome }[] = [
  {
    name: 'the commit-or-push sentence alone is replaced',
    description: gitSection,
    outcome: { kind: CommitLineKind.rewritten, description: rewrittenGitSection },
  },
  {
    name: 'a description with no commit-or-push line passes as it is',
    description: unanchoredGitSection,
    outcome: { kind: CommitLineKind.absent },
  },
  {
    name: 'an empty description carries no commit-or-push line',
    description: '',
    outcome: { kind: CommitLineKind.absent },
  },
  {
    name: 'a description carrying the anchor sentence twice is not recognized',
    description: `${gitSection}\n${COMMIT_LINE}`,
    outcome: {
      kind: CommitLineKind.unrecognized,
      reason: 'its anchor sentence stands 2 times in the description',
    },
  },
  {
    name: 'a commit-or-push line reworded around its anchor is not recognized',
    description: rewordedGitSection,
    outcome: {
      kind: CommitLineKind.unrecognized,
      reason: 'it says only when the user asks but carries no commit-or-push sentence this mod recognizes',
    },
  },
]

for (const row of rows) {
  test(`when the Bash description is read, ${row.name}`, () => {
    expect(commitLineRewrite(row.description)).toEqual(row.outcome)
  })
}
