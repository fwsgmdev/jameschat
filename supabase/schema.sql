create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique
    check (username ~ '^[a-z0-9_]{3,24}$'),
  display_name text not null
    check (char_length(btrim(display_name)) between 1 and 50),
  created_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now()
);

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  content text not null default '',
  attachment_path text,
  attachment_name text,
  attachment_type text,
  attachment_size bigint,
  created_at timestamptz not null default now(),
  constraint messages_content_or_attachment check (
    char_length(btrim(content)) > 0 or attachment_path is not null
  ),
  constraint messages_attachment_fields check (
    (attachment_path is null and attachment_name is null and attachment_type is null and attachment_size is null)
    or
    (attachment_path is not null and attachment_name is not null and attachment_type is not null and attachment_size >= 0)
  ),
  constraint messages_attachment_path_is_owned check (
    attachment_path is null
    or (
      split_part(attachment_path, '/', 1) = conversation_id::text
      and split_part(attachment_path, '/', 2) = sender_id::text
    )
  )
);

create index if not exists conversation_members_user_id_idx
  on public.conversation_members (user_id, joined_at desc);
create index if not exists messages_conversation_created_at_idx
  on public.messages (conversation_id, created_at desc);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_username text := lower(new.raw_user_meta_data ->> 'username');
  new_display_name text := coalesce(
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    new_username
  );
begin
  if new_username is null or new_username !~ '^[a-z0-9_]{3,24}$' then
    raise exception 'Username must be 3-24 letters, numbers, or underscores';
  end if;

  insert into public.profiles (id, username, display_name)
  values (new.id, new_username, new_display_name);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.is_conversation_member(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.conversation_members cm
    where cm.conversation_id = target_conversation_id
      and cm.user_id = auth.uid()
  );
$$;

create or replace function public.get_or_create_direct_conversation(other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  direct_conversation_id uuid;
begin
  if caller_id is null then
    raise exception 'You must be signed in';
  end if;
  if other_user_id is null or caller_id = other_user_id then
    raise exception 'Choose another user';
  end if;
  if not exists (select 1 from public.profiles p where p.id = other_user_id) then
    raise exception 'User not found';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext(
      least(caller_id::text, other_user_id::text) || ':' ||
      greatest(caller_id::text, other_user_id::text)
    )
  );

  select c.id into direct_conversation_id
  from public.conversations c
  where (
    select count(*)
    from public.conversation_members cm
    where cm.conversation_id = c.id
  ) = 2
  and exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = c.id and cm.user_id = caller_id
  )
  and exists (
    select 1 from public.conversation_members cm
    where cm.conversation_id = c.id and cm.user_id = other_user_id
  )
  order by c.created_at
  limit 1;

  if direct_conversation_id is null then
    insert into public.conversations default values
      returning id into direct_conversation_id;
    insert into public.conversation_members (conversation_id, user_id)
      values (direct_conversation_id, caller_id), (direct_conversation_id, other_user_id);
  end if;

  return direct_conversation_id;
end;
$$;

alter table public.profiles enable row level security;
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;

drop policy if exists "Authenticated users can discover profiles" on public.profiles;
create policy "Authenticated users can discover profiles"
  on public.profiles for select to authenticated
  using (true);

drop policy if exists "Users can update their own profile" on public.profiles;
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists "Members can view their conversations" on public.conversations;
create policy "Members can view their conversations"
  on public.conversations for select to authenticated
  using (public.is_conversation_member(id));

drop policy if exists "Members can view conversation participants" on public.conversation_members;
create policy "Members can view conversation participants"
  on public.conversation_members for select to authenticated
  using (public.is_conversation_member(conversation_id));

drop policy if exists "Members can view messages" on public.messages;
create policy "Members can view messages"
  on public.messages for select to authenticated
  using (public.is_conversation_member(conversation_id));

drop policy if exists "Members can send messages as themselves" on public.messages;
create policy "Members can send messages as themselves"
  on public.messages for insert to authenticated
  with check (
    sender_id = auth.uid()
    and public.is_conversation_member(conversation_id)
  );

grant select on public.profiles, public.conversations, public.conversation_members, public.messages to authenticated;
grant update (username, display_name) on public.profiles to authenticated;
grant insert on public.messages to authenticated;

revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.is_conversation_member(uuid) from public, anon;
grant execute on function public.is_conversation_member(uuid) to authenticated;
revoke all on function public.get_or_create_direct_conversation(uuid) from public, anon;
grant execute on function public.get_or_create_direct_conversation(uuid) to authenticated;

insert into storage.buckets (id, name, public)
values ('chat-files', 'chat-files', false)
on conflict (id) do update set public = false;

drop policy if exists "Conversation members can download shared files" on storage.objects;
create policy "Conversation members can download shared files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'chat-files'
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "Members can upload files to their conversations" on storage.objects;
create policy "Members can upload files to their conversations"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'chat-files'
    and ((storage.foldername(name))[2]) = auth.uid()::text
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
  );

drop policy if exists "Users can delete their own conversation files" on storage.objects;
create policy "Users can delete their own conversation files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'chat-files'
    and ((storage.foldername(name))[2]) = auth.uid()::text
    and public.is_conversation_member(((storage.foldername(name))[1])::uuid)
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;
