# Secret Santa

A small Secret Santa app with no database and no npm dependencies.

Each person opens the link, types their name and personal 6-character code, picks a gift box, and sees who they are gifting. Everyone gives to exactly one person and receives from exactly one person, and nobody gets themselves.

## How it works without a database

Pairings and personal codes are calculated from two things: the name list in `employees.json` and one secret, `SANTA_SECRET`. The same inputs always give the same pairings and codes, so nothing needs to be stored. Without the secret, nobody can work them out, even with this code in hand.

**Once codes have been sent out, do not change `SANTA_SECRET` or `employees.json`.** Changing the secret changes every code and pairing. Adding, removing or renaming a person changes some pairings.

## Set it up

- `employees.json`: the list of names. Names must be unique.
- `config.json`: title, organisation, logo, budget, dates and rules shown on the page.
- `SANTA_SECRET` (environment variable, 8+ characters): keep it private. It is also the key for the organiser page.
- `SANTA_CHAIN` (environment variable, optional): fixed pairings. `A>B>C` means A gives to B and B gives to C; separate several chains with `;`. Names must match `employees.json`. Set it before anyone looks at their match, because it also changes a few other pairings.

## Deploy on Vercel

1. Import the repo in Vercel (no build settings needed).
2. In Project Settings → Environment Variables, add `SANTA_SECRET` with a long private value.
3. Redeploy.

- Participants: `https://<your-site>/`
- Organiser: `https://<your-site>/admin` — enter `SANTA_SECRET` to see every person's code, with a "Copy message" button ready to paste into WhatsApp, and, after entering a second code, who has whom. The second code is derived from `SANTA_SECRET`; print it with `SANTA_SECRET=your-secret node -e "console.log(require('./lib/santa').PAIRS_KEY)"`.

## Run locally or on your own server

```bash
SANTA_SECRET=your-secret node local.js
```

Needs Node 20 or newer. Set `PORT` to change the port (default 3000).
