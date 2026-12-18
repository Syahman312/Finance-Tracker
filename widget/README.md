# Ledger quick-add widget (iPhone, Scriptable)

Add a record in two taps from your Home Screen, Lock Screen or the back of your phone.

- **Small:** this month's spending ring against last month, and a + button.
- **Medium:** today's spending and your 7 most-used categories. Tap one to add a record in it.
- **Large:** the same, plus your last 3 records and the next bill.
- **Lock Screen:** "➕ Add expense" with today's spending.

Tapping opens the entry screen: type the amount, check the category and account, tap Save. The account is picked for you from what you usually use for that category. With no signal, the record waits on the phone and is sent the next time the script runs.

The record goes to your Google Sheet straight away. Ledger picks it up on its next sync. Categories and accounts in the widget come from Ledger's last sync, so open Ledger now and then.

iPhone does not let a widget open the Ledger Home Screen app with your data, so the entry screen opens inside Scriptable. Swipe it down to close.

## 1. Google script (once)

1. Open your Ledger Google Sheet › Extensions › Apps Script.
2. Paste in the new `apps-script/ledger-sync.gs` from this repo. Keep your own `KEY`, `CLIENT_ID` and `GARAGE_ID` lines.
3. On the `WIDGET_KEY` line, type a long random key, for example `wk-7f3k9q2m8x`. This key can only read the widget summary and add new records. It cannot read, change or delete your records.
4. Deploy › Manage deployments › Edit › Version: New version › Deploy. The URL stays the same.
5. Open Ledger and sync once. That sends your categories, accounts and the first summary.

## 2. Scriptable (once)

1. Install **Scriptable** from the App Store. It's free.
2. Tap +, name the script **Ledger**, and paste in `widget/ledger-widget.js`.
3. Fill in the top lines:
   - `URL`: your Google script URL, the same one as in Ledger › Settings.
   - `KEY`: the `WIDGET_KEY` from step 1.
4. Press ▶ once. You see "Loading…" first, then the entry screen with your categories. The first time can take 10 to 20 seconds.
   - "Fill in URL and KEY": the two PASTE lines at the top are still there.
   - "Could not reach your Google script": check the URL and KEY, and that you deployed a new version of the Google script in step 1.
   - "No categories yet": open Ledger and sync once, then press ▶ again.
   - If you update this script later, delete everything in Scriptable first, then paste the new one in.

## 3. Add the widget

- **Home Screen:** long-press › Edit › Add Widget › Scriptable. Pick a size, tap the widget, and choose **Ledger** under Script.
- **Lock Screen:** long-press the Lock Screen › Customize › Lock Screen › add a Scriptable widget (rectangular or circular), and choose **Ledger**.

## 4. Back Tap or Action button (optional)

1. Open **Shortcuts** › + › Add Action › **Open URLs**. Type `scriptable:///run/Ledger`. Name the shortcut **Ledger Add**.
2. Back Tap: Settings › Accessibility › Touch › Back Tap › Double Tap › **Ledger Add**.
3. Action button (iPhone 15 Pro and later): Settings › Action Button › Shortcut › **Ledger Add**.

## Notes

- "⚠ offline" on the widget means it is showing the last numbers it got.
- The widget refreshes about every 30 minutes, whenever iPhone allows it. A record you just added shows in it at the next refresh.
- To check the look without adding the widget, run `scriptable:///run/Ledger?preview=medium` (or `small`, `large`).
