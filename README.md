# GANG BANG — 5v5 Tactical Multiplayer FPS

A real-time, server-authoritative 5v5 browser-based tactical first-person shooter built with **Three.js**, **React**, **TypeScript**, **Node.js**, **Express**, **Socket.IO**, and **SQLite**.

## Key Features

- **Real Authoritative 5v5 Multiplayer**: Up to 10 players per match (5 Attackers vs 5 Defenders), server-validated movement, hitscan/raycast combat, headshots, economy, bomb planting/defusal, side-switching after half, overtime, and reconnection.
- **Private Room Code System**: Create private rooms with unique 6-character codes, Copy Code, invite online friends, switch teams (strictly capped at 5 per team), map voting, kick/transfer host, and custom match rules.
- **18 Weapons Across 7 Categories**: Classic, Deagle .50, Viper Auto-9, Wraith S-12, Stinger X9, Specter-S, Vector-45, Breacher-12, Hammer Auto-12, **Phantom MK-II**, **Vandal AK-47X**, Sentinel DMR, Bulldog B3, Marshal Scout, Apex AWP-50, Ares M249, Odin Vulcan, and Tactical Blade.
- **18 Weapon Skins & 6 Tiers**: Neon Dragon, Cyber Phantom, Crimson Reaper, Golden Emperor, Electric Storm, Dark Matter, Inferno, Ice Crystal, Galaxy, Toxic Venom, Royal Gold, Shadow Strike, Digital Glitch, Solar Flare, Ancient Warrior, plus collectible melee skins (Kurogane Katana, Neon Karambit, Obsidian Butterfly).
- **8 Original Tactical Operators**: Vortex, Specter, Bastion, Lifeline, Ember, Volt, Echo, and Titan — each with 3D articulated models and tactical abilities (Smoke, Flash, Recon, Shield, Heal, Barrier, Thermite Molly, Sound Sensor).
- **3 Original Competitive Maps**: Neon City, Desert Fortress, and Industrial Complex, plus a dedicated solo **Practice Range**.
- **Persistent Accounts, Friends & Progression**: Player levels, XP, 9 Competitive Ranks (Iron to Apex Radiant), K/D, Win%, Headshot%, Match History, and persistent Friends list.

## Controls

- `W A S D`: Move
- `Mouse`: Aim (Pointer Lock)
- `Left Click`: Shoot / Melee
- `Right Click`: Aim Down Sights (ADS)
- `R`: Reload
- `1 / 2 / 3`: Switch Primary / Secondary / Melee
- `Shift`: Walk (silent)
- `Space`: Jump (or cycle spectator target when eliminated)
- `Ctrl`: Crouch
- `Q / C`: Cast Operator Abilities
- `E`: Hold to Plant or Defuse Bomb
- `G`: Drop Primary Weapon / Bomb
- `Z / Middle Mouse`: Place 3D Tactical Ping for Teammates
- `Y`: Inspect Weapon
- `B`: Buy Menu
- `Tab`: Scoreboard
- `Enter` / `Shift+Enter`: All Chat / Team Chat
- `Esc`: Pause / Settings

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
3. Build shared types and start both server and client:
   ```bash
   npm --workspace=shared run build
   npm run dev
   ```
4. Open `http://localhost:5173` in two or more browser tabs/devices on your network to test real multiplayer!

## Running Automated Multiplayer QA Tests

```bash
npm run build
npm run test:multiplayer
```

## Production Deployment

1. Build the entire project (`shared`, `server`, and `client`):
   ```bash
   npm run build
   ```
2. Start the production server (which serves both the REST/WebSocket API and the built React client from `client/dist`):
   ```bash
   PORT=3001 JWT_SECRET=your-secret npm start
   ```
3. Deploy behind HTTPS/WSS (e.g., Railway, Render, Fly.io, or Nginx reverse proxy with WebSocket upgrade headers) so `navigator.clipboard` and Pointer Lock work seamlessly for all players.
