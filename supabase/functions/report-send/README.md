# Edge Function: report-send

Manual delivery endpoint for LPK Yoshida Gakkou. It sends one PDF report per saved active recipient only after an explicit Master Admin confirmation.

## Actions
- `connect`: calls the signed Apps Script bridge ping, verifies that the effective Google account exactly matches `yg_report_settings.sender_email`, then marks the sender authorized.
- `test`: sends a test-only email without student data or attachment to the authorized sender mailbox.
- `send`: requires `confirmed: true`, renders the PDF through the existing `report-preview` function, stores it in the private `yg-report-pdfs` Storage bucket, records the report run and per-recipient deliveries, then sends one PDF email per active saved recipient.
- `retry-failed`: requires `confirmed: true` and an existing run ID; reuses the original private PDF and retries only deliveries with a definitive `provider_error`. It never retries `provider_uncertain` deliveries.

## Required Supabase Function Secrets
Set these under **Supabase Dashboard → Project Settings → Edge Functions → Secrets**:
- `REPORT_MAIL_BRIDGE_URL`: deployed Apps Script Web App URL ending in `/exec`.
- `REPORT_MAIL_BRIDGE_HMAC_SECRET`: same high-entropy secret as Apps Script Script Property `YG_HMAC_SECRET`.

Do not use client-side environment variables for these values. Do not store secrets in the repository.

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
PDF must fit within 25 MB. MailApp quotas are enforced by Apps Script at send time. A personal Gmail account currently has a published Apps Script quota of 100 recipients/day; quotas can change.

## Deployment state
- `report-send` is deployed to the existing Supabase Production project as version 2 with JWT verification required.
- The function remains operationally blocked until `REPORT_MAIL_BRIDGE_URL` and `REPORT_MAIL_BRIDGE_HMAC_SECRET` are configured and the Apps Script Web App is deployed.
- The private `yg-report-pdfs` Storage bucket is created by the function on the first confirmed report send; it has not yet been created.
- No report email has been sent. The sender setting remains `sender_authorized = false` until the signed `connect` action verifies the Apps Script owner.
- Source changes stay on GitHub branch `preview_tahap_12`; the website UI is being tested on Cloudflare Preview. Cloudflare Production and GitHub `main` are not changed by this step.
