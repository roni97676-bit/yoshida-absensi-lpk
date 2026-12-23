-- Allow the server-side Master Admin account-management function to inspect
-- chat references before deleting an account. Do not grant browser roles.
-- RLS remains enabled; only the server-only service_role receives SELECT.
GRANT SELECT ON
  public.yg_chat_conversations,
  public.yg_chat_members,
  public.yg_chat_messages,
  public.yg_chat_message_hides
TO service_role;
