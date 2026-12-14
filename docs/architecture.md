# Architecture

```mermaid
flowchart TD
    CLI["Node command boundary"] --> STATE["Atomic state store"]
    CLI --> DOC["One-shot document helper"]
    CLI --> RENDER["Browser-free diagram engine"]
    CLI --> EVEN["One-shot evening helper"]
    WATCH["Single launchd watcher"] --> LAYOUT["Pure layout rules"]
    EVEN --> LAYOUT
    DOC --> API["iTerm2 Python API"]
    LAYOUT --> API
    STATE --> DISK["User-local state"]
```

The design separates document delivery from automatic evening. The watcher has no document code and cannot create, close, move, or reload a pane.

## Boundaries

### Command boundary

`bin/pane.mjs` validates input, resolves files and URLs, serializes state changes, and invokes small Python helpers. It refuses to open a document without `ITERM_SESSION_ID`, because there is no safe target tab without the calling session's stable ID.

### Ownership contract

```mermaid
flowchart TD
    ENV["ITERM_SESSION_ID names a tab"] --> WALK["ancestor terminals, nearest first"]
    WALK --> ASK["iTerm2 reports the tab's terminal"]
    ASK --> SAME{"tab terminal in the chain?"}
    SAME -->|yes| OPEN["open, close, or even"]
    SAME -->|no| STOP["refuse before rendering"]
    OVER["PANE_ANCHOR set"] -.-> OPEN
```

Naming a tab is not being in it. The variable is inherited by every child, so a detached job keeps a valid address for a tab it left, and would otherwise split, close, or resize a tab nobody there asked it to touch. The caller's terminals are read from each ancestor in turn, because an agent runs its commands without a controlling terminal of their own, and a wrapper such as a coding agent's command executor can give them a terminal that is not the tab's; the tab's own terminal must appear in that chain. A detached caller reaches the init process without finding one and is refused. Both sides must be known, and the check runs before Markdown is rendered so a refusal leaves nothing behind. `PANE_ANCHOR` names a tab deliberately and skips the check, which is the way out for a multiplexer or a remote shell, where the terminal is genuinely not the tab's own.

A restored terminal can keep its old environment address after the native session identifier changes. Recovery requires a unique native session on one of the caller's actual terminal devices, nearest first. When a restored session lacks its `tty` variable, its native process identifier is resolved through the operating system. No selected-tab fallback is used.

A sandbox that denies process information makes the caller unplaceable rather than detached. Refusing then would turn the guard on every caller inside one, including the agents that use this tool most, so an unanswerable question is not treated as a failed answer and the check is skipped. `pane --doctor` reports which of the two applies.

### Rendering boundary

```mermaid
flowchart LR
    MD["src/node/markdown.mjs"] --> BODY["HTML body + charts + title"]
    BODY --> FILL["fillDiagrams"]
    CLI2["bin/mdrender.mjs"] --> MD
    CLI2 --> SVG["Node engine renders each chart"]
    SVG --> FILL
    FILL --> PAGE["Self-contained page"]
```

`src/node/markdown.mjs` owns Markdown to HTML and needs no browser. It emits one placeholder per Mermaid block and `fillDiagrams` substitutes the SVG produced by `src/node/diagram.mjs`. Flow, sequence, state, class, entity-relationship, and XY diagrams render directly in Node, so a document command never starts a browser process.

The renderer escapes diagram labels and strips its optional remote-font import. Each finished page therefore contains its diagrams inline and needs no network request to display them.

A diagram the renderer rejects fails the whole render (one it accepts renders as drawn, even if incomplete): an in-page error box would reach the reader and tell the agent nothing, because the command still exited 0. `src/node/diagram.mjs` lists the supported types.

Raw HTML in a source document is discarded. The diagram placeholder therefore carries an explicit `hName`/`hProperties` shape rather than being a raw HTML node, which keeps untrusted markup out of the page without losing the placeholder. YAML and TOML frontmatter are parsed so they are dropped rather than rendered. As in every frontmatter-aware renderer, an opening `---` is a fence rather than a thematic break, so a document that starts with a rule loses its first block; a rule anywhere else is untouched. The title comes from the first non-empty level-1 heading at the top level of the tree, ignoring headings quoted inside blockquotes or list items, and falls back to the file name.

