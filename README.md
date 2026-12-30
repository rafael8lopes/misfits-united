# Misfits United

![Misfits United main menu with the regulars gathered around Rita’s poker table](docs/preview/home.webp)

Five-a-side football in a scrapyard behind a pub. Pick four regulars for a match lasting three, four or five minutes. The bouncer takes care of goal. Ash outruns the whole pub but folds in a tackle. Big Rita can clear a crowd with a single stomp.

## Play locally

Use Node.js 22 or newer and the pnpm version pinned in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the address printed by Vite in a desktop browser with WebGL 2. Play with a keyboard or a standard gamepad. Choose **How to play** for six short drills or **Play offline** to [pick a squad](docs/preview/squad.webp).

**Aiming a shot** — Hold **K** with the ball to charge. Tap **A** or **D** to turn the yellow arrow a little, or hold for a wider turn. Release **K** to shoot along the arrow. To bend a run, start with **W + D**, hold **K**, then let go of **D** and steer with **A** or **D**. Release **W** to stop and aim in place.

A **Golden Pint** charges your signature move (**F**). A **Lucky Chip** gives you a random power-up (**E**). Dodge the triangular **Yard Hazard** or it’ll curse you on contact.

Select **Meet the regulars** on the squad screen to see [the cast](docs/preview/regulars.webp), hear their voices and watch their goal celebrations. Click a portrait or use the left and right arrow keys. Escape returns to your unchanged squad.

[See the pitch](docs/preview/match.webp) · [Watch the celebrations](docs/preview/celebrations.webp) · [See the signature moves](docs/preview/signatures.webp) · [Hear the match mix](assets/audio-preview.mp3)

To try a friends room entirely on your machine, start `pnpm dev:server` in one terminal and `VITE_ALLOW_DEV_SERVERS=true pnpm dev` in another. Choose **Play with friends**, create a room and open the invite in another browser window. Production builds always use the official server.

In a friends room, your player and aim arrow respond as soon as the game reads your controls. While you have possession, the ball follows your feet. Release Shoot at the angle you want. The ball waits briefly at the release point while the server confirms the kick. [Online controls and latency checks](docs/online-controls.md)

## Play with a controller

With the game in focus, press a button on a controller that your browser maps as a standard gamepad. Use the left stick or D-pad to navigate, the bottom face button to select and the right face button to go back. Open **Controls → Controller** to check the layout.

| Action | Xbox | PlayStation | Switch Pro |
|---|---|---|---|
| Move and aim | Left stick or D-pad | Left stick or D-pad | Left stick or D-pad |
| Sprint | RT | R2 | ZR |
| Pass, call or tackle | A | × | B |
| Hold to charge and release to shoot, or slide tackle | B | ○ | A |
| Power-up | X | □ | Y |
| Signature | Y | △ | X |
| Pause or resume offline | Menu | Options | + |

While charging, point the left stick where you want to shoot. Tilt lightly to aim in place or push farther to run along the arrow. Center the stick to keep the current angle. On the D-pad, tap left or right for a small turn or hold to keep turning.

You can switch between keyboard and controller mid-match. Disconnecting the active controller pauses offline play. Friends rooms keep running, and you’ll still need a keyboard to type a nickname or room code.

## Printscreens

In-game printscreen
<img width="1727" height="882" alt="image" src="https://github.com/user-attachments/assets/b507abba-142b-4037-aca9-73cdb43d48e5" />

Monitoring
<img width="1720" height="880" alt="image" src="https://github.com/user-attachments/assets/f6337e3a-02bb-4e91-86f2-c1650c49cdf4" />

## Project notes

See the [art direction and illustration prompts](docs/art-direction.md), [audio credits](apps/client/src/audio/README.md), [design plan](plan.md) and [build log](docs/status.md).

For online playtests, see the [Grafana setup and rollback guide](ops/grafana/README.md) and [server measurements](ops/grafana/verification.md).
