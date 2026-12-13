# Using Azkript

[Back to the overview](README.md) · [Development](DEVELOPMENT.md) · [Privacy and local data](PRIVACY.md)

Azkript is beta software for Windows x64. Current builds are unsigned. Keep independent backups and work on copies of important drafts while assessing a build.

## First script

1. Run the portable app or install the per-user Windows build.
2. Open a copy of an `.fdx` script, choose a template, or start with the included sample.
3. Write using screenplay paragraph types, then save an FDX copy. Use PDF export for a reading copy.

On Windows, **Save As** creates a `.fdx` screenplay. Use **Save as Template**
to write a `.fdxt` template. **Tools → Writing Tips** searches the built-in
screenplay tips offline.

The browser interface can be opened from `app/index.html`. Desktop builds provide native file dialogs, recovery and Windows speech export.

The desktop Start Center offers the latest crash-recovery copy. When a new
draft needs that recovery slot, Azkript archives the earlier copy first. Open
**File → Backup → Earlier recovery copies** to recover an archived draft and
save it under a filename of your choice.

Press **F6** in Write view to move between the screenplay and its controls.
Inside the screenplay, **Tab** and **Shift+Tab** still change the paragraph type.

## Moving from the older Windows profile

On first launch, Azkript copies drafts and settings from
`%APPDATA%\Final Draft Studio` into `%APPDATA%\Azkript`. The original folder
stays in place. Close the old app before launching Azkript. If migration
stops, choose **Retry** after closing the old app or **Quit** to try later.
**Continue** can create a new workspace that takes precedence on later launches.

If both profiles already have a workspace, Azkript keeps its current one.
It never combines Chromium database files. If both have different crash
recovery drafts, the current one stays in Start Center and the older
profile's draft appears in **File → Backup → Earlier recovery copies**.
Completed migrations are left alone.

To retrieve a workspace that stayed behind, close both apps and make a
separate copy of the old profile folder. In a new PowerShell window, set
`$env:AZKRIPT_USER_DATA` to the full path of that **copy**, then launch
Azkript from that window. Use **Save As** to save the draft to a new FDX
file outside either profile. Close the app and that PowerShell window
before launching Azkript normally.

## Feature reference

- Screenplay editing with paragraph types, keyboard shortcuts and SmartType.
- Page view, scene navigation, index cards and a beat board.
- Native Open, Save and Save As, recent documents and recovery drafts.
- Title pages, revision marks, Find and Replace, reports and PDF export.
- FDX/FDXT import/export, including supported production metadata.
- Light and dark themes, configurable appearance and OS speech voices.
- Portable Windows app and a per-user installer.
- Writing/Production workspaces, saved layouts and configurable quick access.
- Unified scene/note/beat/cast/tag search and a linked notes scratchpad.
- Multi-script project folders with a shared cast/location bible.
- Previewed scene restructuring, named draft milestones and scene/dialogue comparisons.
- Issued production pagination with A/B overflow pages, omitted-page notices and stable scene numbers.
- Revision PDF packets, changed-page lists, breakdown CSV and rehearsal/department reports.
- PDF preflight, previewed Fountain/structured-text exchange, table-read timing and WAV export.
- Scoped comments, offline review permissions, draft approvals and clean review copies.
- Scene-linked story timelines, continuity evidence, character arcs and alternate story branches.
- Writer-assigned pacing, embedded storyboards/animatics, rehearsal recordings and production dependency graphs.

## Workspace and projects

The titlebar **Workspace** button and command palette open layouts, search,
scratchpad, projects, scene operations and milestones. `Ctrl+Shift+F` searches
scenes, notes, beats, characters and tags. Layouts and per-document positions
stay in the local profile; notes travel in the AzkriptData section of FDX files.
Other editors may discard those private notes. A project folder contains a
`project.azkproj` manifest, independent FDX scripts, and a shared plain-text bible.
Adding a script creates a copy. Named milestones remain in local version history
and are kept when automatic snapshots rotate.

## Production and handoff

The titlebar **Production and handoff** button and command palette open the
production tools. Issue and lock a baseline before editing an issued script. Expansion
creates insertion pages such as 12A/12B; removing an issued page's content keeps
an OMITTED sheet. Scene numbers remain stable, including inserted scenes. Page
geometry changes and moving issued paragraphs require unlocking and reissuing.
Document Check, Compatibility and PDF preflight flag duplicate scene numbers.
They leave your numbering intact.
If the two native fields for a scene disagree, Compatibility flags the
conflict. An archive preserves both until you change the number. Clean and
redacted copies use the number shown in the editor.
Azkript stores its issued boundaries in AzkriptData; native vendor locking is
not inferred or certified. Stable scene numbers and breakdown tags also export
as native FDX data.

