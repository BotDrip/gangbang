# Free-Tier Deployment Guide: Cloudflare Pages + Render + Supabase

This simplified zero-cost architecture removes all VM, Docker, Caddy, and Terraform administration while preserving real-time 5v5 Socket.IO multiplayer and PostgreSQL persistence.

- **Frontend**: Cloudflare Pages (free `*.pages.dev` subdomain, global CDN)
- **Backend**: Render Free Node.js Web Service (`render.yaml`)
- **Database**: Supabase Free PostgreSQL

> [!NOTE]
> **Render Free Tier Sleep Behavior**: Render free web services spin down after ~15 minutes of inactivity. When the first player opens the site after an idle period, the backend takes roughly **20–50 seconds** to wake up. The client displays a live **"Waking Multiplayer Server..."** indicator, retries Socket.IO automatically, and keeps **Offline Solo Practice Range** playable anytime.

---

## Step 1: Create Free Supabase PostgreSQL Database

1. Sign in to [Supabase](https://supabase.com) and create a **Free** project.
2. Open **Project Settings → Database → Connection string**.
3. Copy the **Session Pooler** URI (**port `5432`** on `aws-0-<region>.pooler.supabase.com`):
   ```text
   postgresql://postgres.<project_ref>:<YOUR_PASSWORD>@aws-0-<region>.pooler.supabase.com:5432/postgres
   ```
   > Why Session Pooler (`5432`)? Render free services connect over IPv4, whereas Supabase's direct `db.*.supabase.co` endpoint is IPv6-only unless using the Session Pooler.
4. No manual SQL migration is required — `server/src/db.ts` automatically runs `server/schema.sql` (`CREATE TABLE IF NOT EXISTS ...`) on startup.
5. **Backups**: Use Supabase's dashboard/CLI (`pg_dump "$DATABASE_URL" -Fc > backup.dump`) periodically to download off-cloud backups.

---

## Step 2: Deploy Backend on Render Free Node.js Service

You can deploy directly via `render.yaml` (Blueprint) or manually create a **Web Service** on [Render](https://render.com) with the **Free** plan:

- **Root Directory**: `/` (repository root)
- **Runtime / Node Version**: Node `22` (`NODE_VERSION=22`)
- **Build Command**:
  ```bash
  npm ci --include=dev && npm --workspace=shared run build && npm --workspace=server run build
  ```
  > Keep `--include=dev` (or run `npm install --include=dev && npm run build`) if `NODE_ENV=production` is set in Render's Environment Variables, so TypeScript and `@types/*` (`@types/express`, `@types/pg`, `@types/node`, `@types/cors`) are always installed for compilation.
- **Start Command**:
  ```bash
  node server/dist/index.js
  ```
- **Health Check Path**: `/api/health`

### Required Render Environment Variables (Server-Side Only)
| Variable | Value | Notes |
| --- | --- | --- |
| `NODE_VERSION` | `22` | Ensures Node 22 runtime |
| `HOST` | `0.0.0.0` | Required by Render port binding |
| `DATABASE_URL` | `postgresql://postgres.<ref>:...@aws-0-<region>.pooler.supabase.com:5432/postgres` | Supabase Session Pooler URI (keep secret!) |
| `DATABASE_SSL` | `true` | Required by Supabase PostgreSQL |
| `PG_POOL_MAX` | `8` | Safe connection limit for Supabase Free |
| `JWT_SECRET` | *(generate strong random hex string)* | Signs player session tokens (keep secret!) |
| `CLIENT_ORIGIN` | `https://<your-pages-project>.pages.dev` | Comma-separate multiple allowed origins if needed |
| `ALLOW_PAGES_PREVIEWS` | `true` | Allows Cloudflare Pages preview deployments (`https://<hash>.<project>.pages.dev`) |

Once deployed, note your public Render URL (e.g. `https://gang-bang-server.onrender.com`) and verify `https://gang-bang-server.onrender.com/api/health` returns `{"ok":true,"database":"postgres",...}`.

---

## Step 3: Deploy Frontend on Cloudflare Pages (Free Subdomain)

1. Open **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Configure the build:
   - **Root directory**: `/`
   - **Build command**:
     ```bash
     npm ci --include=dev && npm --workspace=shared run build && npm --workspace=client run build
     ```
   - **Build output directory**: `client/dist`
3. Add **Frontend Environment Variables** (public only — **NEVER** put `DATABASE_URL` or `JWT_SECRET` here!):
   - `VITE_API_URL` = `https://<your-render-service>.onrender.com`
   - `VITE_WS_URL` = `https://<your-render-service>.onrender.com`
4. Deploy to receive your free `https://<your-project>.pages.dev` subdomain.
5. Update `CLIENT_ORIGIN` on Render if your final `*.pages.dev` URL differs, then redeploy/restart Render if needed.

---

## Step 4: Post-Deployment External Multiplayer Verification

Because Render + Supabase + Cloudflare Pages run externally across public HTTPS/WSS, validate live deployment after Step 3:
1. Open your `https://<your-project>.pages.dev` URL on **two separate devices / networks** (e.g., desktop browser + friend's device or mobile hotspot).
2. Confirm cold-start wake behavior shows `"Waking Multiplayer Server..."` cleanly and reaches `"Multiplayer Server Online"`.
3. Create a private room on Device A, share the 6-character code, join on Device B, verify team switching (max 5/team), real-time movement, shooting/headshots, and bomb planting/defusal.
4. Check `/api/health` confirms `"database": "postgres"`.