### iTerm2 boundary

Python is used only where the iTerm2 API is required:

- `document.py` creates one browser split against an exact anchor session.
- `even.py` performs only an explicitly requested one-shot resize.
- `watch.py` listens for layout/focus events and measures the selected tab.
- `sessions.py` queries and closes sessions by stable ID.
- `layout.py` owns shared measurement and equal-sizing rules.

### State boundary

```mermaid
stateDiagram-v2
    [*] --> Missing
    Missing --> Tracked: open succeeds
    Tracked --> Tracked: same document replaced
    Tracked --> Missing: pane closes
    Tracked --> Missing: anchor disappears
    Tracked --> Missing: stale entry pruned
```

A tracked document is replaced one of two ways. iTerm2 can navigate an open
browser pane, which keeps the pane and its slot in the split tree, but its
`load_url` call accepts `http` and `https` addresses only and answers
`Invalid URL` for anything else. A rendered document is a `file:` address, so it
is replaced by creating a candidate with the address carried in its profile.
The old browser remains open until the candidate is verified and persisted.
`delivery.mjs` records the candidate and any pending retirement identities before
`sessions.py` closes superseded browsers. Retirement rechecks the live tab,
profile, browser type, and selection. A failed state write removes only the
candidate. Failed retirement leaves the replacement tracked and reports its
unfinished cleanup; a later explicit delivery settles it before adding a pane.

State lives at `~/.local/state/iterm-pane/state.json`. It records only document identity, anchor session, browser session, and a neutral profile name. Writes use a same-directory temporary file, file sync, and atomic rename. A process-owned directory lock prevents concurrent read-modify-write loss.

## Focus contract

```mermaid
sequenceDiagram
    participant U as User
    participant P as pane
    participant I as iTerm2
    U->>P: Open document from session A
    P->>I: Snapshot global focus
    P->>I: Split exact session A
    alt Global tab and window unchanged
        P->>I: Restore target tab's prior pane
        P->>I: Verify location and focus
    else User navigated during operation
        P->>I: Close the created pane
        P-->>U: Fail without changing global selection
    end
```

The opener validates both placement and global focus. It never activates a window or tab during normal operation. If the user navigates while a split is in flight, that navigation is treated as authoritative.

The watcher stores the selected session before resizing. If iTerm2 selects a sibling as a side effect of applying layout, it restores the original session with both `select_tab` and `order_window_front` disabled. If the user changes tabs, the watcher does nothing further.

Document open and close commands never call the one-shot resizer. Their layout event is handled by the watcher, which owns the selection-preservation logic.
The watcher defers sizing while a live command owns the state lock, so it cannot
resize a temporary replacement before its predecessor is retired. A dead lock
owner does not suppress sizing.

## Evening policy

A tab is resized only when all of these conditions are true:

- iTerm2 is the active application.
- The tab is selected in the current window.
- The tab has at least two visible panes.
- The tab is not controlled by tmux.
- No pane is zoomed.
- Pane spread, dead space, or pane-count change indicates a layout update is needed.

When supported, the native same-tree layout command sizes existing sessions without the legacy grid-size call that can fit the window from stale grids. The original conversion path remains for older protocols and weighted split trees whose unit shares differ from native equal-child shares. Both paths preserve identifiers, order, and topology. Pane-sized gaps left by closing hidden browsers are treated as usable space; only native one-point dividers are reserved. Already equal physical layouts are left alone.

Terminal grids round to whole character cells, so a 12-point tolerance prevents harmless rounding from causing a resize loop. A burst guard backs off for 60 seconds if another program repeatedly fights the layout.
Event collection has a fixed deadline and focus changes interrupt it. Measurements
are compared with split-tree targets, so full-height and stacked panes are not
mistaken for uneven peers. Sizing rechecks the active tab before submission and
restores selection only following an applied layout.

