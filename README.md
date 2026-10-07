# RIFT ARENA

An 8-player online 3D arena shooter that runs in the browser. Pick an operative, join a room, ready up, and fight across **The Citadel**, a map with lava, ice, ruins, hills, jump pads, teleporters, moving platforms and risky power-ups.

## Quick start

```bash
npm install
npm start
```

Open **http://localhost:3000**, enter a callsign, then hit **Quick Play** or **Create Room**. Empty slots fill with bots, so you can play solo right away.

To play with friends on your network, they open `http://<your-ip>:3000`. For play over the internet, deploy the server (see [Deploying](#deploying)) or expose your local port with a tunnel such as `cloudflared tunnel --url http://localhost:3000`. Share the room code, or click the code chip in the lobby to copy an invite link (`/?room=CODE`).

### Configuration (`.env`)

| Variable | Purpose |
|---|---|
| `MONGODB_URI` | Optional. Global leaderboard and match history. If it's missing or unreachable, the server uses an in-memory store. |
| `MONGODB_DB` | Database name (default `rift_arena`). |
| `PORT` | HTTP port (default `3000`). |
| `RIFT_DEV` | Set to `1` to enable `/dev …` chat commands for testing (teleport, give weapon, end round). Never enable this on a public server. |

Profile, settings and career stats are kept in the browser's **localStorage**.

## Controls

| Key | Action |
|---|---|
| WASD | Move |
| Mouse | Aim · **LMB** fire · **RMB** aim down sights (scope on the Rail) |
| Space | Jump |
| Shift | Walk. You run by default; walking is quieter (softer footsteps) and steadier. Switch to hold-to-sprint in Settings |
| C / Ctrl | Crouch (crouch-walking is **silent**) · press while sprinting to **slide** · optional toggle mode in Settings |
| E | Operative ability |
| G | Frag grenade |
| V / F | Melee (backstabs deal double damage) |
| R | Reload |
| 1 / 2 / 3 · wheel · Q | Rifle / sidearm / power weapon · cycle · last weapon |
| Enter | Chat (`/t message` or **T** for team chat) |
| Tab | Scoreboard |
| Esc | Pause menu (settings, switch operative, leave). In fullscreen, hold Esc to leave fullscreen |

On deploy the game goes fullscreen and uses the browser's **Keyboard Lock** (Chrome/Edge), so shortcuts like Ctrl+W, Ctrl+S, F5 or Alt menus can't interrupt a match. Turn this off in Settings if you prefer windowed play.

## Game design

### Match structure
- **Lobby:** up to 8 players. Pick an operative and a team (Team Battle). The match starts automatically, after a 5-second countdown, once every human is ready. The host sets the mode, rounds, round time, score limit, bot count and bot skill. Late joiners spawn straight into a running match, taking a bot's slot if the room is full.
- **Rounds:** best of 3 by default (1, 3 or 5). Each round lasts 3 minutes by default, with a 3-second "get ready" freeze at the start. A round ends when the timer expires or when someone reaches the score limit (2,500 in FFA, or 5,000 per team in Team Battle).
- **Winning:** the highest round score wins the round. The match winner is whoever wins a majority of rounds, with total score as the tie-break. In Team Battle, team score is the sum of its players' scores.
- **Results:** a podium, plus awards for MVP, Sharpshooter, Demolitionist, Uplink King, Scavenger, Brawler and Untouchable. Results are written to the global leaderboard and to your local career stats.

### Scoring
| Event | Points |
|---|---|
| Elimination | +100 |
| Headshot kill / melee kill | +50 |
| Assist (≥25 damage within 10 s) | +40 |
| First Blood | +50 |
| Revenge on your last killer | +30 |
| Shutdown (end a 3+ streak) | +75 |
| Multi-kill (within 3.5 s): double / triple / quad / rampage | +50 / +100 / +150 / +250 |
| Streak: 3 / 5 / 7 / 10 | +50 / +100 / +150 / +250 |
| Holding the **Uplink** zone uncontested | +6 per second |
| Suicide (own explosive, lava with no attacker) | −50 |

**WANTED:** a player on a 5+ kill streak appears in gold on every enemy's minimap until they die. Ending a streak earns the Shutdown bonus.

Environmental deaths (lava, a rocket knockback into lava) are credited to the last player who hit you within 6 seconds.

**The Uplink** is a capture zone (7 m radius) that moves between five locations every 50 seconds: the Ruins, the Hilltop, the Ice Lake, the Citadel and the Forge roof. Only a lone player, or a single team, earns points while standing in it. It keeps the fight moving across the whole map.

### Operatives
| Operative | HP | Speed | Ability (E) | Passive |
|---|---|---|---|---|
| **Vanguard** (Juggernaut) | 110 | 0.90× | **Fortify:** +25 armor and 25% damage reduction for 4 s (20 s cooldown) | Heavy plating |
| **Phantom** (Infiltrator) | 95 | 1.10× | **Cloak:** near-invisible and 15% faster for 6 s; firing reveals you (14 s) | Footsteps almost inaudible |
| **Volt** (Skirmisher) | 105 | 1.06× | **Blink:** teleport 10 m in your move direction, then take 35% less damage for 1.5 s (6 s) | Faster acceleration |
| **Blaze** (Assault) | 110 | 1.00× | **Rocket Leap:** huge jump, landing shockwave deals 55 damage (8 s) | Half lava damage |
| **Pulse** (Medic) | 100 | 1.00× | **Bio Burst:** heal 50 HP, and nearby teammates heal 40 (14 s) | Regenerates to 80% HP (others regenerate to 50%) |
| **Echo** (Recon) | 105 | 1.00× | **Sonar Pulse:** reveal all enemies through walls and on the minimap for 7 s (14 s) | +15% headshot damage |

Balance is checked with `test/balance.sim.js`, which fast-forwards dozens of bot-only matches with every operative rotated through every slot. After tuning, K/D per operative sits between 0.90 and 1.11 (it was 0.81-1.51) and score per match is within about 2.5%.

### Cosmetics
Every operative can wear a **hat, face item, back item and a floating buddy**: 38 items such as party hats, propeller caps, traffic cones, googly eyes, wizard beards, capes, shark fins, wind-up keys, toy rockets, a companion cube and a bumble bee. Items are always drawn in the wearer's operative colours, so characters stay recognisable while friends can tell each other apart at a glance. Customise them in the lobby (saved per operative in localStorage); bots pick random loadouts.

### Audio & announcer
Footsteps are positional and loud enough to track enemies by ear: sprinting is loudest, crouch-walking is silent, and Phantom is almost inaudible. The announcer picks the most natural voice your browser has (Edge's "Natural" voices work best), varies its lines and delivery per event, and plays a musical stinger: first blood, multi-kills, streaks, shutdowns, taking or losing the lead, match point, last ten seconds, power-weapon pickups, getting spotted by sonar, round results, and a fanfare (or a sad trombone) at the end.

### Weapons
Everyone spawns with the **Pulse Rifle**, the **Sidearm** (infinite reserve ammo) and 2 frag grenades. Power weapons take slot 3. Picking one up replaces the one you're carrying, and dying drops it for 15 seconds.

| Weapon | Role | Where |
|---|---|---|
| Pulse Rifle | Automatic all-rounder | Spawn |
| Sidearm | Accurate semi-auto backup | Spawn |
| Viper SMG | Very fast fire, close range | Ice-lake watchtower |
| Breaker Shotgun | 11 pellets, close range | Ruins mezzanine |
| Longshot Rail (sniper) | 90 body / ~200 head damage, 4.5× scope | Forge roof in the north (sniper perch) |
| Havoc Launcher | Splash rockets with knockback (rocket jumps!) | Hilltop |
| **Hellstorm** (super weapon) | Minigun with spin-up, 250 rounds | **Top of the Citadel**, reached by jump pads. Very exposed. |

Every weapon spawn has a tall coloured light beacon and a gun icon on the minimap. Rockets fly at 62 m/s (your own rocket is drawn instantly via client prediction). Grenades land roughly where you aim (5–38 m depending on pitch), grip the floor and still bank off walls.

Damage falls off with range. Armor absorbs 60% of incoming damage. Hip-fire spread grows when you move or are airborne, and shrinks when you crouch or aim down sights.

### Damage zones
Every player has three hit zones: **head**, **body** (hips to shoulders) and **legs** (below the hips). Shotgun pellets are counted per zone and applied as one hit. A shot only counts as a headshot kill if the head dealt at least half of that shot's damage.

| Weapon | Body dmg | Head | Legs | Shots to kill: head / body / legs (100 HP) | Why |
|---|---|---|---|---|---|
| Pulse Rifle | 13 | 1.8× | 0.8× | 5 / 8 / 10 | The all-rounder. 1.8× gives every operative the same 5-headshot kill. Legs cost 2 extra shots, which punishes spraying low without feeling hopeless. |
| Sidearm | 30 | 1.55× | 0.75× | 3 / 4 / 5 | Infinite-ammo backup, so it must not beat the rifle. Its old 2.0× two-tapped everyone. 1.55× is a clean 3 headshots for all, matching the rifle's 0.4 s headshot kill. |
| Viper SMG | 11 | 1.5× | 0.85× | 7 / 10 / 11 | Very fast fire means hits are easy, so headshots get a small bonus and legs a small penalty. |
| Breaker Shotgun | 11 ×11 | 1.4× | 0.9× | per pellet | Pellets spread across the body naturally, so legs barely matter. Head pellets reward aiming high at mid range. |
| Longshot Rail | 90 | 2.2× | 0.65× | 1 / 2 / 2 | The most precise, slowest gun. A headshot kills anyone without heavy armour, and a body shot leaves 5-20 HP. Leg shots do 58: still 2 to kill, but they leave you far healthier. |
| Hellstorm | 13 | 1.25× | 0.9× | 7 / 8 / 9 | The rare super weapon wins on volume. A small headshot bonus stops it being a precision laser on top of that. |

Not zone-based: rockets (35 direct + up to 70 splash), grenades (up to 100), barrels (up to 90) and Blaze's shockwave (55) all scale with distance from the blast. Melee does 55, or 2.1× from behind (115, enough to kill any operative without armour). Echo's passive adds +15% to headshots, which moves some breakpoints, for example 4 rifle headshots instead of 5. Damage numbers are colour-coded: yellow for head, white for body, grey for legs. `node test/breakpoints.js` prints the full shots-to-kill table against every operative's health.

### Risk-and-reward pickups
- **Overcharge** (2× damage for 15 s): on an island in the lava, reached via stepping stones.
- **Hellstorm:** on top of the Citadel tower, with no cover from below.
- **Mega Health** (+100, up to 200): out in the open on the slippery frozen lake.
- **Haste** (1.35× speed for 12 s), **Armor Shards**, **Health Packs**, **Ammo Crates** and **Frag Grenades** are spread around the map.
- Big items are announced map-wide when they spawn and when someone grabs them.

### The map: The Citadel
- **Citadel (center):** a raised plaza with ramps, a tower with jump pads up to the Hellstorm, and a holographic crown.
- **Lava Forge (north):** a lava trench crossed by bridges, moving platforms and stepping stones. The forge buildings have a sniper roof.
- **Ruins (east):** a two-storey ruined hall, broken walls and columns. Built for close quarters.
- **Hills (west):** rolling terrain with a forest, rocks, a launch pad to the hilltop and the rocket launcher.
- **Ice Lake (south):** low-friction ice (slides!), ice blocks and a watchtower with its own jump pad.
- **Corners:** paired teleporters that link opposite corners of the map.
- **Explosive barrels:** shoot them near enemies. They chain-react and respawn after 30 seconds.

### Movement and physics
A shared, deterministic character controller runs on both client (prediction) and server (bots, validation). It features Quake-style ground and air acceleration, sprinting, crouching, power slides, bunny hopping, step-up on stairs and ramps, slope limits, ice friction, lava bounce, carry-along on moving platforms, jump pads, teleporters, explosion knockback and bouncing grenade physics.

## Architecture

```
shared/     constants.js  game rules, operatives, weapons, pickups
            map.js        arena: terrain heightfield, solids, pads, spawns
            physics.js    character controller, collisions, raycasts, projectiles
server/     index.js      Express + Socket.IO, room manager
            room.js       lobby, rounds, scoring, combat validation, pickups, uplink
            bot.js        bot AI: perception, aiming, item control, abilities
            nav.js        auto-generated multi-layer navigation grid + A*
            db.js         MongoDB leaderboard (in-memory fallback)
public/     index.html, css/style.css
            js/main.js    UI flow: menu, lobby, chat, results
            js/game/      game.js (engine, networking, camera), player.js (input, prediction, weapons),
                          worldview.js, models.js, effects.js, hud.js
            js/audio.js   procedural WebAudio sound effects and announcer
test/       physics, navigation, and headless multiplayer/bot tests
```

- **Netcode:** the server simulates at 30 Hz and sends snapshots at 20 Hz. Clients predict their own movement and interpolate other players 100 ms in the past. Hitscan uses client-side hit detection, which the server validates against recent position history, line of sight, fire rate and ammo. Rockets and grenades are simulated on the server. The server also validates movement speed and corrects impossible positions.
- **Rendering:** Three.js with ACES tone mapping, shadows and bloom. All textures, models and sounds are generated procedurally, so there are no asset files.

## Tests

```bash
npm test             # physics + navigation unit tests
npm run test:match   # headless client hosts a bot match (server must be running)
npm run test:bots    # bot behaviour probe: stuck detection, kills (server must be running)
node test/balance.sim.js 48 240 hard   # operative balance (no server needed, ~4 min)
node test/difficulty.sim.js            # bot lethality per difficulty level
node test/breakpoints.js               # shots-to-kill per weapon, zone and operative HP
node test/zones.test.js                # end-to-end hit-zone damage (server running with RIFT_DEV=1)
```

## Deploying

The server is a single Node 18+ process. On Render, Railway, Fly.io or a VPS:

```bash
npm install --omit=dev
npm start
```

Set `MONGODB_URI` in the host's environment. WebSockets must be allowed (they are on all of the hosts listed above). A `Dockerfile` is included.
