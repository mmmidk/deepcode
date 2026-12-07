---
name: ai-dev-kit
description: "Agent-ready repo: context packing, tool schemas, patch discipline, regression gates."
category: coding
---

# AI Development Kit

Make an agent productive in a codebase without letting it drift.

## 1. Context packing

An agent is only as good as the files it can see. Pack deliberately.

Priority order:
1. the file being changed
2. its direct importers and imports
3. the test that covers it
4. the type or schema it implements
5. the build entrypoint

Do not paste the whole repo. Paste the closure of the change.

```bash
# the closure of a symbol: definition, callers, tests
rg -n "\bSymbolName\b" --type ts --type js
rg -n "SymbolName" -g '*test*' -g '*spec*'
```

Give the agent the exact commands that build and test, not a description of them.

## 2. Tool-call schemas

A tool the model can call badly will be called badly. Constrain at the schema.

- one required field per tool for the thing that must never be omitted
- enums instead of free strings for mode switches
- no optional field that changes semantics; split the tool instead
- return structured errors with a machine-readable code, not prose
- cap result size and paginate; a 200 KB tool result burns the window

```ts
type PatchArgs = {
  path: string;            // repo-relative, must exist
  oldString: string;       // must occur exactly once
  newString: string;
};
```

## 3. Patch discipline

- one logical change per patch
- replace exact text, never rewrite a whole file to change three lines
- assert the anchor is unique before writing
- run the build and the test after every patch, not at the end
- if a patch fails to apply, re-read the file; do not retry the same anchor

```bash
# verify a tree still parses after a batch of edits
node --check dist/main.js
tsc --noEmit
```

## 4. Regression checks

Pin behaviour, not implementation.

- one test per fixed bug, named for the bug
- snapshot only stable output; never snapshot timestamps or ordering you do not control
- a test that passes without the fix is not a regression test

## 5. Review loop

Before accepting agent output:

1. does it compile with the project's strict flags
2. does it touch only the files it claimed
3. are the error paths handled, or does it fail open
4. are loops over external data bounded
5. is anything hard-coded that should be configuration

## 6. Context hygiene

- drop stale file contents from the window once edited; keep only the current version
- summarise long command output to the lines that matter
- keep a short standing note of decisions so the agent does not re-litigate them
- when the agent repeats a mistake, fix the instruction, not the output

## Failure modes

- **Whole-file rewrites.** Formatting churn hides the real change.
- **Unbounded tool output.** One large result evicts the context that mattered.
- **Tests written after the fix, against the fix.** They encode the implementation.
- **No build gate.** Patches accumulate until the tree no longer parses.
