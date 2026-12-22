# Misfits United

A five-a-side league behind a scrap dealer’s pub. The regulars take every match as seriously as a cup final. Push the joke in the art, sponsor boards and reactions. Keep action labels literal. Use dark petrol ink, worn ivory, beer yellow and a red shadow. Save high contrast for the ball, score and player marker. The paper cards, impact lettering and halftones should read at match speed.

Keep the existing deployment hostnames, workspace scope, storage keys and wire IDs for compatibility. The browser and game server should use the same content revision.

## From poker table to pitch

The [title screen](preview/home.webp) introduces the regulars as a group. Their [squad cards](preview/squad.webp) use the same faces and colours to help players recognise them on the pitch. Select **Play offline → Meet the regulars** for a [close-up](preview/frosty.webp) with a voice sample and a celebration. With reduced motion enabled, each regular starts in a still pose.

![Six 3D players in the yard, with a pint, cards, hot sauce, pizza, a spanner and the bouncer’s gloves](preview/regulars.webp)

| Regular | Readable detail at match distance | Strength on the pitch | Signature |
|---|---|---|---|
| Disco Ron | Silver quiff and amber shades | Endurance | Disco Dash leaves a light-up dance floor in his wake. |
| Big Rita | Bouffant, hoops and leopard spots | Tackles | Full House sends a poker-chip rim out to the edge of her stomp. |
| Pepper | Red ponytail and apron | Shot speed and charge time | Hot Sauce sets the ball on fire. |
| Ash | Purple bucket hat and narrow frame | Speed | Secondhand Smoke sends two doubles away with fake balls and smoke rings. |
| Frosty | Blue beard, goggles and cigar | Health | Last Orders puts a frosted pub sign across a passing lane. |
| Bouncer | Bald head, dark glasses and gloves | Bot goalkeeper | Both teams get one. |

![The five signature moves staged together through the match camera](preview/signatures.webp)

[Watch the six celebrations together](preview/celebrations.webp). This short loop, the lineup and the power demonstrations are staged in the game renderer. They use the actual match meshes, lighting and effects. The normal five-a-side match keeps its own formation and timing. Players wear team colours with individual trim so a familiar hat never has to identify a side.

## Pickups

The [match preview](preview/match.webp) stages all three pickups together. The same [illustrations](../apps/client/src/pickup-art.ts) appear on the pitch, in the HUD and during training. Keep the faces readable from either end of the ground, with a small shadow marking the point of contact.

| Pickup | Cue on the pitch | Effect |
|---|---|---|
| [Golden Pint](../apps/client/src/ui/art/golden-pint.webp) | The tankard from the crest tips and spills foam. | Charges the regular’s signature move. |
| [Lucky Chip](../apps/client/src/ui/art/lucky-chip.webp) | A blue chip from Rita’s table wobbles with its question mark in view. | Grants a random power-up, replacing any unused one. |
| [Yard Hazard](../apps/client/src/ui/art/yard-hazard.webp) | A battered triangular skull sign rattles. | Applies a temporary curse on contact. |

Over a player’s head, show a charged pint beside any curse. Butterfingers keeps its no-entry sign and Fog keeps its cloud. Reserve the circling stars for knockdowns. With reduced motion enabled, pickups stay still and dim as they expire.

## The house sponsors

The [pitch boards](preview/match.webp) carry five fake local businesses. Use one symbol and a name at pitch distance. On the [pause screen](preview/pause.webp), the bouncer stamps the selected player’s ad onto the bill. The spade, beer mug, chilli, pizza slice and bolt share the same vector paths in both places. The designs and slogans live in [sponsors.ts](../apps/client/src/sponsors.ts).

Keep the banter tied to play. A [goalless draw](preview/draw.webp) gives both keepers long enough to finish the crossword. Winning in golden goal time gets you home just before Ron switches off the lights. Put the result and the score above the joke.

## Artwork

The loading screen, [main menu](preview/home.webp) and [midfield](preview/signatures.webp) share the [Misfits United crest](../apps/client/src/ui/art/misfits-united.webp). Its spilling pint echoes Ron's toast, and the scuffed ball matches the one on the poker table. At midfield the crest faces each team's camera and lets the grass and halfway line show through. The [favicon](../apps/client/public/misfits-united.png) is a 64-pixel copy of the same artwork.

Source illustrations made with the built-in imagegen tool. The compressed WebP assets live in `apps/client/src/ui/art/`. The cards and end strips were sliced from sheets. Local Bangers and Barlow Condensed webfonts and their SIL Open Font Licenses are in `apps/client/public/fonts/`. The glyphs, field paint, stadium and player meshes are drawn in code.

