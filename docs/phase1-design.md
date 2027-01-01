# Jewelry stock app: Phase 1 design

Dec 23, 2026

## Summary

Phase 1 answers one question well: how many of this item are left? It has no AI. Every count is the sum of stock moves, so no one ever types over a count. It runs on a cheap Android phone and keeps working with slow or no network.

Done when: your sister logs one full restock and one week of sales in the app, and the counts match a hand count at the end of the week.

Build order: data model and stock moves, then the API, then the phone screens, then offline sync, then Excel export. Each step has tests before the next one starts.

This design picks sensible defaults where your sister’s answers are still open. Each one is listed under *Defaults her answers could change*, with what would change.

## Requirements and limits

The app must do nine things, on a phone that is cheap, on data that is costly, on a network that drops.

### What it does

| # | Feature | What she does | Rule |
|---|---|---|---|
| 1 | Add a product from photos | Picks 1 to 6 photos, then enters category, name, price and a count per variant | The app gives a short code, like NK-0042 |
| 2 | Variants | Adds sizes, colours or metals under one product | Each variant has its own count, selling price, buying price and low level. Every product has at least one variant, called “Standard” |
| 3 | Two-tap sale | Taps the item, then taps “Sold 1” | A long press lets her change the number, price, channel or payment |
| 4 | Sold out and low stock | Sees badges on the item grid | Sold out at 0. Low at or below her set level (default 1) |
| 5 | Restock | Adds new pieces to items she already has | Buying price is optional on each line |
| 6 | Quick count | Walks through items and confirms or fixes each count | Every fix needs a reason |
| 7 | Undo and returns | Undoes a sale made by mistake, or takes back a returned piece | Undo and return are new moves, never deletes |
| 8 | Excel export | Taps one button | Downloads products, variants, counts, sales and moves |
| 9 | Price by piece or by weight | Picks one per product | Weight and purity are typed by her. The app never guesses them |

### Limits it must work within

- **Phone:** a cheap Android phone, about 2 to 3 GB of memory, a 360 px wide screen, Chrome. Buttons at least 48 px tall.
- **Data:** each photo is shrunk on the phone to about 1280 px on the long side, around 150 to 250 KB. A 320 px thumbnail (about 20 KB) is made too. The item grid only ever loads thumbnails.
- **App size:** the app’s code is cached on the phone after the first visit. Later visits load almost nothing.
- **Network:** every action works offline and syncs later. No tap waits for the network. A sale shows at once.
- **Size of the shop:** 1 shop, 1 to 3 users, 500 to 2,000 products, 5 to 50 sales a day. One small server is plenty.
- **Correctness:** a count is never wrong because of a retry, a double tap or a late sync. Tests check that the count always equals the sum of moves.
- **Cost:** one small server and one photo bucket. Pick a bucket with low or no download fees.
- **Privacy:** Phase 1 stores no buyer names or numbers. Follow Kenya’s Data Protection Act when that changes in Phase 4.

## Defaults her answers could change

None of these block the build. Each default is cheap to change later, because the data model already has room for it.

| Open question | Default in this design | What changes if she answers differently |
|---|---|---|
| How she records stock today | A notebook | If she uses Excel, add a one-time import of her sheet |
| Supplier invoices and how they price | She types the buying price per piece on restock | If suppliers price per batch, the restock line gets a “total paid” box that divides by the count. Invoice photos wait for Phase 3 |
| Piece or weight pricing (answered Dec 22) | She prices by size. Each size (S, M, L) has its own selling price and its own buying price. Weight pricing stays available for pieces sold by weight | Built in now: see *Prices by size* under Data model |
| Tagging and codes | Her photos log each item. The app also gives it a code like NK-0042, shown in the app, so she can find it by photo or by code. A paper tag is optional, only for pieces that look almost the same | If she already has her own codes, let her type her code instead. Codes stay unique per shop |
| Size of a normal restock | 20 to 80 pieces, added as a list in one go | If it is 200 or more, add a faster bulk list |
| Sizes, colours, metals | Size is picked from S, M and L, or One size. Colour and metal are free text, with recent picks shown | If she tracks more, like stone or chain length, add one more free text field |
| Category codes | NK necklace, ER earrings, BR bracelet, RG ring, AN anklet, ST set, OT other | She can edit the list and the two-letter codes |
| Where sales happen | Each sale has a channel from a list she can edit. It starts with the shop, the main social apps, online marketplaces, phone and referrals. Default is Shop. The app remembers her last pick | She adds, renames or hides channels in Settings. No code change needed |
| How buyers pay | Cash, M-Pesa or Other, with an optional M-Pesa code typed in | Phase 4 matches M-Pesa payments by itself |
| Who else records sales | Owner plus up to 2 staff. Staff can sell and restock. Only the owner can fix counts and edit prices | If she works alone, hide the staff screens |
| Her phone and data | Cheap Android, Chrome, costly data. Photos upload on any network unless she turns on “Wi-Fi only” | If she has an iPhone, test offline storage in Safari early. It is less reliable there |

