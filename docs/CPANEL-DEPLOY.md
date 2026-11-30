# Deploy on cPanel AI App Hosting (e.g. app.dezpad.com)

## If the deploy log stops after these two lines only

```
Deploying "app" (category: server, image: docker.io/library/node:22).
Pulling the latest source.
```

cPanel **never cloned your repo** — `npm install` / `npm run build` did not run. This is **not** a Next.js bug. Fix Git access or use the **ZIP** path below.

### A. Fix Git source (preferred)

1. Push latest code: `git push origin main`  
   Repo: `https://github.com/digitalfrenai/automation-bot.git` (branch **main**).
2. cPanel → **Websites & Apps** → **Source**:
   - URL: `https://github.com/digitalfrenai/automation-bot.git`
   - Branch: **main**
   - If the repo is **private**: add a **Personal Access Token** (GitHub → Settings → Developer settings → Tokens, scope `repo`) as the password, or add cPanel’s **deploy SSH key** to the repo.
3. Application root must contain **`package.json`** (repo root, not a subfolder).
4. **Retry Deploy**. A successful log shows `npm install`, `npm run build`, etc. — not just two lines.

### B. ZIP deploy (when Git pull keeps failing)

On your PC (in the project folder):

```bash
node scripts/make-cpanel-bundle.cjs
```

This creates **`automation-bot-cpanel.zip`** (no `node_modules`, no `.env`).

On the server (File Manager or SSH into the cPanel app directory):

1. Upload and **extract** the zip into the app root.
2. **Add Database** (MySQL) in the cPanel app UI if not already done.
3. SSH or Terminal (if available):

   ```bash
   cd /path/to/app
   npm install
   npm run build
   npm start
   ```

4. Or set cPanel **Install / Build / Start** commands to the same as the table below and restart the app.

### C. Worked before, fails on redeploy after MySQL build (log stops at “Pulling the latest source”)

Older builds ran `prepare-database.cjs` and **edited tracked** `prisma/schema.prisma` on the server. The next deploy’s `git pull` then fails because that file is locally modified — cPanel often only shows the two-line log.

**One-time unblock (SSH or cPanel Terminal in the app root):**

```bash
git checkout -- prisma/schema.prisma
git pull origin main
```

Then **Retry Deploy**. Newer commits write MySQL schema to gitignored `prisma/schema.mysql.prisma` instead, so this should not recur.

### D. Still only two log lines?

- cPanel cannot reach GitHub (firewall/DNS) — use ZIP (B).
- Wrong Git URL or branch name — use **main**, not `master`.
- Host’s internal deploy log may have more detail in File Manager: `~/.cpanel/logs/` (even when the UI truncates).

### E. `Unknown system error -122` / `copyfile ... libquery_engine...`

Linux errno **-122** is **EDQUOT** (disk quota exceeded). Prisma cannot copy its query engine binary because the cPanel account (or container) is out of **disk space** or **inode/file count** quota.

Typical log line:

```
Error: Unknown system error -122: Unknown system error -122, copyfile
'/app/node_modules/prisma/libquery_engine-debian-openssl-3.0.x.so.node' ->
'/app/node_modules/.prisma/client/libquery_engine-....tmp'
```

**Fix (hosting, not app code):**

1. cPanel → **Disk Usage** / File Manager: delete old unused apps, leftover `node_modules`, old deploy folders, large logs under `~/.cpanel/logs/`.
2. If the host enforces an **inode (file count)** limit (e.g. 350k), free files or ask them to raise it — `node_modules` alone can be huge.
3. In Terminal / SSH (app root), if a previous deploy left a dirty tree:

   ```bash
   git checkout -- prisma/schema.prisma
   df -h ~; df -i ~
   ```

4. **Retry Deploy**. A good log must show `npm install` / `npm run build` (or `build:cpanel`), not only “Pulling the latest source.”

Until a new deploy succeeds, the old container may keep running and can also show MySQL `CAST(... AS TEXT)` errors from a previous buggy build — those are already fixed in current `main`.

---

## Recommended app settings

| Setting | Value |
|--------|--------|
| **Node.js version** | 22 |
| **Application root** | Repo root (contains `package.json`) |
| **Install command** | `npm install && npm run build:cpanel` (must include **devDependencies**) |

If `npm error ENOENT` on `node_modules` during install, the cPanel account may be at its **file (inode) limit** (e.g. 350,000). Free space via File Manager / old apps, or ask the host to raise the limit, then redeploy.
| **Build command** | *(leave empty)* or `npm run build:cpanel` |
| **Start command** | `npm start` (runs `node scripts/cpanel-start.cjs`) |

Do **not** use `npm install --production` before `npm run build` — `prisma`, `typescript`, and `tailwindcss` are required to build.

---

## Database (MySQL)

1. In the deploy wizard, click **Add Database** and attach it to the app.
2. cPanel injects `MYSQL_*` or `DATABASE_URL` at **runtime** (and often at build).
3. Do **not** commit `.env` with production secrets.

On start, the app runs `prepare-database.cjs` (switches Prisma to MySQL), then `prisma db push`.

---

## Environment variables (optional)

- `PORT` — set by cPanel (do not hard-code 5173).
- `GOOGLE_DRIVE_API_KEY` — optional, for Drive folder import.
- `PAGE_IMAGES_AI=false` — optional, if using uploaded page images only.

---

## After a successful deploy

1. Open `https://app.dezpad.com` (or your app URL).
2. Credentials → WordPress **client site** URL (not dezpad), app password, xAI key → **Save** → **Test connection**.
3. On each **client WordPress** site: install `resources/wordpress-bot-rest-bridge.php` in `wp-content/mu-plugins/` (v1.5+).
4. Re-upload theme/screenshots on live (local `storage/` / `public/uploads/` are not deployed).

---

## Health check

`GET /api/health` should return `ready: true` when MySQL and storage are OK.