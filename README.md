# Peerimeter Dashboard

The Peerimeter Dashboard is a small React and TypeScript control panel for the
current Peerimeter Service API. It supports API-key or configured GitHub SSO sign-in, creating and
listing managed networks, listing registered peers, editing peer display
metadata, deleting peers, copying install/join commands for Linux, macOS, and
Windows, and authorizing or revoking named CLI credentials.

![Slow demonstration of dashboard sign-in, network creation, peer editing, and join commands](public/dashboard-demo.gif)

## Current API limits

The **WireGuard peer links** graph uses live reports from a PostgreSQL-backed
Peerimeter Service. Click a graph node or use the two node selectors to inspect
the paths in both directions. A missing or expired report displays as
`unknown`. The graph refreshes every ten seconds and keeps registration
counts separate from connection health.

The dashboard follows the service's current API. API-key sign-in is controlled
by the service and defaults off when GitHub SSO is configured. The dashboard
uses the entered API key to exchange it for a signed, HttpOnly service cookie.
After a successful exchange, the key is cleared from the dashboard's
credentials; tab-scoped `sessionStorage` keeps the service URL and auth mode so
the tab can restore the cookie session after a reload. The API key is not saved
there. The remembered service URL lets a new tab verify and restore the same
browser cookie session without copying API keys between tabs. The signed cookie
expires after 12 hours. GitHub SSO admits active
members of the configured organization team and uses the same service cookie
session. GitHub sign-in needs `sessionStorage` for its OAuth return state; if
the browser denies storage, API-key sign-in and an already active cookie
session still work, but GitHub sign-in is unavailable and a reload may require
signing in again.

Browser enrollment opens a dashboard consent page when an agent runs
`peerimeter-agent join --api-url`. A signed-in administrator selects one or
more existing networks and approves a named CLI installation. The dashboard's
CLI credentials view lists non-secret metadata and can revoke a credential.
The current service authentication model gives dashboard administrators access
to all configured networks; the consent screen narrows each CLI credential's
network scope but does not implement per-user roles. CLI authorization requires
the service's PostgreSQL storage backend for durable, one-time code redemption.
Revocation blocks future API requests, but does not stop a running WireGuard
tunnel or remove its peer registrations; the operator must stop/leave the
network and an administrator must remove the peer registration separately.

Peer registration details are read-only. The dashboard saves a display name
and notes as the peer's version 1 node config document. Deleting a peer removes
its registration and saved node config, but does not revoke the network's
shared join token; an agent must join again to register. Network deletion and
network edits are not supported by the current API.

The peer details modal also shows the agent-reported WireGuard engine and
backend, STUN socket behavior, join authentication type, and Termux app version
when available. These values describe the agent's selected runtime; they do not
indicate that peers can reach one another through NAT or firewalls.

## Production deployment and browser authentication

Serving the static dashboard and service API through one HTTPS origin is the
simplest deployment. The dashboard defaults its API URL to its own origin, so
configure the reverse proxy to serve the dashboard files and forward these
paths to `peerimeter-service`:

| Public path | Upstream | Purpose |
| --- | --- | --- |
| `/` and static assets | Dashboard static files | Login screen and UI |
| `/api/` | Peerimeter Service | API and cookie session requests |
| `/auth/` | Peerimeter Service | GitHub OAuth login and callback |

Set `PEERIMETER_PUBLIC_API_URL` to the public HTTPS origin exposed by the
proxy. Keep both services behind the trusted proxy and restrict direct access
to the service and static development server.

For a separately hosted dashboard and service, build the dashboard with
`VITE_SERVICE_URL` set to the service's public URL. Set
`PEERIMETER_CORS_ALLOWED_ORIGINS` to a comma-separated list of the exact
dashboard origins, including scheme and optional port, with no path or
wildcard. Browser requests include credentials, so the service must allow the
exact dashboard origin for cookie-session requests. The service sets `Secure`
and `SameSite=None` session cookies for HTTPS URLs so cross-origin requests can
send the session. Browser privacy settings may still block cookies when
the dashboard and API are on different sites. Test sign-in, session restore,
and sign-out in the browsers you support; prefer the same-origin proxy setup
when cross-site cookies are unavailable.