## High-level design

Four parts: the phone app, one FastAPI server, one PostgreSQL database and one photo bucket. There is no background worker in Phase 1.

*(The original doc has a diagram here. It did not come through when the doc was pasted.)*

The phone saves every action locally and puts it in the outbox. When online, it pushes ops to the server and pulls back changes from other phones. The server handles each op in one transaction against PostgreSQL. Photos skip the server and go straight to the bucket.

## Data model

The `stock_moves` table is the heart of the app. Every other table describes things; `stock_moves` records every change to a count.

### Rules for every table

- Every table has `shop_id`. Every query filters by it.
- Ids are UUIDs. The phone makes the id for anything it creates offline. That id is also the idempotency key (see *Offline sync*).
- Money is a whole number in cents: KSh 1,250 is stored as 125000. Never floats.
- Every row has `created_at`. Rows the phone syncs also have `change_seq`, a number the server raises on each insert or update, so the phone can ask “what changed since 1042?”.

### Tables

| Table | Main fields | Notes |
|---|---|---|
| shops | id, name | One row in Phase 1 |
| users | id, shop_id, name, phone, pin_hash, role (owner or staff) | Phone is unique |
| categories | id, shop_id, name, code_prefix, next_number | Unique (shop_id, code_prefix). Example: Necklaces, NK, 43 |
| products | id, shop_id, code, name, category_id, price_mode (piece or weight), price_cents, metal, weight_g, purity, status (active or archived), notes | Unique (shop_id, code). weight_g and purity required when price_mode is weight |
| variants | id, shop_id, product_id, label, size, colour, metal, code, low_level, price_cents, weight_g_override, avg_cost_cents, is_default | Unique (shop_id, code). Codes look like NK-0042-S, NK-0042-M, NK-0042-L. The default variant uses the product code |
| photos | id, shop_id, product_id, object_key, thumb_key, bytes, taken_at, sort_order, is_cover, status (pending or uploaded) | The embedding column is added in Phase 2 |
| stock_moves | id, shop_id, variant_id, change, kind, reason, ref_type, ref_id, unit_cost_cents, user_id, device_id, happened_at, received_at | Never updated, never deleted. See below |
| sales | id, shop_id, happened_at, total_cents, channel_id, payment_method, mpesa_ref, source_post, status (done or voided), void_reason, user_id, device_id | source_post stays empty until Phase 4 |
| sale_items | id, shop_id, sale_id, variant_id, qty, unit_price_cents, unit_cost_cents | unit_cost_cents is copied from the variant’s average cost when the sale is saved, so old profit never changes |
| intakes | id, shop_id, supplier, note, happened_at, status, user_id | Same name as Phase 3 invoice intake. Phase 1 restocks are intakes with no invoice photo |
| intake_lines | id, shop_id, intake_id, variant_id, received_qty, unit_cost_cents | Phase 3 adds the invoice fields |
| stock_counts | id, shop_id, scope (category or all), started_at, finished_at, user_id | One quick count session |
| count_lines | id, shop_id, count_id, variant_id, expected, counted, reason, move_id | move_id points to the fix move. It is empty when the count matched |
| processed_ops | op_id, shop_id, user_id, op_type, received_at, result | Remembers every op the server has handled, so a resend gives the same answer |

