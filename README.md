# Misfits United

![Misfits United main menu with the regulars gathered around Rita’s poker table](docs/preview/home.webp)

Five-a-side football in a scrapyard behind a pub. Pick four regulars for a match lasting three, four or five minutes. The bouncer takes care of goal. Ash outruns the whole pub but folds in a tackle. Big Rita can clear a crowd with a single stomp.

## Play locally

Use Node.js 22 or newer and the pnpm version pinned in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the address printed by Vite in a desktop browser with WebGL 2 and a keyboard. Choose **How to play** for six short drills or **Play offline** to [pick a squad](docs/preview/squad.webp).

A **Golden Pint** charges your signature move (**F**). A **Lucky Chip** gives you a random power-up (**E**). Dodge the triangular **Yard Hazard** or it’ll curse you on contact.

Select **Meet the regulars** on the squad screen to see [the cast](docs/preview/regulars.webp), hear their voices and watch their goal celebrations. Click a portrait or use the left and right arrow keys. Escape returns to your unchanged squad.

[See the pitch](docs/preview/match.webp) · [Watch the celebrations](docs/preview/celebrations.webp) · [See the signature moves](docs/preview/signatures.webp) · [Hear the match mix](assets/audio-preview.mp3)

To try a friends room entirely on your machine, start `pnpm dev:server` in one terminal and `VITE_ALLOW_DEV_SERVERS=true pnpm dev` in another. Choose **Play with friends**, create a room and open the invite in another browser window. Production builds always use the official server.

## Project notes

**Misfits United** is the game’s name. The old project name `super-power-football` is deprecated. The existing hosting addresses and deployment identifiers stay in place to keep links and operations working. Internal package names, player IDs and saved preferences remain compatible. Deploy the client and server together when the roster changes.

See the [art direction and illustration prompts](docs/art-direction.md), [audio credits](apps/client/src/audio/README.md), [design plan](plan.md) and [build log](docs/status.md).

For online playtests, see the [Grafana setup and rollback guide](ops/grafana/README.md) and [server measurements](ops/grafana/verification.md).
