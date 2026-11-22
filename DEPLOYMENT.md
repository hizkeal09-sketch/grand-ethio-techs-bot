# Phase 16 - Vercel Deployment Guide

## Production Deployment Steps

### Step 1: Push to GitHub

```powershell
cd D:\dating\grand-ethio-techs-bot
git init
git add .
git commit -m "Grand Ethio Techs Bot - Production Ready"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/grand-ethio-techs-bot.git
git push -u origin main
```

**IMPORTANT:** Do NOT upload `.env` to GitHub. It is already in `.gitignore`.

---

### Step 2: Create Vercel Account

1. Go to [https://vercel.com](https://vercel.com)
2. Sign up with GitHub
3. Connect your GitHub account

---

### Step 3: Import Project

1. Click **"Add New Project"**
2. Select your `grand-ethio-techs-bot` repository
3. Click **Import**
4. Vercel will auto-detect the Node.js project

---

### Step 4: Add Environment Variables

In Vercel project **Settings → Environment Variables**, add:

| Key | Value |
|-----|-------|
| `BOT_TOKEN` | Your Telegram bot token from @BotFather |
| `DATABASE_URL` | Your Neon PostgreSQL connection string |
| `NODE_ENV` | `production` |
| `PORT` | `3000` |
| `WEBHOOK_URL` | `https://your-app.vercel.app` (your Vercel URL) |
| `SUPER_ADMIN_IDS` | Your Telegram user ID (from @userinfobot) |
| `DEFAULT_LANGUAGE` | `en` |

**Do NOT add `DATABASE_URL` with `sslmode=require`** — Vercel handles SSL automatically.

---

### Step 5: Deploy

1. Click **Deploy**
2. Wait for deployment to complete
3. Note your Vercel URL (e.g., `https://grand-ethio-techs.vercel.app`)

---

### Step 6: Set Telegram Webhook

Run this command locally to set the webhook:

```powershell
node -e "
const { Telegraf } = require('telegraf');
require('dotenv').config();
const bot = new Telegraf(process.env.BOT_TOKEN);
bot.telegram.setWebhook('https://your-app.vercel.app/api/webhook', {
  allowed_updates: ['message', 'callback_query', 'my_chat_member', 'chat_member']
}).then(() => console.log('Webhook set successfully!')).catch(err => console.error(err));
"
```

Replace `https://your-app.vercel.app` with your actual Vercel URL.

---

### Step 7: Verify Deployment

1. Visit `https://your-app.vercel.app/api/webhook` in browser
2. You should see: `Grand Ethio Techs Bot is running`
3. Add bot to your Telegram group and test `/admin`

---

## Production Checklist

- [ ] Bot token is valid and not exposed in GitHub
- [ ] Neon database is connected with SSL
- [ ] `.env` is in `.gitignore` and not committed
- [ ] Vercel environment variables are set
- [ ] Telegram webhook is set to Vercel URL
- [ ] Bot is administrator in test group with "Restrict Members" permission
- [ ] `/admin` command works in group
- [ ] New member joins are detected
- [ ] Addition counting works

---

## Troubleshooting

**Bot not responding on Vercel:**
- Check Vercel function logs in dashboard
- Verify webhook URL is set correctly in Telegram
- Ensure `BOT_TOKEN` is set in Vercel environment variables

**Database connection fails:**
- Verify `DATABASE_URL` in Vercel environment variables
- Ensure Neon project is active (not paused)
- Check that SSL is enabled in connection string

**Admin commands not working:**
- Make sure you're a Telegram group administrator
- Or add your user ID to `SUPER_ADMIN_IDS` in Vercel env vars

---

## Local Development vs Production

| | Local (Polling) | Production (Vercel) |
|---|---|---|
| Command | `node index.js` | Auto-deployed |
| PowerShell | Must stay open | Not needed |
| Webhook | Not used | Used |
| URL | `localhost:3000` | `https://your-app.vercel.app` |