### Sales channels

Channels live in their own table, so she can add a new app any time without a code change.

- **Table:** `channels` (id, shop_id, name, group, sort_order, active). `sales.channel_id` points to it.
- **Endpoints:** GET /channels, POST /channels, PATCH /channels/{id}. Only the owner can add or change them.
- **Hiding:** a hidden channel drops off the sale screen but stays on old sales, so history is kept.
- **Sale screen:** her 4 most used channels show first. The rest are under “More”.

| Group | Starting channels |
|---|---|
| In person | Shop (walk-in), Market or event, Phone call or SMS |
| Social | WhatsApp, WhatsApp Status, Instagram, TikTok, Facebook, X, Snapchat, Telegram, Pinterest, YouTube, Threads |
| Marketplaces | Jiji, Facebook Marketplace, Jumia, Kilimall |
| Other | Her own website, Referral (word of mouth), Other |

### Stock move kinds

| Kind | Sign of change | Made by | ref points to |
|---|---|---|---|
| opening | + | Adding a new product with a starting count | product |
| intake | + | Restock | intake |
| sale | − | Sale | sale |
| void | + | Undoing a sale made by mistake | sale |
| return | + | A buyer brings a piece back | sale |
| fix | + or − | Quick count, or a single count fix | count |

The database enforces these with check constraints: `change <> 0`, the sign must match the kind, and a fix must have a reason.

### How the count is found

The count is never stored as a typed number. It is always worked out:

```sql
CREATE VIEW variant_stock AS
SELECT v.id AS variant_id, v.shop_id,
       COALESCE(SUM(m.change), 0) AS on_hand
FROM variants v
LEFT JOIN stock_moves m ON m.variant_id = v.id
GROUP BY v.id, v.shop_id;
```

An index on `stock_moves (variant_id)` keeps this fast. A shop this size will have tens of thousands of moves after a few years. A sum over that takes milliseconds.

Status comes from the count:

- **Sold out:** on_hand = 0
- **Low:** 0 < on_hand ≤ low_level
- **Check count:** on_hand < 0, or a late move landed before a finished count (see *Offline sync*)

### Average buying price

When a restock line has a buying price, the variant’s average cost is updated in the same transaction:

- If on_hand before the restock is 0 or less: new average = the new price.
- Otherwise: new average = (on_hand × old average + qty × new price) ÷ (on_hand + qty).

A restock line with no price leaves the average as it is. A sale copies the current average into `sale_items.unit_cost_cents`.

### Prices by size

Your sister prices by size. Each size (S, M, L) is a variant with its own selling price and its own buying price.

- **Selling price:** `variants.price_cents`. If a size has none, the product’s price is used.
- **Buying price:** each size keeps its own average cost, so an S and an L of the same necklace can cost her different amounts.
- **Sale:** uses the price of the size sold, and saves that size’s average cost on the sale item.

Example (made-up numbers): NK-0042 sells S at KSh 800, M at KSh 1,000 and L at KSh 1,200. She bought them at KSh 500, 650 and 800.

Test: sell 1 L of that necklace. The sale saves KSh 1,200, the L’s buying price of KSh 800, and only the L count drops.

### Codes

The server makes codes. When a product is saved, it takes the category’s `next_number` and adds 1 in the same transaction: NK-0042, then NK-0043. A product made offline shows “Code coming” until it syncs. Most shoots happen at home on Wi-Fi, so this should be rare.

## Offline sync

The phone acts first and tells the server later. The id the phone gives each action makes a resend harmless: the server does it once, however many times it arrives.

### What lives on the phone

- **Local copy:** products, variants, current counts, categories and thumbnails, in IndexedDB (through a small library such as Dexie). Search and the item grid read only from here, so they work with no network.
- **Outbox:** a list of ops waiting to go. Each op is {op_id, op_type, payload, user_id, device_id, happened_at}. Op types: create_product, edit_product, add_variant, sale, void_sale, return, intake, count_line, finish_count.
- **Photo queue:** shrunk photos waiting to upload, kept apart from the outbox so a slow photo never holds up a sale.

