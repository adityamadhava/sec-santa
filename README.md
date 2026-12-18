# Secret Santa

A small self-contained Secret Santa app. No npm install, no external database: one Node process and a SQLite file.

## Run

Needs Node 22.13 or newer.

```bash
node server.js
```

- Participants: `http://<host>:3000/`
- Organiser: `http://<host>:3000/admin` (the key is printed in the server log on start)

Each person signs in with their name and a personal 6-character code. The organiser page lists every code with a "Copy message" button, ready to paste into WhatsApp. Eight wrong codes for a name lock that name for 10 minutes.

## Set it up

- `employees.json`: the list of names. Names must be unique.
- `config.json`: title, organisation, budget, dates and rules shown on the page.

Pairings are made on first start and stored in `data/santa.db`. Everyone gives to exactly one person and receives from exactly one person, and nobody gets themselves.

If you edit `employees.json` before anyone has drawn, restarting re-pairs everyone. Once people have drawn, the pairings are kept; start once with `FORCE_RESHUFFLE=1` to wipe and re-pair.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `ADMIN_KEY` | generated, stored in the DB | Key for the organiser page |
| `DB_PATH` | `data/santa.db` | Where the SQLite file lives |

## On EC2

Keep the process alive with pm2 or systemd, for example:

```bash
ADMIN_KEY=choose-something pm2 start server.js --name secret-santa
```

`data/` is git-ignored, so a `git pull` and restart keeps all draws. Do not delete that folder during a deploy.