The native browser minimum is 395 points in the supported terminal release.
Document capacity uses the live tab extent and column units, up to three documents,
instead of assuming every window can fit four equal columns. An impossible
equal-width request is reported and left alone until geometry changes.

## Process lifecycle

The installer creates one per-user LaunchAgent named `io.github.anik8das.iterm-pane-manager`. **LaunchAgent** means a macOS background process owned by the signed-in user. macOS owns restart policy; the watcher owns one iTerm2 connection lifecycle and exits on disconnect. There is no internal reconnect loop.

Initial hierarchy loading and later hierarchy refreshes share the existing 15-second read deadline. A timed-out read ends the connection lifecycle, allowing the service manager to replace it. Startup logs distinguish connecting, connected/loading, and watching; authentication stays within the existing terminal SDK boundary.

Versioned releases are stored below `~/.local/share/iterm-pane-manager/releases`. The `current` symlink is changed only after dependencies and tests pass. Watcher startup and `pane --doctor` are the final promotion gates.

## Agent integration

```mermaid
flowchart LR
    I["install.sh --agent-integration"] --> S["install-agent.sh"]
    S --> R["rules file: session instructions"]
    S --> K["skill symlinks into the release"]
    S --> B["marked block in the agent instructions file"]
    S --> A["sandbox allowlist entry"]
```

The runtime never depends on agent wiring. `scripts/install-agent.sh`, opted into with `install.sh --agent-integration`, copies `agent/instructions.md` into `~/.claude/rules/iterm-pane.md`, symlinks the pane skill from `agent/skills/pane` into both agents' skill directories, appends the same instructions to `~/.codex/AGENTS.md` between managed markers, and adds pane's state directory to the sandbox allowlist in `~/.claude/settings.json`. Skill symlinks point into `current`, so a release refresh updates them. Every step is idempotent and ownership-checked: a rules file is replaced only when its first line is the installer's provenance comment, marker pairs must be complete and ordered, `settings.json` is rewritten only when the entry is missing, and `--remove` restores user-owned files byte-for-byte, deleting the allowlist entry only when this installation added it. `docs/agent-integration.md` is the user-facing manual.

The optional integration also installs an owned, removable foreground-launch
block in the user's shell startup file when the installed command supports it.
Service, remote, help, and noninteractive commands retain their arguments.
Visible interactive launches stay in their own terminal's process tree; the
ownership guard itself does not trust inherited addresses more broadly.

## Failure modes

| Failure | Behavior |
|---|---|
| iTerm2 API disabled | Command fails with the exact setting to enable; state is not advanced. |
| State JSON invalid | Command fails loudly and preserves the file for recovery. |
| Concurrent commands | The second command waits for the owned state lock, then reads fresh state. |
| Caller detached from its tab | The command fails before rendering; `PANE_ANCHOR` overrides. |
| Inherited address expired | Recover only a unique session on the caller's verified terminal, otherwise refuse before rendering. An explicit expired address always refuses. |
| Wrong-tab split | The new browser closes and the command fails. |
| User navigates during split | The new browser closes; user focus is not restored or redirected. |
| WebKit is retiring a content process | Document opening has a separate 30-second deadline instead of the 10-second helper deadline. |
| Document helper reaches its deadline after creating a pane | A private receipt identifies it; the pre-split session list and unique profile recover it if termination precedes the receipt. |
| WebKit reaches its 400-process limit | The doctor fails with the measured count before a false all-clear. |
| Layout cannot settle | The watcher records the unchanged signature and stops retrying until shape changes. |
| Repeated external resizing | The burst guard pauses mutation for 60 seconds. |
| Diagram the renderer rejects, including any unsupported type | `mdrender` prints one line per failed diagram and the supported types, exits 1 and writes no page; `pane` refuses before opening anything, and a pane already showing the previous page keeps it. |
| Failed update | The installer restores the previous runtime symlink and watcher. |
