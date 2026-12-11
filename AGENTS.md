# Writing the guide's layers

`claude/README.md` says how `compose` builds the guide from layers. A persona layer adds what holds only where that persona works — a topic of its own, or more rules inside an existing topic — and where a persona works otherwise, its layer may replace a base topic whole; it never removes or rewords a single base rule, so a base rule stands in every composed guide that keeps its topic. A base topic no overlay replaces holds in every environment whenever its subject comes up, so a rule that does not hold in every environment does not belong in the base.
