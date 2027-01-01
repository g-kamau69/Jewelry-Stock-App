# Jewelry stock app

A phone-first stock app for a small jewelry shop in Kenya. The owner
photographs products; each product has variants with their own counts.

Current state and next step: docs/handoff.md.
Phase 1 design: docs/phase1-design.md. The wider plan (docs/plan.md) is not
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
Run the tests for what you changed, once. Run the full suite once at the end.
Don't benchmark, compare old and new, or re-run passing tests unless I ask.
For a risky change like a migration, check as much as you need to.
The count-equals-sum-of-moves tests must always pass.

## How we work
I write the code myself in VS Code, to learn. Do not build features for me
unless I ask. For each step: explain the idea, give me the files to create
(starter files with comments, and tests), let me fill them in, then review
my code.

Exception: for setup and configuration files (Docker, settings, tool config),
write the complete files for me.

## Working style
Before you start, tell me in a sentence or two what you plan to do.
Give me a short update when you start a major part, change the plan,
or launch something slow.
Do what I asked. If you notice other work worth doing, list it at the
end and leave it alone.
Write in plain, simple English.
