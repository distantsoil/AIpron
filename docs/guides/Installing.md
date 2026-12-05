# Installing

You need a computer that stays on (a home server, NAS or mini PC) with Docker and Docker Compose.

```bash
git clone https://github.com/distantsoil/AIpron.git
cd AIpron
docker compose up -d
```

Open `http://<server-address>:8000`.

| Setting | Where | Notes |
|---|---|---|
| Port | `docker-compose.yml`, `ports` | Change the left number, for example `"8080:8000"` |
| Time zone | `TZ=` | For example `Europe/London`. Sets what "tonight" means |
| Data | `./data` | Recipes, photos and household data. Back this folder up |

> [!WARNING]
> AIpron has no logins. Keep it on your home network, or reach it remotely through a VPN such as Tailscale.

**Behind a reverse proxy** (Caddy, Nginx, Traefik): proxy to port 8000. No special settings are needed.