### The sync loop

1. She taps “Sold 1”. The phone writes the op to the outbox and changes the local count at once. The item shows a small cloud mark until it syncs.
2. When the phone is online, it sends up to 50 ops in order to POST /sync/push.
3. The server handles each op in its own transaction. It first checks `processed_ops`. If the op_id is there, it sends back the saved result and does nothing else.
4. Each op comes back as ok, duplicate (already done, also fine) or rejected with a reason. The phone removes ok and duplicate ops. Rejected ops go to a “Needs a look” list on the More screen.
5. The phone then calls GET /sync/pull?since=<last change_seq> and gets every changed row and count since then. This brings in sales made on other phones.
6. If a send fails, the phone waits and tries again: 5 s, 15 s, 1 min, then every 5 min. It also tries when the network comes back or the app opens.

### Photos

1. The phone shrinks each photo to about 1280 px on the long side (JPEG quality 0.7) and makes a 320 px thumbnail.
2. It asks POST /photos/upload-url for two short-lived upload links.
3. It uploads both files straight to the bucket, not through the server.
4. It calls POST /photos/{id}/confirm. The photo row goes from pending to uploaded.

A product can sync before its photos. Until the photo arrives, other phones show a grey box with the code. A “Wi-Fi only” setting holds photos until she is on Wi-Fi.

### Duplicates and conflicts

| Case | What happens | Why |
|---|---|---|
| The same op is sent twice (retry, lost reply) | Done once. The second time returns “duplicate” with the first result | op_id is the primary key of the row it makes, and it is saved in processed_ops |
| She double taps “Sold 1” by accident | The button locks for 1 second after a tap. A 5 second “Undo” bar shows after every sale | Stops the accident without slowing a real second sale |
| Two phones sell the last piece while offline | Both sales are kept. The count goes to −1 and shows “Check count” | A real sale must never be lost. The owner sorts it out with a quick count |
| A sale arrives for an archived item | Kept, and the item shows “Check count” | It was a real sale when it happened |
| A quick count is done while another phone has unsynced sales from before it | The count is saved. When the older sale lands, the item shows “Check count” instead of changing the fix | The app cannot know if she counted before or after that sale |
| Two phones edit the same product | The last edit to reach the server wins, field by field | Edits are rare and only the owner makes them |
| A fix with no reason | Rejected | A fix without a reason breaks the history |

Before a quick count starts, the phone syncs. If it is offline or has unsent ops, it warns her: “This phone has 3 changes not sent yet. Count anyway?”

### Time

Each move keeps two times: `happened_at` from the phone and `received_at` from the server. History is sorted by `happened_at`. If the phone clock is more than 10 minutes off from the server, the app shows a warning.

## API endpoints

All endpoints sit under /api/v1, speak JSON, and take the shop from the login token. Every write takes the id the phone made, so calling it twice is safe. POST /sync/push runs the same code as the single endpoints.

| Method and path | What it does | Who |
|---|---|---|
| POST /auth/login | Phone number and PIN in, long-lived token out | All |
| GET /me | Current user, role and shop | All |
| GET /categories | List categories with their code prefix | All |
| POST /categories | Add a category | Owner |
| GET /products?q=&category=&status=&since= | Light list: code, name, cover thumbnail link, variants and counts | All |
| GET /products/{id} | One product with variants, photos and counts | All |
| POST /products | Create a product with its variants and starting counts. Returns the new code | Owner, staff |
| PATCH /products/{id} | Edit name, price, weight, purity, status | Owner |
| POST /products/{id}/variants | Add a variant with a starting count | Owner, staff |
| PATCH /variants/{id} | Edit label, size, colour, low level, selling price | Owner |
| GET /variants/{id}/moves | Full history of one variant’s count | All |
| POST /photos/upload-url | Two short-lived upload links (full and thumbnail) | Owner, staff |
| POST /photos/{id}/confirm | Mark the photo as uploaded | Owner, staff |
| PATCH /photos/{id} | Set cover or order | Owner, staff |
| DELETE /photos/{id} | Remove a photo | Owner |
| POST /sales | Record a sale: items, channel, payment, optional M-Pesa code, happened_at | Owner, staff |
| POST /sales/{id}/void | Undo a sale, with a reason. Adds void moves | Owner, staff |
| POST /sales/{id}/returns | Take back pieces from a sale. Cannot return more than was sold | Owner, staff |
| POST /intakes | Restock: lines of variant, qty and optional buying price | Owner, staff |
| POST /counts | Start a quick count for a category or all items | Owner |
| POST /counts/{id}/lines | Confirm or fix one variant: counted, expected, reason | Owner |
| POST /counts/{id}/finish | Close the count and return a summary | Owner |
| GET /alerts | Sold out, low and check count lists | All |
| POST /sync/push | Up to 50 ops. Returns ok, duplicate or rejected for each | All |
| GET /sync/pull?since= | Every changed row and count since that change number | All |
| GET /export.xlsx | Excel file with sheets: Products, Variants and counts, Sales, Moves | Owner |
| GET /health | Is the server up | None |

