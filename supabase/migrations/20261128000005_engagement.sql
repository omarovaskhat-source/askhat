-- Senim: engagement features — workshop logo, review photos, chat media,
-- developer referral links, Telegram notifications, AI usage limits.

-- ---------------------------------------------------------------------------
-- Workshop logo
-- ---------------------------------------------------------------------------
alter table public.workshops add column logo_path text;
grant insert (logo_path) on public.workshops to authenticated;
grant update (logo_path) on public.workshops to authenticated;

-- ---------------------------------------------------------------------------
-- Review photos (public-media bucket, author's own folder)
-- ---------------------------------------------------------------------------
alter table public.reviews add column photos text[] not null default '{}';

drop function public.leave_review(uuid, smallint, smallint, smallint, smallint, text);
create function public.leave_review(
  p_deal uuid, p_score_overall smallint, p_score_quality smallint default null,
  p_score_timing smallint default null, p_nps smallint default null, p_comment text default null,
  p_photos text[] default '{}'
) returns public.reviews
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  d public.deals;
  v_contractor uuid;
  r public.reviews;
  v_photos text[] := coalesce(p_photos, '{}');
begin
  select * into d from public.deals where id = p_deal;
  if not found or not private.is_deal_party(p_deal) then
    raise exception 'not_deal_party' using errcode = '42501';
  end if;
  if d.status <> 'completed' then
    raise exception 'deal_not_completed';
  end if;
  if cardinality(v_photos) > 6
     or exists (select 1 from unnest(v_photos) p where p not like v_uid::text || '/%') then
    raise exception 'invalid_input';
  end if;
  v_contractor := private.deal_contractor_id(p_deal);

  if v_uid = d.customer_id then
    insert into public.reviews (deal_id, author_id, target_id, target_workshop_id,
                                score_overall, score_quality, score_timing, nps, comment, photos)
    values (p_deal, v_uid, v_contractor, d.workshop_id,
            p_score_overall, p_score_quality, p_score_timing, p_nps, p_comment, v_photos)
    returning * into r;
    update public.workshops set rating = (
      select round(avg(score_overall), 2) from public.reviews where target_workshop_id = d.workshop_id
    ) where id = d.workshop_id;
  else
    insert into public.reviews (deal_id, author_id, target_id, score_overall, score_quality, score_timing, comment, photos)
    values (p_deal, v_uid, d.customer_id, p_score_overall, p_score_quality, p_score_timing, p_comment, v_photos)
    returning * into r;
    update public.profiles set customer_rating = (
      select round(avg(score_overall), 2) from public.reviews
      where target_id = d.customer_id and target_workshop_id is null
    ) where id = d.customer_id;
  end if;
  return r;
end $$;
revoke all on function public.leave_review(uuid, smallint, smallint, smallint, smallint, text, text[]) from public, anon;
grant execute on function public.leave_review(uuid, smallint, smallint, smallint, smallint, text, text[]) to authenticated;

-- ---------------------------------------------------------------------------
-- Chat media: photos and voice messages
-- ---------------------------------------------------------------------------
alter table public.messages add column attachment_kind text check (attachment_kind in ('photo', 'audio', 'file'));
grant insert (attachment_kind) on public.messages to authenticated;

-- ---------------------------------------------------------------------------
-- Developer / partner referral links: senim.kz/r/<code>
-- ---------------------------------------------------------------------------
create table public.partners (
  code text primary key check (code ~ '^[a-z0-9-]{3,40}$'),
  name text not null check (length(trim(name)) between 2 and 120),
  residential_complex text,
  created_at timestamptz not null default now()
);
alter table public.partners enable row level security;
grant select, insert, update, delete on public.partners to authenticated;
create policy partners_admin on public.partners for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

alter table public.profiles add column partner_code text references public.partners (code) on delete set null;

-- Called once after sign-up when the visitor came through a partner link.
create function public.set_my_partner(p_code text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
  p public.partners;
begin
  select * into p from public.partners where code = lower(trim(p_code));
  if not found then
    return;
  end if;
  update public.profiles
  set partner_code = p.code,
      acquisition_channel = coalesce(acquisition_channel, 'developer'),
      residential_complex = coalesce(residential_complex, p.residential_complex)
  where id = v_uid and partner_code is null;
end $$;
revoke all on function public.set_my_partner(text) from public, anon;
grant execute on function public.set_my_partner(text) to authenticated;

create function public.admin_partner_stats()
returns table (code text, name text, residential_complex text, users bigint, customers_with_deal bigint, completed_deals bigint, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.assert_admin();
  return query
  select p.code, p.name, p.residential_complex,
         (select count(*) from public.profiles pr where pr.partner_code = p.code),
         (select count(distinct d.customer_id) from public.deals d join public.profiles pr on pr.id = d.customer_id
            where pr.partner_code = p.code and d.status in ('active', 'completed')),
         (select count(*) from public.deals d join public.profiles pr on pr.id = d.customer_id
            where pr.partner_code = p.code and d.status = 'completed'),
         p.created_at
  from public.partners p
  order by p.created_at desc;
end $$;
revoke all on function public.admin_partner_stats() from public, anon;
grant execute on function public.admin_partner_stats() to authenticated;

-- ---------------------------------------------------------------------------
-- Telegram notifications
--   telegram_links: who receives notifications in which chat (own row only)
--   private.app_config: site_url + telegram_secret, set by the admin in SQL
--   A trigger on notifications posts to <site_url>/api/telegram/notify via pg_net.
-- ---------------------------------------------------------------------------
create table private.app_config (
  key text primary key,
  value text not null
);

create table public.telegram_links (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  link_token uuid not null unique default gen_random_uuid(),
  chat_id bigint unique,
  linked_at timestamptz,
  enabled boolean not null default true
);
alter table public.telegram_links enable row level security;
grant select on public.telegram_links to authenticated;
create policy telegram_links_own on public.telegram_links for select to authenticated
  using (user_id = (select auth.uid()));

-- Returns the viewer's link token (creates it on first call).
create function public.my_telegram_link()
returns table (link_token uuid, linked boolean)
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
begin
  insert into public.telegram_links (user_id) values (v_uid) on conflict (user_id) do nothing;
  return query select t.link_token, t.chat_id is not null from public.telegram_links t where t.user_id = v_uid;
end $$;

create function public.disconnect_telegram()
returns void
language sql security definer set search_path = '' as $$
  update public.telegram_links
  set chat_id = null, linked_at = null, link_token = gen_random_uuid()
  where user_id = (select auth.uid())
$$;

-- Called by the bot webhook (no user session): the shared secret proves the caller.
create function public.telegram_link_chat(p_secret text, p_token uuid, p_chat_id bigint)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_name text;
begin
  if p_secret is null or p_secret is distinct from (select value from private.app_config where key = 'telegram_secret') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.telegram_links set chat_id = null, linked_at = null where chat_id = p_chat_id and link_token <> p_token;
  update public.telegram_links
  set chat_id = p_chat_id, linked_at = now(), enabled = true, link_token = gen_random_uuid()
  where link_token = p_token
  returning user_id into v_user;
  if v_user is null then
    return null;
  end if;
  select full_name into v_name from public.profiles where id = v_user;
  return coalesce(v_name, '');
end $$;

revoke all on function public.my_telegram_link(), public.disconnect_telegram() from public, anon;
grant execute on function public.my_telegram_link(), public.disconnect_telegram() to authenticated;
revoke all on function public.telegram_link_chat(text, uuid, bigint) from public;
grant execute on function public.telegram_link_chat(text, uuid, bigint) to anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
end $$;

create or replace function private.notifications_to_telegram()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_chat bigint;
  v_locale text;
  v_site text := (select value from private.app_config where key = 'site_url');
  v_secret text := (select value from private.app_config where key = 'telegram_secret');
begin
  if v_site is null or v_secret is null
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return new;
  end if;
  select t.chat_id into v_chat from public.telegram_links t where t.user_id = new.user_id and t.enabled;
  if v_chat is null then
    return new;
  end if;
  select locale::text into v_locale from public.profiles where id = new.user_id;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using rtrim(v_site, '/') || '/api/telegram/notify',
          jsonb_build_object('chat_id', v_chat, 'locale', v_locale, 'type', new.type, 'payload', new.payload),
          jsonb_build_object('Content-Type', 'application/json', 'X-Senim-Secret', v_secret);
  return new;
exception when others then
  return new; -- never block the business transaction because of a notification
end $$;

create trigger notifications_to_telegram after insert on public.notifications
  for each row execute function private.notifications_to_telegram();

-- Admin stores site_url / telegram_secret from the app (no SQL editor needed).
create function public.admin_set_app_config(p_key text, p_value text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.assert_admin();
  if p_key not in ('site_url', 'telegram_secret') then
    raise exception 'invalid_input';
  end if;
  insert into private.app_config (key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
end $$;
revoke all on function public.admin_set_app_config(text, text) from public, anon;
grant execute on function public.admin_set_app_config(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- AI assistant usage limit (per user per day)
-- ---------------------------------------------------------------------------
create table public.ai_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  created_at timestamptz not null default now()
);
create index ai_usage_user_day on public.ai_usage (user_id, created_at);
alter table public.ai_usage enable row level security;

create function public.ai_consume(p_kind text, p_daily_limit integer)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.assert_active_user();
begin
  if (select count(*) from public.ai_usage where user_id = v_uid and created_at > now() - interval '1 day') >= p_daily_limit then
    return false;
  end if;
  insert into public.ai_usage (user_id, kind) values (v_uid, p_kind);
  return true;
end $$;
revoke all on function public.ai_consume(text, integer) from public, anon;
grant execute on function public.ai_consume(text, integer) to authenticated;

grant all on public.partners, public.telegram_links, public.ai_usage to service_role;
