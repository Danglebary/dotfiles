# Evals

An eval is a repeatable test of how well a model, an agent, or a text that instructs one does its work.

- **An eval never comes down to a single score.** It has several checks, each measuring a different quality that the work should have, and it reports each one by itself. Nothing adds, averages, or weighs them into one figure, since a gain in one quality would then hide a loss in another. Almost any check can also be won alone by work that is plainly bad: long names tell a reader the most, and one name for everything agrees with itself every time.
- **Judges are blind.** A person or model that judges the work isn't told which version it came from, what the eval hopes to show, or what another judge said. The work of all versions reaches a judge mixed together. Where the work itself gives away its source, the report says so. Whoever writes a right answer to judge by writes it before seeing any of the work.
- **The cases that score a result are never the ones that shaped it.** Practice cases are for finding faults and improving what is tested, as often as needed. The result comes from separate scoring cases, which neither the one improving it nor what is being improved has seen. Once anyone has looked at how those cases went, they are practice cases, and the next result needs new ones.
