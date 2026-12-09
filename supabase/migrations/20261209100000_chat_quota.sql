-- 수업 도우미 챗봇의 하루 질문 수 (2026-12-09 Alan — "홈페이지에 간단한 챗봇을 만들 수 있을까? … 방문자도 함께", Claude Haiku 5.5)
--
-- 방문자도 쓰므로 비용 상한이 필요하다: 사람(로그인한 계정 · 방문자 IP 를 가린 값)마다 하루 몇 번, 사이트 전체 하루 몇 번.
-- 값은 앱이 넘긴다(`src/lib/chat-bot.ts` CHAT_LIMIT_*). 대화 글은 저장하지 않는다 — 여기에는 세는 열쇠와 수만 있다.
-- 표는 private 스키마라 API 로 열리지 않고, 함수는 서버(service_role)만 부른다. 이틀 지난 줄은 부를 때마다 지운다.

create table if not exists private.chat_quota (
  key   text not null check (char_length(key) between 1 and 100),
  day   date not null,
  count int  not null default 0,
  primary key (key, day)
);

alter table private.chat_quota enable row level security;
revoke all on private.chat_quota from public, anon, authenticated;

-- 한 번 묻기 — 사이트 전체 · 그 열쇠의 오늘 수를 하나씩 올리고, 둘 다 한도 안이면 true.
-- 한도를 넘은 뒤에는 수를 더 올리지 않는다 (막힌 질문이 다음 사람 몫을 먹지 않게)
create or replace function public.take_chat_quota(p_key text, p_limit int, p_global_limit int)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day   date := private.today_kst();
  v_all   int;
  v_mine  int;
begin
  if p_key is null or char_length(p_key) not between 1 and 100 or p_key = '__all__' or p_limit < 1 or p_global_limit < 1 then
    return false;
  end if;

  delete from private.chat_quota where day < v_day - 1;

  select c.count into v_all from private.chat_quota c where c.key = '__all__' and c.day = v_day;
  select c.count into v_mine from private.chat_quota c where c.key = p_key and c.day = v_day;
  if coalesce(v_all, 0) >= p_global_limit or coalesce(v_mine, 0) >= p_limit then
    return false;
  end if;

  insert into private.chat_quota (key, day, count) values ('__all__', v_day, 1), (p_key, v_day, 1)
  on conflict (key, day) do update set count = private.chat_quota.count + 1;
  return true;
end;
$$;

revoke all on function public.take_chat_quota(text, int, int) from public, anon, authenticated;
grant execute on function public.take_chat_quota(text, int, int) to service_role;
