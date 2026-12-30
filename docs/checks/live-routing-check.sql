-- 불라방 · 다시보기가 레벨 · 시간대에 맞게 가는지 점검 (2026-12-30 Alan — "쌤들이 방송을 켰을때 시간대에 잘 맞게 안섞이도록 등급에 맞게 접근이 다 잘 맞게 되는지 점검부탁해")
--
-- 쓰는 법: Supabase → SQL Editor 에 아래 쿼리를 **하나씩** 붙여 넣고 Run. 셋 다 **읽기만** 한다 (아무것도 바꾸지 않는다).
-- 학생 정보는 나오지 않는다 — 반 · 시간 · 과목 · 선생님 이름만. 다른 달을 볼 때는 `t.year = … and t.month = …` 만 고친다.
--
-- 방송이 반에 들어가는 규칙 (docs/rules/d1-live.md): 선생님이 유튜브 방송을 켜면, 그 시각 ±10분에 시작하는 1시간 반 중
-- **담당 선생님(반의 과목으로 정해진다)이 그 채널 주인인 반**에 링크가 들어간다. 그래서 같은 선생님이 같은 시간에 두 반(예: 650 · 750 둘 다 RC)으로
-- 잡혀 있으면 한 방송이 두 레벨에 같이 들어가고 알림도 두 레벨에 간다. 묶음 · 속성반 · 합반 · 2주완성 학생은 품는 1시간 반의 방송을 받는다(③).

-- ① 문제만 — 결과가 비어 있으면 문제가 없다
with sec as (
  select s.*, c.name as course, c.program, c.target_score as lvl,
         (c.program = 'score' and not private.is_package_section(s.id)) as hour
    from public.class_sections s
    join public.courses c on c.id = s.course_id
    join public.terms t on t.id = s.term_id
   where t.year = 2027 and t.month = 1   -- ← 볼 달 and s.status <> 'draft'
)
select '1. 같은 선생님이 같은 시간에 두 반 (방송이 두 반에 함께 들어감)' as check_item,
       a.course || ' ' || a.track || ' ' || a.time_block || '  /  ' || b.course || ' ' || b.track || ' ' || b.time_block || '  — ' || coalesce(p.name, '?') as detail
  from sec a
  join sec b on a.hour and b.hour and not a.recorded and not b.recorded and a.track = b.track and a.id < b.id
            and a.instructor_id = b.instructor_id and private.time_blocks_overlap(a.time_block, b.time_block)
  left join public.profiles p on p.id = a.instructor_id
union all
select '2. 담당 선생님이 없는 1시간 반 (방송이 저절로 안 들어감)', course || ' ' || track || ' ' || time_block || '  과목 ' || coalesce(upper(subject), '없음')
  from sec where hour and not recorded and instructor_id is null
union all
select '3. 유튜브 채널을 연결하지 않은 선생님', coalesce(p.name, '?') || ' (1월 반 ' || count(*) || '개)'
  from sec join public.profiles p on p.id = sec.instructor_id
 where hour and not recorded
   and not exists (select 1 from public.youtube_channels y where y.user_id = sec.instructor_id)
 group by p.name
union all
select '4. 다시보기가 꺼진 낮 반', course || ' ' || track || ' ' || time_block
  from sec where hour and not recorded and not live_to_replay and not private.is_evening_section(id)
union all
select '5. 품는 시간이 하나도 없는 속성반 · 합반 · 2주완성', course || ' ' || track || ' ' || time_block
  from sec s
 where s.program <> 'score'
   and not exists (select 1 from sec c where c.id <> s.id and c.track = s.track and private.section_includes(s.id, c.id))
union all
select '6. 다시보기를 볼 낮 짝이 없는 저녁 반', course || ' ' || track || ' ' || time_block
  from sec where program = 'score' and private.is_evening_section(id) and private.recorded_source_section(id) is null
order by 1, 2;

-- ② 시간마다 누가 어느 레벨을 가르치나 — 같은 줄에 같은 선생님이 두 번 나오면 안 된다 (①-1 과 같은 문제)
select case s.track when 'mwf' then '월수금' else '화목금' end as day,
       s.time_block as time,
       string_agg(c.target_score || ' ' || coalesce(upper(s.subject), '-') || ' ' || coalesce(p.name, '담당없음')
                  || case when s.recorded then ' (인강)' else '' end, '   |   ' order by c.target_score) as classes
  from public.class_sections s
  join public.courses c on c.id = s.course_id
  join public.terms t on t.id = s.term_id
  left join public.profiles p on p.id = s.instructor_id
 where t.year = 2027 and t.month = 1   -- ← 볼 달 and s.status <> 'draft'
   and c.program = 'score' and not private.is_package_section(s.id)
 group by s.track, s.time_block
 order by s.track, s.time_block;

-- ③ 묶음 · 속성반 · 합반 · 2주완성 학생이 어느 시간의 방송 · 다시보기를 받나
--    합반(650+750)은 정오 전 650 · 정오부터 750, 중급속성은 650 + 850, 실전속성은 750 + 850, 묶음은 자기 레벨의 두 시간
select c.name as class, case s.track when 'mwf' then '월수금' else '화목금' end as day, s.time_block as time,
       string_agg(cc.target_score || ' ' || ch.time_block || coalesce(' ' || upper(ch.subject), ''), ',  ' order by ch.time_block, cc.target_score) as opens
  from public.class_sections s
  join public.courses c on c.id = s.course_id
  join public.terms t on t.id = s.term_id
  join public.class_sections ch on ch.term_id = s.term_id and ch.track = s.track and ch.id <> s.id and private.section_includes(s.id, ch.id)
  join public.courses cc on cc.id = ch.course_id
 where t.year = 2027 and t.month = 1   -- ← 볼 달 and s.status <> 'draft'
 group by c.name, c.target_score, c.program, s.track, s.time_block
 order by c.program, c.target_score, s.time_block, s.track;
