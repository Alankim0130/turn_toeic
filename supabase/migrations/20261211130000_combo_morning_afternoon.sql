-- 합반 속성반(650+750)은 오전 650 · 오후 750 (2026-12-11 Alan — "오전은 650, 오후는 750 이야").
--
-- 20261124100000 은 합반을 스파르타와 같은 갈래로 두어, 시간이 겹치는 650 · 750 시간 단위 반을 **시간마다 둘 다** 열었다.
-- 1월은 650 · 750 이 같은 시각(10:00 · 11:10 · 12:30 · 13:40)이라 10:00~14:40 합반 학생에게 반이 여덟 개 열렸고 —
-- 불라방 카드 · 시작 알림(휴대폰 푸시 포함)이 같은 시각에 둘씩, 다시보기가 하루 여덟 개, 내 시간표의 "함께 듣는 시간" 이 여덟 줄이었다 (2026-12-11 1월 등록 점검).
-- 이제 **정오 전에 시작하는 시간은 자기 레벨(target_score = 650), 정오부터는 함께 듣는 레벨(includes_levels = {750})** 만 연다.
-- 숫자를 적지 않고 강좌 칸(target_score · includes_levels)을 읽는다 (작업 원칙 4). 스파르타 갈래 · 묶음 · 2주완성은 그대로.
-- 앱은 품는 관계를 `term_section_includes` 로 받으므로(불라방 · 다시보기 · 숙제 · LC 음원 · 수업자료 · 교재 · 명단) 이 함수 하나로 다 따라간다.
-- 교재도 품은 시간의 과목 × 과정이라(평달 규칙, 2026-12-08) 오전 650 두 시간 + 오후 750 두 시간의 책이 된다.

create or replace function private.section_includes(p_parent bigint, p_child bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.class_sections p
    join public.courses pc on pc.id = p.course_id
    join public.class_sections c on c.id = p_child
    join public.courses cc on cc.id = c.course_id
    where p.id = p_parent
      and c.id <> p.id
      and c.term_id = p.term_id
      and c.track = p.track
      and (
        -- 묶음 반(120분 · 140분): 같은 강좌에서 시간이 안에 들어오는 반
        (pc.program = 'score' and cc.id = pc.id and private.time_block_contains(p.time_block, c.time_block))
        or
        -- 속성반(스파르타): 포함 레벨(자기 레벨 + includes_levels)의 점수보장반 중 시간이 겹치는 시간 단위 반.
        -- 묶음 반은 건너뛴다 — 내용은 시간 단위 반에 있고, 190분 스파르타가 850 140분 묶음까지 열면 안 된다
        (pc.program = 'sparta' and cc.program = 'score'
          and cc.target_score = any (pc.includes_levels || pc.target_score)
          and private.time_blocks_overlap(p.time_block, c.time_block)
          and not private.is_package_section(c.id))
        or
        -- 합반 속성반(combo, 2026-11-24 → 2026-12-11 Alan "오전은 650, 오후는 750"): 시간이 겹치는 점수보장반 시간 단위 반 중
        -- **정오 전에 시작하는 시간은 자기 레벨(650), 정오부터 시작하는 시간은 함께 듣는 레벨(includes_levels — 750)** 만.
        -- 그전에는 두 레벨을 시간마다 다 열어(1월은 650 · 750 이 같은 시각) 불라방 카드 · 시작 알림 · 다시보기가 같은 시각에 둘씩 왔다
        (pc.program = 'combo' and cc.program = 'score'
          and private.time_blocks_overlap(p.time_block, c.time_block)
          and not private.is_package_section(c.id)
          and case when private.time_block_start(c.time_block) < time '12:00'
                   then cc.target_score = pc.target_score
                   else cc.target_score = any (pc.includes_levels) end)
        or
        -- 2주완성(2026-10-05): 같은 레벨 점수보장반 중 시간이 안에 들거나 **같은** 반 — 평달은 850 12:30~15:00 → 12:30~13:40 · 13:50~15:00,
        -- 방학달은 850 통짜 반 그 자체 (예: 12:30~14:40 → 12:30~14:40). 묶음 반은 건너뛴다 — 내용은 시간 단위 반에 있다.
        -- 앞 절반에서 닫히는 것은 2주완성 반 자체의 종강일이 한다
        (pc.program = 'twoweek' and cc.program = 'score'
          and cc.target_score = pc.target_score
          and (p.time_block = c.time_block or private.time_block_contains(p.time_block, c.time_block))
          and not private.is_package_section(c.id))
      )
  )
$$;
