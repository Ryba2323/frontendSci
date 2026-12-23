-- =====================================================================
--  SCI++ / Releaf — schemat bazy dla czystego PostgreSQL (15+)
--  RLS + szyfrowanie kolumn (pgcrypto) + własne konta i sesje
--  + kwestionariusze samopoczucia (sam schemat, bez danych).
--  CAŁY SCHEMAT W JEDNYM PLIKU.
--
--  JAK WGRAĆ (jako superużytkownik, np. postgres, do PUSTEJ bazy):
--     createdb -U postgres releaf
--     psql -U postgres -d releaf -v ON_ERROR_STOP=1 -f releaf_schemat.sql
--  (albo: pgAdmin → baza releaf → Query Tool → wklej całość → Execute)
--
--  ZASADA NADRZĘDNA: KAŻDY WIDZI I ZMIENIA TYLKO SWOJE DANE.
--   • RLS na każdej tabeli: wiersz przechodzi tylko, gdy user_id = app.uid(),
--   • app.uid() bierze użytkownika z WAŻNEJ sesji (token z app.login()),
--     a nie z tego, co backend sobie wpisze — sfałszowany token = nikt,
--   • hasła: bcrypt (pgcrypto), tabela kont jest niedostępna dla aplikacji.
--
--  SZYFROWANIE KOLUMN:
--   • wrażliwe teksty (notatka z check-inu, Słoik, bliskie osoby, odpowiedzi
--     z testów, rozmowa z Asystentem) są w bazie jako szyfrogram AES-256 (bytea),
--   • klucz NIGDY nie jest zapisany w bazie — backend podaje go w każdej
--     transakcji (app.enc_key, min. 32 znaki, trzymany np. w zmiennej środowiskowej),
--   • zrzut bazy, kopia zapasowa albo podgląd tabel w pgAdmin = sam szyfrogram,
--   • UWAGA: zgubiony klucz = te kolumny nie do odczytania. Klucz trzymajcie
--     w dwóch bezpiecznych miejscach.
--   • odpowiedzi z kwestionariuszy też są szyfrowane (app.assessment_responses),
--   • Skrytka jest szyfrowana jeszcze mocniej: na telefonie (end-to-end),
--     baza dostaje gotowy szyfrogram i nie zna klucza.
--
--  JAK BACKEND KORZYSTA Z BAZY (łączy się jako releaf_api), w każdym żądaniu:
--     begin;
--     select set_config('app.session', $1, true);   -- token z app.login()
--     select set_config('app.enc_key', $2, true);   -- klucz z env backendu
--     ... zapytania, np.:
--     insert into app.daily_checkins (day, mood, note) values ($3, $4, app.enc($5, 500));
--     select day, mood, app.dec(note) as note from app.daily_checkins;
--     commit;
--   • true = ustawienie tylko na tę transakcję (ważne przy puli połączeń),
--   • wartości zawsze jako parametry ($1…), nigdy wklejone w tekst zapytania,
--   • nie włączajcie log_statement = 'all' (do logów trafiłyby parametry, czyli klucz).
--
--  ROLE:
--   releaf_owner    — właściciel obiektów (bez logowania),
--   releaf_api      — backend obsługujący użytkowników, podlega RLS,
--   releaf_service  — zadania serwerowe (moderacja bloga, wnioski, Asystent), omija RLS.
--   Hasła do ról ustawcie sami:  \password releaf_api   i   \password releaf_service
-- =====================================================================


-- ---------------------------------------------------------------------
--  0. (OPCJONALNIE) Wgrywanie od nowa — odkomentuj, żeby usunąć poprzednią
--     wersję. UWAGA: kasuje WSZYSTKIE dane (konta też).
-- ---------------------------------------------------------------------
-- drop schema if exists app cascade;     -- (z kwestionariuszami)
-- drop schema if exists private cascade;


create extension if not exists pgcrypto;   -- bcrypt, AES (pgp_sym_*), sha256, losowe bajty

do $$
begin
  if not exists (select from pg_roles where rolname = 'releaf_owner') then
    create role releaf_owner nologin;
  end if;
  if not exists (select from pg_roles where rolname = 'releaf_api') then
    create role releaf_api login nobypassrls;
  end if;
  if not exists (select from pg_roles where rolname = 'releaf_service') then
    create role releaf_service login bypassrls;
  end if;
end $$;

create schema app     authorization releaf_owner;   -- tabele aplikacji
create schema private authorization releaf_owner;   -- konta, sesje, funkcje pomocnicze
revoke all on schema app, private from public;
grant usage on schema app, private to releaf_api, releaf_service;

-- Wszystko dalej tworzy właściciel releaf_owner (nie superużytkownik):
-- funkcje security definer nie dostają wtedy uprawnień superużytkownika.
set role releaf_owner;

-- nowe funkcje nie są domyślnie dostępne dla wszystkich — prawa nadajemy niżej
alter default privileges in schema app, private revoke execute on functions from public;