## Illustration prompts

### golden-pint, lucky-chip and yard-hazard

The built-in imagegen tool used the main menu as a style reference. Each cell of the transparent sheet was exported as a 256 × 256 WebP.

<details>
<summary>Pickup sheet prompt</summary>

```text
Use case: stylized-concept. Design a single panoramic horizontal lineup of THREE in-world pickup illustrations for Misfits United, an original five-a-side football game played behind a scrapyard pub. Use the supplied title screen only as an art-direction reference, specifically the spilling beer mug on the crest and the blue poker chips on the table. Distill that rough, funny hand-inked screenprint into three bold game silhouettes that will read at 40 pixels.
Format: wide 3:1 transparent sprite sheet. Exactly three individual objects in ONE ROW, centred in three equal square cells, same visual weight and about the same height. Leave comfortable clear air on all four sides of each. No scene, no panels, no people, no labels, no border, no UI. True alpha between and around objects.
LEFT: the signature pickup. The big slightly tipsy gold glass tankard from the crest, broad open handle on the right, bright amber lager, comical mound of creamy ivory froth spilling over the rim to the left, two exuberant splash droplets, two tiny red impact ticks. Make it feel like a toast. No crest or lettering.
CENTRE: the mystery power-up. A single chunky blue and ivory poker chip from Rita's table, propped nearly face-on with just a hint of 3D thickness on lower right. Rich peacock blue face, bright cyan edges, six bold ivory inlays around the chunky rim. Fill the blue centre with ONE huge, crisply legible, jaunty warm ivory question mark "?" painted in heavy brush style with petrol shadow. No currency.
RIGHT: the hazard. A crooked and badly battered TRIANGULAR scrapyard warning sign with the point up. Dark bruised purple folded scrap-metal triangle, a thick chipped luminous acid yellow-green triangular border, an oversized bone ivory cartoon skull with two black X eyes in the middle, grimacing. Torn jagged metal corner, two little sharp shards and a couple of nasty chartreuse sludge drips hanging below, unmistakable danger. No pole or stand.
All three feel drawn by the same comic artist as the menu. Fiercely confident thick irregular near-black petrol contour ink, large graphic shapes, hot flat cel colours, strong cream edge highlights, economical hatch marks and sparse halftone shadow patches, chipped paint, tactile and punchy. Keep forms very simple and clear against green turf. No fine background detail, no white sticker outlines, no glow, no cast shadows, no glossy mobile icons, no gradients. The question mark is the only typography.
```

</details>

### pub.webp

Use case: illustration-story. Wide landscape 16:9 full bleed illustrated video game title screen background, 2048x1152. NO TEXT, NO LOGOS, NO LETTERS. Original premium arcade sports game art. Wild underground adult comedy comic, beautifully composed like a vintage screen-printed punk gig poster. Extremely confident thick irregular near-black ink contours and graphic angular shapes, kinetic brush swipes, rich flat saturated cel colors, deep petrol teal ink shadows, hot amber and pale cream rim lights, patches of bold halftone dots and subtle distressed paper texture, highly readable silhouettes. Funny, rowdy, outrageous faces, impeccable professional drawing. Not photoreal, not 3D rendering, no watermark or UI.
Very asymmetric composition. LEFT 36 percent is deliberately empty very dark petrol shadow inside a garage pub, faint ink halftones, silhouettes of beams and pipes in deep shadow; no people or light there. All the action is on the RIGHT TWO THIRDS (x=40% to 96%), close-up of five boisterous characters crowded around a green felt poker table in a scrapyard bar. They are fighting over a single big scuffed black and ivory classic SOCCER BALL sitting on the green poker table in the lower right-centre foreground surrounded by poker chips, cards, sloshing pints of gold beer and flying bolts. Rita is centre-right, grinning deviously fanning playing cards, hand on ball. Ron at her left raising a frothy pint, Ash behind with smoke curling, Pepper behind yelling, Frosty to far right leaning in. Keep all faces in frame. Five distinct adult working-class pub regulars, exaggerated huge expressive heads, chunky stylized proportions, all with strongly different silhouettes. (1) Disco Ron: tipsy exuberant older white man, huge swept silver quiff, thick white horseshoe mustache, amber aviators, bright yellow disco shirt with deep lapels, gold chain. (2) Big Rita: very large plus-size glamorous middle-aged woman, warm brown skin, huge towering black bouffant with orange headband, massive gold hoop earrings, cat-eye liner, red lipstick, orange leopard-print top; confident winking poker shark. (3) Ash: lanky skinny 25 year old light brown man, lazy half-lidded reddened eyes, dark scruffy curls, tiny goatee, purple bucket hat and oversized violet hoodie, smirking. (4) Pepper: angry athletic adult woman, pale freckles, eyebrows like daggers, wild fiery red high ponytail, red bandana, red cook shirt and stained white apron. (5) Frosty: stocky weathered older man with big ice-blue beard and frosted moustache, blue knit beanie with round brass freezer goggles, blue mechanic overalls, clenched lit cigar.
Behind them in upper right are hints of open roller garage door onto a tiny glowing night-time football pitch with floodlights and scrapyard silhouettes, warm hanging string lights. Make it feel like a chaotic party frozen mid-action. Edge to edge. No captions.

