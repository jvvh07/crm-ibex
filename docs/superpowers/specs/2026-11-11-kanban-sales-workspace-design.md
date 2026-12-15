# IBEX CRM — Kanban Sales Workspace Design

## Objective

Evolve the existing Pipeline Kanban into a more actionable sales workspace
without changing the IBEX visual identity, data contracts, Supabase schema,
RLS or backend APIs.

## Research synthesis

Competitor documentation supports four useful, non-proprietary patterns:

- **Activity-first priority:** overdue and imminent activities rise before
  future work; no activity is a visible risk signal.
  [Pipedrive](https://support.pipedrive.com/en/article/how-are-deals-ordered-in-the-pipeline-view)
- **Configurable card context:** useful properties, next/last activity,
  associations and compact quick actions belong on the card, not a new page.
  [HubSpot](https://knowledge.hubspot.com/records/customize-the-updated-board-cards?swcfpc=1)
- **Search, filters, details and drag:** operators need to narrow the board,
  edit from context and move cards while respecting permissions.
  [Salesforce](https://help.salesforce.com/s/articleView?id=sf.kanban_use.htm&language=en_US&release=244.14.0&type=5)
- **Sorting is operational:** activity, deal value, close date and owner are
  practical alternate views, rather than a purely visual rearrangement.
  [HubSpot](https://knowledge.hubspot.com/records/manage-records-in-board-view?offer=add-linebreak)

Only the ideas are adopted. The IBEX layout, colors, component system,
terminology and implementation remain original.

## User intent and constraints

- Salespeople should see the next useful action immediately and act without
  leaving the Pipeline.
- Preserve current DnD, lead CRUD, existing filters, pipeline stages, mobile
  behavior, authentication and multi-team isolation.
- Do not fabricate data: use only Lead, Task, Activity and Deal fields already
  available locally.
- Do not introduce dependencies or remote changes.

## Design contract

The board header retains its current structure but adds an explicit “Ordenar”
control and a compact active-view indicator. Each column retains its stage,
count and value; cards retain their visual hierarchy but add one concise
activity/risk line and discoverable, keyboard-accessible quick actions. The
dark premium system remains intact and all new styles consume existing tokens.

On narrow screens, board columns continue horizontal scrolling; controls wrap
before content is hidden. Cards show priority state by label and icon in
addition to color. Drag remains the primary stage-change behavior, while
quick actions provide a non-drag alternative for task scheduling.

## Functional design

1. **Operational sorting:** default “Próxima atividade” orders overdue,
   today, no activity and future activity before falling back to heat. Users
   may choose heat, value or expected close date. Preference is local and
   scoped to the active user/team.
2. **Activity intelligence:** each card derives its next open task from
   existing task records and shows overdue/today/no-activity/future state.
   It does not write data while rendering.
3. **Risk signal:** the existing heat/stalled information stays; the derived
   activity state complements it, never invents a probability or score.
4. **Quick actions:** create a task and open details are exposed as native
   buttons with accessible labels. Create task reuses the existing task flow
   pre-associated to the lead.
5. **Saved operational view:** sort and compact display preference are stored
   in the established team-scoped browser configuration. Filters continue to
   be live, non-persistent controls unless an existing contract says otherwise.

## Error handling and verification

- Missing task data produces the honest “Sem próxima atividade” state.
- A quick action that cannot resolve a lead shows existing error feedback and
  does not navigate or mutate the board.
- Tests cover deterministic ordering, task-state labels, scoped preference,
  quick-action routing, existing DnD and current filters.
- Visual verification covers desktop and narrow board overflow; live
  Supabase/RLS is not claimed without explicit remote validation.
