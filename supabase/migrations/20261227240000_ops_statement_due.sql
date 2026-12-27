-- Card statements: the due date and minimum printed on the statement, so saving a statement
-- can move the card's bill to the new due date and amount.
alter table public.ops_money_statements add column if not exists payment_due date;
alter table public.ops_money_statements add column if not exists minimum_due numeric(12,2);
