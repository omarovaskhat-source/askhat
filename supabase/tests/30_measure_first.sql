-- Measure first -> contract -> advance -> pay remaining stages when due.
\set ON_ERROR_STOP 1
reset role;
update stage_templates set default_share_percent = 0, pre_contract = true, in_advance = false where code = 'measure';
update stage_templates set in_advance = false where code = 'delivery';
update platform_settings set free_deals_limit = 0;
update profiles set role = 'customer' where id = test.id('C');
update profiles set role = 'contractor' where id = test.id('K');
update profiles set is_blocked = false;

set role authenticated;
select test.act_as('C');
insert into deals (customer_id, workshop_id, title) values (test.id('C'), test.id('W'), 'Кухня замер-сначала');
reset role;
insert into test.ids select 'D4', id from deals where title = 'Кухня замер-сначала';
set role authenticated;
select test.act_as('C');
select apply_stage_templates(test.id('D4'), 1000000);
select test.check((select amount from deal_stages where id = test.stage('D4','measure')) = 0, 'measurement is free');
select test.check((select pre_contract and is_funded from deal_stages where id = test.stage('D4','measure')), 'measure is pre-contract and needs no money');
select test.check((select sum(amount) from deal_stages where deal_id = test.id('D4')) = 1000000, 'total unchanged');

-- contract cannot be signed before the measurement is accepted
select test.expect_error($$select sign_deal(test.id('D4'), (select version from deals where id = test.id('D4')))$$, 'measurement_not_accepted');

-- measurement runs on a draft deal
select test.act_as('K');
select start_stage(test.stage('D4', 'measure'));
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D4','measure'), test.id('D4'), test.id('D4') || '/' || test.stage('D4','measure') || '/plan.pdf', 'document');
select submit_stage(test.stage('D4', 'measure'));
select test.check((select status from deals where id = test.id('D4')) = 'draft', 'still a draft during measurement');
select test.act_as('C');
select accept_stage(test.stage('D4', 'measure'));
select test.check((select closed_at is not null from deal_stages where id = test.stage('D4','measure')), 'measurement accepted');
select test.check(not exists (select 1 from escrow_transactions where deal_id = test.id('D4')), 'no money moved for measurement');

-- other stages still wait for the contract
select test.act_as('K');
select test.expect_error($$select start_stage(test.stage('D4','design'))$$, 'deal_not_active');
-- workshop adjusts amounts after measuring, both sign
update deal_stages set amount = 450000 where id = test.stage('D4', 'production');
select sign_deal(test.id('D4'), (select version from deals where id = test.id('D4')));
select test.act_as('C');
select sign_deal(test.id('D4'), (select version from deals where id = test.id('D4')));
select test.check((select status from deals where id = test.id('D4')) = 'awaiting_funding', 'contract signed');

-- advance covers design + materials + production only
select fund_deal(test.id('D4'));
select test.check((select amount from escrow_transactions where deal_id = test.id('D4') and type = 'deposit')
  = (select round(sum(amount) * 1.02, 2) from deal_stages where deal_id = test.id('D4') and template_code in ('design','materials','production')),
  'advance = design+materials+production + 2%');
select test.check(not (select is_funded from deal_stages where id = test.stage('D4','delivery')), 'delivery not reserved yet');

-- delivery cannot start until reserved
reset role;
update deal_stages set status = 'accepted', closed_at = now() where deal_id = test.id('D4') and template_code in ('design','materials');
set role authenticated;
select test.act_as('K');
select start_stage(test.stage('D4', 'production'));
insert into stage_attachments (stage_id, deal_id, storage_path, kind)
values (test.stage('D4','production'), test.id('D4'), test.id('D4') || '/' || test.stage('D4','production') || '/x.jpg', 'photo');
select submit_stage(test.stage('D4', 'production'));
select test.act_as('C');
select accept_stage(test.stage('D4', 'production'));
select test.check(exists (select 1 from notifications where user_id = test.id('C') and type = 'stage_funding_due'), 'reminder to reserve delivery');
select test.act_as('K');
select test.expect_error($$select start_stage(test.stage('D4','delivery'))$$, 'stage_not_funded');
select test.act_as('C');
select fund_stage(test.stage('D4', 'delivery'));
select test.act_as('K');
select start_stage(test.stage('D4', 'delivery'));
select test.check((select status from deal_stages where id = test.stage('D4','delivery')) = 'in_progress', 'delivery started after funding');

reset role;
\echo 'measure first: all checks passed'
