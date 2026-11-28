-- Senim: storage buckets, scheduled jobs, reference data.

-- ---------------------------------------------------------------------------
-- A verified workshop that changes its legal identity goes back to review.
-- ---------------------------------------------------------------------------
create or replace function private.workshops_reverify()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'verified' and new.bin is distinct from old.bin and not private.is_admin() then
    new.status := 'pending';
  end if;
  return new;
end $$;
create trigger workshops_reverify before update on public.workshops
  for each row execute function private.workshops_reverify();

-- ---------------------------------------------------------------------------
-- Storage
--   deal-files (private):  {deal_id}/{stage_id|chat}/{file}
--   public-media (public): {user_id}/{file}  — avatars, workshop portfolio
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('deal-files', 'deal-files', false), ('public-media', 'public-media', true)
on conflict (id) do nothing;

create policy deal_files_read on storage.objects for select to authenticated using (
  bucket_id = 'deal-files'
  and private.can_view_deal(private.try_uuid((storage.foldername(name))[1]))
);
create policy deal_files_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'deal-files'
  and (
    private.is_deal_party(private.try_uuid((storage.foldername(name))[1]))
    or private.is_deal_expert(private.try_uuid((storage.foldername(name))[1]))
  )
);
create policy public_media_read on storage.objects for select to anon, authenticated
  using (bucket_id = 'public-media');
create policy public_media_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'public-media' and (storage.foldername(name))[1] = (select auth.uid())::text
);
create policy public_media_delete on storage.objects for delete to authenticated using (
  bucket_id = 'public-media' and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- ---------------------------------------------------------------------------
-- Scheduled jobs (pg_cron is available on Supabase; skipped where absent)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('senim-stage-timeouts', '*/15 * * * *', 'select private.process_stage_timeouts()');
    perform cron.schedule('senim-payouts', '*/10 * * * *', 'select private.process_scheduled_payouts()');
  else
    raise notice 'pg_cron not available: schedule private.process_stage_timeouts() and private.process_scheduled_payouts() externally';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Stage templates for cabinet furniture / kitchens (approved v3)
--   measure ─┬─ design ───┬─ production ── delivery
--            └─ materials ┘
-- ---------------------------------------------------------------------------
insert into public.stage_templates
  (code, position, title, description, default_share_percent, is_critical, revision_policy,
   revision_window_hours, max_free_revisions, auto_accept_after_hours, payout_on_submit, depends_on, acceptance_criteria)
values
('measure', 1,
 '{"ru":"Замер","kk":"Өлшеу","en":"Measurement"}',
 '{"ru":"Выезд на объект и обмер помещения","kk":"Нысанға шығу және бөлмені өлшеу","en":"On-site visit and room measurement"}',
 2, false, 'free', 48, 1, 72, false, '{}',
 '{"ru":[{"item":"Обмерный план с размерами","method":"Фото/PDF плана"}],
   "kk":[{"item":"Өлшемдері бар өлшеу жоспары","method":"Жоспардың фотосы/PDF"}],
   "en":[{"item":"Measured floor plan with dimensions","method":"Plan photo/PDF"}]}'),
('design', 2,
 '{"ru":"Дизайн-проект / 3D","kk":"Дизайн-жоба / 3D","en":"Design / 3D project"}',
 '{"ru":"Эскиз, 3D-визуализация, спецификация материалов и фурнитуры","kk":"Эскиз, 3D-визуализация, материалдар мен фурнитура спецификациясы","en":"Sketch, 3D render, materials and hardware specification"}',
 8, true, 'free', 72, 3, null, false, '{measure}',
 '{"ru":[{"item":"3D-визуализация согласована","method":"Файлы визуализации"},{"item":"Спецификация материалов и фурнитуры","method":"PDF-спецификация"}],
   "kk":[{"item":"3D-визуализация келісілді","method":"Визуализация файлдары"},{"item":"Материалдар мен фурнитура спецификациясы","method":"PDF-спецификация"}],
   "en":[{"item":"3D render agreed","method":"Render files"},{"item":"Materials and hardware specification","method":"PDF specification"}]}'),
('materials', 3,
 '{"ru":"Закупка материалов","kk":"Материалдарды сатып алу","en":"Materials purchase"}',
 '{"ru":"Закупка по спецификации; выплата сразу после загрузки чеков","kk":"Спецификация бойынша сатып алу; чектерді жүктегеннен кейін бірден төлем","en":"Purchase per specification; paid out as soon as receipts are uploaded"}',
 40, false, 'free', 48, 0, 72, true, '{measure}',
 '{"ru":[{"item":"Чеки/накладные на материалы по спецификации","method":"Фото чеков"}],
   "kk":[{"item":"Спецификация бойынша материалдардың чектері/жүкқұжаттары","method":"Чектердің фотосы"}],
   "en":[{"item":"Receipts/invoices for specified materials","method":"Receipt photos"}]}'),
('production', 4,
 '{"ru":"Изготовление","kk":"Дайындау","en":"Production"}',
 '{"ru":"Изготовление в цехе. Доработка после изготовления — только как платная доп. работа","kk":"Цехта дайындау. Дайындалғаннан кейін түзету — тек ақылы қосымша жұмыс ретінде","en":"Workshop production. Changes after production are paid extra work only"}',
 35, true, 'paid_only', 48, 0, null, false, '{design,materials}',
 '{"ru":[{"item":"Изделие соответствует 3D-проекту и спецификации","method":"Фото/видео из цеха"},{"item":"Нет сколов и дефектов кромки","method":"Фото крупным планом"}],
   "kk":[{"item":"Бұйым 3D-жобаға және спецификацияға сәйкес","method":"Цехтан фото/видео"},{"item":"Жиектерде сызат пен ақау жоқ","method":"Жақын фото"}],
   "en":[{"item":"Item matches 3D project and specification","method":"Workshop photos/video"},{"item":"No chips or edge defects","method":"Close-up photos"}]}'),
('delivery', 5,
 '{"ru":"Доставка и монтаж","kk":"Жеткізу және орнату","en":"Delivery and installation"}',
 '{"ru":"Доставка, сборка и установка на объекте","kk":"Нысанға жеткізу, құрастыру және орнату","en":"Delivery, assembly and installation on site"}',
 15, true, 'free', 48, 1, null, false, '{production}',
 '{"ru":[{"item":"Мебель установлена по проекту, фасады выровнены","method":"Осмотр на объекте, фото"},{"item":"Фурнитура и механизмы работают","method":"Проверка на объекте"}],
   "kk":[{"item":"Жиһаз жоба бойынша орнатылды, қасбеттер тегістелді","method":"Нысанда тексеру, фото"},{"item":"Фурнитура мен механизмдер жұмыс істейді","method":"Нысанда тексеру"}],
   "en":[{"item":"Furniture installed per project, fronts aligned","method":"On-site inspection, photos"},{"item":"Hardware and mechanisms work","method":"On-site check"}]}');