### misfits-united.webp

The reference was the main menu with the original vector crest over the pub scene.

Redraw only the MISFITS UNITED club crest at the left of the supplied game screenshot as an isolated, transparent title illustration. Match the rowdy hand-inked comic art at the right, as if the same artist drew both in one pass. Keep the deep green shield and battered gold rim, a big glass mug of amber beer with its handle on the right, a gold banner across the middle, and a scuffed black and ivory soccer ball breaking out of the bottom point. Make the pint kick sideways, with exuberant ivory foam bursting over the top of the shield, flying drops and a few sharp red and yellow impact strokes escaping the edges. Give the silhouette real energy. The hero is the huge, instantly legible word “MISFITS” in punchy hand-painted near-black block capitals on the rising, slightly ragged gold banner. Directly below it, “UNITED” in bold ivory capitals on dark green. Preserve both spellings exactly. Thick irregular near-black brush outlines, expressive crosshatching, petrol shadows, hot amber highlights, worn screen-print halftones and chipped ink like the reference. Strong graphic shapes that read at small size. Compact, nearly square, tightly framed with every splash inside the canvas. Real alpha around the art and between the drops. No background, white sticker border, people, menu, red subtitle ribbon, extra text, or glossy 3D effects.

### ron, rita, pepper, ash, frosty and bouncer (reference: pub)

Use case: identity-preserve. Use the supplied pub scene as precise character design and art style reference. Draw NEW portrait illustrations of these same five adults plus their bouncer. A single professional sprite sheet, 1536x1024 LANDSCAPE, EXACTLY THREE EQUAL COLUMNS and TWO EQUAL ROWS, 6 square panels TOUCHING edge to edge, no gaps, no frames. No captions or text or numbers. Six separate close-up head-and-shoulders caricatures, one character per square. Entire heads kept inside each tile with breathing space above. Big faces centred in the middle of each square. Each on their own vibrant single-colour halftone comic sunburst backdrop, no scene or overlap between panels. Original premium arcade sports game art. Wild underground adult comedy comic, beautifully composed like a vintage screen-printed punk gig poster. Extremely confident thick irregular near-black ink contours and graphic angular shapes, kinetic brush swipes, rich flat saturated cel colors, deep petrol teal ink shadows, hot amber and pale cream rim lights, patches of bold halftone dots and subtle distressed paper texture, highly readable silhouettes. Funny, rowdy, outrageous faces, impeccable professional drawing. Not photoreal, not 3D rendering, no watermark or UI. Match reference faces and clothes closely.
TOP ROW LEFT: Disco Ron, silver pompadour with white mustache, amber aviators and disco shirt, huge tipsy smile holding a pint, YELLOW backdrop. TOP MIDDLE: Big Rita, enormous black bouffant, orange headband, brown skin, leopard-print top, hoops, winking with playing cards, ORANGE backdrop. TOP RIGHT: Pepper, fiery red ponytail and red bandana, pale freckles, furious redhead cook with white apron, RED backdrop.
BOTTOM LEFT: Ash, skinny adult guy with dark curls, tiny goatee, droopy red eyes, purple bucket hat and hoodie, smoking a joint, PURPLE backdrop. BOTTOM MIDDLE: Frosty, broad grumpy ice-blue bearded guy, brass goggles on blue beanie with cigar, bright BLUE backdrop. BOTTOM RIGHT: new character, big burly bald black male bouncer in black suit, small round mirrored sunglasses and earpiece, crossed arms, stern face, MINT GREEN backdrop.
Fill the entire canvas. Exactly 3x2 grid.

### yard.webp (reference: pub)

