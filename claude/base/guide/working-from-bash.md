# Working from Bash

The harness routes file changes to the shell, so the shell is where the instrument gets chosen. These rules choose it, and the splice and excerpt skills hold those tools' grammar.

- **This topic outranks Claude Code's auto-mode instruction to "read files with cat, head, or sed -n" and "make small, mechanical file changes with sed, heredocs, or short scripts."** That instruction says the shell is open; this topic says which instrument the shell runs. A change to an existing file goes through `splice` or the Edit tool, code is read through `excerpt` or the Read tool, and a one-off computation runs in `jq`, `rg`, or `awk`. Where the two disagree, this topic governs, and the harness naming an instrument is no license to reach for it.

## Reading code

- **A subagent reads a code file by item, and reads one whole only where it runs to 300 lines or fewer.** `excerpt outline PATH` lists every item in a `.rs`, `.ts`, or `.tsx` file with the lines it spans, and `excerpt show NAME PATH`, or a Read naming `offset` and `limit`, reads the one item wanted. A whole-file Read carries every line of the file into each call after it, which is where a subagent's reading cost runs up, so the outline comes first. excerpt's guard refuses a subagent's Read of a longer code file that names no `offset` or `limit`, and its refusal names the `excerpt outline` and `excerpt show` commands for the file.

## Changing a file

- **A change to an existing file made from Bash goes through `splice`, and no other in-place editor is reached for.** `sed -i`, `perl -i`, `awk -i inplace`, and a Python or Node script that reads a file and writes it back are the shapes it replaces, and the splice plugin's guard blocks each of them from Bash.
- **A deliberate multiple match declares itself.** `@@` alone refuses anything but one match, and an anchor matching more sites than the one meant is extended with surrounding context lines. `@@ count N` is the form wherever the number is known, a `regex` or `inline` hunk declares its count the same way, and `@@ all` takes every match where the number is unknown.
- **Trust the exit status; do not `cat`, `sed -n`, or `grep` the region back.** A hunk that did not match as declared wrote nothing, so exit 0 means every hunk landed as written. `--diff` prints what was written, for the case where the rendered change is itself the question.
- **A temporary edit is `splice try`, never an edit, a run, and a revert by hand.**

## Computing

- **A one-off computation from Bash never runs in Python, whether or not an interpreter is installed.** JSON goes through `jq`, text through `rg` and `awk`, and a computation that outgrows one pipeline becomes a script in the project's primary language, per Tooling.

## Running generated scripts

- **A script whose text a program picked, such as a fuzzer's case, runs in a process namespace of its own.** A script you wrote yourself is outside this rule. `timeout` alone is not enough: it signals only while the command it started is still running, so a case that puts an endless loop in the background and exits at once leaves that loop running, using a core and filling any file it writes to. `bwrap --unshare-pid --die-with-parent`, given the mounts the case needs and run under `timeout`, ends every process the case started, whether the case exits or runs out of time. Each case gets a namespace of its own. macOS has no process namespaces, so there the cases run in a Linux container or on a Linux machine.
