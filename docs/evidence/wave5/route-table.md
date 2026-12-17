# FP-029 W5-A — Canonical Studio route table

Single fabricator hierarchy: **`/fabricator/studio/*`** via `StudioLayout`.
Legacy wizard / master layout / flat dashboards redirect into Studio.

## Canonical (auth required · noindex)

| Path | Surface |
|------|---------|
| `/fabricator` | → `/fabricator/studio/command` |
| `/fabricator/studio` | → `command` |
| `/fabricator/studio/command` | Command center (**canonical fabricator dashboard**) |
| `/fabricator/studio/projects` | Project list |
| `/fabricator/studio/projects/:projectId` | Project workspace |
| `/fabricator/studio/projects/:projectId/positions/:poseId/{measuring\|design\|bom\|optimization\|commercial\|production}` | Pose workflow |
| `/fabricator/studio/design/*` | Design studio (legacy flat; still under Studio shell) |
| `/fabricator/studio/production` | Production floor dashboard |
| `/fabricator/studio/production/{workshop\|quality\|delivery\|orders}` | Production sub-surfaces |
| `/fabricator/studio/data/{profiles\|accessories\|profile-studio\|tuning\|tuning-no-dxf\|customers\|patterns\|stock\|integrations}` | Data studio |
| `/fabricator/studio/orders` | Orders |
| `/fabricator/studio/approvals` | Manufacturing approvals |
| `/fabricator/studio/reports` | Reports |
| `/fabricator/studio/help` | Operator help |

## Redirects into Studio (G12 orphans closed for fabricator)

| Former | Now |
|--------|-----|
| `/fabricator/wizard` | `/fabricator/studio/projects?new=true` |
| `/fabricator/workflow/*` | Studio pose redirect helper |
| `/fabricator/engineering-bay/*` | Studio design redirect |
| `/fabricator/*` (other) | `/fabricator/studio/command` |
| `/production` · `/production/*` | `/fabricator/studio/production` |
| `/projects` · `/projects/*` | `/fabricator/studio/projects` |

## Deprecated / not mounted

| Artifact | Status |
|----------|--------|
| `MasterLayout.tsx` | Orphan — `@deprecated`; not in `App.tsx` |
| `FabricationWorkflowWizard` route | Removed from router; component may remain for tests |

## Non-fabricator dashboards (out of W5-A fabricator shell; not claimed consolidated)

Admin / national / executive / technician dashboards remain separate product surfaces outside Fabricator Studio. Fabricator Pro uses **one** canonical command surface: `/fabricator/studio/command`.
