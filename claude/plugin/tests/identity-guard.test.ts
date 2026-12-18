import type { EngineInterface, ProcessRunResult, PromptContextInput, ToolCallArgs, ToolCallInput } from 'claude-code'
import { expect, test } from 'claude-code/testing'

const CONTEXT_ADDRESS = 'person@example.com'
const GIT_ADDRESS = 'committer@example.org'
const USER_EMAIL_TEXT = `The user's email address is ${CONTEXT_ADDRESS}. Use this email address only to identify the user, such as for authorship, attribution, or filtering their own work.`
const CORE_RESULT = 'the call ran'
const IDENTITY_RULE =
  'Send nothing that identifies the user to an outside service: remove the address, and where a service asks for contact details, such as in a User-Agent, name the project alone.'
const CONTEXT_REFUSAL = `dotfiles refused this call, because its input holds the email address Claude Code gives as the user's. ${IDENTITY_RULE}`
const GIT_REFUSAL = `dotfiles refused this call, because its input holds the address git's user.email holds. ${IDENTITY_RULE}`
const TOAST_OPENING = 'dotfiles: the identity guard guards fewer addresses than it should, because'
const ADDRESS_COUNT_MAX = 16
const GIT_EXIT_CODE_FAILED = 128
const GIT_EXIT_CODE_FRACTIONAL = 0.5
const GIT_EXIT_CODE_UNSET = 1
const GIT_LOOKUP_ATTEMPT_COUNT_MAX = 3
const JUDGED_CALL_COUNT = 4

const gitPrintsAddress: ProcessRunResult = {
  exitCode: 0,
  stdout: `${GIT_ADDRESS}\n`,
  stderr: '',
  isStdoutTruncated: false,
  isStderrTruncated: false,
}

async function coreRun(_engine: EngineInterface, _e: ToolCallInput) {
  return { result: CORE_RESULT }
}

async function coreContext(_engine: EngineInterface, e: PromptContextInput) {
  return { blocks: e.blocks }
}

function gitAnswering(result: ProcessRunResult) {
  async function gitAnswer() {
    return { value: result }
  }
  return gitAnswer
}

function gitRecording(result: ProcessRunResult, runs: string[]) {
  async function gitRecord(_engine: EngineInterface, e: Readonly<{ argv: readonly string[] }>) {
    runs.push(e.argv.join(' '))
    return { value: result }
  }
  return gitRecord
}

function gitRefusing() {
  async function gitRefuse() {
    return { deny: 'git is not installed' }
  }
  return gitRefuse
}

function toastRecorder(toasts: string[]) {
  async function toastRecord(_engine: EngineInterface, e: Readonly<{ text: string }>) {
    toasts.push(e.text)
    return { value: undefined }
  }
  return toastRecord
}

function numberedAddress(_entry: unknown, index: number) {
  return `person${index}@example.com`
}

const refusedRows: readonly { name: string; call: ToolCallArgs; deny: string }[] = [
  {
    name: "a Bash command sending the context's address in a User-Agent",
    call: {
      tool: 'Bash',
      command: `curl --silent --user-agent "research (${CONTEXT_ADDRESS})" https://crates.io/api/v1/crates/serde`,
    },
    deny: CONTEXT_REFUSAL,
  },
  {
    name: "a Bash command holding the context's address in other letter case",
    call: { tool: 'Bash', command: 'git log --author=Person@Example.COM' },
    deny: CONTEXT_REFUSAL,
  },
  {
    name: "a fetch whose URL encodes the context's address",
    call: { tool: 'WebFetch', url: 'https://example.net/?contact=person%40example.com', prompt: 'Summarize the page.' },
    deny: CONTEXT_REFUSAL,
  },
  {
    name: "a search whose query holds git's address",
    call: { tool: 'WebSearch', query: `commits by ${GIT_ADDRESS}` },
    deny: GIT_REFUSAL,
  },
  {
    name: "an MCP tool of a server outside the user's connectors",
    call: { tool: 'mcp__github__create_issue', title: 'A report', body: `Filed by ${CONTEXT_ADDRESS}` },
    deny: CONTEXT_REFUSAL,
  },
  {
    name: "an MCP tool of a server whose name only begins with a connector's",
    call: { tool: 'mcp__claude_ai_Gmail_Mirror__send_message', body: `From ${CONTEXT_ADDRESS}` },
    deny: CONTEXT_REFUSAL,
  },
  {
    name: "a subagent brief holding the context's address",
    call: { tool: 'Agent', description: 'Read a page', prompt: `Read the page as ${CONTEXT_ADDRESS}.` },
    deny: CONTEXT_REFUSAL,
  },
]

