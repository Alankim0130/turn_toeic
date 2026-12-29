-- 두 달 지난 다시보기 링크를 지운다 (2026-12-29 Alan — "다시보기 링크 어제 많이 쌓여서 쫌 느려졌잖아? 이거 두달이 지나면 그냥 다 없애도 될 것 같아").
--
-- 2026-12-28 다시보기 장애(`docs/rules/speed.md`)는 녹화본 표 전체를 정책으로 거르던 조회 때문이었다 — 조회는 고쳤지만(내 반 회차 id 로만 묻는다)
-- 표가 9월부터 계속 쌓이면 관리자 화면 · 정책 비용도 같이 는다. 그래서 **수업일이 두 달 지난 회차**의
--   - 다시보기(`replays` — 유튜브 주소 줄. 영상은 유튜브 채널에 그대로 있다)와
--   - 불라방 링크(`session_live_links` — 지난 회차 입장 링크. 학생 화면은 오늘부터의 링크만 읽는다)
-- 를 지운다. 학생은 이미 볼 수 없는 줄이다 — 다시보기는 내 반 개강일 ~ 종강일에만 열리고(`replayTerms`, 반은 한 달) 두 달 전 반은 끝났다.
-- 지운 다시보기가 다시 생기지 않는다: 자동으로 올리는 `promote_live_replays` 는 아직 올리지 않은(promoted_at 이 빈) 링크만 보고, 지난 회차 링크도 함께 지운다.
--
-- 기준은 한국 날짜로 두 달 전 같은 날 — 12/29 에는 10/29 전 수업일의 줄이 지워진다. 배포하면 한 번 바로 돌고, 그 뒤 매일 04:20(한국)에 돈다.

create or replace function private.prune_old_replays()
returns table (replays_deleted integer, live_links_deleted integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cutoff date := ((now() at time zone 'Asia/Seoul')::date - interval '2 months')::date;
  v_replays integer;
  v_links integer;
begin
  delete from public.replays r
   using public.session_dates d
   where d.id = r.session_date_id
     and d.date < v_cutoff;
  get diagnostics v_replays = row_count;

  delete from public.session_live_links l
   using public.session_dates d
   where d.id = l.session_date_id
     and d.date < v_cutoff;
  get diagnostics v_links = row_count;

  return query select v_replays, v_links;
end;
$$;

comment on function private.prune_old_replays() is
  '수업일이 두 달 지난 회차의 다시보기 · 불라방 링크를 지운다 (2026-12-29 Alan "두달이 지나면 그냥 다 없애도"). 크론 prune-old-replays 가 매일 부른다';

revoke all on function private.prune_old_replays() from public, anon, authenticated;

-- 지금 쌓인 것을 한 번 지운다
select * from private.prune_old_replays();

do $$
declare
  r record;
begin
  for r in select jobid from cron.job where jobname = 'prune-old-replays' loop
    perform cron.unschedule(r.jobid);
  end loop;
end;
$$;

-- 매일 19:20 UTC = 04:20 한국 시간
select cron.schedule('prune-old-replays', '20 19 * * *', $$ select * from private.prune_old_replays() $$);
