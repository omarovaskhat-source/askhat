\set ON_ERROR_STOP 1
reset role;
update profiles set role = 'contractor' where id = test.id('K');
update profiles set role = 'customer' where id = test.id('C');
set role authenticated;

select test.act_as('K');
insert into products (workshop_id, title, category, price_from, lead_time_days, photos)
values (test.id('W'), 'Кухня «Сканди»', 'kitchen', 850000, 30, array[test.id('K') || '/p/1.jpg']);
insert into products (workshop_id, title, category, is_active) values (test.id('W'), 'Черновик товара', 'sofa', false);
select test.expect_error($$insert into products (workshop_id, title, category, photos) values (test.id('W'), 'Чужие фото', 'sofa', array['someone/else.jpg'])$$, 'row-level security');
select test.check((select count(*) from products) = 2, 'owner sees own products incl. hidden');

set role anon;
select test.check((select count(*) from products) = 1, 'guests see active products only');

set role authenticated;
select test.act_as('C');
select test.expect_error($$insert into products (workshop_id, title, category) values (test.id('W'), 'Хак', 'kitchen')$$, 'row-level security');
insert into deals (customer_id, workshop_id, title, product_id)
values (test.id('C'), test.id('W'), 'Кухня «Сканди»', (select id from products where title = 'Кухня «Сканди»'))
returning id;
select test.check(exists (select 1 from deals where product_id is not null), 'order from product');

reset role;
\echo 'marketplace: all checks passed'
