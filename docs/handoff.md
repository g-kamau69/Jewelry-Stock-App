# Project notes

Where the project stands and how its parts work.

## The project
A phone-first stock app for my sister's jewelry shop. Her Sunday photo shoot
becomes stock intake.

## Decisions so far
The rules are in rules.md and the full design is in phase1-design.md. Also:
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

## Done
- Design saved as docs/phase1-design.md. Its diagram was lost in pasting.
- Installed and checked: Git 2.56.1, Python 3.13.17, Node 26.15.1,
  Docker 29.8.2.
- Setup files written: docker-compose.yml, .env.example, .gitignore,
  tests/test_step1.py.
- Step 1 finished on my computer on 2026-12-31: PostgreSQL 17 runs in Docker
  and all 5 checks pass.
- This project's database is on port 5434. The PostgreSQL 18 installed on
  Windows uses 5432, and the voltroute-db container uses 5433.
- On this computer, run Python as `py -3.13` (plain `python` is not found).
- Step 2, the stock_moves table, is written in
  backend/migrations/versions/0001_stock_moves.py, with 42 tests in
  backend/tests.
- The phase 1 backend is written: login, products, sales, undo, returns,
  restock, quick count, sync, photos, alerts and Excel export. It has 100
  tests in backend/tests.
- `docker compose up -d --wait` starts the database and the API. The API is at
  http://127.0.0.1:8000/docs
- The phase 1 phone app is written in frontend/ (React, Vite, Dexie): Items,
  two-tap sale, undo, returns, Add, Restock, Quick count, Excel, staff and
  settings, all working offline. The same `docker compose up` command serves
  it at http://127.0.0.1:8080. Add `--build` after changing the code.
- Phone app tests: in frontend, `npm install` once, then `npm test`.
- Each shop has its own look: name, colour, logo and welcome photo. The owner
  sets it under More, Shop look. See "The look of a shop" below.
- The styles are in frontend/src/styles, one file for each part. The laptop
  layout is laptop.css.
- Screens reach the server only through frontend/src/api, one file for each area.
  The backend has the same split in app/schemas.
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

## The look of a shop
- The server keeps it: shops.colour and the shop_pictures table (migration 0007).
  It comes with every sync, and each phone keeps a copy (lib/look.js), so the
  login page shows it too, also after logging out.
- A phone that nobody has logged in on does not know the shop yet. It shows the
  plain look in frontend/src/brand/, called "Jewelry stock" until the app has a
  name of its own.
- The owner picks one colour. lib/palette.js makes the other shades from it and
  keeps words readable in light and dark mode.
- Migration 0007 gave the shops that were already there the look that was built
  into the app before. A new shop starts plain.
- The Android app's name and icon are still the same for every shop.

## Added 2027-01-01
- Each size in each colour has its own count (lib/colours.js, migration 0004).
- Watches have a type and gender. Pieces can be reserved (migration 0005, holds).
- Spreadsheet import: the server only reads the file into rows, the phone shows
  what will be added and sends normal create_product operations.
- Sales page: services/reports.py, in Kenyan days, owner only.
- GitHub builds the Android app on every push that changes frontend/.
- M-Pesa is the payment already picked on every sale.

## Photos by colour
- A photo can carry one of the colours of its piece (photos.colour, migration
  0008). Empty means it shows the whole piece. She picks it under the photo on
  Add an item and on Edit, and only when a piece has two or more colours.
- When a colour is renamed, its photos follow. A new photo is always saved, also
  when its colour is gone by then.
- A piece can have 20 photos.
- This is ready for an online shop later: GET /products/{id} gives every photo
  with its colour and a link that runs out. An online shop needs pictures that
  stay, so it has to copy them, or they need a public place of their own.

## Online
- Security is described in security.md. On Render the list of addresses (/docs)
  is off; on this computer it works as before.
- The app runs at https://jewelry-stock.onrender.com on Render's free plan, with
  the database and photos on Neon. It sleeps when nobody uses it.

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
- Add from photos: each new photo becomes one piece in a list. The model
  suggests category, style, design, colour and how the metal looks, and the
  phone makes a name from them. She checks the list, types prices and saves.
  It works without AI and offline too, then she fills in everything.
- The suggestions come from the same numbers as the search. app/ai/words.py
  has the words it may say, and how sure it must be. After a change there, run
  python -m app.ai.make_words. Karat, weight and plating are left out on
  purpose, because a photo can not show them.
- Measured on 1,764 shop photos of Amazon Berkeley Objects, with the product
  titles as the truth: category right 97.5%, metal look 90%, style 84% (wrong
  1.4%, the rest left empty). On 253 copies made to look like phone photos:
  96%, 83% and 76%. Real phone photos still have to be tried.
- A saved piece is linked to its suggestion (ai_suggestions.product_id), so we
  can compare what the model said with what she kept.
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
- The app has not been on a real phone yet.
- Photos have not been tried online yet.
- There are no backups of our own yet. Neon's free plan only goes back 6 hours.

## Next
1. Open the shop: from backend, run
   `.\.venv\Scripts\python -m app.create_shop`.
2. Check that photos work online.
3. Try it on her phone: one full restock and one week of sales.

## Open design gaps (settle when we reach them)
1. docs/plan.md is missing.
