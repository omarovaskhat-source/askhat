-- Workshop path: free measure -> paid design (fixed) -> contract -> materials advance held
-- -> production -> delivery; the workshop is paid in full on the final acceptance.
\set ON_ERROR_STOP 1
reset role;
update stage_templates set duration_days = 3, default_share_percent = 0, fixed_amount = null, pre_contract = true, in_advance = false, payout_mode = 'on_accept', depends_on = '{}' where code = 'measure';
update stage_templates set duration_days = 7, default_share_percent = 0, fixed_amount = null, pre_contract = true, in_advance = false, payout_mode = 'on_accept', depends_on = '{measure}', payout_on_submit = false where code = 'design';
update stage_templates set duration_days = 7, default_share_percent = 40, fixed_amount = null, pre_contract = false, in_advance = true, payout_mode = 'at_completion', depends_on = '{design}', payout_on_submit = false where code = 'materials';
update stage_templates set duration_days = 21, default_share_percent = 45, fixed_amount = null, pre_contract = false, in_advance = false, payout_mode = 'at_completion', depends_on = '{materials}' where code = 'production';
update stage_templates set duration_days = 3, default_share_percent = 15, fixed_amount = null, pre_contract = false, in_advance = false, payout_mode = 'on_accept', depends_on = '{production}' where code = 'delivery';
update platform_settings set free_deals_limit = 0;
update profiles set role = 'customer' where id = test.id('C');
update profiles set role = 'contractor' where id = test.id('K');
update profiles set is_blocked = false;

create function test.pass_stage(p_deal text, p_code text) returns void language plpgsql as $$
begin
  perform test.act_as('K');
  perform start_stage(test.stage(p_deal, p_code));
  insert into stage_attachments (stage_id, deal_id, storage_path, kind)
  values (test.stage(p_deal, p_code), test.id(p_deal), test.id(p_deal) || '/' || test.stage(p_deal, p_code) || '/' || p_code || '.jpg', 'photo');
  perform submit_stage(test.stage(p_deal, p_code));
  perform test.act_as('C');
  perform accept_stage(test.stage(p_deal, p_code));
end $$;
grant execute on function test.pass_stage(text, text) to authenticated;

set role authenticated;
select test.act_as('C');
insert into deals (customer_id, workshop_id, title) values (test.id('C'), test.id('W'), 'Путь цеха');
reset role;
insert into test.ids select 'D4', id from deals where title = 'Путь цеха';
set role authenticated;
select test.act_as('C');
-- the order has no price yet
select apply_stage_templates(test.id('D4'), 0);
select test.check((select sum(amount) from deal_stages where deal_id = test.id('D4')) = 0, 'no price at request');
select test.check((select is_funded from deal_stages where id = test.stage('D4','design')), 'design is free');
select test.check(not (select is_funded from deal_stages where id = test.stage('D4','materials')), 'paid stages not funded');
select test.check((select duration_days from deal_stages where id = test.stage('D4','production')) = 21, 'durations copied');

-- free measurement, then free design approval
select test.pass_stage('D4', 'measure');
select test.pass_stage('D4', 'design');
select test.act_as('C');
select test.check(not exists (select 1 from escrow_transactions where deal_id = test.id('D4')), 'no money before the contract');
select test.expect_error($$select sign_deal(test.id('D4'), (select version from deals where id = test.id('D4')))$$, 'amounts_missing');

-- the workshop prices the stages after the design, both agree and sign
select test.act_as('K');
update deal_stages set amount = 400000 where id = test.stage('D4', 'materials');
update deal_stages set amount = 450000 where id = test.stage('D4', 'production');
update deal_stages set amount = 150000 where id = test.stage('D4', 'delivery');
update deals set special_terms = 'Фасады МДФ эмаль RAL 6019', warranty_months = 24 where id = test.id('D4');
select test.act_as('C');
select sign_deal(test.id('D4'), (select version from deals where id = test.id('D4')));
select test.act_as('K');
select sign_deal(test.id('D4'), (select version from deals where id = test.id('D4')));
select test.act_as('C');
select fund_deal(test.id('D4'));
select test.check((select amount from escrow_transactions where deal_id = test.id('D4') and type = 'deposit' and stage_id is null)
  = (select round(amount * 1.02, 2) from deal_stages where id = test.stage('D4','materials')), 'advance = materials + 2%');

-- materials and production accepted: money stays in the bank
select test.pass_stage('D4', 'materials');
select test.act_as('C');
select fund_stage(test.stage('D4', 'production'));
select test.pass_stage('D4', 'production');
select test.act_as('C');
select test.check((select count(*) from escrow_transactions where deal_id = test.id('D4') and type = 'release' and status = 'held') = 2, 'materials + production held');

-- final acceptance releases everything
select fund_stage(test.stage('D4', 'delivery'));
select test.pass_stage('D4', 'delivery');
select test.act_as('C');
select test.check((select status from deals where id = test.id('D4')) = 'completed', 'deal completed');
select test.check(not exists (select 1 from escrow_transactions where deal_id = test.id('D4') and status = 'held'), 'nothing held after completion');
select test.check((select count(*) from escrow_transactions where deal_id = test.id('D4') and type = 'release' and status = 'scheduled') = 3, 'all three paid stages scheduled to the workshop');

reset role;
\echo 'workshop path: all checks passed'
