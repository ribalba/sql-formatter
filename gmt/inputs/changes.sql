insert into orders (id, customer_id, status, total) values (1, 10, 'new', 19.99), (2, 11, 'paid', 250.00), (3, 12, 'shipped', 7.5), (4, 13, 'it''s open', 0);
update orders set status = 'paid', updated_at = current_timestamp, total = total * 1.19 where id in (select order_id from payments where amount >= 10 and method <> 'cash') and status = 'new';
delete from orders where created_at < '2020-01-01' and not exists (select 1 from invoices i where i.order_id = orders.id);
select * from (select a.id, a.x + b.y - 3 * (a.z / 2) as v from a cross join b union all select id, 0 from c except select id, 1 from d) t where t.v is not null and t.v not like '%test%' and t.v between 1 and 5;
