# Deploy to a VPS (Ubuntu/Debian, access by IP:port)

Run one instance on the Singapore VPS. vMix (on the stream PC) polls the overlays over
the internet; the server→MLBB call is fast because the VPS sits next to the MLBB API.

The admin UI is a pre-built React app committed in `public/admin-dist`, so the VPS does
**not** need to build anything — only install the server's own dependencies.

---

## 1. One-time server setup

SSH into the VPS, then:

```bash
# Node.js 20 + build tools (better-sqlite3 is native)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs git build-essential python3

# pm2 keeps the app running and restarts it on reboot
sudo npm install -g pm2
```

## 2. Get the code

```bash
git clone <your-repo-url> mlbb
cd mlbb/api
npm install --omit=dev          # installs axios, better-sqlite3, express, jimp
```

(Do **not** run anything in `admin-ui/` on the VPS — the built admin is already in
`public/admin-dist`. Only rebuild it on your own machine when you change the admin UI.)

## 3. Configure `.env`

```bash
cp .env.example .env
nano .env
```

Set at least:

```
MLBB_AUTHKEY=<your esports authkey>
ADMIN_USER=<the live username>        # creates the first live user on first start
ADMIN_PASSWORD=<a strong password>
PORT=3000
```

## 4. (Optional) Bring your teams, players and photos

`data.db`, `settings.json` and uploaded images are per-machine and git-ignored, so the VPS
starts empty. To keep what you built locally, copy them up from your machine:

```bash
# run on your LOCAL machine, from the project's api/ folder
scp data.db settings.json user@VPS_IP:~/mlbb/api/
scp -r images/players images/teams images/logo user@VPS_IP:~/mlbb/api/images/
```

Otherwise just re-create the live user, teams and photos on the VPS admin page.

## 5. Start it

```bash
pm2 start server.js --name mlbb
pm2 save
pm2 startup        # run the command it prints, so it survives reboots
```

Open the port in the firewall (if ufw is on):

```bash
sudo ufw allow 3000/tcp
```

## 6. Use it

- Admin:   `http://VPS_IP:3000/admin`
- Overlays for vMix:
  - `http://VPS_IP:3000/vmix-data`  (in-game data)
  - `http://VPS_IP:3000/draft-overlay`
  - `http://VPS_IP:3000/endmatch`
  - `http://VPS_IP:3000/mvp-overlay`

Put those URLs in vMix's Web Browser inputs.

---

## Updating later

```bash
cd ~/mlbb && git pull
cd api && npm install --omit=dev    # only if dependencies changed
pm2 restart mlbb
```

If you changed the admin UI: build it on your machine first
(`cd admin-ui && npm run build`), commit `public/admin-dist`, then `git pull` on the VPS.

Useful pm2 commands: `pm2 logs mlbb`, `pm2 status`, `pm2 restart mlbb`.

---

## ⚠️ Security note (IP:port, no HTTPS)

Accessing by `http://IP:3000` is **plain HTTP** — the admin login password travels
unencrypted over the internet. For a small event this is often acceptable, but:

- Use a strong, unique admin password.
- The `MLBB_AUTHKEY` never leaves the server (it's only used server→MLBB), so it is safe.
- When you get a domain, put nginx + Let's Encrypt in front for HTTPS (ask and I'll set it up).
- Overlay URLs (`/vmix-data`, `/draft-overlay`, …) are intentionally public so vMix can read
  them without logging in — that's by design.
