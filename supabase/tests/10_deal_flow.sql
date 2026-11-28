-- End-to-end scenario: full deal lifecycle + RLS checks.
-- Runs as superuser and switches into role "authenticated" with a fake JWT to act as each user.
\set ON_ERROR_STOP 1

create schema test;
grant usage on schema test to authenticated, anon;

create table test.ids (k text primary key, v uuid);
grant select on test.ids to authenticated, anon;

create function test.id(p text) returns uuid language sql stable as $$ select v from test.ids where k = p $$;
grant execute on function test.id(text) to authenticated, anon;

create function test.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', test.id(p))::text, false);
end $$;
grant execute on function test.act_as(text) to authenticated, anon;

-- run SQL, expect an error whose message contains p_expected
create function test.expect_error(p_sql text, p_expected text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    if position(p_expected in sqlerrm) = 0 then
      raise exception 'expected error "%" but got "%" for: %', p_expected, sqlerrm, p_sql;
    end if;
    return;
  end;
  raise exception 'expected error "%" but statement succeeded: %', p_expected, p_sql;
end $$;
grant execute on function test.expect_error(text, text) to authenticated, anon;

create function test.check(p_ok boolean, p_msg text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'CHECK FAILED: %', p_msg; end if;
end $$;
grant execute on function test.check(boolean, text) to authenticated, anon;

create function test.stage(p_deal text, p_code text) returns uuid language sql stable security definer as $$
  select id from public.deal_stages where deal_id = test.id(p_deal) and template_code = p_code
$$;
grant execute on function test.stage(text, text) to authenticated;

-- this scenario covers the original "everything reserved up front" flow
update stage_templates set pre_contract = false, in_advance = true, fixed_amount = null, payout_mode = 'on_accept';
update stage_templates set default_share_percent = 2, depends_on = '{}' where code = 'measure';
update stage_templates set default_share_percent = 8, depends_on = '{measure}', payout_on_submit = false where code = 'design';
update stage_templates set default_share_percent = 40, depends_on = '{measure}', payout_on_submit = true where code = 'materials';
update stage_templates set default_share_percent = 35, depends_on = '{design,materials}' where code = 'production';
update stage_templates set default_share_percent = 15, depends_on = '{production}' where code = 'delivery';

-- ---------------------------------------------------------------- users
insert into auth.users (id, email, raw_user_meta_data) values
  (gen_random_uuid(), 'c@test', '{"role":"customer","full_name":"Айгерим"}'),
  (gen_random_uuid(), 'k@test', '{"role":"contractor","full_name":"Цех Мастер","locale":"kk"}'),
  (gen_random_uuid(), 'e@test', '{"role":"admin"}'),     -- must NOT become admin
  (gen_random_uuid(), 'a@test', '{}'),
  (gen_random_uuid(), 'o@test', '{}');
insert into test.ids select 'C', id from auth.users where email = 'c@test';
insert into test.ids select 'K', id from auth.users where email = 'k@test';
insert into test.ids select 'E', id from auth.users where email = 'e@test';
insert into test.ids select 'A', id from auth.users where email = 'a@test';
insert into test.ids select 'O', id from auth.users where email = 'o@test';

select test.check((select role from profiles where id = test.id('E')) = 'customer', 'self-assigned admin role is ignored');
select test.check((select locale from profiles where id = test.id('K')) = 'kk', 'locale from metadata');
update profiles set role = 'expert' where id = test.id('E');
update profiles set role = 'admin' where id = test.id('A');

set role authenticated;

-- ---------------------------------------------------------------- onboarding & workshop
select test.act_as('K');
select test.expect_error($$select complete_onboarding('contractor', 'K', '+77010000000', 'kk', false)$$, 'data_consent_required');
select test.expect_error($$select complete_onboarding('admin', 'K', '+77010000000', 'kk', true)$$, 'role_not_selectable');
select complete_onboarding('contractor', 'Мастер', '+77010000000', 'kk', true);
select test.expect_error($$update profiles set role = 'admin' where id = test.id('K')$$, 'permission denied');

insert into workshops (owner_id, name, bin, categories, description)
values (test.id('K'), 'Мебельный цех Мастер', '123456789012', '{kitchen,cabinet_furniture}', '{"ru":"Кухни на заказ"}');
reset role;
insert into test.ids select 'W', id from workshops;
set role authenticated;
select test.expect_error($$update workshops set status = 'verified'$$, 'permission denied');

select test.act_as('C');
select complete_onboarding('customer', 'Айгерим', '+77020000000', 'ru', true, 'developer', 'ЖК Тестовый');
select test.check((select count(*) from workshops) = 0, 'customer does not see unverified workshop');
select test.expect_error($$insert into deals (customer_id, workshop_id, title) values (test.id('C'), test.id('W'), 'Кухня')$$, 'row-level security');

select test.act_as('C');
select test.expect_error($$select admin_set_workshop_status(test.id('W'), 'verified')$$, 'admin_only');
select test.act_as('A');
select admin_set_workshop_status(test.id('W'), 'verified', 'BIN ok');
insert into verification_checks (workshop_id, check_type, result, source, checked_by)
values (test.id('W'), 'bin', 'passed', 'stat.gov.kz', test.id('A'));

select test.act_as('O');
select test.check((select count(*) from workshops) = 1, 'verified workshop visible in catalogue');
select test.check((select count(*) from verification_checks) = 1, 'verification checks are public');

-- ---------------------------------------------------------------- deal drafting
select test.act_as('C');
-- the API inserts with RETURNING: the new row must be readable by its creator
insert into deals (customer_id, workshop_id, title, description, category)
values (test.id('C'), test.id('W'), 'Кухня в ЖК Тестовый', 'Угловая кухня 3.2 м', 'kitchen')
returning id;
reset role;
insert into test.ids select 'D1', id from deals;
set role authenticated;
select test.act_as('C');
select count(*) from apply_stage_templates(test.id('D1'), 1000000);
select test.check((select count(*) from deal_stages where deal_id = test.id('D1')) = 5, '5 template stages');
select test.check((select total_amount from deals where id = test.id('D1')) = 1000000, 'total = 1 000 000');
select test.check((select version from deals where id = test.id('D1')) = 2, 'template fill is a single version bump');
select test.check((select count(*) from stage_dependencies) = 5, '5 dependencies');
select test.check((select is_critical from deal_stages where id = test.stage('D1', 'production')), 'production critical');
select test.check((select revision_policy from deal_stages where id = test.stage('D1', 'production')) = 'paid_only', 'production paid_only');

-- cycle protection
select test.expect_error($$insert into stage_dependencies values (test.stage('D1','measure'), test.stage('D1','delivery'))$$, 'dependency_cycle');

-- outsider sees nothing and cannot edit
select test.act_as('O');
select test.check((select count(*) from deals) = 0, 'outsider: no deals');
select test.check((select count(*) from deal_stages) = 0, 'outsider: no stages');
update deal_stages set amount = 1 where deal_id = test.id('D1');
select test.check((select count(*) from deal_stages where deal_id = test.id('D1')) = 0, 'outsider update had no effect (invisible)');

-- signing + version reset
select test.act_as('C');
select test.check((select status from sign_deal(test.id('D1'), (select version from deals where id = test.id('D1')))) = 'pending_signature', 'customer signed');
select test.act_as('K');
update deal_stages set amount = amount + 50000 where id = test.stage('D1', 'production');
select test.check((select status from deals where id = test.id('D1')) = 'draft', 'edit resets to draft');
select test.check((select customer_signed_at is null from deals where id = test.id('D1')), 'edit resets signature');
select test.check((select last_edited_by from deals where id = test.id('D1')) = test.id('K'), 'last edited by contractor');
select test.expect_error($$select sign_deal(test.id('D1'), 1)$$, 'deal_version_changed');
select sign_deal(test.id('D1'), (select version from deals where id = test.id('D1')));
select test.act_as('C');
select sign_deal(test.id('D1'), (select version from deals where id = test.id('D1')));
select test.check((select status from deals where id = test.id('D1')) = 'awaiting_funding', 'both signed');
select test.check((select fee_waived from deals where id = test.id('D1')), 'first deal is fee-free');
select test.check((select count(*) from deal_versions where deal_id = test.id('D1')) >= 2, 'signed snapshots stored');
select test.check((select total_amount from deals where id = test.id('D1')) = 1050000, 'total updated');

-- after signing the terms are frozen and status/money are not writable
update deal_stages set amount = 1 where id = test.stage('D1', 'measure');
select test.check((select amount from deal_stages where id = test.stage('D1', 'measure')) > 1, 'stages frozen after signing');
select test.expect_error($$update deal_stages set status = 'accepted' where id = test.stage('D1','measure')$$, 'permission denied');
select test.expect_error($$insert into escrow_transactions (deal_id, type, party, amount) values (test.id('D1'), 'release', 'contractor', 1)$$, 'permission denied');

-- ---------------------------------------------------------------- funding
select test.act_as('K');
select test.expect_error($$select fund_deal(test.id('D1'))$$, 'only_customer_can_fund');
select test.act_as('C');
select fund_deal(test.id('D1'));
select test.check((select status from deals where id = test.id('D1')) = 'active', 'deal active');
select test.check((select amount from escrow_transactions where type = 'deposit') = 1050000, 'full amount reserved');

-- ---------------------------------------------------------------- measure: revision then accept
select test.act_as('K');
select test.expect_error($$select start_stage(test.stage('D1','design'))$$, 'dependencies_not_accepted');
select start_stage(test.stage('D1', 'measure'));
select test.expect_error($$select submit_stage(test.stage('D1','measure'))$$, 'attachments_required');
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D1','measure'), test.id('D1'), test.id('D1') || '/' || test.stage('D1','measure') || '/plan.pdf', 'document');
select submit_stage(test.stage('D1', 'measure'), 'Обмер готов');

select test.act_as('C');
select request_revision(test.stage('D1', 'measure'), 'Не указана высота потолка');
select test.check((select status from deal_stages where id = test.stage('D1','measure')) = 'in_progress', 'revision -> in_progress');
select test.act_as('K');
select pg_sleep(0.01);
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D1','measure'), test.id('D1'), test.id('D1') || '/' || test.stage('D1','measure') || '/plan2.pdf', 'document');
select submit_stage(test.stage('D1', 'measure'));
select test.act_as('C');
select test.expect_error($$select request_revision(test.stage('D1','measure'), 'ещё раз')$$, 'revision_limit_reached');
select accept_stage(test.stage('D1', 'measure'), 'Принято');
select test.check((select status from deal_stages where id = test.stage('D1','measure')) = 'accepted', 'measure accepted');
select test.check((select count(*) from acceptance_acts) = 1, 'act created');
select test.check((select status from escrow_transactions where type = 'release') = 'scheduled', 'payout scheduled (24h)');

-- ---------------------------------------------------------------- design + materials in parallel
select test.act_as('K');
select start_stage(test.stage('D1', 'design'));
select start_stage(test.stage('D1', 'materials'));
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D1','materials'), test.id('D1'), test.id('D1') || '/' || test.stage('D1','materials') || '/receipt.jpg', 'receipt');
select submit_stage(test.stage('D1', 'materials'));
select test.check((select status from deal_stages where id = test.stage('D1','materials')) = 'accepted', 'materials paid on receipts');
select test.check((select basis from acceptance_acts where stage_id = test.stage('D1','materials')) = 'receipts', 'basis receipts');

insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D1','design'), test.id('D1'), test.id('D1') || '/' || test.stage('D1','design') || '/3d.png', 'photo');
select submit_stage(test.stage('D1', 'design'));

-- dispute -> random expert -> rework
select test.act_as('C');
select test.expect_error($$select open_dispute(test.stage('D1','design'), 'плохо')$$, 'dispute_reason_required');
select open_dispute(test.stage('D1', 'design'), 'Цвет фасадов не соответствует согласованному');
select test.check((select expert_id from disputes) = test.id('E'), 'expert assigned');
select test.check((select due_at >= now() + interval '12 days' from disputes), 'due in 10 business days');

select test.act_as('O');
select test.check((select count(*) from disputes) = 0, 'outsider: no disputes');
select test.act_as('E');
select test.check((select count(*) from deals) = 1, 'expert sees disputed deal');
select test.check((select count(*) from escrow_transactions) = 0, 'expert does not see money');
insert into messages (deal_id, body) values (test.id('D1'), 'Прошу прислать фото фасадов при дневном свете');
select resolve_dispute((select id from disputes), 'rework', 'Цвет отличается от образца, требуется переделка');
select test.check((select status from deal_stages where id = test.stage('D1','design')) = 'in_progress', 'rework -> in_progress');

select test.act_as('K');
select test.check((select count(*) from messages) = 1, 'contractor sees expert message');
select test.expect_error($$update messages set body = 'x'$$, 'permission denied');
select pg_sleep(0.01);
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D1','design'), test.id('D1'), test.id('D1') || '/' || test.stage('D1','design') || '/3d-v2.png', 'photo');
select submit_stage(test.stage('D1', 'design'));
select test.act_as('C');
select accept_stage(test.stage('D1', 'design'));

-- ---------------------------------------------------------------- production: customer silent -> expert
select test.act_as('K');
select start_stage(test.stage('D1', 'production'));
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D1','production'), test.id('D1'), test.id('D1') || '/' || test.stage('D1','production') || '/done.jpg', 'photo');
select submit_stage(test.stage('D1', 'production'));
select test.act_as('C');
select test.expect_error($$select request_revision(test.stage('D1','production'), 'хочу другие ручки')$$, 'revision_paid_only');

reset role;
update deal_stages set submitted_at = now() - interval '73 hours' where id = test.stage('D1', 'production');
select private.process_stage_timeouts();
select test.check((select status from deal_stages where id = test.stage('D1','production')) = 'disputed', 'critical stage escalated, not auto-accepted');
select test.check((select kind from disputes where status <> 'resolved') = 'silent_acceptance', 'silent acceptance dispute');
set role authenticated;

select test.act_as('C');
select test.expect_error($$select resolve_dispute((select id from disputes where status <> 'resolved'), 'refund_to_customer', 'я сам решу этот спор')$$, 'only_assigned_expert');
select test.act_as('E');
select resolve_dispute((select id from disputes where status <> 'resolved'), 'split', 'Мелкие дефекты кромки, 70% работы принято', 70);
select test.check((select closed_at is not null from deal_stages where id = test.stage('D1','production')), 'split closes stage');
select test.act_as('C');
select test.check((select amount from escrow_transactions where type = 'refund') = round(400000 * 0.3, 2), 'refund 30%');

-- ---------------------------------------------------------------- delivery -> completed
select test.act_as('K');
select start_stage(test.stage('D1', 'delivery'));
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D1','delivery'), test.id('D1'), test.id('D1') || '/' || test.stage('D1','delivery') || '/installed.jpg', 'photo');
select submit_stage(test.stage('D1', 'delivery'));
select test.act_as('C');
select accept_stage(test.stage('D1', 'delivery'));
select test.check((select status from deals where id = test.id('D1')) = 'completed', 'deal completed');
select test.check((select count(*) from escrow_transactions where type = 'fee') = 0, 'fee waived for first deal');

select leave_review(test.id('D1'), 5::smallint, 5::smallint, 4::smallint, 10::smallint, 'Отличная кухня');
select test.act_as('K');
select leave_review(test.id('D1'), 4::smallint);
select test.check((select rating from workshops) = 5, 'workshop rating');
select test.check((select completed_deals_count from workshops) = 1, 'completed deals count');

-- payouts after 24h
reset role;
update escrow_transactions set scheduled_at = now() - interval '1 minute' where status = 'scheduled';
select test.check(private.process_scheduled_payouts() > 0, 'payouts processed');
select test.check(not exists (select 1 from escrow_transactions where status = 'scheduled'), 'no scheduled left');
select test.check((
  select sum(case when type = 'deposit' then amount else -amount end) from escrow_transactions
) = 0, 'escrow balance is zero after completion');

-- ---------------------------------------------------------------- second deal: fees, auto-accept, extra work
update platform_settings set free_deals_limit = 1;
set role authenticated;

-- contractor drafts the deal; customer joins via invite
select test.act_as('K');
insert into deals (workshop_id, title) values (test.id('W'), 'Шкаф-купе') returning id;
reset role;
insert into test.ids select 'D2', id from deals where title = 'Шкаф-купе';
set role authenticated;
select test.act_as('K');
select apply_stage_templates(test.id('D2'), 800000);
select test.act_as('C');
select test.check((select count(*) from deals where id = test.id('D2')) = 0, 'customer does not see unclaimed draft');
select test.check((select title from get_deal_invite((select invite_token from deals where id = test.id('D2') limit 1))) is null
                  , 'cannot read token without access');
reset role;
create temp table tok as select invite_token from deals where id = test.id('D2');
grant select on tok to authenticated;
set role authenticated;
select test.act_as('C');
select test.check((select title from get_deal_invite((select invite_token from tok))) = 'Шкаф-купе', 'invite preview');
select claim_deal_invite((select invite_token from tok));
select test.check((select customer_id from deals where id = test.id('D2')) = test.id('C'), 'customer claimed');

select sign_deal(test.id('D2'), (select version from deals where id = test.id('D2')));
select test.act_as('K');
select sign_deal(test.id('D2'), (select version from deals where id = test.id('D2')));
select test.check(not (select fee_waived from deals where id = test.id('D2')), 'fees apply after free limit');
select test.act_as('C');
select fund_deal(test.id('D2'));
select test.check((select amount from escrow_transactions where deal_id = test.id('D2') and type = 'deposit') = 816000, 'deposit = amount + 2%');

select test.act_as('K');
select start_stage(test.stage('D2', 'measure'));
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D2','measure'), test.id('D2'), test.id('D2') || '/' || test.stage('D2','measure') || '/plan.pdf', 'document');
select submit_stage(test.stage('D2', 'measure'));
reset role;
update deal_stages set submitted_at = now() - interval '50 hours' where id = test.stage('D2', 'measure');
select private.process_stage_timeouts();
select test.check((select auto_accept_reminded_at is not null from deal_stages where id = test.stage('D2','measure')), 'reminder sent');
select test.check(exists (select 1 from notifications where user_id = test.id('C') and type = 'auto_accept_reminder'), 'reminder notification');
update deal_stages set submitted_at = now() - interval '73 hours' where id = test.stage('D2', 'measure');
select private.process_stage_timeouts();
select test.check((select status from deal_stages where id = test.stage('D2','measure')) = 'accepted', 'non-critical auto-accepted');
select test.check((select auto_accepted from deal_stages where id = test.stage('D2','measure')), 'flagged auto');
select test.check((select amount from escrow_transactions where deal_id = test.id('D2') and type = 'fee' and stage_id = test.stage('D2','measure')) = round(16000 * 0.03, 2), 'contractor fee 3%');
set role authenticated;

-- extra paid work
select test.act_as('C');
select propose_extra_stage(test.id('D2'), test.stage('D2', 'production'), 'Дополнительная полка', null, 30000, null);
select test.expect_error($$select fund_extra_stage((select id from deal_stages where kind = 'extra'))$$, 'extra_stage_not_approved');
select test.act_as('K');
select approve_extra_stage((select id from deal_stages where kind = 'extra'));
select test.act_as('C');
select fund_extra_stage((select id from deal_stages where kind = 'extra'));
select test.check((select total_amount from deals where id = test.id('D2')) = 830000, 'total includes funded extra');

-- storage policies
select test.act_as('O');
select test.expect_error($$insert into storage.objects (bucket_id, name) values ('deal-files', test.id('D2') || '/chat/x.jpg')$$, 'row-level security');
select test.act_as('K');
insert into storage.objects (bucket_id, name) values ('deal-files', test.id('D2') || '/chat/x.jpg');
select test.check((select count(*) from storage.objects) = 1, 'party can upload & read deal file');

-- admin metrics
select test.act_as('C');
select test.expect_error($$select admin_mvp_metrics()$$, 'admin_only');
select test.act_as('A');
select test.check((admin_mvp_metrics() ->> 'completed_deals')::int = 1, 'metrics: completed');
select test.check((admin_mvp_metrics() ->> 'nps')::numeric = 100, 'metrics: nps');

-- blocked user cannot act
reset role;
update profiles set is_blocked = true where id = test.id('C');
set role authenticated;
select test.act_as('C');
select test.expect_error($$select accept_stage(test.stage('D2','design'))$$, 'user_blocked');

reset role;
\echo 'deal flow: all checks passed'
