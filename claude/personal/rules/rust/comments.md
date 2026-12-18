---
paths:
  - "**/*.rs"
---

# Rust: comments

- **A doc comment holds only `# Errors` and `# Panics` sections.** Clippy's pedantic `missing_errors_doc` and `missing_panics_doc` require them on a public function returning a `Result` or able to panic: `# Errors` says when each error the function returns arises, and `# Panics` says when it panics. A doc comment holds no summary line, no prose contract, and no example, and an item owing neither section carries no doc comment.
- **A lint suppression's reason is written `#[expect(lint, reason = "…")]`.** The `reason` says why the lint is suppressed at that site, and `expect` makes the compiler report the attribute through `unfulfilled_lint_expectations` once the lint stops firing, so a stale suppression fails a build that denies warnings.
- **Module and test-file `//!` headers go.** A module's design posture and a test file's method are the ledger's, as the Comments topic says, and an inner doc comment holds neither.
