-- =====================================================================
-- 봉투(BONGTOO) Supabase 스키마
-- Supabase 대시보드 → SQL Editor → New query → 전체 붙여넣기 → Run
-- 여러 번 실행해도 되도록 IF NOT EXISTS / OR REPLACE 로 작성했어요.
--
-- 만들어지는 것
--   1) profiles       : 회원 정보 (auth.users 와 1:1)
--   2) events         : 결혼식 행사 (회원 1명 → 여러 행사 가능)
--   3) guest_records  : 하객 접수 기록 (행사 1개 → 여러 하객)
--   4) 가입 트리거     : 회원가입하면 profiles + 기본 행사 1개 자동 생성
--   5) 접수 번호 트리거: 태블릿·관리자 1번~ / QR 웹 5001번~ 자동 부여
--   6) RLS 보안 정책   : 각 회원은 본인 행사 데이터만 조회·수정 가능
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1) profiles : 회원 정보
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,  -- auth.users 와 같은 ID
  name        text not null,                                                   -- 예: 김신랑
  phone       text,                                                            -- 연락처 (선택)
  created_at  timestamptz not null default now()
);
comment on table public.profiles is '회원(행사 관리자) 정보';


-- ---------------------------------------------------------------------
-- 2) events : 결혼식 행사
-- ---------------------------------------------------------------------
create table if not exists public.events (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references auth.users (id) on delete cascade,  -- 행사 주인 (회원 ID)
  groom_name     text not null default '',                                     -- 신랑 이름
  bride_name     text not null default '',                                     -- 신부 이름
  wedding_date   timestamptz,                                                  -- 예식 일시
  venue_name     text,                                                         -- 예식장 (선택)
  ticket_total   int not null default 0 check (ticket_total >= 0),             -- 총 식권 준비 수량
  last_kiosk_no  int not null default 0    check (last_kiosk_no < 5001),       -- 태블릿·관리자 번호 카운터 (1번~)
  last_qr_no     int not null default 5000,                                    -- QR 웹 번호 카운터 (5001번~)
  created_at     timestamptz not null default now()
);
create index if not exists idx_events_owner on public.events (owner_id);
comment on table public.events is '결혼식 행사 (회원별)';


-- ---------------------------------------------------------------------
-- 3) guest_records : 하객 접수 기록
-- ---------------------------------------------------------------------
create table if not exists public.guest_records (
  id                 bigint generated always as identity primary key,
  event_id           uuid not null references public.events (id) on delete cascade,
  receipt_no         int,                                   -- 접수 번호 (비워 두면 트리거가 자동 부여)
  guest_name         text not null,                         -- 하객 이름 또는 단체명
  affiliation        text not null,                         -- 소속 (예: 가천대 컴공 21학번)
  side               text not null check (side in ('신랑측', '신부측')),
  amount             int  not null check (amount > 0),      -- 축의금 (원)
  pay_method         text not null default 'CASH'  check (pay_method in ('CASH', 'TRANSFER')),            -- 현장 봉투 / 계좌이체
  entry_channel      text not null default 'KIOSK' check (entry_channel in ('QR_WEB', 'KIOSK', 'ADMIN')), -- QR 웹 / 태블릿 / 관리자
  ticket_count       int  not null default 0 check (ticket_count between 0 and 20),  -- 식권 지급 매수 (= 식사 인원)
  ticket_received    boolean not null default false,        -- 식권 수령 여부
  envelope_verified  boolean not null default false,        -- 봉투 대조 완료 여부
  created_at         timestamptz not null default now(),    -- 접수 시간
  unique (event_id, receipt_no),
  -- QR 웹은 5001번 이상, 태블릿·관리자는 5000번 이하 (번호만 봐도 경로가 보이게)
  constraint chk_receipt_range check (receipt_no is null or (entry_channel = 'QR_WEB') = (receipt_no >= 5001))
);
create index if not exists idx_guest_event on public.guest_records (event_id, created_at desc);
comment on table public.guest_records is '하객 접수 기록 (방명록 + 축의금 + 식권 + 봉투 대조)';


