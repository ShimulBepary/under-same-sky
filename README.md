# Under Same Sky

A small 3D park in the browser for two people who live far apart. You walk over to each other and spend the evening together. When night falls, you watch the same stars.

**Play it:** [same-sky-two.vercel.app](https://same-sky-two.vercel.app) · no sign-up, works on a laptop or a phone held sideways.

Built at [Larpathon 2026](#built-at-larpathon-2026) on 22 December 2026.

![Two players in the park, with chat messages above their heads](public/shots/chat.jpg)

## The problem

Couples in long-distance relationships, families split by work or study, friends in other countries: they keep in touch through messages and video calls. A call lets you see each other, but you can't *do* anything together. There is no place to go, no walk to take, nothing to look at side by side.

Most online games don't fill that gap either. They are made for competition and assume both people are gamers.

## What we made

Under Same Sky gives two people a shared place instead of another screen to stare at. Open a link, send a six-letter code, and you are standing in the same park. There is nothing to win. You walk over to each other, hug, sit on the bench at sunset, fish at the pond, play hide and seek, or turn into a pair of wolves for a few minutes.

Your sky is your real sky. The sun, moon and weather follow the real time and forecast where you are, so an evening in the game feels like your actual evening.

If your person isn't online, an AI partner keeps you company, so anyone can try it alone.

## Try it in 60 seconds

1. **Alone:** open [the game](https://same-sky-two.vercel.app/world.html?start=solo). Move with the arrow keys or WASD, or with the joystick on a phone. Drag (or press Q and E) to turn the camera.
2. **Together:** one of you presses *Create a room* and sends the code. The other enters it on the home screen. When you connect, a 3D Earth shows where each of you is joining from.
3. **Talk:** press 💬 *Chat* to send messages, which also appear above your heads. Press 📞 *Call* for a voice call; your person taps *Answer*.
4. **Play:** walk to the *Games* sign by the path crossing and pick a game.

Two browser tabs on one computer are enough to try the two-player mode.

## Features

**Being together**
- Live rooms for two, joined with a six-letter code or an invite link. No accounts.
- Hug, hold hands, kiss on the cheek, dance, jump. A hearts meter fills when you stay close and drops when you drift apart or take a bad fall.
- A sunset bench to sit on side by side, a pond to fish at together, a playground with a swing and a slide, and a house you can walk into.

**Talking**
- Text chat, with each message shown as a speech bubble over the sender.
- Voice calls inside the game: one person calls, the other answers, and you keep walking while you talk.

**Playing**
- *Hide and seek* in the park.
- *Us as animals*: become wolves, foxes, swans, otters, cats or caterpillars, each pair with small tasks drawn from how the real animal behaves.
- *Imagine*: type a wish such as "a picnic with fairy lights" and the AI adds it to your park.

**Your real world**
- Sun and moon positions and the moon phase, calculated for your city and time.
- Live clouds, rain and wind from the weather forecast. The plants sway with the real wind.
- When your person joins, a 3D Earth lit by the real sun shows both cities and the distance between you.

**Keeping the evening**
- Press *Watch the sky*, night falls, and the AI writes a short postcard about what you did together. Postcards are saved in your browser.

**Making it yours**
- A character creator for him or her: skin tone, hair, beard, clothes and colours. Your partner sees the look you chose.
- An anime-style look by default. Add `?look=real` to the game URL for the more realistic park.

## Screenshots

| Character creator | Voice call and chat |
|---|---|
| ![Character creator](public/shots/maker.jpg) | ![Live room with a voice call running](public/shots/live.jpg) |
| **Us as animals** | **The evening's postcard** |
| ![Two players as wolves](public/shots/animals.jpg) | ![Night in the park with a postcard](public/shots/postcard.jpg) |

## How it works

```
Browser (player A)  ◀──── WebRTC: positions, emotes, chat, voice ────▶  Browser (player B)
       │                         (PeerJS for the handshake)                     │
       ├── /api/ai  (Vercel function → Google Gemini)  imagine + postcards
       └── Open-Meteo  (geocoding + forecast)          real weather
```

- **Front end:** plain JavaScript with [Vite](https://vite.dev) and [Three.js](https://threejs.org). No framework. The 3D park, characters, animals and anime shading live in `src/world3d.js` and `src/avatar.js`. Game logic, input and the interface are in `src/main.js`.
- **Multiplayer:** [PeerJS](https://peerjs.com) sets up a direct WebRTC connection between the two browsers. Movement, emotes, chat and game state travel over a data channel. Voice uses a WebRTC media call on the same connection. We run no game server.
- **AI:** `api/ai.js` is a Vercel serverless function that asks Google Gemini for imagined items and postcards. Its answers are checked and cleaned in `lib/sanitize.js` before they reach the game. If the AI is slow or unavailable, a keyword fallback keeps *Imagine* and postcards working.
- **Real sky:** [SunCalc](https://github.com/mourner/suncalc) computes the sun and moon. [Open-Meteo](https://open-meteo.com) provides the weather.
- **Characters:** rigged Quaternius models with clothes generated in code, plus motion-capture animation clips.
- **Performance:** quality adapts to the device. When the frame rate drops, the game renders fewer pixels and skips heavier effects. Phones play held sideways. A lighter 2D park (`play.html`) is there for slow devices.

## Privacy and safety

- **No accounts and no personal data.** You don't sign up, and we store nothing about you on a server.
- **Chat and voice go straight between the two browsers.** The PeerJS server only helps the two browsers find each other. Messages and audio are not stored anywhere.
- **The microphone is off until you tap.** The browser asks for it only when you press *Call* or *Answer*. Only the partner in your room can call you, and hanging up turns the microphone off.
- **Location is only your time-zone city.** The game reads it from your browser's time-zone setting (for example "Rome"), so there is no location prompt and nothing precise leaves your device. It is shared with your partner for the "connecting from" Earth.
- **AI output is checked.** Item lists and postcards are length-limited and cleaned before they are shown.

## Run it locally

You need [Node.js](https://nodejs.org) 20.19 or newer.

```bash
git clone https://github.com/ShimulBepary/under-same-sky.git
cd under-same-sky
npm install
npm run dev
```

Open the address Vite prints (for example `http://localhost:5173`). The landing page is `/`, the 3D game is `/world.html`, the 2D park is `/play.html`.

The AI features run as a Vercel function. Without it, the game uses its offline fallback. To use Gemini, copy `.env.example` to `.env`, add a free key from [Google AI Studio](https://aistudio.google.com/apikey), and run the project with `vercel dev` from the [Vercel CLI](https://vercel.com/docs/cli). Never commit `.env`; it is in `.gitignore`.

```bash
npm test        # unit tests (Node's built-in test runner)
npm run build   # production build in dist/
```

## Project structure

```
index.html          landing page
world.html          the 3D game
play.html           the lighter 2D park
src/main.js         game loop, movement, input, rooms, chat and voice, character creator
src/world3d.js      Three.js scene: park, real sky and weather, anime look, animals
src/avatar.js       rigged characters, generated clothes, animation
src/games.js        hide and seek, Us as animals
src/meetmap.js      the "connecting from" 3D Earth
src/sound.js        ambient sound and effects
lib/                look options and AI-output sanitizing (shared with the API)
api/ai.js           Vercel function for Gemini
test/               unit tests
public/             3D models, textures, sky, Earth maps, screenshots
```

## Built at Larpathon 2026

We built Under Same Sky during Larpathon 2026 (build window closed 22 December 2026, 13:00 Rome time). The commit history shows the whole build, from the first 2D park to the 3D world with live rooms and voice.

**What we would build next**
- A park that remembers: what you imagine stays and grows over the days you visit together.
- Notes and small gifts you can leave for your person while they sleep, for couples in different time zones.
- A relay server for voice and data, so the game also connects on strict school or office networks.

## Credits

Built with open assets and data. The full list is in [CREDITS.md](CREDITS.md).

- 3D models, textures and skies: [Poly Haven](https://polyhaven.com) (CC0).
- People and animations: Quaternius, *Universal Base Characters* and *Universal Animation Library* (CC0).
- Fox: from the [Khronos glTF Sample Assets](https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Fox) (CC0 and CC BY 4.0; see CREDITS.md).
- Earth: NASA Earth Observatory, *Blue Marble* and *Black Marble* (see `public/earth/CREDITS.txt`).
- Weather: [Open-Meteo](https://open-meteo.com) (CC BY 4.0). Sun and moon: [SunCalc](https://github.com/mourner/suncalc).

Made by [@ShimulBepary](https://github.com/ShimulBepary) and team.
