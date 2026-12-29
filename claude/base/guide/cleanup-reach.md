# Cleanup reach

This topic decides how far a change's cleanup reaches, and it is the one topic that does. Housekeeping says what cleanup is and what tells it from a behavior change.

- **Incremental convergence, not sweeps.** When a conflicting repo doc or config is inside the scope of code I'm already touching, bring it toward this guide in the same change.
- **Being touched is what puts a function in scope.** For code, the Housekeeping rules and their behavioral scope-creep test set the reach.
- **A doc or config file's reach is narrower and mechanical.** It has no tests to run that test against, so its reach is only the specific rule, line, or passage the current change actually trips — never a neighboring cleanup, however tempting.
- **Anything wider is proposed, not performed.**