### Sample sale request

```
POST /api/v1/sales
{
  "id": "6f1c2b0e-8d1a-4c55-9a7e-0b5a3d9f2e10",
  "happened_at": "2027-01-09T14:32:05+03:00",
  "channel_id": "3a9e7c41-...",
  "payment_method": "mpesa",
  "mpesa_ref": null,
  "items": [
    {"variant_id": "0b7e...", "qty": 1, "unit_price_cents": 120000}
  ]
}
```

The server saves the sale, its items and one sale move per item in one transaction. It fills `unit_cost_cents` from the variant’s average cost. It returns the sale and the new counts.

## Phone screens and flows

The app has four tabs at the bottom: Items, Add, Restock and More. A sale starts from Items, because she always looks for the piece first.

### Items (home)

```
+--------------------------------+
| Synced 2 min ago        3 Low  |
| [ Search code or name     ]    |
| (All)(Necklaces)(Earrings)...  |
| (Sold out)(Low)(Check)         |
| +--------+ +--------+ +------+ |
| | photo  | | photo  | |photo | |
| |NK-0042 | |ER-0107 | |RG-01 | |
| |  5 left| |SOLD OUT| | Low 1| |
| +--------+ +--------+ +------+ |
|  ...grid of thumbnails...      |
| [Items] [Add] [Restock] [More] |
+--------------------------------+
```

- Three thumbnails per row. Each shows the code and the count badge.
- Search matches code or name as she types. Typing “42” finds NK-0042.
- The top line shows sync state: “Synced”, “3 changes waiting” or “Offline”.

### Item sheet and the two-tap sale

Tap 1 opens the item sheet. Tap 2 is “Sold 1”.

```
+--------------------------------+
| < photo carousel (1 of 4) >    |
| NK-0042  Gold chain necklace   |
|--------------------------------|
| S  KSh 800     4 left  [Sold 1]|
| M  KSh 1,000   1 Low   [Sold 1]|
| L  KSh 1,200   0       [ -- ]  |
|--------------------------------|
| [Restock] [Fix count] [History]|
+--------------------------------+
```

- After “Sold 1” a bar shows for 5 seconds: “Sold 1 NK-0042 40 cm. 3 left. Undo”.
- A long press on “Sold 1” opens a small form: number, price, channel, payment, M-Pesa code. It remembers her last channel and payment.
- “Fix count” is for the owner only. It asks for the real count and a reason.

### Add a product

1. **Photos:** take or pick 1 to 6. Tap one to make it the cover.
2. **Details:** category (sets the code letters), name, price mode (piece or weight). For weight: weight in grams and purity, both required.
3. **Variants:** tap S, M or L, or “One size”. Each size gets its own count, selling price and buying price (optional). Colour and metal are optional. Low level defaults to 1.
4. **Saved:** the code shows large: “Write NK-0042 on the tag.”

### Restock

1. Search and tap each item that came in. It joins a list.
2. For each line, type how many came and, if she knows it, the buying price per piece for that size.
3. Optional supplier name.
4. Review the list, then “Save restock”. All lines are saved together as one intake.

