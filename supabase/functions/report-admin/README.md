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
