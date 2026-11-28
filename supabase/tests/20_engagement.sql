-- Engagement features (runs after 10_deal_flow.sql, reuses its test helpers and data).
\set ON_ERROR_STOP 1
reset role;
update profiles set is_blocked = false;
insert into private.app_config values ('telegram_secret', 's3cret');

set role authenticated;

-- partners: admin creates, customer attaches once
select test.act_as('A');
insert into partners (code, name, residential_complex) values ('zhk-test', 'Застройщик Тест', 'ЖК Тест');
select test.act_as('O');
select test.check((select count(*) from partners) = 0, 'partners hidden from non-admins');
select set_my_partner('ZHK-TEST');
select test.check((select partner_code from profiles where id = test.id('O')) = 'zhk-test', 'partner attached');
select test.check((select residential_complex from profiles where id = test.id('O')) = 'ЖК Тест', 'complex filled');
select test.act_as('A');
select test.check((select users from admin_partner_stats() where code = 'zhk-test') = 1, 'partner stats');

-- AI usage limit
select test.act_as('C');
select test.check(ai_consume('deal_draft', 2), 'ai 1');
select test.check(ai_consume('deal_draft', 2), 'ai 2');
select test.check(not ai_consume('deal_draft', 2), 'ai limit reached');

-- telegram linking
select test.act_as('K');
create temp table tg as select link_token from my_telegram_link();
reset role;
grant select on tg to anon, authenticated;
set role anon;
select test.expect_error($$select telegram_link_chat('wrong', (select link_token from tg), 42)$$, 'forbidden');
select test.check(telegram_link_chat('s3cret', (select link_token from tg), 42) is not null, 'chat linked');
set role authenticated;
select test.act_as('K');
select test.check((select linked from my_telegram_link()), 'linked visible to owner');
select test.act_as('C');
select test.check((select count(*) from telegram_links where user_id = test.id('K')) = 0, 'links are private');
-- a notification for K does not fail without pg_net / site_url
reset role;
insert into notifications (user_id, type) values (test.id('K'), 'stage_started');
set role authenticated;

-- review photos must live in the author's folder
reset role;
delete from reviews;
set role authenticated;
select test.act_as('C');
select test.expect_error($$select leave_review(test.id('D1'), 5::smallint, null, null, 10::smallint, 'ok', array['someone-else/x.jpg'])$$, 'invalid_input');
select leave_review(test.id('D1'), 5::smallint, null, null, 10::smallint, 'Отлично', array[test.id('C') || '/reviews/a.jpg']);
select test.check((select cardinality(photos) from reviews where author_id = test.id('C')) = 1, 'review photo saved');

-- chat photo message
select test.act_as('K');
insert into messages (deal_id, attachment_path, attachment_kind) values (test.id('D2'), test.id('D2') || '/chat/p.jpg', 'photo');
select test.check((select count(*) from messages where attachment_kind = 'photo') = 1, 'chat photo');

reset role;
\echo 'engagement: all checks passed'

-- staff test mode: one account plays both sides
reset role;
update profiles set is_staff = true where id = test.id('A');
set role authenticated;
select test.act_as('C');
select test.expect_error($$select switch_my_role('admin')$$, 'staff_only');
select test.act_as('A');
select switch_my_role('contractor');
insert into workshops (owner_id, name, bin) values (test.id('A'), 'Тест-цех админа', '111111111111');
select switch_my_role('admin');
select admin_set_workshop_status((select id from workshops where owner_id = test.id('A')), 'verified');
select switch_my_role('customer');
insert into deals (customer_id, workshop_id, title) values (test.id('A'), (select id from workshops where owner_id = test.id('A')), 'Самосделка');
reset role;
insert into test.ids select 'D3', id from deals where title = 'Самосделка';
set role authenticated;
select test.act_as('A');
select apply_stage_templates(test.id('D3'), 100000);
select sign_deal(test.id('D3'), (select version from deals where id = test.id('D3')));
select test.check((select customer_signed_at is not null and contractor_signed_at is null from deals where id = test.id('D3')), 'signed as customer');
select switch_my_role('contractor');
select sign_deal(test.id('D3'), (select version from deals where id = test.id('D3')));
select test.check((select status from deals where id = test.id('D3')) = 'awaiting_funding', 'signed as contractor too');
select switch_my_role('admin');
reset role;
\echo 'staff test mode: all checks passed'