Open **Production → Revision packet** while pages are locked. Unlocking
disables revision packets until you undo the unlock or issue the draft again.
**Reissue current draft** replaces the baseline for the whole screenplay.

Revision packets compare the current draft with that baseline, export complete
changed pages, and list changed or withdrawn insertion pages with scene
references. Record the next revision baseline after issuing a packet to compare
successive revisions without losing insertion-page labels. Breakdown exports cover cast, props, costume, locations, vehicles
and effects. Character sides retain complete scenes for cue context. Dialogue,
location and shot reports have separate text exports. Sides, dialogue and shot
reports include relevant text before the first scene heading. Page references
use the printed labels, including custom starting numbers. PDF export runs preflight
for text coverage, rendered overflow, geometry, requested fonts and revision
colors. Font substitution is reported as a warning.

Open **Production and handoff → Revision PDF packet → Production impact**
to compare scenes with the last recorded baseline. Expand a row to see earlier
and current scene numbers, page labels, breakdown tags and linked items. A tag
can change even when no printed page changes. **Export production impact**
writes these rows to JSON, including headings and item names. It leaves out
dialogue, action text and media.

The report matches scene IDs and follows current Story Studio dependencies.
An indirect item is reachable through another link. A deleted scene can still
have links, and a replacement heading with a new ID can appear as a removal
and an addition. Review the suggested follow-ups before recording the next
baseline. Formatting alone does not trigger a scene warning.

Choose **File → Export → Fountain (.fountain)** to download the draft.
For import, open **Production and handoff → Fountain and text exchange**.
The preview shows inferred elements and warns when it omits outline or
boneyard content. Review it before replacing the draft.

Fountain supports forced elements, scene numbers, parentheticals, dual
dialogue and page breaks (`===`). Action keeps indentation and single line
breaks. Each tab becomes four spaces. For a multiline title or author,
leave the field name on its own line and indent each value by at least
three spaces or a tab. The preview warns about omitted title-page fields.
In script text, `*italic*`, `**bold**`,
`***bold italic***` and `_underline_` become editable formatting. Emphasis
can nest within one line. Escape literal markers with a backslash, as in
`\*quiet\*`. Structured text preserves element types and paragraph text,
including custom types, but carries no production metadata or rich formatting.

Table-read settings include pronunciation replacements, per-speaker voice,
rate/pitch and estimated scene duration. Desktop WAV export uses installed
Windows speech voices without playing audio. Browser and Windows voice names
may differ; unavailable requested Windows voices stop export with an error.

Review packets (`.azkreview`) contain a read-only clean screenplay and one
invitation granting read, comment or approval permissions. The owner imports a
single response (`.azkresponse`) that matches the invitation and unchanged
draft. An approver can comment or approve in one response. Resolve open
comments before requesting approval. Edits invalidate approval, and invitation
responses cannot replace screenplay content. These are offline bearer
permissions with self-reported names, not authenticated collaboration. Clean
review FDX exports remove comments, approval data, scratchpad notes, scene notes,
tags and alternate lines; review history remains in the owner's draft.

## Story studio

The titlebar **Story studio** button and command palette open these tools:

| Tool | Behavior |
| --- | --- |
| Timeline | Resizable timeline lanes, draggable/resizable page spans, scene-page links and beat goals. Overlapping events stack inside a scrollable lane. |
| Continuity | A cast/location/prop scene map and explicit continuity facts. Establish, require and clear checks follow scene order and exclude omitted evidence. Knowledge facts can coexist. |
| Character arcs | Character-state and relationship values with scene-linked evidence, an arc sequence and relationship graph. Values come from the writer. |
| Story branches | Saved alternate scene orders, omissions and endings. Merge previews show before/after scene text; applying is undoable and creates a return branch. Stale drafts and issued/native production references block unsafe merging. |
| Pacing | Writer-assigned scene/beat intensity, dialogue density and estimated duration. A scene can inherit the mean intensity of its linked beats; export the pacing map as CSV. |
| Storyboards | Storyboard lanes with user-supplied images and credits, shot timing/order, scene links and timed animatic playback. |
| Rehearsal | Role-specific hidden lines, partner cues, adjustable silence, reveal/next/previous controls, microphone takes and imported actor recordings. Takes retain their original line text so later edits are visible. |
| Dependencies | A graph joining scenes, storyboard shots, production assets, scheduled work and revision references. Trace transitive dependencies, flag rewritten source scenes and mark production items reviewed. |