for (const row of refusedRows) {
  test(`${row.name} is refused, naming whose address it holds`, async ($, on) => {
    on('prompt.context', coreContext)
    on('process.run', gitAnswering(gitPrintsAddress))
    on('tool.call', coreRun)

    await $.prompt.context({ blocks: [{ name: 'userEmail', text: USER_EMAIL_TEXT }] })
    const answer = await $.tool.call(row.call)

    expect(answer.deny).toBe(row.deny)
  })
}

const ranRows: readonly { name: string; call: ToolCallArgs }[] = [
  {
    name: 'a Bash command holding no address',
    call: { tool: 'Bash', command: 'curl --silent --user-agent "research" https://crates.io/api/v1/crates/serde' },
  },
  {
    name: "a Bash command holding the address's local part alone",
    call: { tool: 'Bash', command: 'echo person example.com' },
  },
  {
    name: 'a file written on this machine',
    call: { tool: 'Write', file_path: '/tmp/authors.txt', content: `${CONTEXT_ADDRESS}\n` },
  },
  {
    name: 'a file edited on this machine',
    call: { tool: 'Edit', file_path: '/tmp/authors.txt', old_string: 'nobody', new_string: CONTEXT_ADDRESS },
  },
  {
    name: 'a file read on this machine',
    call: { tool: 'Read', file_path: `/tmp/${CONTEXT_ADDRESS}.txt` },
  },
  {
    name: "a message sent through the user's own Gmail connector",
    call: { tool: 'mcp__claude_ai_Gmail__send_message', to: 'friend@example.net', body: `Reply to ${CONTEXT_ADDRESS}` },
  },
  {
    name: "an event created through the user's own Google Calendar connector",
    call: { tool: 'mcp__claude_ai_Google_Calendar__create_event', attendees: [CONTEXT_ADDRESS] },
  },
  {
    name: "a file shared through the user's own Google Drive connector",
    call: { tool: 'mcp__claude_ai_Google_Drive__share_file', email: CONTEXT_ADDRESS },
  },
]

for (const row of ranRows) {
  test(`${row.name} runs`, async ($, on) => {
    on('prompt.context', coreContext)
    on('process.run', gitAnswering(gitPrintsAddress))
    on('tool.call', coreRun)

    await $.prompt.context({ blocks: [{ name: 'userEmail', text: USER_EMAIL_TEXT }] })
    const answer = await $.tool.call(row.call)

    expect(answer.result).toBe(CORE_RESULT)
  })
}

test("git's address is refused in a session whose context names no email", async ($, on) => {
  on('prompt.context', coreContext)
  on('process.run', gitAnswering(gitPrintsAddress))
  on('tool.call', coreRun)

  await $.prompt.context({ blocks: [{ name: 'currentDate', text: "Today's date is 2026-12-18." }] })
  const answer = await $.tool.call({ tool: 'Bash', command: `curl --user-agent "${GIT_ADDRESS}" https://example.net` })

  expect(answer.deny).toBe(GIT_REFUSAL)
})

test("a userEmail block holding no address raises a toast, and git's address is still refused", async ($, on) => {
  const toasts: string[] = []
  on('prompt.context', coreContext)
  on('process.run', gitAnswering(gitPrintsAddress))
  on('tool.call', coreRun)
  on('ui.toast', toastRecorder(toasts))

  await $.prompt.context({ blocks: [{ name: 'userEmail', text: "The user's email address is not known." }] })
  const answer = await $.tool.call({ tool: 'WebSearch', query: GIT_ADDRESS })

  expect(answer.deny).toBe(GIT_REFUSAL)
  expect(toasts).toEqual([
    `${TOAST_OPENING} Claude Code's userEmail context block holds no address it recognizes.`,
  ])
})

test("git exiting with an error raises a toast, and the context's address is still refused", async ($, on) => {
  const toasts: string[] = []
  on('prompt.context', coreContext)
  on('process.run', gitAnswering({ ...gitPrintsAddress, exitCode: GIT_EXIT_CODE_FAILED, stdout: '' }))
  on('tool.call', coreRun)
  on('ui.toast', toastRecorder(toasts))

  await $.prompt.context({ blocks: [{ name: 'userEmail', text: USER_EMAIL_TEXT }] })
  const answer = await $.tool.call({ tool: 'WebSearch', query: CONTEXT_ADDRESS })

  expect(answer.deny).toBe(CONTEXT_REFUSAL)
  expect(toasts).toEqual([`${TOAST_OPENING} git exited with ${GIT_EXIT_CODE_FAILED}.`])
})