Sessions are signed and stateless. All service instances must share
`PEERIMETER_AUTH_SESSION_SECRET` (or, when it is derived, the same management
API key). Sign-out clears the current browser's cookie, but a copied cookie
remains valid until its 12-hour expiry or signing-secret rotation. The current
service does not rate-limit the login endpoints; configure request limits for
`POST /api/v1/auth/login` and `GET /auth/github/login` at the trusted reverse
proxy. Keep the shared management API key private and use HTTPS.

Join commands obtain a network-specific bundle on demand. The bundle carries
the network ID and a derived enrollment token scoped to that network; the token
is not the shared management API key. Treat it as a credential: do not paste it
into public logs or tickets. The commands prompt for it without echoing it or
placing it in shell history, and the agent stores it in its protected state
directory after joining. Agent join requires administrator privileges on
Windows and root privileges on Linux/macOS.

## Development

Requirements: Node.js 22, npm, and GNU Make. If `make` is not already
available, install it with your operating system's package manager (for
example, `sudo apt install make` on Debian or Ubuntu). On macOS, install it with
`brew install make`, then add Homebrew's GNU Make binary to the current shell's
`PATH` with `export PATH="$(brew --prefix make)/libexec/gnubin:$PATH"`.
On Windows, use WSL, which provides the Unix utilities used by `make env` too.

Set `VITE_SERVICE_URL` in a `.env` file to prefill the API URL on the login
screen. Vite embeds this public URL into the frontend build; never put API keys
or other secrets in `VITE_*` variables. See [.env.example](.env.example).
Remote service URLs must use HTTPS by default; HTTP loopback URLs are allowed
for local development. To disable this check, set
`VITE_ALLOW_INSECURE_HTTP=true` in `.env` before starting Vite or building the
dashboard. This build-time option allows HTTP service URLs, which expose the
shared API key in transit; use it only on trusted networks. It only relaxes the
service URL check; it does not add TLS to the dashboard server or override a
browser's mixed-content blocking of HTTP API requests from an HTTPS dashboard.

```sh
make install
make env # optional: create .env from .env.example
make run
```

The Vite development and preview servers listen on `0.0.0.0`, making them
reachable through the host's network interfaces. They serve plain HTTP and
have no login gate of their own. Restrict the Vite port to trusted clients; for
shared or untrusted networks, put an authenticated HTTPS reverse proxy in front
and block direct access to the Vite port. The dashboard's API-key sign-in does
not protect the JavaScript served over HTTP from on-path modification. Under
WSL 2's default NAT networking, LAN clients generally need port forwarding;
mirrored networking can provide LAN access subject to firewall rules. See
[Microsoft's WSL networking guide](https://learn.microsoft.com/windows/wsl/networking).

Run `make demo-gif` to regenerate the README demonstration (requires ffmpeg).

Run checks before submitting changes:

```sh
make test
make test-e2e
make test-ui
make lint
make build
make audit
```

For a production build, run `make build`; the static site is emitted to
`dist/`. Browser tests use Playwright and mock the service API so they do not
need a running Peerimeter deployment. Install the browser and system
dependencies with `npx playwright install --with-deps chromium` before running
`npm run test:e2e`. `npm run test:ui` opens Playwright's
interactive test runner. Configure your web server to serve the dashboard files and reverse
proxy `/api/` and `/auth/` to the Peerimeter Service on the same host and HTTPS origin. The
dashboard defaults its service URL to the current origin; on sign-in, provide
the origin that exposes the API root.

### Using Devbox for E2E tests

On Linux and Apple Silicon, the Devbox setup keeps Playwright itself in npm
and provides the matching browser bundle and fontconfig. After installing
Devbox and direnv, allow the repository's `.envrc` once with `direnv allow`.
Then run the npm command directly:

```sh
npm run test:e2e
```

The same command is available through `devbox run e2e`.

The pinned Nix browser bundle is unavailable on Intel macOS, so Devbox skips
its Nix packages there and uses the native npm setup instead. Install Node.js
22 and npm, install Chromium with `npx playwright install chromium`, then run
`npm run test:e2e`. The `.envrc` leaves `PLAYWRIGHT_BROWSERS_PATH` unset on
that platform so Playwright uses its normal browser cache.

## License

MIT. See [LICENSE](LICENSE).
