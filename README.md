# chorbros

A phone-first web app for a shared flat. *Chor* (thief) + *bros*: everyone tries to dodge the dishes, so the app makes sure nobody gets away with it.

- **Week view**: who does which chore each day. Tick off yours, nudge whoever's late.
- **Automatic rotation**: each chore has a count per weekday (e.g. dishes twice a day, once on Sunday) and an order of people. Nobody gets more than one chore a day (admin can change this), and "never give with" rules keep, say, cleaning away from whoever has dishes that day.
- **Trades**: swap a day, ask someone to cover (they're owed one), or **spin the wheel** and the loser does both days.
- **Votes**: roommates change the plan themselves. Changing a chore or one day needs a majority; a **day off** for everyone needs every single person to say yes.
- **Missed chores**: flagged at midnight; that person gets one extra turn the following week.
- **Admin** (lives outside the flat): sees who's opening the app, done vs missed, open votes and feedback. Adds people, resets passwords, sets house rules.

## Deploy (free): Vercel + Neon

1. Push this repo to GitHub (already set up as `origin`).
2. Go to [vercel.com/new](https://vercel.com/new), sign in with GitHub, and **Import** the `chore302` repo. Leave every setting as it is and press **Deploy**. The first deploy will show an error page until step 3 is done; that's expected.
3. In the Vercel project, open **Storage → Create Database → Neon (Postgres)**, choose the free plan, pick the region closest to the flat, and connect it to the project. This adds `DATABASE_URL` for you.
4. Open **Deployments**, click **⋯ → Redeploy** on the latest one.
5. Open your site's URL straight away. The first visit shows **Set up chorbros**: create your admin account. (Until you do, anyone with the link could, so do it right after deploying.)
6. In **Admin → Add a person**, create each roommate with a password and send it to them. Then **Chores → New chore** to set up dishes, cleaning, etc.

Tables are created automatically on first use; there's nothing to run by hand.

**Installing on a phone:** open the site, then *Share → Add to Home Screen* (iPhone) or *⋮ → Install app* (Android). People stay signed in.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without `DATABASE_URL` it uses a built-in local database in `.data/` (delete that folder to start over).

## How the rotation works

Each chore keeps a turn count per person. Every slot goes to the eligible person with the fewest turns, and ties go to whoever is next in the chore's order, so normally it just walks the list. Anyone skipped (away, already has a chore that day, a "never give with" clash) has fewer turns and gets the next one they can take. Swaps, covers and wheel results change who *does* a slot, not whose turn it *was*, so trades never skew the rotation. Days off don't use up anyone's turn.

The code is in [`src/lib/scheduler.ts`](src/lib/scheduler.ts). Plans are made through the end of next week and kept up to date on each visit, so no cron job is needed.
