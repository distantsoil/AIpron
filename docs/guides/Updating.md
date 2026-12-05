# Updating

```bash
cd AIpron
git pull
docker compose up -d --build
```

Your data lives in `./data`, outside the container, so updates don't touch it. To be safe, download a backup first (see [Backups](Backups.md)).