Use case: illustration-story. Take the provided scene as art style and world reference ONLY. Draw a new wide landscape environment of the same chaotic mechanics pub's football pitch at night, 16:9. NO PEOPLE, NO TEXT, NO LOGOS. Original premium arcade sports game art. Wild underground adult comedy comic, beautifully composed like a vintage screen-printed punk gig poster. Extremely confident thick irregular near-black ink contours and graphic angular shapes, kinetic brush swipes, rich flat saturated cel colors, deep petrol teal ink shadows, hot amber and pale cream rim lights, patches of bold halftone dots and subtle distressed paper texture, highly readable silhouettes. Funny, rowdy, outrageous faces, impeccable professional drawing. Not photoreal, not 3D rendering, no watermark or UI. Wide establishing shot as if from inside the garage, looking out through open roller doors, down at a luminous green 5-a-side soccer pitch with white boundary lines, soccer goal with netting on the right, two powerful golden floodlights shining into a deep petrol blue evening sky, steam, quirky mechanical scoreboard made of car parts, stacks of wrecked cars, scrap cranes and oil drums in the distance. Dirty bar ledge in the extreme foreground with a tipped pint of beer on the far left, poker chips and cards and a few scattered screws and nuts on the far right. Strings of warm yellow bulbs hang along top edge. Keep most visual interest on edges for overlaying a video game menu later, no interface visible.

### door.webp (reference: character sheet)

Use case: identity-preserve. Use the supplied character sheet as a precise reference for characters and art. Draw a new dynamic comic landscape illustration, 16:9. The large bald black bouncer with mirrored sunglasses, black beard, black suit, gold earpiece and white shirt from the bottom right reference portrait looks sternly down at the viewer, holding out his big hand expecting a ticket, carrying a battered clipboard under his other arm. He stands on the RIGHT of the image, waist up, filling the right half, head entirely in frame. A rope barrier and a few grinning pub regulars are waiting at a floodlit junkyard pub door to play football in the background. Neon sign in the shape of a beer mug, junk cars, soccer ball, hanging string lights. Warm moody doorway lighting. The left 45 percent is in shadow for overlaying a video game menu later, no interface visible. Deep petrol blue and amber, scarlet accents. Original premium arcade sports game art. Wild underground adult comedy comic, beautifully composed like a vintage screen-printed punk gig poster. Extremely confident thick irregular near-black ink contours and graphic angular shapes, kinetic brush swipes, rich flat saturated cel colors, deep petrol teal ink shadows, hot amber and pale cream rim lights, patches of bold halftone dots and subtle distressed paper texture, highly readable silhouettes. Funny, rowdy, outrageous faces, impeccable professional drawing. Not photoreal, not 3D rendering, no watermark or UI. NO TEXT. No words anywhere. One scene, no panels.

### win, loss and draw (reference: character sheet)

Use case: identity-preserve. Use the character sheet as a precise reference for characters and art. Create three separate illustrated banner strips stacked vertically, one on top of the next. SQUARE image composed of THREE equally tall edge-to-edge horizontal comic panels, 3:1 ratio each, no text, no words or lettering or numbers, no borders. These are banner illustrations for three match results in a soccer game. Repeat characters between panels but each panel is a separate story with different poses. Original premium arcade sports game art. Wild underground adult comedy comic, beautifully composed like a vintage screen-printed punk gig poster. Extremely confident thick irregular near-black ink contours and graphic angular shapes, kinetic brush swipes, rich flat saturated cel colors, deep petrol teal ink shadows, hot amber and pale cream rim lights, patches of bold halftone dots and subtle distressed paper texture, highly readable silhouettes. Funny, rowdy, outrageous faces, impeccable professional drawing. Not photoreal, not 3D rendering, no watermark or UI.
TOP THIRD horizontal panel, bright yellow sunburst background, victory: Big Rita of orange leopard print and Disco Ron in aviators ecstatic, hoisting an absurd gleaming golden beer keg trophy with a soccer ball on top between them, cheering faces, beer splashes and confetti.
MIDDLE THIRD horizontal panel, dark red background, defeat: angry redheaded Pepper facepalms with one hand in frustration, furious blue beanie Frosty tears up a betting slip with a cigar in his mouth, classic soccer ball with a leak between them.
BOTTOM THIRD horizontal panel, petrol teal background, tie: purple bucket hat Ash with a joint dozing on a pub counter next to an empty beer with the bald bouncer glaring at him and looking at his wristwatch, soccer ball resting on the counter. Ridiculous deadpan comedy.
Three equal height rows, three wide strips. No vertical divisions.