All tools work locally and use document undo/history. Planning data, branches,
images and audio are embedded in AzkriptData when saving FDX. Clean review copies
remove this material. Embedded media has a combined 2 MB encoded budget per draft;
individual uploads must be under 1 MB and microphone takes stop after 45 seconds.
Microphone permission and installed speech voices depend on the system. Leaving
rehearsal stops recording and cues; an unfinished take is discarded.

Continuity uses explicit writer evidence rather than automatic story inference.
Timing is an estimate, intensity is subjective, and production schedules are local
references rather than calendar synchronization. Branch endings support action
paragraphs or the existing Fountain dialogue/action subset inside the final scene.
Other editors may discard AzkriptData and its embedded media.

## Compatibility and limits

Choose **File → Compatibility** to review the FDX Azkript would write for the
current draft. Azkript reopens the outgoing copy to check screenplay text,
formatting, revision marks, ScriptNote text, and scene numbers. The review flags changes to
unmodeled XML and identifies when the copy contains Azkript-only data. Choose
**Save a copy** to write the reviewed version to a different file. An edit that
changes unmodeled XML can also prompt this review during a normal save.
If the review appears during **Export FDX**, **Export a copy** writes the
reviewed bytes and leaves the open draft and its unsaved changes in place.

The three separate FDX exports leave the open draft and save destination intact.

| Export | What the recipient gets |
| --- | --- |
| **Export archive** | The current outgoing FDX checked above, including retained source XML and any Azkript data. Check the warnings for changes to the original. |
| **Export clean review FDX** | A regenerated screenplay with the title page, including contact details and title-page notes, visible scene numbers, omissions and revision marks. It excludes ScriptNotes, workspace data, tags, media, custom headers, the production lock and unmodeled XML. Layout may change. |
| **Export redacted FDX** | A clean copy with a generic filename and title, fresh paragraph IDs, no title page and no original revision marks or history. |

All three keep screenplay text, including omitted scenes. Check for identifying
details in the script before sharing a redacted copy.

Press **Ctrl+Shift+N** to view or edit the note on the current paragraph.
Azkript shows a document-level ScriptNote on the paragraph where its range
starts. When several imported notes share that paragraph, you can read them
together and edit them separately in the originating editor. Check the ranges
there after splitting or joining paragraphs. Unsupported ranges stay in the
original XML and appear as a warning in Compatibility.

Choose **Tools → Script Compare** or **Compare FDX files** in the review.
Select the earlier and later files. The report groups screenplay changes
by scene and lists document-level
metadata changes. Unique exact scene content takes priority over paragraph IDs,
with unique scene headings as a fallback. Repeated headings with insufficient
evidence are shown as uncertain matches. Both files and the current draft stay
intact.

Use **Export report** in Compatibility review or below a successful comparison
to save plain text, standalone HTML or JSON. Reports include findings beyond
the on-screen limit. The default summary includes finding codes and excludes
scene headings, excerpts and detailed messages. Enable details to include
those fields. The comparison excerpts show up to four paragraphs per side,
with up to 240 characters each. Reports omit file paths, raw XML and feedback
form answers. Check detailed messages and excerpts for private information.

### FDX handoff feedback

After checking a draft you plan to exchange, expand **FDX handoff feedback**
in Compatibility review or below the comparison results. Choose the check,
where the draft came from and what you did next. If a warning prompted you
to inspect revision marks but you sent the file unchanged, include that too.
Use **Not verified yet** if you haven't checked the result in the receiving
editor. A practice file and a second check of the same draft don't count as
another handoff.

Review the preview and copy it before changing files or closing the dialog.
Azkript includes only the version, desktop or browser mode and your selections.
**Open issue tracker** opens GitHub separately. Choose **FDX handoff feedback**
and paste the preview if you want to share it. Issues are public. Leave out
drafts, screenshots, names, paths and warning text.

For a later discovery, update the same issue or use **Help → Submit Feedback
→ Feedback about → FDX handoff feedback**. Builds without this form can use
the [GitHub questionnaire](https://github.com/darrenprx/azkript/issues/new?template=fdx_handoff.yml)
directly.

### Other limits

FDX/FDXT compatibility and pagination are implemented independently. Exact
page/line parity with other editors is not guaranteed. Some native metadata can
be preserved or edited without reproducing every originating-editor feature.
Table read depends on the voices installed on the computer.

Design documents, plans, research material, local reports, machine-specific
operations, dependencies and generated builds are kept outside version control.

