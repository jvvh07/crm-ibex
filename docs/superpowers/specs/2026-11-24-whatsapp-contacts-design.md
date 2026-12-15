# WhatsApp Contacts and Conversation Detail Design

## Goal

Turn the WhatsApp inbox into a useful CRM service screen: conversations show
the real contact identity when available, complete message timing and delivery
state, and an explicit path to save a person in the existing CRM contact
directory or create a Lead.

## Constraints

- Keep the existing Vanilla JS, HTML, CSS, Node and Supabase architecture.
- Preserve the approved dark IBEX visual system, existing WhatsApp team/RLS
  isolation, conversations, Leads and messages.
- Do not invent a company or contact name. Use WhatsApp display data when it
  exists; otherwise show an editable empty field/fallback.
- Reuse the existing `clients` entity, storage API and team-scoped RLS as the
  user-facing **Contatos** directory. Do not create a parallel contacts table.
- No remote migration, RLS change, data backfill or destructive operation is
  part of this work.
- Saving a Contact or a Lead is always an explicit user action. Existing
  duplicate safeguards remain in force.

## User Experience

### Conversation detail

The selected conversation keeps its existing message pane and receives a
compact contact summary in the header/right-side inspector. It shows avatar,
name, phone number, linked company/Lead, assigned colleague and conversation
state. The phone is actionable only when a valid `tel:` value exists.

Messages are grouped with a divider per calendar day. Each bubble keeps the
full send/receive time; outbound messages show the existing delivery state as
one/two checks with an accessible text label. Unsupported media retains a
type-aware placeholder instead of an empty or `0` preview.

### Contact actions

The detail surface exposes one primary action, **Salvar contato**, plus the
existing **Vincular Lead** action. Save opens a prefilled modal:

- Name: from the WhatsApp display name when supplied; otherwise required from
  the user before saving.
- Phone: prefilled from the normalized WhatsApp number and editable.
- Company and email: optional, user-entered or inherited from a linked Lead.
- Destination: `Contato` (default) or `Lead`.

Saving as a Contact creates/updates a team-isolated CRM `clients` record,
presented to the user as **Contato**. Saving as a Lead creates a Lead through the current
duplicate-aware Lead creation path, then links the conversation to the
created/existing Lead. The UI reports a duplicate and gives the user the
existing-record route rather than silently creating a second record.

## Data and authorization

The existing team-scoped `clients` entity is the contact directory. It already
holds name, company, email, phone, timestamps, owner and an optional linked
Lead. A conversation resolves a matching saved contact by normalized phone in
the current team cache; its existing `lead_id` remains the only persisted
conversation linkage in this phase. This deliberately avoids schema changes.

All read/write rules use the active CRM `team_id`, existing membership and
role permission checks. WhatsApp contact data is never written to browser
localStorage in Supabase mode. Existing RLS applies to all reads and writes.
The current client schema has no unique phone constraint: duplicate checks
and submit guards reduce accidental duplication but do not guarantee uniqueness
across concurrent browser sessions. No automatic historical backfill is performed.

## Integration boundaries

- `whatsapp-inbox.js` remains the interaction controller and consumes a small
  contact API rather than embedding Supabase writes in rendering functions.
- The existing Leads API/storage owns lead creation and duplicate detection.
- The existing `clients.html` directory is relabelled **Contatos** in
  navigation and owns search, list and record details; it does not duplicate
  the WhatsApp inbox or persistence layer.

## Acceptance criteria

1. Switching to WhatsApp shows only the WhatsApp pane and opening a
   conversation renders its stored messages.
2. A conversation visibly shows available name, company/Lead and valid phone;
   absent data is clearly shown as unknown without fake values.
3. Message dates, times and outbound delivery status are readable and do not
   overlap at desktop or mobile widths.
4. A user can explicitly save a conversation person to the existing Contatos
   directory or create a
   duplicate-protected Lead from the same modal.
5. Contact/Lead creation remains scoped to the active CRM team and does not
   weaken WhatsApp access, RLS or existing Lead behavior.
6. Existing conversations, Contacts and Leads continue to load after the change.

## Out of scope

- Automatic enrichment of company/name from third-party data providers.
- Contact merge, bulk import/export, labels, custom fields and WhatsApp
  message templates.
- Any migration execution, remote Supabase change or a persisted
  conversation-to-contact foreign key.
