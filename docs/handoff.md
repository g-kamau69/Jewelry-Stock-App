# Handoff: cloud session to local session

Written when moving from a Claude cloud session to a session on the owner's
computer (Windows, in `Documents\jewelry-stock-app`).

## The project
A phone-first stock app for my sister's jewelry shop. Her Sunday photo shoot
becomes stock intake. The project started in a Claude Duet channel.

## Decisions so far
The rules are in CLAUDE.md and the full design is in docs/phase1-design.md.
Also:
- She prices by size (S, M, L). Each size is a variant with its own selling
  and buying price, with codes like NK-0042-S.
- The channels table starts with the shop, social apps, marketplaces (Jiji,
  Jumia, Kilimall, FB Marketplace), phone and referral.
- shop_id on every table. Money in cents. Phone-made UUIDs. Negative counts
  allowed and flagged "Check count".
- This is a platform for many shops, starting with my sister's. Shops are kept
  apart in the database from the start: when one table links to another shop
  table, the link includes shop_id (see migration 0002).
- Two variants of the same size get different codes: the second one is
  NK-0042-S2.
- The first owner is made with app.create_shop, and staff with POST /staff.
- When there is stock but no earlier buying price, the new price becomes the
  average.

## How I want to work
- Claude writes setup and configuration files completely.
- I write the app code myself in VS Code, to learn. Claude explains, gives
  starter files and tests, then reviews.
- Claude tells me clearly when real development starts.
- Plain, simple English.

## Done
- Design saved as docs/phase1-design.md. Its diagram was lost in pasting.
- CLAUDE.md written.
- Installed and checked: Git 2.56.1, Python 3.13.17, Node 26.15.1,
  Docker 29.8.2.
- Setup files written: docker-compose.yml, .env.example, .gitignore,
  tests/test_step1.py. The checks passed in the cloud on an equivalent
  compose file.
- Step 1 finished on my computer on 2026-12-31: PostgreSQL 17 runs in Docker
  and all 5 checks pass.
- This project's database is on port 5434. The PostgreSQL 18 installed on
  Windows uses 5432, and the voltroute-db container uses 5433.
- On this computer, run Python as `py -3.13` (plain `python` is not found).
- Step 2, the stock_moves table, is written in
  backend/migrations/versions/0001_stock_moves.py, with 42 tests in
  backend/tests. Claude wrote it at my request. I take over the coding when
  we start the real backend and frontend app folders.
- The phase 1 backend is written: login, products, sales, undo, returns,
  restock, quick count, sync, photos, alerts and Excel export. It has 100
  tests in backend/tests. Claude now writes the code at my request.
- `docker compose up -d --wait` starts the database and the API. The API is at
  http://127.0.0.1:8000/docs
- The phase 1 phone app is written in frontend/ (React, Vite, Dexie): Items,
  two-tap sale, undo, returns, Add, Restock, Quick count, Excel, staff and
  settings, all working offline. The same `docker compose up` command serves
  it at http://127.0.0.1:8080. Add `--build` after changing the code.
- Phone app tests: in frontend, `npm install` once, then `npm test`.
- The shop's look (name, logo, welcome photo, colours) lives in
  frontend/src/brand/.
- The laptop layout is the "A laptop" part of frontend/src/styles.css.
- The phone apps are built with `npm run phones` in frontend. The projects are
  in frontend/ios and frontend/android, and the API address is in VITE_API_URL.
- The online version is the root Dockerfile and render.yaml, with the database
  address in DATABASE_URL.
- The online database is PostgreSQL 18 on Neon, in Frankfurt. All backend tests
  also pass on 18.

## How the phone app works
- What she sees is the server's last answer plus the unsent changes on this
  phone (src/lib/stock.js). Counts are never saved on the phone, so a retry
  cannot make one wrong.
- Every shop has its own database on the phone.
- Half-finished forms are kept as drafts. Later, AI suggestions (item details
  from a photo, a restock from an invoice) can fill the same drafts, and she
  confirms them on the same screens.

## Added 2027-01-01
- Each size in each colour has its own count (lib/colours.js, migration 0004).
- Watches have a type and gender. Pieces can be reserved (migration 0005, holds).
- Spreadsheet import: the server only reads the file into rows, the phone shows
  what will be added and sends normal create_product operations.
- Sales page: services/reports.py, in Kenyan days, owner only.
- GitHub builds the Android app on every push that changes frontend/.
- M-Pesa is the payment already picked on every sale.

## Photo AI (phase 2), added 2027-01-01
- The plan is a separate document. The app uses open source models only.
- Find by photo: the phone sends a 320 pixel photo, app/worker.py turns it
  into numbers with the model, and the database gives the five pieces that
  look most alike. She picks one. AI never changes a piece or a count.
- app/ai is the only place that knows the model. AI_MODEL picks it, and empty
  means off: the button is hidden and everything else works as before.
- Tables (migration 0006): jobs, photo_embeddings, ai_suggestions. A new photo
  gets its numbers in the background. Photos from before are added when the
  worker starts.
- The database needs the pgvector extension, so docker-compose.yml uses the
  pgvector image of the same PostgreSQL 17. The data stays.
- The worker needs about 450 MB of memory, too much for the small Render
  plans next to the API. It can run anywhere that reaches the database and the
  photo bucket.
- Measure a model on real photos: python -m app.ai.measure <folder>, in an
  environment with requirements-ai.txt.
- Tests: pip install -r requirements-ai.txt first, or the photo tests are
  skipped.

## Not done
- The app has not been on a real phone yet. It needs an https address first,
  because phones only allow offline use over https.
- No photo bucket yet, so photo uploads answer 503. The settings are in
  .env.example. The bucket must also allow GET and PUT from the app's address
  (its CORS settings). Photos wait on the phone until then.

## Next
1. Open the shop: from backend, run
   `.\.venv\Scripts\python -m app.create_shop`.
2. Put the app online with https, and set up the photo bucket.
3. Try it on her phone: one full restock and one week of sales.

## Open design gaps (settle when we reach them)
1. docs/plan.md is missing, and the first build prompt reads it.
