-- Senim: marketplace — workshops list their products, customers order them as a safe deal.

create type public.product_category as enum (
  'kitchen', 'wardrobe', 'sofa', 'bedroom', 'table_chairs', 'kids',
  'hallway', 'bathroom', 'office', 'lighting_decor', 'accessories'
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  workshop_id uuid not null references public.workshops (id) on delete cascade,
  title text not null check (length(trim(title)) between 2 and 160),
  category public.product_category not null,
  description text check (description is null or length(description) <= 4000),
  price_from numeric(14,2) check (price_from is null or price_from >= 0),
  lead_time_days integer check (lead_time_days is null or lead_time_days between 1 and 365),
  photos text[] not null default '{}',
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index products_category_idx on public.products (category, created_at desc) where is_active;
create index products_workshop_idx on public.products (workshop_id);
create trigger products_touch before update on public.products
  for each row execute function private.touch_updated_at();

alter table public.products enable row level security;
grant select on public.products to anon, authenticated;
grant insert (workshop_id, title, category, description, price_from, lead_time_days, photos, is_active) on public.products to authenticated;
grant update (title, category, description, price_from, lead_time_days, photos, is_active) on public.products to authenticated;
grant delete on public.products to authenticated;
grant all on public.products to service_role;

-- public catalogue: active products of verified workshops
create policy products_public on public.products for select to anon, authenticated using (
  is_active and private.workshop_is_verified(workshop_id)
);
create policy products_owner_read on public.products for select to authenticated using (
  private.owns_workshop(workshop_id) or (select private.is_admin())
);
create policy products_owner_write on public.products for insert to authenticated with check (
  private.owns_workshop(workshop_id)
  and cardinality(photos) <= 10
  and not exists (select 1 from unnest(photos) p where p not like (select auth.uid())::text || '/%')
);
create policy products_owner_update on public.products for update to authenticated
  using (private.owns_workshop(workshop_id) or (select private.is_admin()))
  with check (
    (private.owns_workshop(workshop_id) or (select private.is_admin()))
    and cardinality(photos) <= 10
  );
create policy products_owner_delete on public.products for delete to authenticated
  using (private.owns_workshop(workshop_id) or (select private.is_admin()));

-- which product an order came from
alter table public.deals add column product_id uuid references public.products (id) on delete set null;
grant insert (product_id) on public.deals to authenticated;
