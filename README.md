# WortWelt

Photograph a German word list, check the result, and learn it with flip cards in German, English and Nepali, with example sentences. Words are saved in a "German Vocab" sheet in each user's own Google Drive.

Live at **https://rabinbk.com.np/german-vocab/**

## How it fits together

| Part | Where it runs | How it is updated |
|---|---|---|
| The app (`src/`) | GitHub Pages | Automatically, on every push to `main` |
| Photo reading (`worker/`) | Cloudflare Worker `german-vocab-api` | Automatically by Cloudflare, on every push to `main` |
| Words | Each user's own Google Drive | By the app |

## Setup

1. **Photo reading:** `npm install`, `npx wrangler login`, `npm run deploy:api`. In the Cloudflare dashboard, add the variable `ALLOWED_EMAILS` to the Worker: the Google addresses that may use photo reading, separated by commas.
2. **App:** put the Worker's address in `.env.production` as `VITE_API_URL=https://...workers.dev` and push.
3. **Google sign-in:** in the [Google Cloud console](https://console.cloud.google.com), create a project and enable the **Google Drive API** and **Google Sheets API**. Set up the consent screen (External) with the scopes `openid`, `userinfo.email` and `drive.file`, and add each user as a test user. Create a **Web application** client with `https://rabinbk.com.np` as an authorised JavaScript origin and `https://rabinbk.com.np/german-vocab/` as an authorised redirect URI. Put its client ID in `wrangler.jsonc` and push. No client secret is needed.

## Good to know

- **Allowance:** Cloudflare's free AI allowance is shared by everyone using your app and resets at midnight UTC. When it runs out, photo reading pauses; everything else keeps working.
- **Changing the AI model:** set `AI_MODEL` in `wrangler.jsonc` to another Workers AI model that accepts images.
- **Sign-in:** Google access lasts about an hour, then the app asks to reconnect. Nothing typed is lost.
- **The sheet:** you can edit or sort rows in Google Sheets, or add rows by hand. Keep the header row and column order.
- **Privacy:** photos go to Cloudflare Workers AI to be read and are not stored by this app. The Worker checks your Google sign-in on each photo request and stores nothing.

## Commands

- `npm test` runs the tests
- `npm run dev` runs the app on your computer; `npm run api` runs photo reading beside it

## How study works

- New words start as "Needs practice".
- "Learned" sets a word aside for 1 day, then 3, 7, 14, 30, 60 and 120 days. After each break it returns to "Needs practice".
- Keys on a computer: left/right to move, space to turn the card, 1 = needs practice, 2 = learned.
