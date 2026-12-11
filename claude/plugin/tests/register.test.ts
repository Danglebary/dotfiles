import type { EngineInterface, PromptAttachmentInput, ToolCallInput, ToolDescribeInput } from 'claude-code'
import { expect, test } from 'claude-code/testing'

import { COMMIT_LINE_REPLACEMENT, STEER_REPLACEMENT } from '../hooks/replacement'

const HEADING = 'While auto mode is active:'
const STRICT_STEER =
  'Do your work through the Bash tool wherever it can accomplish the job: read files with cat, head, or sed -n, search with grep and find, and make file changes with sed, heredocs, or short scripts, rather than using the dedicated Read, Edit, or Write tools. Fall back to a dedicated tool only when Bash genuinely cannot do the job.'
const REWORDED_STEER = 'Do your work through the Bash tool wherever it can accomplish the job.'

/** Stands in for Claude Code's core, which answers the text that reaches it. */
async function coreAnswer(_engine: EngineInterface, e: PromptAttachmentInput) {
  return { text: e.text }
}

test('the model reads the replacement in place of the steer', async ($, on) => {
  on('prompt.attachment', coreAnswer)

  const read = await $.prompt.attachment({
    type: 'auto_mode',
    text: `${HEADING}\n\n${STRICT_STEER}`,
    origin: { kind: 'engine' },
  })

  expect(read.text).toBe(`${HEADING}\n\n${STEER_REPLACEMENT}`)
})

test('a reminder of another type reaches the model as it is', async ($, on) => {
  on('prompt.attachment', coreAnswer)

  const read = await $.prompt.attachment({
    type: 'todo_reminder',
    text: `${HEADING}\n\n${STRICT_STEER}`,
    origin: { kind: 'engine' },
  })

  expect(read.text).toBe(`${HEADING}\n\n${STRICT_STEER}`)
})

test('a steer the mod does not recognize reaches the model as it is, and a toast says so', async ($, on) => {
  const toasts: string[] = []
  on('prompt.attachment', coreAnswer)
  on('ui.toast', async (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })

  const read = await $.prompt.attachment({
    type: 'auto_mode',
    text: `${HEADING}\n\n${REWORDED_STEER}`,
    origin: { kind: 'engine' },
  })

  expect(read.text).toBe(`${HEADING}\n\n${REWORDED_STEER}`)
  expect(toasts).toEqual([
    'dotfiles: the auto-mode reminder reached the model unchanged, because it names the Bash tool but carries no steer this mod recognizes.',
  ])
})

const COMMIT_LINE = '- Commit or push only when the user asks. If on the default branch, branch first.'
const gitSection = [
  '# Git',
  '- Interactive flags (`-i`, e.g. `git rebase -i`, `git add -i`) are not supported in this environment.',
  '- Use the `gh` CLI for GitHub operations (PRs, issues, API).',
  COMMIT_LINE,
  "- End git commit messages and PR bodies with the attribution lines given in the conversation's system-reminder, when one is present.",
].join('\n')
const REWORDED_COMMIT_LINE = '- Create commits or push only when the user asks. If on the default branch, branch first.'
const engineProvider = { plugin: 'engine', tier: 'core' } as const

async function coreDescription(_engine: EngineInterface, e: ToolDescribeInput) {
  return { description: e.description }
}

async function coreDeferredDescription(_engine: EngineInterface, e: ToolDescribeInput) {
  return { description: e.description, isDeferred: true }
}

test("the model reads the replacement in place of the Bash tool's commit-or-push sentence", async ($, on) => {
  on('tool.describe', coreDescription)

  const read = await $.tool.describe({ tool: 'Bash', description: gitSection, provider: engineProvider })

  expect(read.description).toBe(
    gitSection.replace(COMMIT_LINE, `- ${COMMIT_LINE_REPLACEMENT} If on the default branch, branch first.`),
  )
})

