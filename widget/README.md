# Ledger widget (iPhone, Scriptable)

Shows cash in bank, what you owe, spending this month, net worth and your next bills (30 days).
Small: cash, owed, spent. Medium: plus the next 2 bills. Large: plus net worth and the next 6 bills. Lock Screen: cash and the next bill.

The numbers come from your last Ledger sync, so open Ledger now and then. The widget refreshes about every 30 minutes, whenever iPhone allows it.

## 1. Google script (once)

1. Open your Ledger Google Sheet › Extensions › Apps Script.
2. Paste in the new `apps-script/ledger-sync.gs` from this repo.
3. On the `WIDGET_KEY` line, type a long random key, for example `wk-7f3k9q2m8x`. This key can only read the widget summary, nothing else.
4. Deploy › Manage deployments › Edit › Version: New version › Deploy. The URL stays the same.
5. Open Ledger and sync once. That sends the first summary.

## 2. Scriptable (once)

1. Install **Scriptable** from the App Store. It's free.
2. Tap + and paste in `widget/ledger-widget.js`.
3. Fill in the top lines:
   - `URL`: your Google script URL, the same one as in Ledger › Settings.
   - `KEY`: the `WIDGET_KEY` from step 1.
   - `APP` (optional): Ledger's web address, so tapping the widget opens Ledger.
4. Press ▶ once to check that it shows your numbers.

## 3. Add the widget

- **Home Screen:** long-press › Edit › Add Widget › Scriptable. Pick a size, tap the widget, and choose this script under Script.
- **Lock Screen:** long-press the Lock Screen › Customize › Lock Screen › add a Scriptable widget (rectangular), and choose this script.

If the widget shows "⚠ offline", it is showing the last numbers it got. It updates again once the phone is online.