-- ---------------------------------------------------------------------
-- 4) 회원가입 트리거 : profiles + 기본 행사 1개 자동 생성
--    프론트에서 signUp 할 때 options.data.name 으로 보낸 이름을 사용해요.
--    (이메일 인증을 켜 둬도 가입 순간 DB에서 바로 만들어지므로 안전해요)
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer                 -- RLS와 상관없이 실행 (가입 직후엔 아직 로그인 전이라서)
set search_path = public
as $$
declare
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1));
begin
  insert into public.profiles (id, name, phone)
  values (new.id, v_name, nullif(new.raw_user_meta_data ->> 'phone', ''))
  on conflict (id) do nothing;

  insert into public.events (owner_id, groom_name, bride_name, wedding_date, ticket_total)
  values (new.id, v_name, '', null, 0);

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();


-- ---------------------------------------------------------------------
-- 5) 접수 번호 자동 부여 트리거
--    receipt_no 를 비워서 insert 하면
--      태블릿(KIOSK)·관리자(ADMIN) → 1, 2, 3 …
--      QR 웹(QR_WEB)               → 5001, 5002 …
--    행사 줄을 잠그고(for update) 번호를 올리므로 동시에 접수해도 번호가 겹치지 않아요.
-- ---------------------------------------------------------------------
create or replace function public.assign_receipt_no()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.receipt_no is not null then
    return new;
  end if;

  if new.entry_channel = 'QR_WEB' then
    update public.events set last_qr_no = last_qr_no + 1
     where id = new.event_id
     returning last_qr_no into new.receipt_no;
  else
    update public.events set last_kiosk_no = last_kiosk_no + 1
     where id = new.event_id
     returning last_kiosk_no into new.receipt_no;
  end if;

  if new.receipt_no is null then
    raise exception '행사를 찾을 수 없어요 (event_id=%)', new.event_id;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_assign_receipt_no on public.guest_records;
create trigger trg_assign_receipt_no
  before insert on public.guest_records
  for each row execute function public.assign_receipt_no();


-- ---------------------------------------------------------------------
-- 6) RLS (Row Level Security) : 본인 데이터만 보고 고칠 수 있게
--    auth.uid() = 지금 로그인한 회원의 ID
-- ---------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.events        enable row level security;
alter table public.guest_records enable row level security;

-- profiles: 내 프로필만 조회·수정
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (id = auth.uid());

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- events: 내 행사만 조회·추가·수정·삭제
drop policy if exists "events_select_own" on public.events;
create policy "events_select_own" on public.events
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists "events_insert_own" on public.events;
create policy "events_insert_own" on public.events
  for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "events_update_own" on public.events;
create policy "events_update_own" on public.events
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "events_delete_own" on public.events;
create policy "events_delete_own" on public.events
  for delete to authenticated using (owner_id = auth.uid());

-- guest_records: 내 행사에 속한 하객 기록만 조회·추가·수정·삭제
drop policy if exists "guests_select_own" on public.guest_records;
create policy "guests_select_own" on public.guest_records
  for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner_id = auth.uid()));

drop policy if exists "guests_insert_own" on public.guest_records;
create policy "guests_insert_own" on public.guest_records
  for insert to authenticated
  with check (exists (select 1 from public.events e where e.id = event_id and e.owner_id = auth.uid()));

drop policy if exists "guests_update_own" on public.guest_records;
create policy "guests_update_own" on public.guest_records
  for update to authenticated
  using      (exists (select 1 from public.events e where e.id = event_id and e.owner_id = auth.uid()))
  with check (exists (select 1 from public.events e where e.id = event_id and e.owner_id = auth.uid()));

drop policy if exists "guests_delete_own" on public.guest_records;
create policy "guests_delete_own" on public.guest_records
  for delete to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner_id = auth.uid()));

-- ※ 로그인하지 않은 하객(QR 웹)·태블릿이 직접 접수하는 기능은 이 정책으로는 막혀 있어요.
--   나중에 security definer 함수(RPC)로 "접수만 가능한" 통로를 따로 만들 예정이에요.
