# Evidence template (AES shared reference)

**Not a skill.** Copy into reports or PR bodies; fill only what was actually run.

```markdown
## Evidence record

| Field | Value |
| --- | --- |
| Classification | Verified / Assumption / Proposed / Blocked |
| Repository | almona-portfolio-forge |
| Baseline SHA | <full sha> |
| Branch | <name> |
| Worktree path | <absolute path> |
| Dirty tree? | yes/no — if yes, list out-of-scope paths |
| Scope of this change | <bounded file list or “docs/AES only”> |
| Skills applied | <skill ids or “none”> |
| Commands run | <exact commands> |
| Command results | <exit codes / key assertions — no secrets> |
| Gates selected | <workflow or npm script names> |
| Status claim | implemented / verified / blocked / merged / deployed |
| Human approvals | <who/what, or “none”> |

### Status vocabulary (do not blur)

| Term | Means |
| --- | --- |
| implemented | Code/docs exist on a branch or worktree |
| verified | Named commands/gates passed for the claimed SHA/scope |
| blocked | Cannot proceed; conflict or missing approval/evidence |
| merged | Present on the integration branch after review |
| deployed | Running in a named environment with deploy evidence |

### Forbidden claims without evidence

- “Production ready”
- “Constitutionally compliant” (as a global property)
- “Parity proven” without naming oracle/golden artifacts and results
- “0 errors / 0 vulnerabilities” without command output for this SHA
```
