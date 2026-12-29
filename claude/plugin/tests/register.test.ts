import type {
  EngineInterface,
  ProcessRunResult,
  PromptAttachmentInput,
  ToolCallInput,
  ToolDescribeInput,
} from 'claude-code'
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
  'A command that can push runs only where each push in it is a `git push` in literal words that names its branch wherever it forces, deletes, or prunes, run directly or through `timeout`, `nice`, `nohup`, `env`, `command`, `exec`, `nix develop --command`, or `nix shell --command`, no shell or interpreter in it runs text naming push, none force-updates or deletes main or master, and none carries `--no-verify`, which skips the checks git runs before a push. History pushed to main or master is fixed: correct it with a new commit on top and push that without force.'
const CORE_RESULT = 'the command ran'

async function coreRun(_engine: EngineInterface, _e: ToolCallInput) {
  return { result: CORE_RESULT }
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

test('a forcing push naming no refspec is refused before it runs', async ($, on) => {
  on('tool.call', coreRun)

  const answer = await $.tool.call({ tool: 'Bash', command: 'git push --force' })

  expect(answer.deny).toBe(
    `dotfiles refused this command, because it forces, deletes, or prunes with no refspec, so configuration chooses the branches it rewrites. ${PUSH_RULE}`,
  )
})

const ANCESTOR_RULE =
  'Claude Code runs each command through a shell whose arguments hold the whole command, so a `pgrep`, `pkill`, or `pidwait` without `-A` (`--ignore-ancestors`) matches that shell and the processes above it: a wait on it never ends, and a kill ends the command itself. Add `-A` to each. To wait on a background task you started, wait for its completion notice or stop it with TaskStop; to wait on a process whose PID you hold, run `timeout <seconds> tail --pid=<PID> -f /dev/null`.'
const SELF_MATCHING_WAIT = "until ! pgrep -f 'cargo test'; do sleep 10; done"
const ANCESTOR_DENIAL = `dotfiles refused this command, because \`pgrep\` runs without \`-A\`, so it matches the shells and processes running this command. ${ANCESTOR_RULE}`
const MONITOR_TIMEOUT_MS = 60_000
const PGREP_PROGRAM = 'pgrep'
const ANCESTOR_TOAST_OPENING =
  'dotfiles: the ancestor guard refuses process lookups without knowing pgrep offers -A, because pgrep did not run:'

const pgrepOffersAncestors: ProcessRunResult = {
  exitCode: 0,
  stdout: ' -f, --full                use full command line to match\n -A, --ignore-ancestors    exclude our ancestors from results\n',
  stderr: '',
  isStdoutTruncated: false,
  isStderrTruncated: false,
}

const pgrepLacksAncestors: ProcessRunResult = {
  exitCode: 2,
  stdout: '',
  stderr: 'pgrep: illegal option -- -\nusage: pgrep [-Lfilnoqvx] [-d delim] [-F pidfile] pattern ...\n',
  isStdoutTruncated: false,
  isStderrTruncated: false,
}

function pgrepAnswering(result: ProcessRunResult, pgrepRuns: string[]) {
  async function pgrepAnswer(_engine: EngineInterface, e: Readonly<{ argv: readonly string[] }>) {
    if (e.argv[0] === PGREP_PROGRAM) {
      pgrepRuns.push(e.argv.join(' '))
    }
    return { value: result }
  }
  return pgrepAnswer
}

function pgrepRefusing() {
  async function pgrepRefuse() {
    return { deny: 'pgrep is not installed' }
  }
  return pgrepRefuse
}

function toastRecorder(toasts: string[]) {
  async function toastRecord(_engine: EngineInterface, e: Readonly<{ text: string }>) {
    toasts.push(e.text)
    return { value: undefined }
  }
  return toastRecord
}

test('a Bash wait whose lookup matches its own shell is refused where pgrep offers -A', async ($, on) => {
  on('tool.call', coreRun)
  on('process.run', pgrepAnswering(pgrepOffersAncestors, []))

  const answer = await $.tool.call({ tool: 'Bash', command: SELF_MATCHING_WAIT })

  expect(answer.deny).toBe(ANCESTOR_DENIAL)
})

test('a Monitor wait whose lookup matches its own shell is refused where pgrep offers -A', async ($, on) => {
  on('tool.call', coreRun)
  on('process.run', pgrepAnswering(pgrepOffersAncestors, []))

  const answer = await $.tool.call({
    tool: 'Monitor',
    description: 'cargo test finishing',
    timeout_ms: MONITOR_TIMEOUT_MS,
    command: SELF_MATCHING_WAIT,
  })

  expect(answer.deny).toBe(ANCESTOR_DENIAL)
})

test('a Bash wait whose lookup excludes its ancestors runs', async ($, on) => {
  on('tool.call', coreRun)

  const answer = await $.tool.call({ tool: 'Bash', command: "until ! pgrep -fA 'cargo test'; do sleep 10; done" })

  expect(answer.result).toBe(CORE_RESULT)
})

test('a Monitor watching a socket runs', async ($, on) => {
  on('tool.call', coreRun)

  const answer = await $.tool.call({
    tool: 'Monitor',
    description: 'events from a socket',
    timeout_ms: MONITOR_TIMEOUT_MS,
    ws: { url: 'ws://localhost:8080' },
  })

  expect(answer.result).toBe(CORE_RESULT)
})

test('a Bash wait whose lookup matches its own shell runs where pgrep offers no -A', async ($, on) => {
  on('tool.call', coreRun)
  on('process.run', pgrepAnswering(pgrepLacksAncestors, []))

  const answer = await $.tool.call({ tool: 'Bash', command: SELF_MATCHING_WAIT })

  expect(answer.result).toBe(CORE_RESULT)
})

test('pgrep failing to run raises a toast, and the wait is refused', async ($, on) => {
  const toasts: string[] = []
  on('tool.call', coreRun)
  on('process.run', pgrepRefusing())
  on('ui.toast', toastRecorder(toasts))

  const answer = await $.tool.call({ tool: 'Bash', command: SELF_MATCHING_WAIT })

  expect(answer.deny).toBe(ANCESTOR_DENIAL)
  const ancestorToasts = toasts.filter(isAncestorToast)
  expect(ancestorToasts.length).toBe(1)
})

test('pgrep answering is asked once for every judged call after it', async ($, on) => {
  const pgrepRuns: string[] = []
  on('tool.call', coreRun)
  on('process.run', pgrepAnswering(pgrepOffersAncestors, pgrepRuns))

  await $.tool.call({ tool: 'Bash', command: SELF_MATCHING_WAIT })
  await $.tool.call({ tool: 'Monitor', description: 'cargo test finishing', timeout_ms: MONITOR_TIMEOUT_MS, command: SELF_MATCHING_WAIT })

  expect(pgrepRuns).toEqual(['pgrep --help'])
})

function isAncestorToast(text: string) {
  return text.startsWith(ANCESTOR_TOAST_OPENING)
}
