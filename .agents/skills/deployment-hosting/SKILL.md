---
name: deployment-hosting
description: Skills to publish RoundPong for free: static client on AWS Amplify Hosting, WebSocket server on a long-running host (EC2, Cloudflare Durable Objects, Render) and WSS.
---

# Deployment and hosting (RoundPong)

## When to use this skill
- When you publish the client and the game server for the first time.
- When you choose a free host for the WebSocket server.

## Knowledge you need
- **Amplify Hosting is for the client only**: it serves static files (Vite build) or SSR. It does not keep a persistent WebSocket server process. So the game server runs somewhere else.
- **Client on Amplify Hosting**: the Vite static build on the Amplify Basic (free) plan. Free tier: 1,000 build minutes, 5 GB stored, 15 GB transfer per month for 12 months on the AWS Free Tier; a new account also gets up to $200 in credits for 6 months.
- **Game server options**:
  - **AWS EC2 t4g.micro**: always on, full control. New AWS accounts get $100 credit plus up to $100 more, and the free tier lasts 6 months or until credits run out. After that it costs a few dollars a month. Set a billing alarm.
  - **Cloudflare Workers + Durable Objects**: one Durable Object per room, WebSocket hibernation. Free plan: 100,000 requests and 13,000 GB-s per day; WebSocket messages count as requests. Good for lasting low traffic, but not AWS.
  - **Render free web service**: 750 hours per month, no card, spins down after 15 minutes without inbound traffic (HTTP requests and WebSocket messages count as traffic) and wakes in about a minute.
  - **Northflank Sandbox**: 2 services, about $20 of resources a month, always on, card needed.
  - **Railway Free**: $5 of usage a month, sleeps after 5 to 10 minutes without outbound traffic.
  - **Oracle Cloud Always Free ARM VM**: 2 OCPU, 12 GB, always on, card and phone needed, you run Caddy for HTTPS.
  - Full comparison (checked December 2026): `roadmap.md`, section "Free hosting options".
  - **API Gateway WebSocket + Lambda**: stateless per message; bad for a 30 ticks per second game loop. Use only for turn-based games.
- **TLS**: the published game must use `wss://`, not `ws://`. A browser on HTTPS blocks insecure WebSockets.
- **Config**: the client needs the server URL through an environment variable at build time (`VITE_WS_URL`).
- **Node version**: Node.js 20, 22 or 24 are supported.

## Practical rules
- Build first to run locally (`ws://localhost`). Publish after the first playable version works.
- Keep the server a small Node process with `ws`: it runs on EC2, Render, Cloudflare or any container with little change.
- Put the server behind TLS (Caddy or Nginx on EC2, or the host's own HTTPS).
- Never commit secrets. Set the billing alarm before anything else on AWS.

## Checklist
- [ ] The client build deploys on Amplify Hosting and loads the game.
- [ ] The server runs in a long-lived process with `wss://`.
- [ ] The client connects to the server URL from environment config.
- [ ] A billing alarm is set.