### Quick count

```
+--------------------------------+
| Count: Necklaces    12 of 40   |
| [=========-----------------]   |
|          [ big photo ]         |
| NK-0042  40 cm gold            |
| App says: 4                    |
|                                |
| [  Matches  ]   [ Different ]  |
+--------------------------------+
```

- “Matches” saves the line and moves on. No stock move is made.
- “Different” asks for the real number and a reason from a short list: Missed sale, Lost or stolen, Damaged, Given away, Found extra, Typing mistake, Other (with a note).
- At the end she sees a summary: 40 counted, 3 fixed, net −2 pieces.

### More

- **Export to Excel:** one button. The file downloads to the phone.
- **Needs a look:** ops the server rejected, each with its reason.
- **Settings:** Wi-Fi only photo upload, default low level, category list, sales channels.
- **Staff:** add or remove staff, owner only.

### Screen rules

- Big buttons, at least 48 px tall. One main action per screen.
- Plain words: “Sold out”, not “Out of stock (0)”. “Low”, not “Below reorder point”.
- Every count on screen comes from the local copy, so it shows instantly.

## Test cases

Each stock move kind has its own tests, plus tests for duplicates, offline order and shop safety. After every test, the count must equal the sum of moves.

| Area | Test | Expected result |
|---|---|---|
| Opening | Add a product with two variants, counts 3 and 0 | Counts 3 and 0. One opening move (+3). No move for 0. The second variant shows Sold out |
| Opening | Add a weight-priced product with no weight | Rejected: weight and purity are required |
| Sale | Variant at 3, sell 1 | Count 2. One sale move (−1). sale_items.unit_cost_cents equals the variant’s average cost |
| Sale | Send the same sale op twice | One sale, one move. The second reply is “duplicate” with the same result |
| Sale | Variant at 1, two phones each sell 1 offline, then sync | Both sales kept. Count −1. Variant shows Check count |
| Sale | Sell 1 at a typed price lower than the list price | Sale saves the typed price. List price does not change |
| Void | Void a sale of 2 | One void move (+2). Sale status is voided. Count back to before the sale |
| Void | Void the same sale twice | Second time changes nothing and returns the first result |
| Return | Sale of 2, return 1 | One return move (+1). Count goes up by 1 |
| Return | Sale of 2, try to return 3 | Rejected: cannot return more than was sold |
| Intake | Variant at 2 with average KSh 1,000. Restock 5 at KSh 1,300 | Count 7. Average KSh 1,214.29 |
| Intake | Restock 4 with no buying price | Count up by 4. Average does not change |
| Intake | Variant at −1, restock 3 at KSh 900 | Count 2. Average KSh 900 |
| Fix | App says 4, counted 3, reason “Lost or stolen” | One fix move (−1) with the reason. count_line points to it |
| Fix | Fix with no reason | Rejected |
| Fix | Count matches | count_line saved. No move made |
| Fix | A sale with happened_at before a finished count syncs after it | Sale is kept. Variant shows Check count. The fix is not changed |
| Status | low_level 2: counts 3, 2, 0 | None, Low, Sold out |
| Invariant | Run a random mix of 500 ops, then replay them in a new order with duplicates | Final counts are the same both times. Every count equals the sum of its moves |
| Database | Insert a move with change 0, or a sale move with + change | Rejected by the check constraint |
| Database | Try to UPDATE or DELETE a stock move | Blocked (by a trigger, or by the app’s database role) |
| Shop safety | A user of shop A asks for a product of shop B | 404, as if it does not exist |
| Roles | Staff tries to fix a count or change a price | 403 |
| Codes | Add three necklaces in a row | NK-0042, NK-0043, NK-0044. No gaps or repeats, even when two are saved at once |
| Export | Export with 20 products and 30 variants | The file opens in Excel. The Variants sheet has 30 rows, and each count matches the app |

The average cost can depend on the order ops arrive in. The invariant test checks counts only, not averages.

## Trade-offs

Most choices here pick the simple option that is right for one small shop. Each one says when to look again.

