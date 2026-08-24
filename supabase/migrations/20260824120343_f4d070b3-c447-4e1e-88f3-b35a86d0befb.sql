create table public.player_training (
  player_id uuid primary key references public.players(id) on delete cascade,
  focus text not null default 'balanced',
  intensity text not null default 'normal',
  updated_at timestamp with time zone not null default now()
);

grant select, insert, update, delete on public.player_training to authenticated;
grant all on public.player_training to service_role;

alter table public.player_training enable row level security;

create policy "Managers manage training of their squad"
on public.player_training
for all
to authenticated
using (
  exists (
    select 1
    from public.players p
    join public.clubs c on c.id = p.club_id
    where p.id = player_id
      and c.manager_id = auth.uid()
  )
)
with check (
  exists (
    select 1
    from public.players p
    join public.clubs c on c.id = p.club_id
    where p.id = player_id
      and c.manager_id = auth.uid()
  )
);