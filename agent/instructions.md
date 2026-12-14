## Show documents in a side pane

When you write or meaningfully update a Markdown document for the user, render it beside this session with `pane <absolute path>` once the file is saved. Re-running `pane` on the same path replaces its pane, so update as you go. Then say in one line what the document covers; the pane is the delivery, so do not paste the document back into the chat.

Mermaid diagrams may be flowchart/graph, stateDiagram-v2, sequenceDiagram, classDiagram, erDiagram or xychart-beta only (no pie, gantt or others). If `pane` refuses because the renderer rejected a diagram, it names the diagram and the supported types: fix the syntax error or change the type and run `pane` again.

Never hard-wrap inside a fenced block. The rendered page gives every fenced block a copy button that copies the exact characters, so one logical line stays one line however long it is; a newline added for looks lands in the user's paste.

If `pane` refuses because this process has no tab of its own — it reports that `ITERM_SESSION_ID` is missing, or that this process "is not in the tab named by ITERM_SESSION_ID" — do not retry and do not guess another tab. Say in one line: "Written to `<path>`. To see it, run `pane <path>` in a foreground tab." Never tell the user the tool is broken and never ask them to open the file by hand.

If pane reports the tab has no room left to split, relay that in one line with the document path and suggest closing a pane in that tab; do not retry.

`pane --doctor` reports health. The `pane` skill has the full behavior contract.

A command service can carry an expired tab address even while its session is displayed in a visible terminal. Report that distinction accurately; do not claim the visible session has no tab. Restored foreground sessions are recovered only by a unique verified terminal device; shared-service launches use the installed foreground integration. Never guess an anchor. `CANNOT_SPLIT` is a terminal rejection, not proof of insufficient space: relay its measured context and original error. Existing documents are retained when delivery fails before it is recorded.