test("the rewrite of the Bash tool's description keeps the engine's placement", async ($, on) => {
  on('tool.describe', coreDeferredDescription)

  const read = await $.tool.describe({ tool: 'Bash', description: gitSection, provider: engineProvider })

  expect(read.isDeferred).toBe(true)
})

test('another tool carrying the commit-or-push sentence reaches the model as it is', async ($, on) => {
  on('tool.describe', coreDescription)

  const read = await $.tool.describe({ tool: 'Read', description: gitSection, provider: engineProvider })

  expect(read.description).toBe(gitSection)
})

test('a Bash description with no commit-or-push line reaches the model as it is, and no toast fires', async ($, on) => {
  const toasts: string[] = []
  const unanchoredSection = gitSection.replace(`${COMMIT_LINE}\n`, '')
  on('tool.describe', coreDescription)
  on('ui.toast', async (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })

  const read = await $.tool.describe({ tool: 'Bash', description: unanchoredSection, provider: engineProvider })

  expect(read.description).toBe(unanchoredSection)
  expect(toasts).toEqual([])
})

test('a commit-or-push line the mod does not recognize reaches the model as it is, and a toast says so', async ($, on) => {
  const toasts: string[] = []
  const rewordedSection = gitSection.replace(COMMIT_LINE, REWORDED_COMMIT_LINE)
  on('tool.describe', coreDescription)
  on('ui.toast', async (_$, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })

  const read = await $.tool.describe({ tool: 'Bash', description: rewordedSection, provider: engineProvider })

  expect(read.description).toBe(rewordedSection)
  expect(toasts).toEqual([
    "dotfiles: the Bash tool's commit-or-push line reached the model unchanged, because it says only when the user asks but carries no commit-or-push sentence this mod recognizes.",
  ])
})

const PUSH_RULE =
  'History pushed to main or master is fixed: correct it with a new commit on top and push that without force. To force-push another branch, name it in the refspec, as in `git push --force-with-lease origin my-branch`.'
const CORE_RESULT = 'the command ran'

async function coreRun(_engine: EngineInterface, _e: ToolCallInput) {
  return { result: CORE_RESULT }
}

function branchReading(stdout: string) {
  return async function answerBranchRead(_engine: EngineInterface, _e: unknown) {
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  }
}

async function refuseProcess(_engine: EngineInterface, _e: unknown) {
  return { deny: 'no process runs in this test' }
}

test('a force push naming main is refused before it runs', async ($, on) => {
  on('tool.call', coreRun)

  const answer = await $.tool.call({ tool: 'Bash', command: 'git push --force origin main' })

  expect(answer.deny).toBe(`dotfiles refused this command, because it force-updates \`main\` through \`main\`. ${PUSH_RULE}`)
})

test('a command that pushes nothing runs', async ($, on) => {
  on('tool.call', coreRun)

  const answer = await $.tool.call({ tool: 'Bash', command: 'git status' })

  expect(answer.result).toBe(CORE_RESULT)
})

test('a forcing push with no refspec from main is refused', async ($, on) => {
  on('tool.call', coreRun)
  on('process.run', branchReading('main\n'))

  const answer = await $.tool.call({ tool: 'Bash', command: 'git push --force' })

  expect(answer.deny).toBe(
    `dotfiles refused this command, because it force-pushes with no refspec, which targets the current branch, and the current branch is \`main\`. ${PUSH_RULE}`,
  )
})

test('a forcing push with no refspec from another branch runs', async ($, on) => {
  on('tool.call', coreRun)
  on('process.run', branchReading('my-branch\n'))

  const answer = await $.tool.call({ tool: 'Bash', command: 'git push --force' })

  expect(answer.result).toBe(CORE_RESULT)
})

test('a push the guard fails while judging is refused', async ($, on) => {
  on('tool.call', coreRun)
  on('process.run', refuseProcess)

  const answer = await $.tool.call({ tool: 'Bash', command: 'git push --force' })

  expect(answer.deny).toBe(
    `dotfiles did not run this command, because its guard on force pushes and deletions of main and master failed (throw) while judging it. ${PUSH_RULE}`,
  )
})
