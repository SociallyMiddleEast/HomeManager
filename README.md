# Family Hub

A mobile-first web app for running the household: monthly **income vs expenses**, an **expense log**, a **shopping checklist**, and **medications and blood-test trends**. Your data is stored in your own **Google Sheet**.

- **Dashboard**: the month's balance, budget progress, savings rate, a 6- or 12-month income vs expenses chart, spending by category, and alerts for medication refills and test results outside the normal range.
- **Money**: add expenses and income in two taps with category tiles. Supports a second currency (e.g. LBP) with an exchange rate. Search and filter by month, type and category.
- **Shopping**: type `2 milk` and press Enter. Items are sorted by aisle automatically. Tick items as you shop, then use **Log as expense** to turn the trip into an expense.
- **Health**: medications per family member with refill reminders. Test results (HbA1c, cholesterol, vitamin D, blood pressure, weight…) show a trend chart with the normal range shaded.
- Works offline. Changes are queued and sync once you're back online. You can install it on your phone's home screen (PWA). Light and dark mode.

No build step and no server. It's plain HTML, CSS and JS hosted on GitHub Pages.

## 1. Publish on GitHub Pages

1. Push this folder to a GitHub repository.
2. In the repository, open **Settings → Pages → Build and deployment**.
3. Choose **Deploy from a branch**, select **main** and **/ (root)**, then click **Save**.
4. After a minute the app is live at `https://<your-user>.github.io/<repo-name>/`.

## 2. Connect Google Sheets

1. Create a new Google Sheet, e.g. "Family Hub data".
2. Open **Extensions → Apps Script**, delete the sample code and paste in the contents of [`apps-script/Code.gs`](apps-script/Code.gs). Save.
3. *(Recommended)* Set a passcode. In `setPasscode()`, change `'change-me'` to your own passcode, choose `setPasscode` in the function dropdown and click **Run**. Approve the permissions.
4. Click **Deploy → New deployment**, set the type to **Web app**, set **Execute as** to *Me* and **Who has access** to *Anyone*, then click **Deploy**.
5. Copy the **Web app URL** (it ends in `/exec`).
6. In the app, open **⚙ Settings**, paste the URL and the passcode, then tap **Save & connect**. Do the same on every family phone.

The script creates these tabs automatically: `Transactions`, `Shopping`, `Medications`, `Labs` and `Settings`. You can view, sort or chart them in Sheets like any other data. Keep the `id` column, because the app uses it to match rows.

> **Updating the script later:** use **Deploy → Manage deployments → ✏️ Edit → Version: New version** so the URL stays the same.

## 3. Install on your phone

- **iPhone (Safari):** tap Share, then **Add to Home Screen**.
- **Android (Chrome):** tap ⋮, then **Install app** (or **Add to Home screen**).

## 4. iPhone: triple-tap the back of the phone to add an expense

A 4-action Shortcut, triggered by iOS **Back Tap**, asks *How much?* and *What did you buy?*, saves the expense to the sheet and shows "✅ Added USD 4.5 · Groceries · Bread". The script picks the category from your words ("benzine" → Fuel, "pizza" → Dining out). Step-by-step instructions with a copy button for your link are in the app under **⚙ Settings → iPhone: triple-tap to add**.

The shortcut sends a `POST` to the script URL with JSON:

```json
{ "action": "quickAdd", "reply": "text", "token": "PASSCODE", "amount": 4.5, "note": "Bread and milk" }
```

Optional fields: `category`, `currency` (e.g. `LBP`), `member`, `type` (`income`), `date` (`yyyy-MM-dd`). Without `"reply": "text"` the script answers in JSON (`{ ok, message, row }`). `GET <url>?action=categories&token=PASSCODE` lists your categories.

## Privacy notes

- Anyone with the web app URL can reach the script, so set a passcode (step 3 above). Health data is sensitive.
- The app talks only to your Apps Script URL. Nothing is sent anywhere else.
- **Settings → Backup** exports everything as JSON or exports transactions as CSV.

## Project layout

```
index.html              app shell
css/app.css             styles (light + dark)
js/app.js               all app logic
js/vendor/chart.umd.min.js   Chart.js 4.4.1 (bundled so it works offline)
sw.js, manifest.webmanifest, icons/   installable PWA bits
apps-script/Code.gs     Google Sheets backend
```

When you change the app files, bump `VERSION` in `sw.js` so phones pick up the new version.
