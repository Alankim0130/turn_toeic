-- 저녁 시간을 품는 속성반 학생의 다시보기 — 일반 저녁반처럼 **오전 수업 녹화본** (2026-12-30 Alan —
-- "그렇지 그 반도 저녁 화목반은 온라인 수업이잖아?")
--
-- 1월 스파르타 15:40~20:40 반은 850 15:40 + 저녁 650(750) 18:30 · 19:40 을 품는다. 저녁 시간은 월수금 현장 · 화목금 인강이고,
-- 인강 학생에게는 다시보기가 수업 그 자체다 — 일반 저녁반 학생은 같은 과정 · 과목의 **가장 이른 낮 반**(10:00 · 11:10) 녹화본을 본다.
-- 그런데 속성반 학생은 다른 녹화본이 열렸다: `private.recorded_source_section` 이 속성반 **자신**의 낮 짝을 찾아
-- 같은 강좌의 더 이른 속성반(12:30~17:00)을 돌려주고, 권한 함수가 그 반이 품는 650(750) 12:30 · 13:40 + 850 15:40 녹화본을 열었다
-- (운영 DB 로 확인 — 같은 레벨 · 같은 과목 · 과정이라 내용은 같지만 일반 저녁반이 보는 영상과 다르고, 학생 화면(`getMyReplays`)이 찾는
--  오전 짝 10:00 · 11:10 녹화본은 정책이 막았다). 지금 그 반 학생은 없다 — 개강(1/4) 전에 맞춘다.
--
-- 바꾸는 것:
--   1. `private.recorded_source_section` — 낮 짝은 **점수보장반**(시간 반 · 묶음 반)에만 있다. 속성반 · 합반 · 2주완성은 수업 내용이 품는 시간 반에 있어
--      자신의 짝을 갖지 않는다 (`term_recorded_pairs` 에서도 빠진다 — 다시보기 등록 화면 · 학생 화면의 짝은 원래 시간 반 · 묶음 반 것만 쓴다).
--   2. `private.has_recorded_replay_access` — 내 반이 **품는 저녁 반**의 낮 짝(과 그 짝이 품는 반)도 연다. 점수보장반이 아닌 반에 배정된 줄에서만 본다 —
--      저녁 묶음 반은 지금처럼 자신의 짝(오전 묶음 → 두 시간)으로 열리고, 보통 학생의 권한 판정이 느려지지 않는다
--      (이 함수는 다시보기 · 회차 조회 정책이 줄마다 부른다 — `docs/rules/speed.md` 2026-12-28 다시보기 장애).
-- 그대로인 것: 불라방 링크 · 회차 · 품는 반의 다시보기(`has_section_access`), 일반 저녁반 · 저녁 묶음 반의 짝, 낮 속성반 · 합반 · 2주완성.

create or replace function private.recorded_source_section(p_section_id bigint)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select m.id
    from public.class_sections e
    join public.courses ec on ec.id = e.course_id
    join public.class_sections m
      on m.term_id = e.term_id
     and m.course_id = e.course_id
     and m.track = e.track
     and m.id <> e.id
     and not m.recorded
   where e.id = p_section_id
     -- 낮 짝은 점수보장반에만 — 속성반 · 합반 · 2주완성은 품는 시간 반의 짝을 따른다 (has_recorded_replay_access)
     and ec.program = 'score'
     and private.is_evening_section(e.id)
     and not private.is_evening_section(m.id)
     and m.book_set is not distinct from e.book_set
     and m.subject is not distinct from e.subject
     and private.is_package_section(m.id) = private.is_package_section(e.id)
   order by m.time_block
   limit 1
$$;

create or replace function private.has_recorded_replay_access(p_section_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.user_role() in ('student', 'instructor', 'admin', 'assistant')
     and exists (
       select 1
         from public.enrollments en
         join public.enrollment_orders o on o.id = en.order_id
         join public.class_sections s on s.id = en.section_id
         join public.courses sc on sc.id = s.course_id
        where en.student_id = (select auth.uid())
          and en.status = 'active'
          and o.status = 'active'
          and private.today_kst() between s.enrollment_opens_at and s.closes_at
          and (
            -- 내 저녁 반의 낮 짝, 그 짝이 묶음 반이면 안의 시간 반까지
            private.recorded_source_section(s.id) = p_section_id
            or private.section_includes(private.recorded_source_section(s.id), p_section_id)
            -- 내 반(속성반 · 합반 · 2주완성)이 품는 저녁 반의 낮 짝 — 일반 저녁반 학생과 같은 녹화본 (2026-12-30)
            or (
              sc.program <> 'score'
              and exists (
                select 1
                  from public.class_sections c
                 where c.term_id = s.term_id
                   and c.track = s.track
                   and c.id <> s.id
                   and private.is_evening_section(c.id)
                   and private.section_includes(s.id, c.id)
                   and (
                     private.recorded_source_section(c.id) = p_section_id
                     or private.section_includes(private.recorded_source_section(c.id), p_section_id)
                   )
              )
            )
          )
     )
$$;
