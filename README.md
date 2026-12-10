<div align="center">
  <a href="https://aidex-web.vercel.app/"><img src=".github/readme-banner.svg" alt="Aidex project preview" width="900"></a>

# Aidex

**Save toward what matters.**

[![Open live site](https://img.shields.io/badge/Open%20live%20site-54BF97?style=for-the-badge&logo=vercel&logoColor=121212)](https://aidex-web.vercel.app/)

</div>

Goal-based savings web app for planning savings targets and exploring individual or group saving journeys powered by BMONI.

## At a glance

| Explore | What it does |
| --- | --- |
| **Set a goal** | Start from a target amount or something you’re saving toward. |
| **Explore options** | Browse solo and group saving journeys. |
| **Plan** | Use the schedule and progress interface to understand the target. |

## Run locally

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Database-backed features use PostgreSQL through Drizzle. Set `DATABASE_URL` in `.env.local` for a local or disposable development database; do not commit credentials. The Drizzle tooling can also use `DATABASE_URL_UNPOOLED`.

## Development checks

| Command | Purpose |
| --- | --- |
| `npm run lint` | Check source conventions |
| `npm run build` | Create the production bundle |
| `npm run db:studio` | Inspect the configured development database |

The GitHub repository and package are named `Stash`; the public app is branded **Aidex**. Use a development database for schema work. Do not use the local app to exercise real payments or savings flows.
