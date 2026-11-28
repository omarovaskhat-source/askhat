-- Senim: privileges and Row Level Security.
-- Principle: authenticated users get column-level grants only for the
-- columns they may legitimately edit; status, money and verification
-- columns are changed exclusively by SECURITY DEFINER functions.

-- ---------------------------------------------------------------------------
-- Reset default grants (Supabase grants ALL to anon/authenticated by default)
-- ---------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

-- (workshops RLS references deals, so deals policies read workshops via a definer helper)
create or replace function private.owns_workshop(p_workshop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workshops where id = p_workshop and owner_id = (select auth.uid()))
$$;
revoke all on function private.owns_workshop(uuid) from public;

create or replace function private.workshop_is_verified(p_workshop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workshops where id = p_workshop and status = 'verified')
$$;
revoke all on function private.workshop_is_verified(uuid) from public;

create or replace function private.has_deal_with_workshop(p_workshop uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.deals d where d.workshop_id = p_workshop and private.can_view_deal(d.id))
$$;
revoke all on function private.has_deal_with_workshop(uuid) from public;

-- RLS helper functions must be callable from policies.
grant usage on schema private to anon, authenticated;
grant execute on function
  private.my_role(), private.is_admin(), private.deal_contractor_id(uuid),
  private.is_deal_customer(uuid), private.is_deal_contractor(uuid), private.is_deal_party(uuid),
  private.is_deal_expert(uuid), private.can_view_deal(uuid), private.deal_is_editable(uuid),
  private.can_view_profile(uuid), private.try_uuid(text), private.owns_workshop(uuid),
  private.workshop_is_verified(uuid), private.has_deal_with_workshop(uuid)
to anon, authenticated;

-- Public RPCs
grant execute on function
  public.complete_onboarding(public.user_role, text, text, public.app_locale, boolean, text, text),
  public.apply_stage_templates(uuid, numeric),
  public.get_deal_invite(uuid),
  public.claim_deal_invite(uuid),
  public.sign_deal(uuid, integer),
  public.cancel_deal(uuid, text),
  public.fund_deal(uuid),
  public.start_stage(uuid),
  public.submit_stage(uuid, text),
  public.accept_stage(uuid, text),
  public.request_revision(uuid, text),
  public.open_dispute(uuid, text),
  public.resolve_dispute(uuid, public.dispute_resolution, text, numeric, jsonb),
  public.propose_extra_stage(uuid, uuid, text, text, numeric, date, jsonb),
  public.approve_extra_stage(uuid),
  public.reject_extra_stage(uuid),
  public.fund_extra_stage(uuid),
  public.leave_review(uuid, smallint, smallint, smallint, smallint, text),
  public.admin_set_workshop_status(uuid, public.workshop_status, text),
  public.admin_set_user_role(uuid, public.user_role),
  public.admin_set_user_blocked(uuid, boolean),
  public.admin_assign_expert(uuid, uuid),
  public.admin_mvp_metrics()
to authenticated;

-- Invite preview works before sign-up (the token itself is the secret).
grant execute on function public.get_deal_invite(uuid) to anon;

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------
alter table public.platform_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.workshops enable row level security;
alter table public.verification_checks enable row level security;
alter table public.stage_templates enable row level security;
alter table public.deals enable row level security;
alter table public.deal_versions enable row level security;
alter table public.deal_stages enable row level security;
alter table public.stage_dependencies enable row level security;
alter table public.stage_attachments enable row level security;
alter table public.stage_events enable row level security;
alter table public.acceptance_acts enable row level security;
alter table public.disputes enable row level security;
alter table public.messages enable row level security;
alter table public.escrow_transactions enable row level security;
alter table public.reviews enable row level security;
alter table public.notifications enable row level security;

-- ---------------------------------------------------------------------------
-- platform_settings: everyone signed in reads (fees are shown in UI), admin edits
-- ---------------------------------------------------------------------------
grant select on public.platform_settings to anon, authenticated;
grant update (customer_fee_percent, contractor_fee_percent, free_deals_limit, silent_acceptance_hours,
              payout_delay_hours, dispute_business_days, expert_fee, bank_partner_name)
  on public.platform_settings to authenticated;

create policy settings_read on public.platform_settings for select to anon, authenticated using (true);
create policy settings_admin_update on public.platform_settings for update to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
grant select on public.profiles to authenticated;
grant update (full_name, phone, avatar_url, locale, acquisition_channel, residential_complex)
  on public.profiles to authenticated;

create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid())
  or (select private.is_admin())
  or private.can_view_profile(id)
);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- workshops: verified ones are a public catalogue
-- ---------------------------------------------------------------------------
grant select on public.workshops to anon, authenticated;
grant insert (owner_id, name, bin, city, categories, description, portfolio) on public.workshops to authenticated;
grant update (name, bin, city, categories, description, portfolio) on public.workshops to authenticated;

