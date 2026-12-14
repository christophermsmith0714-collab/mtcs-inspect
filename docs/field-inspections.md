# MTCS Inspect field update

## First launch and existing installations

Use Node 20.19 or later. Run `npm ci`, `npm run check`, then `npm run build`. Serve the built server with `NODE_ENV=production` and `node dist/index.cjs`. Use HTTPS for offline access outside localhost. Keep the existing persistent SQLite volume and `DB_PATH`. Back up the database before upgrading. Startup adds finding rules, unique per-user draft identifiers, schedules and finding closeouts. Existing reports, accounts, assignments and passwords stay in place.

Only a database with no users requires `ADMIN_INITIAL_PASSWORD` to create the initial administrator. Configure it privately in the deployment environment, then restart. The debug reset route and preset password have been removed. Existing installations should change the administrator password after updating. Report delivery uses the existing `RESEND_API_KEY` and verified sender. PDF downloads work without email configuration.

## Inspections and findings

- Open **New inspection** or **Resume** an unfinished inspection. A change to a finished checklist reopens it as a draft. Downloading a report leaves its status unchanged.
- Leave questions blank to skip them. Tap a selected answer again to clear it. On SPCC, stormwater, custom and tank checklists, answer at least one question Yes or No, then select **Review report** and **Complete inspection**. Skipped questions and their notes and photos stay in the app and are left out of the PDF.
- Transfer checklists accept Yes, No or N/A for at least one check. You can leave other checks blank. Transfer and quarterly records keep their required fields and sign-offs.
- For a standard checklist, open the saved inspection to close a finding. Enter the work performed. The dashboard counts open items separately from completed reports. Editing that finding's answer, comments or photos reopens it. For quarterly findings, use the corrective action and closeout date in the quarterly form.
- Administrators can choose the answer that signals a finding for each checklist item, or set the item to neutral. Check any custom or reworded questions. Original monthly stormwater items 3 and 11 and the stock SPCC vegetation question use Yes as the finding. Reports use the recommendation stored with the question.

## Deadlines

Select **Add due date** on the dashboard. An administrator can choose a client. Pick the assigned checklist and facility, enter the first due date, then choose once, monthly, quarterly or annually. Schedules are explicit. No regulatory calendar is inferred. Operational logs and the standalone annual evaluation are outside the scheduled checklist list.

A report matches by account, checklist and facility name, ignoring capitalization and extra spaces. For recurring schedules each completion counts once, starting the day after the previous deadline. Late work clears the oldest outstanding period. A one-time schedule uses its selected start date. Only completed inspections count. The due date itself is on time, based on the local calendar. Use **View schedule** to start a matching visit or remove a schedule without deleting reports.

## Working without coverage

1. Sign in while online on the device you will use. Let the dashboard load and open the needed form before leaving coverage. To allow reopening after the tab closes, opt into offline access for eight hours on a private device. Anyone with access to that browser profile could see the saved work.
2. Record answers, notes and photos in the field. **Saved on device** confirms a local draft. Standard inspections and operational records queue automatically. Do not clear browser data, use private browsing or edit the same record concurrently on multiple devices.
3. Leave the app open when coverage returns and wait for pending uploads to clear. If the tab was closed or the session expired, sign back into the same account to upload. Pending drafts survive sign-out on that device. Use **Retry sync** if needed. Changing or removing checklist questions while field work is pending can require a review before sync.
4. PDF downloads, mail, managing schedules and closing standard findings need a connection. The separate **Annual stormwater** page keeps one recoverable draft per account on that browser only. It does not upload a server record. Save a PDF online before clearing it.

## Verification

Run `npx vitest run tests/work.test.ts tests/offline.test.ts tests/reporting.test.ts tests/checklist-review.test.ts tests/tank.test.ts tests/operational-records.test.ts --hookTimeout=45000 --testTimeout=25000 --maxWorkers=2`. The legacy `tests/api.test.ts` targets a separately running service and predates current authentication.

For a field check, open a sample account, schedule an overdue inspection, start a draft, disconnect, add a note and photo, and reload. Reconnect and verify a single saved record. Download a draft, confirm it stays a draft, complete it after review and verify that closing a finding changes the open count. Use test accounts and a disposable database. Verify email delivery separately with an approved recipient.
