# Table relay

A small Cloudflare Worker that lets two browsers play at one table. It passes messages between them and stores nothing: no games, names or keys.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/tdladd/living-room-poker/tree/two-player/relay)

It runs on Cloudflare's free plan. `PAGES` in `wrangler.jsonc` lists the web pages that may use it.
