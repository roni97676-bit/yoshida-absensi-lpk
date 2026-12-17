# Edge Function: report-admin

Manages the report sender address, recipient list, and report delivery history for the LPK Yoshida Gakkou manual report workflow.

## Security
- POST only; JWT required at the gateway and re-validated with Supabase Auth.
- Only active `app_users.is_master = true` profiles are accepted.
- Database access uses the server-only Supabase secret key.
- No direct `anon` or `authenticated` table grants or RLS policies exist on report tables.
- The function does not send email and cannot mark a sender as authorized.

## Actions
- `load`: loads sender settings, recipient list, recent report runs, and per-recipient delivery status.
- `save-sender`: saves an email address but always leaves `sender_authorized = false`.
- `save-recipients`: replaces the active recipient set with a normalized list (maximum 100).
- `deactivate-recipient`: disables a recipient while retaining the row.

## Example
```json
{ "action": "load" }
```

```json
{ "action": "save-recipients", "recipients": ["recipient@example.com"] }
```

The Gmail authorization and manual send action are intentionally not implemented in this function.

## Deployment and source status — 17 December 2026

- Deployed Supabase function: version 1, status ACTIVE, JWT verification required.
- The active deployed source was compared with `main` at commit `4d16a82ff22cd219c1f09b13ba4efac1d24b91c2`. They are not identical. The repository source contains extracted recipient-normalization, sender-settings, and recipient-ID validation helpers used by the Stage 7 test/type-check work.
- Commit `4d16a82ff22cd219c1f09b13ba4efac1d24b91c2` did not deploy Edge Functions. Do not assume the GitHub file is already running in Supabase.
- This function only manages settings and recipients. It does not connect to Gmail or send reports; those actions belong to `report-send`.
- Do not deploy this function solely because the frontend changed. Review source differences and test the dependent workflow before a separately approved deployment.
