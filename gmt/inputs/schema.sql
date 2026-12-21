create table if not exists orders (id bigint not null primary key, customer_id bigint not null references customers (id) on delete cascade, status varchar(20) not null default 'new', total decimal(12, 2) not null check (total >= 0), created_at timestamp not null default current_timestamp, updated_at timestamp, note text);
create unique index orders_customer_created on orders (customer_id, created_at);
alter table orders add column currency char(3) default 'EUR'; alter table orders drop column note;
create view open_orders as select o.id, o.total, c.name from orders o join customers c on c.id = o.customer_id where o.status = 'new' /* only open ones */ and o.total > 0;