create policy workshops_public_catalogue on public.workshops for select to anon, authenticated
  using (status = 'verified');
create policy workshops_select_own_or_related on public.workshops for select to authenticated using (
  owner_id = (select auth.uid())
  or (select private.is_admin())
  or private.has_deal_with_workshop(id)
);
create policy workshops_insert_contractor on public.workshops for insert to authenticated with check (
  owner_id = (select auth.uid()) and (select private.my_role()) = 'contractor'
);
create policy workshops_update_owner on public.workshops for update to authenticated
  using (owner_id = (select auth.uid()) and status <> 'excluded')
  with check (owner_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- verification_checks: published on the workshop page, admin writes
-- ---------------------------------------------------------------------------
grant select on public.verification_checks to anon, authenticated;
grant insert (workshop_id, check_type, result, source, details, checked_by) on public.verification_checks to authenticated;
grant delete on public.verification_checks to authenticated;

create policy verification_read on public.verification_checks for select to anon, authenticated using (
  exists (select 1 from public.workshops w where w.id = workshop_id
          and (w.status = 'verified' or w.owner_id = (select auth.uid())))
  or (select private.is_admin())
);
create policy verification_admin_insert on public.verification_checks for insert to authenticated
  with check ((select private.is_admin()) and checked_by = (select auth.uid()));
create policy verification_admin_delete on public.verification_checks for delete to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- stage_templates: read for all, admin manages
-- ---------------------------------------------------------------------------
grant select on public.stage_templates to anon, authenticated;
grant insert, update, delete on public.stage_templates to authenticated;

create policy templates_read on public.stage_templates for select to anon, authenticated using (true);
create policy templates_admin_write on public.stage_templates for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- deals
-- ---------------------------------------------------------------------------
grant select on public.deals to authenticated;
grant insert (customer_id, workshop_id, title, description, category, city, address) on public.deals to authenticated;
grant update (title, description, category, city, address) on public.deals to authenticated;
grant delete on public.deals to authenticated;

-- Checks the row's own columns (not a lookup by id): during INSERT ... RETURNING
-- a STABLE helper would not yet see the new row.
create policy deals_select on public.deals for select to authenticated using (
  customer_id = (select auth.uid())
  or private.owns_workshop(workshop_id)
  or private.is_deal_expert(id)
  or (select private.is_admin())
);

-- Customer creates a deal with a verified workshop; a contractor creates a
-- draft for their own workshop with no customer yet (customer joins via invite).
create policy deals_insert on public.deals for insert to authenticated with check (
  (
    customer_id = (select auth.uid())
    and (select private.my_role()) = 'customer'
    and private.workshop_is_verified(workshop_id)
  ) or (
    customer_id is null
    and (select private.my_role()) = 'contractor'
    and private.owns_workshop(workshop_id)
  )
);
create policy deals_update_terms on public.deals for update to authenticated
  using (private.is_deal_party(id) and status in ('draft', 'pending_signature'))
  with check (private.is_deal_party(id) and status in ('draft', 'pending_signature'));
create policy deals_delete_draft on public.deals for delete to authenticated
  using (created_by = (select auth.uid()) and status = 'draft'
         and customer_signed_at is null and contractor_signed_at is null);

grant select on public.deal_versions to authenticated;
create policy deal_versions_select on public.deal_versions for select to authenticated
  using (private.can_view_deal(deal_id));

-- ---------------------------------------------------------------------------
-- deal_stages: both parties edit regular stages until the deal is signed
-- ---------------------------------------------------------------------------
grant select on public.deal_stages to authenticated;
grant insert (deal_id, position, template_code, title, description, amount, due_date, acceptance_criteria,
              is_critical, revision_policy, revision_window_hours, max_free_revisions,
              auto_accept_after_hours, payout_on_submit)
  on public.deal_stages to authenticated;
grant update (position, title, description, amount, due_date, acceptance_criteria,
              is_critical, revision_policy, revision_window_hours, max_free_revisions,
              auto_accept_after_hours, payout_on_submit)
  on public.deal_stages to authenticated;
grant delete on public.deal_stages to authenticated;

create policy stages_select on public.deal_stages for select to authenticated
  using (private.can_view_deal(deal_id));
create policy stages_insert on public.deal_stages for insert to authenticated
  with check (kind = 'regular' and private.is_deal_party(deal_id) and private.deal_is_editable(deal_id));
create policy stages_update on public.deal_stages for update to authenticated
  using (kind = 'regular' and private.is_deal_party(deal_id) and private.deal_is_editable(deal_id))
  with check (kind = 'regular' and private.is_deal_party(deal_id) and private.deal_is_editable(deal_id));
create policy stages_delete on public.deal_stages for delete to authenticated
  using (kind = 'regular' and private.is_deal_party(deal_id) and private.deal_is_editable(deal_id));

grant select, insert, delete on public.stage_dependencies to authenticated;
create policy deps_select on public.stage_dependencies for select to authenticated using (
  exists (select 1 from public.deal_stages s where s.id = stage_id and private.can_view_deal(s.deal_id))
);
create policy deps_write on public.stage_dependencies for insert to authenticated with check (
  exists (select 1 from public.deal_stages s where s.id = stage_id
          and private.is_deal_party(s.deal_id) and private.deal_is_editable(s.deal_id))
);
create policy deps_delete on public.stage_dependencies for delete to authenticated using (
  exists (select 1 from public.deal_stages s where s.id = stage_id
          and private.is_deal_party(s.deal_id) and private.deal_is_editable(s.deal_id))
);

-- ---------------------------------------------------------------------------
-- attachments: contractor uploads proof while working; during a dispute
-- both parties and the assigned expert may add evidence. Immutable.
-- ---------------------------------------------------------------------------
grant select on public.stage_attachments to authenticated;
grant insert (stage_id, deal_id, storage_path, kind, caption) on public.stage_attachments to authenticated;

create policy attachments_select on public.stage_attachments for select to authenticated
  using (private.can_view_deal(deal_id));
create policy attachments_insert on public.stage_attachments for insert to authenticated with check (
  uploaded_by = (select auth.uid())
  and storage_path like deal_id::text || '/' || stage_id::text || '/%'
  and exists (
    select 1 from public.deal_stages s
    where s.id = stage_id and s.deal_id = stage_attachments.deal_id
      and (
        (s.status = 'in_progress' and private.is_deal_contractor(s.deal_id))
        or (s.status = 'disputed' and s.closed_at is null
            and (private.is_deal_party(s.deal_id) or private.is_deal_expert(s.deal_id)))
      )
  )
);
-- uploaded_by is filled from auth.uid()
create or replace function private.attachments_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.uploaded_by := (select auth.uid());
  return new;
end $$;
create trigger attachments_before_insert before insert on public.stage_attachments
  for each row execute function private.attachments_before_insert();

-- ---------------------------------------------------------------------------
-- read-only audit / money tables
-- ---------------------------------------------------------------------------
grant select on public.stage_events, public.acceptance_acts, public.escrow_transactions to authenticated;

create policy events_select on public.stage_events for select to authenticated
  using (private.can_view_deal(deal_id));
create policy acts_select on public.acceptance_acts for select to authenticated
  using (private.can_view_deal(deal_id));
create policy escrow_select on public.escrow_transactions for select to authenticated
  using (private.is_deal_party(deal_id) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- disputes: parties, the assigned expert and admins read; writes via RPC
-- ---------------------------------------------------------------------------
grant select on public.disputes to authenticated;
create policy disputes_select on public.disputes for select to authenticated using (
  private.is_deal_party(deal_id) or expert_id = (select auth.uid()) or (select private.is_admin())
);

-- ---------------------------------------------------------------------------
-- messages: immutable deal chat (parties + assigned expert)
-- ---------------------------------------------------------------------------
grant select on public.messages to authenticated;
grant insert (deal_id, body, attachment_path) on public.messages to authenticated;

create or replace function private.messages_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.sender_id := (select auth.uid());
  return new;
end $$;
create trigger messages_before_insert before insert on public.messages
  for each row execute function private.messages_before_insert();

create policy messages_select on public.messages for select to authenticated
  using (private.can_view_deal(deal_id));
create policy messages_insert on public.messages for insert to authenticated with check (
  sender_id = (select auth.uid())
  and (private.is_deal_party(deal_id) or private.is_deal_expert(deal_id))
  and exists (select 1 from public.deals d where d.id = deal_id and d.status <> 'cancelled')
  and exists (select 1 from public.profiles p where p.id = (select auth.uid()) and not p.is_blocked)
  and (attachment_path is null or attachment_path like deal_id::text || '/chat/%')
);

-- ---------------------------------------------------------------------------
-- reviews: public for workshops in the catalogue, written via RPC
-- ---------------------------------------------------------------------------
grant select on public.reviews to anon, authenticated;
create policy reviews_select on public.reviews for select to anon, authenticated using (
  (target_workshop_id is not null
   and exists (select 1 from public.workshops w where w.id = target_workshop_id and w.status = 'verified'))
  or author_id = (select auth.uid())
  or target_id = (select auth.uid())
  or (select private.is_admin())
);

-- ---------------------------------------------------------------------------
-- notifications: own only; may mark as read
-- ---------------------------------------------------------------------------
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- service_role (server-side jobs, future bank webhooks) bypasses RLS in Supabase.
grant all on all tables in schema public to service_role;
grant usage on schema private to service_role;
grant execute on all functions in schema private to service_role;
grant execute on all functions in schema public to service_role;
