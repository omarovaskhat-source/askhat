\set ON_ERROR_STOP 1
reset role;
update profiles set role = 'contractor' where id = test.id('K');
update profiles set role = 'admin' where id = test.id('A');
update platform_settings set business_min_deals = 0, business_min_rating = 0, guarantee_business = 1000000;
set role authenticated;

-- a comfort workshop cannot list business products
select test.act_as('K');
select test.check((select segment from workshops where id = test.id('W')) = 'comfort', 'new workshop starts in comfort');
select test.expect_error($$insert into products (workshop_id, title, category, segment) values (test.id('W'), 'Шпон ореха', 'kitchen', 'business')$$, 'segment_not_allowed');

-- qualification application
insert into segment_applications (workshop_id, requested, staff_count, years_experience, materials)
values (test.id('W'), 'business', 12, 8, 'Натуральный шпон ореха, Blum, Egger');
select test.expect_error($$insert into segment_applications (workshop_id, requested, staff_count, years_experience, materials) values (test.id('W'), 'premium', 12, 8, 'Ещё одна заявка')$$, 'duplicate key');
select test.expect_error($$update workshops set segment = 'premium' where id = test.id('W')$$, 'permission denied');
select test.check('guarantee' = any(segment_gaps(test.id('W'), 'business')), 'guarantee gap reported');

-- admin cannot approve without the guarantee
select test.act_as('A');
select test.expect_error($$select admin_decide_segment((select id from segment_applications limit 1), true)$$, 'segment_requirements_not_met');

-- workshop deposits the guarantee, admin approves
select test.act_as('K');
select deposit_guarantee(1000000);
select test.check(cardinality(segment_gaps(test.id('W'), 'business')) = 0, 'no gaps after deposit');
select test.act_as('A');
select admin_decide_segment((select id from segment_applications limit 1), true, 'Цех проверен');
select test.check((select segment from workshops where id = test.id('W')) = 'business', 'segment approved');
select test.check((select staff_count from workshops where id = test.id('W')) = 12, 'staff stored');

select test.act_as('K');
insert into products (workshop_id, title, category, segment) values (test.id('W'), 'Шпон ореха', 'kitchen', 'business');
select test.expect_error($$select admin_use_guarantee(test.id('W'), null, 'compensation', 1000, 'Возврат клиенту')$$, 'admin_only');

-- admin compensates a customer from the guarantee
select test.act_as('A');
select test.expect_error($$select admin_use_guarantee(test.id('W'), null, 'compensation', 5000000, 'Слишком много')$$, 'guarantee_insufficient');
select admin_use_guarantee(test.id('W'), null, 'compensation', 400000, 'Возврат аванса клиенту');
select test.check((select guarantee_balance from workshops where id = test.id('W')) = 600000, 'balance reduced');
select test.check((select count(*) from guarantee_transactions) = 2, 'ledger has deposit and compensation');

-- enforced guarantee blocks new contracts
reset role;
update platform_settings set guarantee_enforced = true;
select test.expect_error($$update deals set status = 'awaiting_funding' where id = (select id from deals where workshop_id = test.id('W') and status in ('draft','pending_signature') limit 1)$$, 'guarantee_insufficient');
update platform_settings set guarantee_enforced = false;

reset role;
\echo 'segments: all checks passed'
