# Where To Find

Where to watch and read anything. Search a movie, show or book and see:

- **Streaming, free, rent and buy** options from JustWatch (US).
- **Libby** availability at your libraries: available now, or holds and estimated wait.
- **Hoopla** eBooks, audiobooks and comics.
- **Parents' guide** on every result: the content details from Common Sense Media,
  category by category (violence, language, sex, drinking and more), with how much
  of each there is. Details only, no age verdict. That call is yours.

No accounts. Your libraries are saved in your browser (`localStorage`) and sent with each search.

Live: https://wheretofind.exe.xyz

## How it works

- Zero dependencies: Node's built-in HTTP server, `fetch`, `node:sqlite` and `node:test`.
- The server is a thin, cached proxy to the catalogs. Lookups are cached in SQLite
  (hours for availability, up to a week for parents' guides). No user data is stored.

### Data sources

These are the public endpoints each service's own web app uses. They're unofficial and can change.
JustWatch's official API is only for paying partners.

| Source | Endpoint | Used for |
|---|---|---|
| JustWatch | `apis.justwatch.com/graphql` | title search and offers |
| Libby | `locate.libbyapp.com/autocomplete/{q}` | finding your library |
| OverDrive | `thunder.api.overdrive.com/v2/libraries/{key}/media` | catalog search and availability |
| Hoopla | `patron-api-gateway.hoopladigital.com/graphql` | catalog search |
| Common Sense Media | `commonsensemedia.org` public review pages | parents' guides |

## Run locally

```sh
npm run dev   # http://localhost:8000
npm test
```

Environment: `PORT` (default 8000), `DATA_DIR` (default `./data`).

## Deploy on exe.dev

```sh
ssh wheretofind.exe.xyz
git clone https://github.com/redreceipt/where-to-find && cd where-to-find
sudo cp deploy/*.service deploy/*.timer /etc/systemd/system/ && sudo systemctl daemon-reload
sudo systemctl enable --now wheretofind wheretofind-deploy.timer
ssh exe.dev share port wheretofind 8000 && ssh exe.dev share set-public wheretofind
```

`wheretofind-deploy.timer` deploys `main` within a minute of its GitHub checks passing: it fast-forwards,
reinstalls the unit files and restarts the server. A commit with failing checks is never deployed.
Logs: `sudo journalctl -u wheretofind-deploy`.

## License

MIT
