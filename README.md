<p align="center">
  <img src="app/web/favicon.svg" width="72" alt="">
</p>

<h1 align="center">AIpron</h1>

<p align="center">
  <strong>Recipes, pantry, meal plans and one shopping list for the whole house.</strong><br>
  Self-hosted. Runs in Docker. Your data stays with you.
</p>

<p align="center">
  <a href="LICENSE.md"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial-1F5C43" alt="License: PolyForm Noncommercial"></a>
  <img src="https://img.shields.io/badge/docker-ready-1F5C43" alt="Docker ready">
  <a href="https://ko-fi.com/distantsoil"><img src="https://img.shields.io/badge/support-Ko--fi-C99A1F" alt="Support on Ko-fi"></a>
</p>

![Recipes ranked by what's already in the pantry](docs/screenshots/recipes.png)

## What it does

- **Knows what you have.** Recipes are ranked by how much of each one is already in the pantry.
- **Forgiving about names.** "Green onions" or "scallions", "tumeric" or "turmeric": about 750 ingredient names and common misspellings are recognized, and what you have can stand in for what a recipe asks (dried thyme for fresh, cheddar for jack).
- **Plans the week.** Pick dinners, drag them onto days, and get one list that adds everything up and sorts it by aisle.
- **Shops like a person.** Stores sell whole packs, so the list says "buy 1 lb, 6 oz left over" and suggests a meal to use it up. Fish and chicken go on a later trip so they're fresh on the day.
- **Cooks with you.** Step-by-step cook mode keeps the screen on and turns "bake 20 minutes" into a timer.
- **Shared by the house.** Every phone and laptop sees the same plan and the same ticks, live.
- **Optional AI.** Point Ask at your own model server (Ollama, LM Studio, the Claude API) and ask "what can we make tonight?"

## Quick start

You need Docker with Compose.

```bash
git clone https://github.com/distantsoil/aipron.git
cd aipron
docker compose up -d
```

Open **http://localhost:8000** (or your server's address on port 8000). Then add your first recipes under **Recipes → Add recipes**: type or paste them, or import a Paprika export.

> [!WARNING]
> AIpron has no logins. Run it on your home network or behind a VPN such as Tailscale. Don't expose it to the internet.

> [!TIP]
> On a phone, open AIpron in the browser and choose **Add to Home Screen**. It then opens like an app.

## A closer look

| Plan the week | Shop from your phone |
|---|---|
| ![The meal plan with the shopping list beside it](docs/screenshots/plan.png) | ![The shopping list on a phone](docs/screenshots/list.png) |
| **Cook step by step** | **Give meals days** |
| ![Cook mode on a phone with a timer running](docs/screenshots/cook.png) | ![Calendar with meals on days and shopping-trip notes](docs/screenshots/calendar.png) |

<sub>Screenshots use an invented household. Make your own with `python3 tools/make_demo.py`.</sub>

## Guides

Short how-tos live in the [wiki](https://github.com/distantsoil/apron/wiki):

| | |
|---|---|
| [Installing](https://github.com/distantsoil/apron/wiki/Installing) | Docker, ports, time zone and where data lives |
| [Updating](https://github.com/distantsoil/apron/wiki/Updating) | Getting a new version without losing anything |
| [Backups](https://github.com/distantsoil/apron/wiki/Backups) | Download a copy, bring one back |
| [Adding recipes](https://github.com/distantsoil/apron/wiki/Adding-recipes) | Typing, pasting, Paprika, sauces and blends |
| [Connecting an AI model](https://github.com/distantsoil/apron/wiki/Connecting-an-AI-model) | Ask with Ollama, LM Studio or Claude |
| [Calendar sync](https://github.com/distantsoil/apron/wiki/Calendar-sync) | Meals in Apple or Google Calendar |
| [Using AIpron from Claude](https://github.com/distantsoil/apron/wiki/Using-AIpron-from-Claude) | The MCP connector |

Everything is also explained inside the app under **Help** (the **?** at the top).

## Support

AIpron is free for households. If it saves you a shop or two, you can help keep it going:

[Ko-fi](https://ko-fi.com/distantsoil) · [GitHub Sponsors](https://github.com/sponsors/distantsoil) · [Stripe](https://donate.stripe.com/00wfZg3Hhgk3bV5eFw3Je00)

Found a bug or want a feature? [Open an issue](https://github.com/distantsoil/apron/issues).

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md). Free for personal, household, hobby, research and nonprofit use. Not for commercial use. For a commercial license, open an issue.

AIpron isn't affiliated with or endorsed by any meal-kit company.

<sub>© 2026 M Crowle-Groves. Built with AI assistance.</sub>
