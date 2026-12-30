# Local MCP tools

Watchify includes an optional read-only MCP stdio server. It provides bounded catalog search, production recommendation explanations, Cinema DNA evidence, viewing history, and creator comparisons. It does not expose rating, preference, or watchlist mutation tools.

From the repository root, an MCP client can run:

```sh
docker compose exec -T web node deploy/watchify-mcp.mjs
```

The process reads the local `DATABASE_URL` and `REPRISE_LOCAL_PROFILE_USERNAME` from the web container. It opens no network listener. Provider credentials are not read by this server.

Existing deployments may keep their `reprise-personal` Compose project and related internal container names for volume and database compatibility; use the actual project name with `docker compose -p <project> exec -T web ...` when needed.
