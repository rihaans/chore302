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
2. Go to [vercel.com/new](https://vercel.com/new), sign in with GitHub, and **Import** the `chorbros` repo. Leave every setting as it is and press **Deploy**. The first deploy will show an error page until step 3 is done; that's expected.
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

## How chores are shared out

Everyone gets the same number of chores over every **3-week cycle**, and the plan always covers three weeks ahead (this week and the two after it).

- **Frequent chores** (like dishes) go to whoever has the fewest chores so far in the current cycle, then to whoever has had the fewest turns of that chore, then to whoever is next in the chore's order.
- **Rare chores** (fewer slots a week than people, like cleaning twice a week) are picked first each day and go to whoever has had the fewest turns of that chore, so they rotate evenly instead of landing on whoever happens to be free.
- Nobody gets more than one chore a day (the admin can change this), and "never give with" rules are respected.
- Swaps, covers and wheel results change who *does* a slot, not whose turn it *was*, so they never skew the balance. A missed chore means one genuine extra turn the following week. Days off use up nobody's turn, and someone who's away is credited their share for those days.

Example with 3 people, dishes twice a day (once on Sunday) and cleaning twice a week: every cycle each person does 13 dishes + 2 cleanings = 15 chores, which also works out to 5 a week.

The code is in [`src/lib/scheduler.ts`](src/lib/scheduler.ts). Plans are kept up to date on each visit, so no cron job is needed for scheduling.

## Reminders

Each person can turn on phone notifications in **Account → Reminders** (on iPhone, add the app to the Home Screen first). They get a reminder around 9 am with their chores for the day, another around 10 pm for anything not ticked off, and nudges from roommates. The two daily reminders are Vercel Cron jobs in [`vercel.json`](vercel.json), with times in UTC set for India; adjust them if the house is elsewhere. Optionally set a `CRON_SECRET` environment variable in Vercel so only Vercel can trigger them.
