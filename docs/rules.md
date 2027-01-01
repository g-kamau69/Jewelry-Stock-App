# Project rules

A phone-first stock app for a small jewelry shop in Kenya. The owner
photographs products; each product has variants with their own counts.

Current state and next step: handoff.md.
Security rules, for every change: security.md.
Phase 1 design: phase1-design.md. The wider plan (plan.md) is not
in the repo yet.

## Phases
0 learn how she works, 1 counts with no AI (current), 2 photo AI,
3 invoice intake, 4 money and M-Pesa, 5 other shops.

## Stack
- Backend: FastAPI (Python), PostgreSQL (pgvector comes in Phase 2), Alembic
- Frontend: React PWA, phone-first (360 px wide), works offline
- Local data on the phone: IndexedDB with an outbox of ops
- Photos: S3-style bucket; shrink on the phone (1280 px + 320 px thumb)
  and upload straight to the bucket with short-lived links

## Rules that never change
- A count is never edited directly. Every change is a row in stock_moves.
  The count is the sum of moves. Stock moves are never updated or deleted.
  Mistakes are fixed with a new move (void, return or fix).
- A move also says in which place it happened. The count of a place is the sum
  of the moves there. Moving stock to another place is two moves, one out and one
  in, so the total stays the same.
- A fix move always has a reason.
- Every table has shop_id, and every query filters by it.
- Save unit_cost on sale_items at the moment of sale, so old profit never
  changes when costs change.
- Money is a whole number in cents. Never floats. Each size has its own
  selling and buying price.
- The phone makes the UUID for anything it creates. That id is the
  idempotency key: the same op sent twice is done once.
- Never reject a real sale because the count would go below zero. Save it
  and mark the item "Check count".
- The server assigns product codes (NK-0042; sizes are NK-0042-S).
- Login is phone number + PIN.
- Sales channels are an editable table (sales.channel_id), never a fixed list
  in code.
- AI only suggests. The owner confirms before anything is saved.
- Never guess metal purity or weight from a photo. The owner types them.
- Keep phone data use low. No full-size images in lists.

## Testing
Every change comes with tests, and the full suite runs before a push. The tests
that compare each count with the sum of its moves must always pass.
