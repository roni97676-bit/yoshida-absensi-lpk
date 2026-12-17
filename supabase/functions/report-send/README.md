# Edge Function: report-send

Manual delivery endpoint for LPK Yoshida Gakkou. It sends one PDF report per saved active recipient only after an explicit Master Admin confirmation.

## Actions
- `connect`: calls the signed Apps Script bridge ping, verifies that the effective Google account exactly matches `yg_report_settings.sender_email`, then marks the sender authorized.
- `test`: sends a test-only email without student data or attachment to the authorized sender mailbox.
- `send`: requires `confirmed: true`, renders the PDF through the existing `report-preview` function, stores it in the private `yg-report-pdfs` Storage bucket, records the report run and per-recipient deliveries, then sends one PDF email per active saved recipient.
- `retry-failed`: requires `confirmed: true` and an existing run ID; reuses the original private PDF and retries only deliveries with a definitive `provider_error`. It never retries `provider_uncertain` deliveries.

## Required Supabase Function Secrets

Set these under **Supabase Dashboard → Edge Functions → Secrets**:
- `REPORT_MAIL_BRIDGE_URL`: deployed Apps Script Web App URL ending in `/exec`.
- `REPORT_MAIL_BRIDGE_HMAC_SECRET`: same high-entropy secret as Apps Script Script Property `YG_HMAC_SECRET`.

Do not use client-side environment variables for these values. Do not store secrets in the repository, frontend, or chat.

## Request

All requests require a logged-in Master Admin JWT and JSON body.

Connect:
```json
{ "action": "connect" }
```

Test:
```json
{ "action": "test" }
```

Send:
```json
{
  "action": "send",
  "confirmed": true,
  "idempotencyKey": "UUID",
  "filters": {
    "reportType": "nilai",
    "batchId": "",
    "classId": "",
    "periodType": "month",
    "month": "2026-12",
    "weekIndex": 0,
    "from": "",
    "to": "",
    "gradeType": "all",
    "search": ""
  }
}
```

Recipients are always read from the active `yg_report_recipients` database records. A browser cannot submit arbitrary recipients to the send endpoint.

## Delivery safeguards
- All actions are manual; no cron trigger or scheduled send exists.
- Server validates JWT with Supabase Auth and checks `app_users.is_master=true` and `active=true`.
- Sender must first pass the signed bridge ping; the effective Google account must equal the configured sender.
- Test message is restricted to the sender mailbox and carries no student information.
- One recipient per email; maximum 20 active recipients per run.
- A report run uses a unique idempotency key. Delivery records use their DB UUID as Apps Script delivery IDs.
- PDFs are stored in a private bucket and are linked to a run record. Signed URLs are short-lived and sent only inside the HMAC-protected server-to-server request.
- Successful recipients are not automatically retried. Apps Script "sending" states and lost responses are marked uncertain; these should be checked in Gmail Sent before any manual retry.
- The Edge Function returns per-recipient sent/failed/uncertain counts and stores error codes/messages.

## Limits
PDF must fit within 25 MB. MailApp quotas are enforced by Apps Script at send time. A personal Gmail account's Apps Script quota may change; check the current Google documentation before relying on a fixed daily limit.

## Deployment and delivery state — 17 December 2026

- Deployed Supabase function: version 4, status ACTIVE, JWT verification required.
- The active deployed source was compared with `main` at commit `4d16a82ff22cd219c1f09b13ba4efac1d24b91c2`. They are not identical. The repository source adds stricter validation of report type, period type, grade type, ISO dates, and range length, plus an `import.meta.main` guard for isolated tests. Those changes are not present in the deployed version 4.
- Commit `4d16a82ff22cd219c1f09b13ba4efac1d24b91c2` added Edge Function tests/type checks and did not deploy Edge Functions. Version 4 remains the active runtime until a separate reviewed deployment is approved.
- `report-preview` is active at version 1 and `report-admin` is active at version 1. Their deployed sources also differ from their current `main` files; see each function README.
- `REPORT_MAIL_BRIDGE_URL` and `REPORT_MAIL_BRIDGE_HMAC_SECRET` are not configured, and the Apps Script Web App has not been deployed. Email delivery remains blocked.
- Read-only database checks on 17 December 2026: sender authorization is false; there is 1 active recipient; the private `yg-report-pdfs` bucket does not exist; report runs = 0; delivery records = 0; sent deliveries = 0; uncertain deliveries = 0.
- No report email has been sent through this workflow. Do not run `connect`, `test`, `send`, or `retry-failed` until the bridge, secrets, sender, recipients, and explicit Master Admin authorization are ready.
- All actions remain manual. There is no cron or scheduled send.
- The frontend is on GitHub `main` at commit `4d16a82ff22cd219c1f09b13ba4efac1d24b91c2` and Cloudflare Pages Production has a successful deployment from that same commit. This does not mean the Supabase Edge Function sources were deployed with it.
- Preview and Production share the same Supabase project. Do not create another Supabase project or perform test writes against active student data.
