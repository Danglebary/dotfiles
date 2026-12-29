# Commit messages

This topic decides what a commit message says and what shape it takes. Prose decides how its sentences are written.

```
Stop charging a customer twice when a payment is retried

A payment that timed out was sent again at once. Where the first attempt had gone through, the customer paid twice. Each payment now carries a key by which the provider recognizes a repeat, and a payment without one is never retried.

Asking the provider whether the first attempt went through was rejected, because it can still go through after the answer.

Co-Authored-By: Claude <noreply@anthropic.com>
```

- **The subject says what the change does, as an instruction.** It starts with a capitalized verb and ends without a period. It takes no `feat:` or `fix(area):` prefix, since the verb already says what kind of change it is. It is at most 72 characters, because GitHub cuts off a longer one. Where one subject can't cover the change, the commit holds two changes.
- **The body gives the reason in plain words.** It says what was wrong or missing, what that affected, and what the change does about it. A reader holding only the repository can follow it, even where the full reasoning is kept somewhere else.
- **A rejected alternative, or anything a reader would find surprising, gets a paragraph of its own.** Where there is neither, there is no such paragraph.
- **The body leaves out what goes stale or shows elsewhere.** That is the list of what changed, which the diff shows, test counts and passing checks, and how the session got there.
- **Length follows the reason.** Most bodies are one or two short paragraphs, and a change its subject fully explains has none. A body past 150 words is the prompt to look for a second change or for detail the diff already shows.
- **One paragraph is one line,** as Prose says for Markdown.
- **Trailers end the message and are its only structured part.** They are `Key: value` lines in the last paragraph. A tool or repository that needs more from a commit adds a trailer there and changes nothing above it.
