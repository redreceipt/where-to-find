# Where To Find

Where to watch and read anything. Search a movie, show or book and see:

- **Streaming, free, rent and buy** options from JustWatch (US), with your own services highlighted.
- **Libby** availability at your libraries: available now, or holds and estimated wait.
- **Hoopla** eBooks, audiobooks and comics.

Sign in (optional) to save your libraries and streaming services, and to import your lists:

- **Goodreads**: Want to Read and Currently Reading, through a bookmarklet or the Goodreads CSV export.
- **JustWatch**: your Watchlist, through a bookmarklet. Shows you've started appear as Watching.

Then **My lists** shows where everything on them is available, with an "Available now only" filter.

Live: https://wheretofind.exe.xyz

## How it works

- Zero dependencies: Node's built-in HTTP server, `fetch`, `node:sqlite` and `node:test`.
- Sign-in is [Login with exe](https://exe.dev/docs/login-with-exe.md). exe.dev's proxy adds
  `X-ExeDev-UserID` and `X-ExeDev-Email` headers for signed-in users, so the app stores no passwords.
  Every user's settings and lists are keyed by that user ID.
- Bookmarklets run on goodreads.com or justwatch.com in your own signed-in browser. They read your list
  with your existing session, open `/import` on this site and pass the list with `postMessage`. The import page
  saves it with this site's login cookie. Your Goodreads and JustWatch credentials never leave those sites.
- Catalog lookups are cached in SQLite (6–24 hours) and shared across users. Lookups don't depend on who's asking.

### Data sources

These are the public endpoints each service's own web app uses. They're unofficial and can change.
JustWatch's official API is only for paying partners.

| Source | Endpoint | Used for |
|---|---|---|
| JustWatch | `apis.justwatch.com/graphql` | title search, offers, service list |
| Libby | `locate.libbyapp.com/autocomplete/{q}` | finding your library |
| OverDrive | `thunder.api.overdrive.com/v2/libraries/{key}/media` | catalog search and availability |
| Hoopla | `patron-api-gateway.hoopladigital.com/graphql` | catalog search |

## Run locally

```sh
npm run dev   # http://localhost:8000, signed in as a fake dev@example.com user
npm test
```

Environment: `PORT` (default 8000), `DATA_DIR` (default `./data`), `DEV_USER=id:email` (local only:
simulates the exe.dev login headers. Never set it in production).

## Deploy on exe.dev

```sh
ssh wheretofind.exe.xyz
git clone https://github.com/redreceipt/where-to-find && cd where-to-find
sudo cp deploy/wheretofind.service /etc/systemd/system/ && sudo systemctl enable --now wheretofind
ssh exe.dev share port wheretofind 8000 && ssh exe.dev share set-public wheretofind
```

Update: `git pull && sudo systemctl restart wheretofind`.

## License

MIT