| Decision | Picked | Why | What it costs | Look again when |
|---|---|---|---|---|
| How to get a count | Sum the moves every time | Always right. Nothing to keep in step | A little slower as moves grow | A shop passes about 1 million moves. Then add a cached count table updated in the same transaction |
| Ids | The phone makes UUIDs | Works offline. The id doubles as the idempotency key | Ids are long and not human-friendly | Never. Codes like NK-0042 are the human-friendly part |
| Codes | The server makes them | No two phones can make the same code | A product made offline waits for its code | She often adds products offline. Then give each phone a reserved block of numbers |
| Two sales of the last piece | Keep both, show −1 and Check count | A real sale is never lost | A count can be wrong until she checks | Never. Losing a sale is worse |
| Product edits from two phones | Last edit wins, field by field | Simple. Edits are rare | One edit can be lost | Staff start editing products often |
| Phone app | PWA in the browser | No app store. One code base. You know React | Less control of camera and storage. Weaker on iPhone | She needs barcode scanning or a store listing |
| Thumbnails | Made on the phone | No background worker needed in Phase 1 | Trusts the phone to send good files | Phase 2 adds a worker. It can make thumbnails then |
| Photo upload | Straight to the bucket with short-lived links | The server never carries photo bytes | One more step to get right | Never |
| Buying price | Weighted average per variant | Simple and good enough for a small shop | Not exact for tax-style FIFO costing | An accountant asks for FIFO |
| Login | Phone number and PIN | No SMS cost. Fast on a shop floor | Weaker than a code by SMS | More shops join in Phase 5 |
| Database | PostgreSQL now, pgvector added in Phase 2 | Same stack as VoltRoute. Room for photo search later | Needs a real server, not a free toy database | Never for this app |

### What to revisit as it grows

- **Phase 2:** add the embedding column and a background worker. Move thumbnail making to the worker.
- **Phase 3:** add invoice fields to intakes and intake_lines. Landed cost joins the average cost rule.
- **Phase 5:** many shops. shop_id is already on every table, so add row-level security in PostgreSQL and shop sign-up.

## Phase 1 prompt for Claude Code

Save this doc in the repo as docs/phase1-design.md and the plan as docs/plan.md. Then send these prompts one at a time. Try each part on your phone before the next.

### Prompt 1: backend and data model

> Read docs/plan.md and docs/phase1-design.md. Build the Phase 1 backend:
> FastAPI, PostgreSQL, Alembic migrations, all tables in the Data model
> section, the check constraints, and the variant_stock view.
> Add every endpoint in the API endpoints section, with phone number + PIN
> login and owner/staff roles.
> Done when: every test in the Test cases section passes, including the
> random replay test, and docker compose up starts the API and database.
> Tell me your plan in a few sentences first.

Opus 5.6, medium effort.

### Prompt 2: phone app

> Build the Phase 1 phone app from docs/phase1-design.md: React PWA,
> phone-first, 360 px wide. Screens: Items, item sheet with two-tap sale,
> Add product, Restock, Quick count, More. Shrink photos on the phone to
> 1280 px and make 320 px thumbnails before upload. Use the upload-url
> endpoint so photos go straight to the bucket.
> Done when: I can add a product with 3 photos and 2 variants, sell one,
> undo it, restock, and run a quick count, all on my phone.

### Prompt 3: offline sync

> Add offline sync from the Offline sync section of docs/phase1-design.md:
> IndexedDB local copy, outbox, photo queue, sync/push and sync/pull,
> retry with backoff, and the Needs a look list.
> Done when: with the phone in airplane mode I can sell 3 items and add 1
> product, then turn the network on and every count matches the server.
> Add a test that sends the same outbox twice and checks nothing doubles.

### Prompt 4: export and polish

> Add GET /export.xlsx and the Export button. Sheets: Products, Variants
> and counts, Sales, Moves. Then have a fresh subagent critique each screen
> like a picky expert would, thinking of a busy shop owner on a cheap
> phone. Then take another full pass. Two rounds max.

After each prompt, send itemized feedback, not “improve it”.
