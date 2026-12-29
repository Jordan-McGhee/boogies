-- Stock page (2026-12-29): track stock taken out of storage (expired, damaged, other) separately.
-- A 'pulled' move subtracts from storage instead of replacing the count like a 'count' does.
alter table public.ops_storage_moves drop constraint if exists ops_storage_moves_kind_check;
alter table public.ops_storage_moves add constraint ops_storage_moves_kind_check check (kind in ('count', 'bought', 'pulled'));
alter table public.ops_storage_moves add column if not exists reason text check (reason is null or reason in ('expired', 'damaged', 'stopped', 'other'));
alter table public.ops_storage_moves add column if not exists note text check (note is null or length(note) <= 300);
comment on column public.ops_storage_moves.reason is 'For pulled moves: expired, damaged, stopped (no longer sold) or other.';
