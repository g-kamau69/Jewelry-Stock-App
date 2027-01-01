# Security rules

How this app stays safe, and what to check before a change goes online. These
rules sit next to rules.md, and both apply to every change.

They follow the topics of the open source guide
github.com/harperaa/secure-claude-skills (MIT licence). That guide is written for
Next.js, Clerk and Convex, so the rules here are rewritten for FastAPI,
PostgreSQL and a phone app that works offline.

## Who may do what
- The shop comes from the login, never from the request. Every query filters by
  shop_id. Another shop's row answers "not found", the same as a missing one.
- Every address needs a login, except login itself and the health check. A test
  walks all of them.
- The server checks the role with Owner or Anyone from app/auth.py. Hiding a
  button is not a check. Staff never receive buying prices.
- Staff may sell from and move stock between all places of their shop. Only the
  owner adds, renames or hides a place.
- An op from sync passes the same checks as a normal request.

## Login
- PINs are stored with argon2. Login tokens are random, last 180 days and are
  stored only as a fingerprint. A new PIN logs out all of that person's phones.
- 5 wrong PINs lock the number for 15 minutes. Each 5 more double the time, up
  to 4 hours. 30 wrong tries from one internet address stop that address for 15
  minutes.
- An unknown number gets the same answers as a wrong PIN.
- Two PINs are checked at a time, because each check needs 64 MB of memory.
- The caller's address comes from CF-Connecting-IP, and only on Render. Never
  trust X-Forwarded-For: anyone can write in it.

## What comes in
- Every body has a schema in app/schemas.py, and every field has a longest or
  biggest value. Use the types already there: Name, Short, Note, Cents, Qty, When.
- Someone who is not logged in may send 20 KB, and someone logged in 5 MB.
  app/limits.py stops the rest while it arrives.
- SQL always goes through SQLAlchemy with parameters. Never put a value into SQL
  text.
- Keep names as they were typed. React shows them as text, so there is no need to
  strip characters. Never use dangerouslySetInnerHTML.
- The type of a shop's logo or photo is read from the file itself. Owners can send
  PNG, JPEG and WebP up to 400 KB. SVG is refused, because it can carry code.
- A spreadsheet can lie about its size: check the unpacked size too. In exports,
  text stays text and is never a formula.

## What goes out
- Errors say what to do, in plain words. They never show code, SQL, or the value
  that was sent, which can be a PIN.
- Logs never hold PINs, tokens, names, phone numbers or what was sold.
- app/headers.py and app/website.py tell the browser what it may load. A new
  outside address for pictures or requests must be added to allowed_sources().
- Online, the list of addresses (/docs) is off.
- Photos are private. Links to them run out.

## Staying up
- A slow or stuck request ends: 5 seconds for a lock, 30 for a query, 60 for a
  transaction that does nothing.
- "The database is busy" answers 504, so phones try again. Never answer 400, 413,
  422 or 500 for something that is not the change's fault: the phone then puts
  a real sale aside.
- Anything that needs much memory or time takes turns (PinTurn and FileTurn).
- A list has a longest length, and a loop over what a phone sent has an end.

## Secrets and packages
- Secrets live in .env on this computer and in Render online. Never in Git, in a
  log or in a message. The repository is public.
- Versions are fixed in requirements.txt and package-lock.json. GitHub checks both
  for known problems on every change and once a week.
- Before adding a package, check its exact name, who makes it and how recent it
  is. Prefer a few lines of our own.

## What the guide has that we leave out
- CSRF tokens: they protect logins kept in cookies. Ours is sent in a header by
  the app itself, so another site cannot use it.
- Clerk, Convex and Stripe: the app uses none of them. Read its payment part again
  before phase 4.

## Before a change goes online
1. Can someone from another shop, or staff, reach this? Write the test.
2. What if it is sent twice, twice at once, very big, or as nonsense?
3. What does it cost if a stranger calls it a thousand times?
4. Does an error or a log show something private?
5. Does a phone that was offline still get its sale saved?

## Known gaps
- A PIN of 4 digits has only 10,000 possible values. The locks make guessing slow,
  and a longer PIN is better, above all for the owner.
- Someone who knows a phone number can lock its login on purpose. Phones that are
  already logged in keep working.
- Our own backups are not set up yet.
- Pillow 13.0.0, used only by the photo worker, can be crashed through ImageMath
  (CVE-2026-137940). We do not use ImageMath. Update to 13.1.0 when it is out.
- PostgreSQL's row-level security, a second wall between shops, comes with
  phase 5.