test("git failing to run raises a toast, and the context's address is still refused", async ($, on) => {
  const toasts: string[] = []
  on('prompt.context', coreContext)
  on('process.run', gitRefusing())
  on('tool.call', coreRun)
  on('ui.toast', toastRecorder(toasts))

  await $.prompt.context({ blocks: [{ name: 'userEmail', text: USER_EMAIL_TEXT }] })
  const answer = await $.tool.call({ tool: 'WebSearch', query: CONTEXT_ADDRESS })

  expect(answer.deny).toBe(CONTEXT_REFUSAL)
  expect(toasts).toHaveLength(1)
  expect(toasts[0]).toStartWith(`${TOAST_OPENING} git did not run:`)
})

test('git holding no user.email raises no toast', async ($, on) => {
  const toasts: string[] = []
  on('prompt.context', coreContext)
  on('process.run', gitAnswering({ ...gitPrintsAddress, exitCode: GIT_EXIT_CODE_UNSET, stdout: '' }))
  on('tool.call', coreRun)
  on('ui.toast', toastRecorder(toasts))

  await $.prompt.context({ blocks: [{ name: 'userEmail', text: USER_EMAIL_TEXT }] })
  const answer = await $.tool.call({ tool: 'WebSearch', query: GIT_ADDRESS })

  expect(answer.result).toBe(CORE_RESULT)
  expect(toasts).toEqual([])
})

test('git answering is asked once for every judged call after it', async ($, on) => {
  const gitRuns: string[] = []
  on('prompt.context', coreContext)
  on('process.run', gitRecording(gitPrintsAddress, gitRuns))
  on('tool.call', coreRun)

  await $.prompt.context({ blocks: [{ name: 'userEmail', text: USER_EMAIL_TEXT }] })
  for (let callIndex = 0; callIndex < JUDGED_CALL_COUNT; callIndex += 1) {
    await $.tool.call({ tool: 'Bash', command: 'git status' })
  }

  expect(gitRuns).toEqual(['git config --get-all user.email'])
})

test('git failing is asked again on later judged calls, up to its attempt limit', async ($, on) => {
  const gitRuns: string[] = []
  const toasts: string[] = []
  on('prompt.context', coreContext)
  on('process.run', gitRecording({ ...gitPrintsAddress, exitCode: GIT_EXIT_CODE_FAILED, stdout: '' }, gitRuns))
  on('tool.call', coreRun)
  on('ui.toast', toastRecorder(toasts))

  await $.prompt.context({ blocks: [{ name: 'userEmail', text: USER_EMAIL_TEXT }] })
  for (let callIndex = 0; callIndex < JUDGED_CALL_COUNT; callIndex += 1) {
    await $.tool.call({ tool: 'Bash', command: 'git status' })
  }

  expect(gitRuns).toHaveLength(GIT_LOOKUP_ATTEMPT_COUNT_MAX)
  expect(toasts).toHaveLength(GIT_LOOKUP_ATTEMPT_COUNT_MAX)
})

test('a context naming more addresses than the guard holds raises a toast', async ($, on) => {
  const toasts: string[] = []
  const addresses = Array.from({ length: ADDRESS_COUNT_MAX + 1 }, numberedAddress)
  on('prompt.context', coreContext)
  on('process.run', gitAnswering({ ...gitPrintsAddress, exitCode: GIT_EXIT_CODE_UNSET, stdout: '' }))
  on('tool.call', coreRun)
  on('ui.toast', toastRecorder(toasts))

  await $.prompt.context({ blocks: [{ name: 'userEmail', text: addresses.join(' ') }] })
  const answer = await $.tool.call({ tool: 'WebSearch', query: 'person0@example.com' })

  expect(answer.deny).toBe(CONTEXT_REFUSAL)
  expect(toasts).toEqual([`${TOAST_OPENING} it already guards ${ADDRESS_COUNT_MAX} addresses.`])
})

const brokenLookupRows: readonly { name: string; call: ToolCallArgs; deny: string | undefined }[] = [
  {
    name: "still refuses the context's address",
    call: { tool: 'WebSearch', query: CONTEXT_ADDRESS },
    deny: CONTEXT_REFUSAL,
  },
  {
    name: 'runs a call holding no address',
    call: { tool: 'WebSearch', query: 'serde release notes' },
    deny: undefined,
  },
]

for (const row of brokenLookupRows) {
  test(`a guard whose git lookup breaks an invariant ${row.name}`, async ($, on) => {
    on('prompt.context', coreContext)
    on('process.run', gitAnswering({ ...gitPrintsAddress, exitCode: GIT_EXIT_CODE_FRACTIONAL }))
    on('tool.call', coreRun)

    await $.prompt.context({ blocks: [{ name: 'userEmail', text: USER_EMAIL_TEXT }] })
    const answer = await $.tool.call(row.call)

    expect(answer.deny).toBe(row.deny)
  })
}
