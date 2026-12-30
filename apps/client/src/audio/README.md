# Misfits United audio

[Listen to a 21-second preview](../../../../assets/audio-preview.mp3) captured from the browser mixer with a scripted selection, kick-off, power, crossbar and goal sequence.

Sound is on by default. Menu music starts automatically when the browser allows it. If the browser blocks autoplay, click, tap or press a key to start playback. The game saves **Sound → Mute all** and the channel levels in `localStorage` under `spf.audio.v1`.

The files under `banks/` are the runtime assets. Vite fingerprints the MP3s and loads them from the game's origin. The browser decodes them in the background. Sessions that start muted wait until sound is enabled to download audio and open an audio context.

## Music and mix

The original 128 BPM score in F♯ minor has 32 bars. `rhythm.mp3` carries the drums, bass, chords and plucked synth. `anthem.mp3` carries the brass synth hook. Both run on one audio clock with a 250 ms lead-in and tail around the 60-second loop. The match mix brings the rhythm down and leaves room for play. A close final 30 seconds or golden goal brings the hook back. Goals and results have their own mixes.

Voice lines briefly lower music, crowd and effects. The player and announcer sliders work independently. Dialogue, impacts and footsteps rotate between takes. High-priority announcements can interrupt a lower-priority call. The limiter leaves quieter signals unchanged and rounds off loud peaks after compression.

## Sound sources

The following Freesound recordings were released under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The game uses edited excerpts from the high-quality previews. The edits include trimming, equalization, layering, pitch changes, compression, reverb and loop crossfades.

| Use | Recordings |
| --- | --- |
| Ball strikes and contact | [Soccer kicks.wav by padpad](https://freesound.org/people/padpad/sounds/515908/) and [SoccerBallKick.wav by purchasing102](https://freesound.org/people/purchasing102/sounds/521825/) |
| Running, sliding and tackles | [Grass.wav by MTJohnson](https://freesound.org/people/MTJohnson/sounds/426315/) and [Running Footsteps on Grass by sillygrizzlies](https://freesound.org/people/sillygrizzlies/sounds/635051/) |
| Referee | [Referee whistle blow, gymnasium.wav by SpliceSound](https://freesound.org/people/SpliceSound/sounds/218318/) and [Referee whistle sound.wav by Rosa-Orenes256](https://freesound.org/people/Rosa-Orenes256/sounds/538422/) |
| Stands and near misses | [noise#01.aif by huubjeroen](https://freesound.org/people/huubjeroen/sounds/39733/) and [voetbalstad.aiff by facemusic](https://freesound.org/people/facemusic/sounds/39972/) |
| Goals and distant ambience | [19 Football Crowd - Reaction To Goal.flac by D.jones](https://freesound.org/people/D.jones/sounds/528799/) and [Football stadium.wav by BeeProductive](https://freesound.org/people/BeeProductive/sounds/395592/) |

The music, interface tones, power effects and synthesized layers were composed and rendered for this game.

## Dialogue

The 121 player and 43 announcer clips are original English lines rendered offline using [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) and the [Kokoro ONNX v1.0 model and styles](https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.1). Only the finished audio ships. No speech engine or installed voices are required. Player calls have longer stadium reflections than the close announcer voice.

| Role | Voice blend | Example |
| --- | --- | --- |
| Disco Ron | Fable and George | “Hold my pint!” |
| Big Rita | Emma and Alice | “Deal me in!” |
| Pepper | Kore and Heart | “Extra spicy!” |
| Ash | Puck and Fenrir | “Which one’s me?” |
| Frosty | Onyx and Michael | “Last orders!” |
| Bouncer | Lewis and George | “You’re barred!” |
| Announcer | George and Fable | “All square again!” |

## Editing the banks

Each JSON entry lists takes in `[startMs, durationMs]` pairs relative to the decoded MP3. The player index also groups calls by character. Keep the corresponding index and recording together when replacing any clip. One-shots include small silent margins. Loop entries point at the exact loop region inside matching 100 ms handles. Keep both music stems the same length and align their downbeats.