-- =====================================================================
--  1. Konta i sesje (schemat private — aplikacja nie ma tu dostępu do tabel)
-- =====================================================================
create table private.users (
  id             uuid primary key default gen_random_uuid(),
  email          text not null check (char_length(email) <= 254
                                      and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$'),
  password_hash  text not null,            -- bcrypt, nigdy samo hasło
  created_at     timestamptz not null default now()
);
create unique index users_email_key on private.users (lower(email));

create table private.sessions (
  token_hash  bytea primary key,           -- sha256 tokenu; sam token zna tylko klient
  user_id     uuid not null references private.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '30 days'
);
create index on private.sessions (user_id);

-- Kto jest zalogowany w tej transakcji (odpowiednik auth.uid() z Supabase).
-- Ustawienie fałszywego tokenu nic nie da: bez ważnej sesji wynik to null = nikt.
create function app.uid() returns uuid
language sql stable security definer set search_path = pg_catalog, public as $$
  select s.user_id
  from private.sessions s
  where s.token_hash = digest(nullif(current_setting('app.session', true), ''), 'sha256')
    and s.expires_at > now();
$$;


-- =====================================================================
--  2. Szyfrowanie kolumn
--     app.enc(tekst [, max_znaków [, wzorzec]]) → bytea   (zapis)
--     app.dec(bytea) → tekst                              (odczyt)
-- =====================================================================
create function private.enc_key() returns text
language plpgsql stable set search_path = pg_catalog as $$
declare
  k text := current_setting('app.enc_key', true);
begin
  if k is null or char_length(k) < 32 then
    raise exception 'Brak klucza szyfrowania'
      using errcode = '28000',
            hint = 'Ustaw w transakcji: select set_config(''app.enc_key'', <klucz min. 32 znaki>, true)';
  end if;
  return k;
end $$;

create function app.enc(p_plain text, p_max int default null, p_pattern text default null) returns bytea
language plpgsql volatile set search_path = pg_catalog, public as $$
begin
  if p_plain is null then return null; end if;
  -- ograniczenia, których nie da się sprawdzić na szyfrogramie, sprawdzamy przed szyfrowaniem
  if p_max is not null and char_length(p_plain) > p_max then
    raise exception 'Tekst jest za długi (max % znaków)', p_max using errcode = '22001';
  end if;
  if p_pattern is not null and p_plain !~ p_pattern then
    raise exception 'Nieprawidłowy format' using errcode = '22023';
  end if;
  return pgp_sym_encrypt(p_plain, private.enc_key(), 'cipher-algo=aes256');
end $$;

create function app.dec(p_cipher bytea) returns text
language sql stable strict set search_path = pg_catalog, public as $$
  select pgp_sym_decrypt(p_cipher, private.enc_key());
$$;

-- automatyczne updated_at
create function private.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;


-- =====================================================================
--  3. Profil
-- =====================================================================
create table app.profiles (
  id                  uuid primary key references private.users(id) on delete cascade,
  nick                text not null check (char_length(nick) between 2 and 24),
  birth_year          smallint check (birth_year between 1990 and 2020),
  plant_name          text check (char_length(plant_name) <= 24),          -- „Mięta”
  theme               text not null default 'morski'
                      check (theme in ('morski','zielony','niebieski','lawenda','rozowy','morelowy')),
  mode                text not null default 'auto' check (mode in ('auto','light','dark')),
  -- zgody (RODO)
  terms_accepted_at   timestamptz not null default now(),
  health_consent_at   timestamptz,          -- art. 9: zgoda na dane o zdrowiu (bez niej nie zapisujemy podlewań)
  parent_consent_at   timestamptz,          -- poniżej 16 lat
  -- przypomnienia
  reminder_time       time,                 -- np. 20:00; null = bez przypomnień
  timezone            text not null default 'Europe/Warsaw',
  -- Skrytka z hasłem (end-to-end): sól do wyliczenia klucza na telefonie
  -- i zaszyfrowany znany tekst do sprawdzenia, czy hasło jest dobre
  vault_salt          text,
  vault_check         text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create trigger profiles_updated_at before update on app.profiles
  for each row execute function private.set_updated_at();

-- tokeny push (kilka urządzeń na osobę); przy wylogowaniu apka kasuje swój token
create table app.push_tokens (
  token       text primary key,
  user_id     uuid not null default app.uid() references private.users(id) on delete cascade,
  platform    text not null check (platform in ('ios','android','web')),
  created_at  timestamptz not null default now()
);
create index on app.push_tokens (user_id);


-- =====================================================================
--  4. Rejestracja, logowanie, wylogowanie, usunięcie konta
-- =====================================================================
-- Zakłada konto i profil; zwraca id. Logowanie osobno: app.login().
create function app.register(p_email text, p_password text, p_nick text) returns uuid
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_id   uuid;
  v_nick text := btrim(p_nick);
begin
  if p_password is null or char_length(p_password) < 8 then
    raise exception 'Hasło musi mieć co najmniej 8 znaków' using errcode = '22023';
  end if;
  begin
    insert into private.users (email, password_hash)
    values (btrim(p_email), crypt(p_password, gen_salt('bf', 12)))
    returning id into v_id;
  exception when unique_violation then
    raise exception 'Na ten adres jest już konto' using errcode = '23505';
  end;
  insert into app.profiles (id, nick)
  values (v_id, case when char_length(v_nick) between 2 and 24 then v_nick else 'Ja' end);
  return v_id;
end $$;

-- Sprawdza hasło i zwraca token sesji (ważny 30 dni). Backend oddaje go apce.
create function app.login(p_email text, p_password text) returns text
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_id    uuid;
  v_hash  text;
  v_token text;
begin
  select id, password_hash into v_id, v_hash
  from private.users where lower(email) = lower(btrim(p_email));

  if v_id is null then
    perform crypt('x', gen_salt('bf', 12));   -- tyle samo czasu: nie zdradzamy, czy konto istnieje
    raise exception 'Nieprawidłowy e-mail lub hasło' using errcode = '28P01';
  end if;
  if p_password is null or v_hash is distinct from crypt(p_password, v_hash) then
    raise exception 'Nieprawidłowy e-mail lub hasło' using errcode = '28P01';
  end if;

  v_token := encode(gen_random_bytes(32), 'hex');
  insert into private.sessions (token_hash, user_id) values (digest(v_token, 'sha256'), v_id);
  delete from private.sessions where expires_at < now();   -- sprzątanie starych sesji
  return v_token;
end $$;

create function app.logout() returns void
language sql security definer set search_path = pg_catalog, public as $$
  delete from private.sessions
  where token_hash = digest(nullif(current_setting('app.session', true), ''), 'sha256');
$$;

-- Usunięcie konta (RODO): wymaga hasła, kasuje kaskadowo WSZYSTKIE dane osoby.
create function app.delete_account(p_password text) returns void
language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_id   uuid := app.uid();
  v_hash text;
begin
  if v_id is null then
    raise exception 'Brak zalogowanego konta' using errcode = '28000';
  end if;
  select password_hash into v_hash from private.users where id = v_id;
  if p_password is null or v_hash is distinct from crypt(p_password, v_hash) then
    raise exception 'Nieprawidłowe hasło' using errcode = '28P01';
  end if;
  delete from private.users where id = v_id;
end $$;


-- =====================================================================
--  5. Codzienne podlewanie (check-in) — jedno na dzień, można edytować
-- =====================================================================
create table app.daily_checkins (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default app.uid() references private.users(id) on delete cascade,
  day            date not null,                                  -- dzień w strefie użytkownika
  mood           smallint check (mood between 1 and 10),        -- liczby jawne: wnioski liczą z nich średnie
  sleep_hours    numeric(3,1) check (sleep_hours between 0 and 16),
  sleep_quality  smallint check (sleep_quality between 1 and 4), -- źle / tak sobie / dobrze / świetnie
  -- obszary dnia: -1 ciężko, 0 ok, 1 dobrze, null = nie zaznaczono
  food           smallint check (food between -1 and 1),
  family         smallint check (family between -1 and 1),
  friends        smallint check (friends between -1 and 1),
  love           smallint check (love between -1 and 1),
  nature         smallint check (nature between -1 and 1),
  study          smallint check (study between -1 and 1),
  note           bytea check (note is null or get_byte(note, 0) = 195),  -- SZYFROWANE: app.enc(tekst, 500)
  created_at     timestamptz not null default now(),             -- godzina wpisu → wnioski typu „niedzielne wieczory”
  updated_at     timestamptz not null default now(),
  unique (user_id, day),
  unique (id, user_id)            -- Skrytka może wskazać TYLKO własny check-in
);
create trigger daily_checkins_updated_at before update on app.daily_checkins
  for each row execute function private.set_updated_at();
-- (sprawdzenie get_byte(...) = 195 pilnuje, że w kolumnie leży szyfrogram, a nie przypadkiem zwykły tekst)

-- Zielnik: kwiat za tydzień z ≥ 3 podlaniami (liczony, nie zapisywany).
-- security_invoker = true → widok podlega RLS tabeli, czyli każdy widzi swoje tygodnie.
create view app.herbarium with (security_invoker = true) as
select user_id,
       date_trunc('week', day::timestamp)::date as week_start,
       count(*)                                  as waterings,
       round(avg(mood)::numeric, 1)              as avg_mood
from app.daily_checkins
group by user_id, date_trunc('week', day::timestamp)
having count(*) >= 3;


-- =====================================================================
--  6. Skrytka (end-to-end, szyfrowana na telefonie) i Słoik dobrych chwil
-- =====================================================================
create table app.vault_entries (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default app.uid() references private.users(id) on delete cascade,
  ciphertext     text not null,             -- AES-GCM z telefonu; baza nie zna klucza
  iv             text not null,
  source         text not null default 'manual' check (source in ('manual','checkin','blog')),
  checkin_id     uuid,
  sent_to_ai_at  timestamptz,               -- tylko gdy użytkownik sam kliknie „Zapytaj Asystenta”
  created_at     timestamptz not null default now(),
  foreign key (checkin_id, user_id) references app.daily_checkins (id, user_id)
    on delete set null (checkin_id)
);
create index on app.vault_entries (user_id, created_at desc);
create index on app.vault_entries (checkin_id);

create table app.good_moments (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default app.uid() references private.users(id) on delete cascade,
  text        bytea not null check (get_byte(text, 0) = 195),   -- SZYFROWANE: app.enc(tekst, 300)
  created_at  timestamptz not null default now()
);
create index on app.good_moments (user_id, created_at desc);


-- =====================================================================
--  7. SOS: bliskie osoby (max 3) — dane osób trzecich, więc szyfrowane
-- =====================================================================
create table app.trusted_contacts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default app.uid() references private.users(id) on delete cascade,
  name        bytea not null check (get_byte(name, 0) = 195),    -- SZYFROWANE: app.enc(imię, 30)
  phone       bytea not null check (get_byte(phone, 0) = 195),   -- SZYFROWANE: app.enc(tel, 20, '^\+?[0-9 ]{6,20}$')
  position    smallint not null check (position between 1 and 3),
  created_at  timestamptz not null default now(),
  unique (user_id, position)                -- unikalna pozycja 1–3 = najwyżej 3 osoby
);


-- =====================================================================
--  8. Myśl na dziś
-- =====================================================================
create table app.daily_quotes (
  id          serial primary key,
  text        text not null unique,
  show_on     date unique,                  -- konkretny dzień albo null (wtedy rotacja)
  active      boolean not null default true
);
create table app.saved_quotes (
  user_id     uuid not null default app.uid() references private.users(id) on delete cascade,
  quote_id    int  not null references app.daily_quotes(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, quote_id)
);


-- =====================================================================
--  10. Wnioski i podsumowania (pisze serwer jako releaf_service)
-- =====================================================================
create table app.insights (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references private.users(id) on delete cascade,
  kind          text not null check (kind in ('weekly_summary','weekday','sleep','helps','other')),
  title         text not null,              -- „Niedzielne wieczory bywają trudniejsze”
  summary       text not null,              -- jedno krótkie zdanie
  details       jsonb not null default '{}', -- { reasons: [...], tip: "...", chart: {...} }
  period_start  date not null,
  period_end    date not null,
  dismissed_at  timestamptz,                -- jedyna kolumna, którą może zmienić użytkownik
  created_at    timestamptz not null default now()
);
create index on app.insights (user_id, created_at desc);


-- =====================================================================
--  11. Blog (anonimowy, moderowany) — treści publiczne, więc nieszyfrowane
-- =====================================================================
create type app.mod_status as enum ('pending','published','rejected','crisis','removed');

create table app.posts (
  id             uuid primary key default gen_random_uuid(),
  author_id      uuid not null references private.users(id) on delete cascade,  -- NIGDY nie pokazujemy innym
  pseudonym      text not null,             -- „Cicha Paproć”
  title          text not null check (char_length(title) between 3 and 80),
  body           text not null check (char_length(body) between 10 and 1500),
  status         app.mod_status not null default 'pending',
  moderation     jsonb,                     -- wynik AI: { verdict, categories, scores, model }
  score          int not null default 0,    -- suma głosów (trigger)
  comment_count  int not null default 0,
  created_at     timestamptz not null default now()
);
create index on app.posts (author_id);
create index on app.posts (status, created_at desc);
create index on app.posts (status, score desc);

create table app.comments (
  id          uuid primary key default gen_random_uuid(),
  post_id     uuid not null references app.posts(id) on delete cascade,
  author_id   uuid not null references private.users(id) on delete cascade,
  pseudonym   text not null,
  body        text not null check (char_length(body) between 1 and 400),
  status      app.mod_status not null default 'pending',
  moderation  jsonb,
  created_at  timestamptz not null default now()
);
create index on app.comments (post_id, created_at);
create index on app.comments (author_id);

create table app.votes (
  post_id     uuid not null references app.posts(id) on delete cascade,
  user_id     uuid not null default app.uid() references private.users(id) on delete cascade,
  value       smallint not null check (value in (-1, 1)),
  created_at  timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index on app.votes (user_id);

create table app.reports (
  id           uuid primary key default gen_random_uuid(),
  reporter_id  uuid not null default app.uid() references private.users(id) on delete cascade,
  post_id      uuid references app.posts(id) on delete cascade,
  comment_id   uuid references app.comments(id) on delete cascade,
  reason       text check (char_length(reason) <= 500),
  status       text not null default 'open' check (status in ('open','resolved','dismissed')),
  created_at   timestamptz not null default now(),
  check ((post_id is null) <> (comment_id is null))
);

-- liczniki głosów i komentarzy (security definer: użytkownik nie ma UPDATE na posts)
create function private.refresh_post_counters() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  pid uuid;
begin
  if tg_op = 'DELETE' then pid := old.post_id; else pid := new.post_id; end if;
  update app.posts p set
    score         = coalesce((select sum(v.value) from app.votes v where v.post_id = pid), 0),
    comment_count = (select count(*) from app.comments c
                     where c.post_id = pid and c.status = 'published')
  where p.id = pid;
  return null;
end $$;
create trigger votes_counters after insert or update or delete on app.votes
  for each row execute function private.refresh_post_counters();
create trigger comments_counters after insert or update or delete on app.comments
  for each row execute function private.refresh_post_counters();

-- pomocnicze do polityk: czy wpis / komentarz jest opublikowany
create function private.is_published_post(pid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.posts p where p.id = pid and p.status = 'published');
$$;
create function private.is_published_comment(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.comments c
                 join app.posts p on p.id = c.post_id
                 where c.id = cid and c.status = 'published' and p.status = 'published');
$$;

-- Widoki bloga bez author_id (apka czyta bloga TYLKO stąd).
-- Działają z prawami właściciela, żeby było widać cudze OPUBLIKOWANE wpisy;
-- security_barrier: żaden filtr z zapytania nie podejrzy wpisów pending / crisis.
create view app.blog_posts with (security_barrier = true) as
  select id, pseudonym, title, body, score, comment_count, created_at,
         coalesce(author_id = (select app.uid()), false) as is_mine
  from app.posts
  where status = 'published' and (select app.uid()) is not null;

create view app.blog_comments with (security_barrier = true) as
  select c.id, c.post_id, c.pseudonym, c.body, c.created_at,
         coalesce(c.author_id = (select app.uid()), false) as is_mine
  from app.comments c
  join app.posts p on p.id = c.post_id
  where c.status = 'published' and p.status = 'published' and (select app.uid()) is not null;


-- =====================================================================
--  12. Asystent Wsparcia (P2) — limit 10 wiadomości dziennie
-- =====================================================================
create table app.assistant_messages (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references private.users(id) on delete cascade,
  role        text not null check (role in ('user','assistant')),
  content     bytea not null check (get_byte(content, 0) = 195),  -- SZYFROWANE: app.enc(tekst)
  created_at  timestamptz not null default now()
);
create index on app.assistant_messages (user_id, created_at desc);
-- limit liczy serwer (count z dzisiaj, role = 'user'); użytkownik nie kasuje wiadomości,
-- bo zerowałby sobie limit. Czat peer (P2): bez zapisu do bazy.


-- =====================================================================
--  UPRAWNIENIA (warstwa 1): kto jakie operacje może w ogóle wykonać
-- =====================================================================
grant select, update                 on app.profiles           to releaf_api; -- profil zakłada app.register
grant select, insert, update, delete on app.push_tokens        to releaf_api;
grant select, insert, update, delete on app.daily_checkins     to releaf_api;
grant select, insert, update, delete on app.vault_entries      to releaf_api;
grant select, insert, update, delete on app.good_moments       to releaf_api;
grant select, insert, update, delete on app.trusted_contacts   to releaf_api;
grant select                         on app.daily_quotes       to releaf_api;
grant select, insert, delete         on app.saved_quotes       to releaf_api;
grant select                         on app.insights           to releaf_api;
grant update (dismissed_at)          on app.insights           to releaf_api; -- tylko „ukryj wniosek”
grant select, delete                 on app.posts              to releaf_api; -- dodaje tylko serwer po moderacji
grant select, delete                 on app.comments           to releaf_api;
grant select, insert, update, delete on app.votes              to releaf_api;
grant insert                         on app.reports            to releaf_api;
grant select                         on app.assistant_messages to releaf_api;
grant select on app.herbarium, app.blog_posts, app.blog_comments to releaf_api;

grant execute on function app.uid(), app.enc(text, int, text), app.dec(bytea),
                          app.register(text, text, text), app.login(text, text),
                          app.logout(), app.delete_account(text)
  to releaf_api;
grant execute on function private.enc_key(),
                          private.is_published_post(uuid), private.is_published_comment(uuid)
  to releaf_api, releaf_service;

-- serwer: pełny dostęp do tabel aplikacji (bez kont i sesji), RLS go nie dotyczy
grant all on all tables in schema app to releaf_service;
grant usage, select on all sequences in schema app to releaf_service;
grant execute on function app.uid(), app.enc(text, int, text), app.dec(bytea) to releaf_service;


-- =====================================================================
--  RLS (warstwa 2): które wiersze — wyłącznie własne
--  (select app.uid()) liczy się raz na zapytanie, a nie raz na wiersz.
-- =====================================================================
alter table app.profiles           enable row level security;
alter table app.push_tokens        enable row level security;
alter table app.daily_checkins     enable row level security;
alter table app.vault_entries      enable row level security;
alter table app.good_moments       enable row level security;
alter table app.trusted_contacts   enable row level security;
alter table app.daily_quotes       enable row level security;
alter table app.saved_quotes       enable row level security;
alter table app.insights           enable row level security;
alter table app.posts              enable row level security;
alter table app.comments           enable row level security;
alter table app.votes              enable row level security;
alter table app.reports            enable row level security;
alter table app.assistant_messages enable row level security;
-- konta i sesje: RLS bez żadnej polityki = nikt poza właścicielem (i tak brak uprawnień)
alter table private.users          enable row level security;
alter table private.sessions       enable row level security;

-- „tylko moje” — pełny dostęp do własnych wierszy, zero dostępu do cudzych
do $$
declare t text;
begin
  foreach t in array array['push_tokens','daily_checkins','vault_entries','good_moments',
                           'trusted_contacts','saved_quotes'] loop
    execute format(
      'create policy own_all on app.%I for all to releaf_api
         using (user_id = (select app.uid()))
         with check (user_id = (select app.uid()))', t);
  end loop;
end $$;

-- profil: czytasz i edytujesz tylko swój
create policy own_select on app.profiles for select to releaf_api
  using (id = (select app.uid()));
create policy own_update on app.profiles for update to releaf_api
  using (id = (select app.uid())) with check (id = (select app.uid()));

-- wnioski: czytasz swoje i możesz je ukryć
create policy own_select on app.insights for select to releaf_api
  using (user_id = (select app.uid()));
create policy own_dismiss on app.insights for update to releaf_api
  using (user_id = (select app.uid())) with check (user_id = (select app.uid()));

-- asystent: czytasz tylko swoją rozmowę
create policy own_select on app.assistant_messages for select to releaf_api
  using (user_id = (select app.uid()));

-- myśli na dziś: wspólne, czyta każdy zalogowany
create policy read_active on app.daily_quotes for select to releaf_api
  using (active and (select app.uid()) is not null);

-- blog: autor widzi i usuwa tylko swoje; cudze opublikowane — przez widoki blog_*
create policy own_select on app.posts for select to releaf_api
  using (author_id = (select app.uid()));
create policy own_delete on app.posts for delete to releaf_api
  using (author_id = (select app.uid()));
create policy own_select on app.comments for select to releaf_api
  using (author_id = (select app.uid()));
create policy own_delete on app.comments for delete to releaf_api
  using (author_id = (select app.uid()));

-- głosy: widzisz swoje; głosujesz tylko na opublikowane
create policy own_select on app.votes for select to releaf_api
  using (user_id = (select app.uid()));
create policy own_insert on app.votes for insert to releaf_api
  with check (user_id = (select app.uid()) and private.is_published_post(post_id));
create policy own_update on app.votes for update to releaf_api
  using (user_id = (select app.uid()))
  with check (user_id = (select app.uid()) and private.is_published_post(post_id));
create policy own_delete on app.votes for delete to releaf_api
  using (user_id = (select app.uid()));

-- zgłoszenia: tylko dodawanie, tylko na opublikowane treści
create policy own_insert on app.reports for insert to releaf_api
  with check (reporter_id = (select app.uid())
              and (private.is_published_post(post_id) or private.is_published_comment(comment_id)));

reset role;


-- ====################################################################
--  KWESTIONARIUSZE SAMOPOCZUCIA (sam schemat, bez treści testów)
--   • słownik: questionnaires, questionnaire_options, questionnaire_questions,
--     questionnaire_bands — testy dodajecie insertami,
--   • zgody RODO art. 9: user_consents,
--   • wyniki: assessment_sessions + assessment_responses (SZYFROWANE),
--   • app.submit_assessment(test, odpowiedzi[]) — jedyna droga zapisu wyniku.
--  Gdy crisis_flag = true, aplikacja ZAWSZE pokazuje ekran pomocy:
--  116 111, 800 12 12 12, w zagrożeniu życia 112.
-- ====################################################################

set role releaf_owner;


-- =====================================================================
--  1. Słownik testów
-- =====================================================================
create table app.questionnaires (
  id                text primary key check (id ~ '^[a-z0-9_]{2,32}$'),   -- 'phq9'
  name              text not null,              -- pełna nazwa
  short_name        text not null,              -- nazwa w aplikacji
  category          text not null check (category in ('samopoczucie','nastroj','lek','stres','samoocena')),
  description       text not null,              -- jedno zdanie: o czym jest test
  instructions      text not null,              -- wstęp nad pytaniami
  version           text not null default '1',
  min_age           smallint check (min_age between 0 and 120),
  max_age           smallint check (max_age between 0 and 120),
  min_days_between  smallint not null default 7 check (min_days_between >= 0), -- jak często można powtarzać
  minutes           smallint,                   -- orientacyjny czas wypełnienia
  source            text,                       -- autorzy / pochodzenie
  license_note      text,                       -- warunki użycia
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  check (max_age is null or min_age is null or max_age >= min_age)
);

-- skala odpowiedzi (jedna na test): np. 0 „Wcale” … 3 „Niemal codziennie”
create table app.questionnaire_options (
  questionnaire_id  text not null references app.questionnaires(id) on delete cascade,
  value             smallint not null,
  label             text not null,
  sort_order        smallint not null,          -- kolejność wyświetlania
  primary key (questionnaire_id, value),
  unique (questionnaire_id, sort_order)
);

create table app.questionnaire_questions (
  id                 uuid primary key default gen_random_uuid(),
  questionnaire_id   text not null references app.questionnaires(id) on delete cascade,
  position           smallint not null check (position >= 1),
  question_text      text not null,
  is_reverse_scored  boolean not null default false,  -- pytania odwrócone (np. PSS-10: 4, 5, 7, 8)
  crisis_min_value   smallint,                        -- odpowiedź ≥ tej wartości → crisis_flag
  unique (questionnaire_id, position)
);

-- progi wyniku surowego → poziom + komunikat dla użytkownika
create table app.questionnaire_bands (
  questionnaire_id  text not null references app.questionnaires(id) on delete cascade,
  code              text not null,              -- 'minimal', 'mild', …
  min_score         smallint not null,
  max_score         smallint not null,
  label             text not null,              -- „Łagodne objawy”
  message           text not null,              -- co powiedzieć użytkownikowi
  is_alert          boolean not null default false, -- true → pokaż też, gdzie szukać pomocy
  primary key (questionnaire_id, code),
  check (max_score >= min_score)
);


-- =====================================================================
--  2. Zgody (RODO art. 9 — dane o zdrowiu)
--  Bez aktywnej zgody 'health_data' funkcja submit_assessment nie zapisze wyniku.
-- =====================================================================
create table app.user_consents (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default app.uid() references private.users(id) on delete cascade,
  consent_type     text not null check (consent_type in ('health_data')),
  consent_version  text not null check (char_length(consent_version) between 1 and 20), -- wersja treści zgody, np. '2026-12'
  given_at         timestamptz not null default now(),
  withdrawn_at     timestamptz,                 -- wycofanie zgody (wiersz zostaje jako dowód);
                                                -- po wycofaniu apka proponuje usunięcie zapisanych wyników
  check (withdrawn_at is null or withdrawn_at >= given_at)
);
-- najwyżej jedna aktywna zgoda danego typu na osobę
create unique index user_consents_one_active
  on app.user_consents (user_id, consent_type) where withdrawn_at is null;


-- =====================================================================
--  3. Wyniki
-- =====================================================================
create table app.assessment_sessions (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references private.users(id) on delete cascade,
  questionnaire_id  text not null references app.questionnaires(id),
  consent_id        uuid not null references app.user_consents(id),
  raw_score         smallint not null,          -- suma punktów (po odwróceniu pytań)
  scaled_score      numeric(5,2) not null,      -- 0–100 % maksimum (dla WHO-5 to oficjalny wynik)
  band_code         text not null,
  crisis_flag       boolean not null default false,  -- true → aplikacja ZAWSZE pokazuje pomoc
  taken_on          date not null default current_date,
  completed_at      timestamptz not null default now(),
  foreign key (questionnaire_id, band_code) references app.questionnaire_bands (questionnaire_id, code),
  unique (id, user_id)                          -- odpowiedzi mogą wskazać tylko sesję tej samej osoby
);
create index on app.assessment_sessions (user_id, completed_at desc);
create index on app.assessment_sessions (user_id, questionnaire_id, taken_on desc);
create index on app.assessment_sessions (consent_id);

create table app.assessment_responses (
  session_id   uuid not null,
  user_id      uuid not null,
  question_id  uuid not null references app.questionnaire_questions(id),
  answer       bytea not null check (get_byte(answer, 0) = 195),  -- SZYFROWANE: app.enc('2')
  primary key (session_id, question_id),
  foreign key (session_id, user_id) references app.assessment_sessions (id, user_id) on delete cascade
);
create index on app.assessment_responses (user_id);
create index on app.assessment_responses (question_id);

-- historia wyników z nazwami testów i opisem poziomu (RLS jak w tabelach)
create view app.my_assessments with (security_invoker = true) as
select s.id, s.questionnaire_id, q.short_name, q.category,
       s.raw_score, s.scaled_score, s.band_code, b.label as band_label, b.is_alert,
       s.crisis_flag, s.taken_on, s.completed_at
from app.assessment_sessions s
join app.questionnaires q on q.id = s.questionnaire_id
join app.questionnaire_bands b on b.questionnaire_id = s.questionnaire_id and b.code = s.band_code;


-- =====================================================================
--  4. Zapis wyniku: app.submit_assessment('phq9', '{0,1,2,0,1,0,0,0,0}')
--     Zwraca wynik, poziom, komunikat i flagi — gotowe do pokazania w aplikacji.
--     Backend ustawia wcześniej app.session i app.enc_key (jak wszędzie).
-- =====================================================================
create function app.submit_assessment(p_questionnaire text, p_answers smallint[])
returns table (session_id uuid, raw_score smallint, scaled_score numeric, band_code text,
               band_label text, band_message text, is_alert boolean, crisis_flag boolean)
language plpgsql security definer set search_path = pg_catalog, public as $$
#variable_conflict use_column
declare
  v_uid      uuid := app.uid();
  v_q        app.questionnaires;
  v_consent  uuid;
  v_last     date;
  v_birth    smallint;
  v_min      smallint;
  v_max      smallint;
  v_raw      int := 0;
  v_crisis   boolean := false;
  v_val      smallint;
  v_scaled   numeric(5,2);
  v_band     app.questionnaire_bands;
  v_session  uuid;
  r          record;
  v_count    int;
begin
  if v_uid is null then
    raise exception 'Brak zalogowanego konta' using errcode = '28000';
  end if;

  select * into v_q from app.questionnaires q where q.id = p_questionnaire and q.is_active;
  if not found then
    raise exception 'Nie ma takiego testu' using errcode = '22023';
  end if;

  -- zgoda na przetwarzanie danych o zdrowiu
  select c.id into v_consent from app.user_consents c
  where c.user_id = v_uid and c.consent_type = 'health_data' and c.withdrawn_at is null;
  if v_consent is null then
    raise exception 'Brak zgody na przetwarzanie danych o zdrowiu' using errcode = '42501',
      hint = 'Najpierw: insert into app.user_consents (consent_type, consent_version) values (''health_data'', ''<wersja>'')';
  end if;

  -- wiek (jeśli znamy rok urodzenia)
  select p.birth_year into v_birth from app.profiles p where p.id = v_uid;
  if v_birth is not null and v_q.min_age is not null
     and extract(year from current_date)::int - v_birth < v_q.min_age then
    raise exception 'Ten test jest od % lat', v_q.min_age using errcode = '22023';
  end if;

  -- odstęp między wypełnieniami
  select max(s.taken_on) into v_last from app.assessment_sessions s
  where s.user_id = v_uid and s.questionnaire_id = v_q.id;
  if v_last is not null and current_date < v_last + v_q.min_days_between then
    raise exception 'Ten test można wypełnić ponownie od %', to_char(v_last + v_q.min_days_between, 'DD.MM.YYYY')
      using errcode = '22023';
  end if;

  -- liczba i zakres odpowiedzi
  select count(*) into v_count from app.questionnaire_questions qq where qq.questionnaire_id = v_q.id;
  if coalesce(array_length(p_answers, 1), 0) <> v_count or array_lower(p_answers, 1) <> 1 then
    raise exception 'Test ma % pytań, a przyszło % odpowiedzi', v_count, coalesce(array_length(p_answers, 1), 0)
      using errcode = '22023';
  end if;
  select min(o.value), max(o.value) into v_min, v_max
  from app.questionnaire_options o where o.questionnaire_id = v_q.id;

  -- liczenie wyniku
  for r in select qq.position, qq.is_reverse_scored, qq.crisis_min_value
           from app.questionnaire_questions qq where qq.questionnaire_id = v_q.id order by qq.position loop
    v_val := p_answers[r.position];
    if v_val is null or not exists (select 1 from app.questionnaire_options o
                                    where o.questionnaire_id = v_q.id and o.value = v_val) then
      raise exception 'Nieprawidłowa odpowiedź na pytanie %', r.position using errcode = '22023';
    end if;
    v_raw := v_raw + case when r.is_reverse_scored then v_min + v_max - v_val else v_val end;
    if r.crisis_min_value is not null and v_val >= r.crisis_min_value then
      v_crisis := true;
    end if;
  end loop;

  v_scaled := round(100.0 * (v_raw - v_count * v_min) / (v_count * (v_max - v_min)), 2);

  select * into v_band from app.questionnaire_bands b
  where b.questionnaire_id = v_q.id and v_raw between b.min_score and b.max_score;
  if not found then
    raise exception 'Brak progu dla wyniku % w teście %', v_raw, v_q.id;   -- błąd w słowniku, nie u użytkownika
  end if;

  insert into app.assessment_sessions
    (user_id, questionnaire_id, consent_id, raw_score, scaled_score, band_code, crisis_flag)
  values (v_uid, v_q.id, v_consent, v_raw, v_scaled, v_band.code, v_crisis)
  returning id into v_session;

  -- odpowiedzi zapisujemy zaszyfrowane
  insert into app.assessment_responses (session_id, user_id, question_id, answer)
  select v_session, v_uid, qq.id, app.enc(p_answers[qq.position]::text)
  from app.questionnaire_questions qq where qq.questionnaire_id = v_q.id;

  return query select v_session, v_raw::smallint, v_scaled::numeric, v_band.code,
                      v_band.label, v_band.message, v_band.is_alert, v_crisis;
end $$;


-- =====================================================================
--  5. Uprawnienia i RLS
-- =====================================================================
grant select on app.questionnaires, app.questionnaire_options,
                app.questionnaire_questions, app.questionnaire_bands to releaf_api;
grant select                                  on app.user_consents        to releaf_api;
grant insert (consent_type, consent_version)  on app.user_consents        to releaf_api; -- given_at ustawia baza
grant update (withdrawn_at)                   on app.user_consents        to releaf_api; -- tylko wycofanie
grant select, delete                          on app.assessment_sessions  to releaf_api; -- zapis tylko przez submit_assessment
grant select                                  on app.assessment_responses to releaf_api;
grant select                                  on app.my_assessments       to releaf_api;
grant execute on function app.submit_assessment(text, smallint[]) to releaf_api;

grant all on app.questionnaires, app.questionnaire_options, app.questionnaire_questions,
             app.questionnaire_bands, app.user_consents, app.assessment_sessions,
             app.assessment_responses, app.my_assessments to releaf_service;

alter table app.questionnaires          enable row level security;
alter table app.questionnaire_options   enable row level security;
alter table app.questionnaire_questions enable row level security;
alter table app.questionnaire_bands     enable row level security;
alter table app.user_consents           enable row level security;
alter table app.assessment_sessions     enable row level security;
alter table app.assessment_responses    enable row level security;

-- słownik: czyta każdy zalogowany. Wyłączone testy też są widoczne, żeby
-- historia wyników nie znikała; listę do wypełnienia apka filtruje po is_active.
create policy read_logged_in on app.questionnaires for select to releaf_api
  using ((select app.uid()) is not null);
create policy read_logged_in on app.questionnaire_options for select to releaf_api
  using ((select app.uid()) is not null);
create policy read_logged_in on app.questionnaire_questions for select to releaf_api
  using ((select app.uid()) is not null);
create policy read_logged_in on app.questionnaire_bands for select to releaf_api
  using ((select app.uid()) is not null);

-- zgody: tylko swoje; dodać (od razu aktywną) i wycofać
create policy own_select on app.user_consents for select to releaf_api
  using (user_id = (select app.uid()));
create policy own_insert on app.user_consents for insert to releaf_api
  with check (user_id = (select app.uid()) and withdrawn_at is null);
create policy own_withdraw on app.user_consents for update to releaf_api
  using (user_id = (select app.uid()) and withdrawn_at is null)
  with check (user_id = (select app.uid()));

-- wyniki: tylko swoje; można je usunąć (odpowiedzi znikają razem z sesją)
create policy own_select on app.assessment_sessions for select to releaf_api
  using (user_id = (select app.uid()));
create policy own_delete on app.assessment_sessions for delete to releaf_api
  using (user_id = (select app.uid()));
create policy own_select on app.assessment_responses for select to releaf_api
  using (user_id = (select app.uid()));


reset role;


-- ---------------------------------------------------------------------
--  Kontrola: każda tabela ma rls_wlaczone = true
--  (private.users i private.sessions celowo mają 0 polityk = brak dostępu)
-- ---------------------------------------------------------------------
select n.nspname || '.' || c.relname                    as tabela,
       c.relrowsecurity                                 as rls_wlaczone,
       (select count(*) from pg_policies p
         where p.schemaname = n.nspname and p.tablename = c.relname) as polityki
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname in ('app', 'private') and c.relkind = 'r'
order by 1;
