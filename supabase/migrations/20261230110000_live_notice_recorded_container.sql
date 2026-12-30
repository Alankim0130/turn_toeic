-- 불라방 시작 알림 — 인강으로 표시된 속성반 학생도 그 안의 라이브 시간은 알린다 (2026-12-30 Alan — "쌤들이 방송을 켰을때 시간대에 잘 맞게
-- 안섞이도록 등급에 맞게 접근이 다 잘 맞게 되는지 점검부탁해" · "해결도 부탁해").
--
-- 2027년 1월 저녁 속성반(중급속성 · 실전속성 15:40~20:40)의 화목금 반은 저녁 시간(18:30 · 19:40)이 인강이라 반 전체가 인강(`recorded`)으로 표시된다.
-- 그런데 그 반이 품는 850 15:40~17:00 은 라이브다. 알림은 "배정된 반이 인강이면 뺀다"(`not es.recorded`)로 거르고 있어서, 이 학생들만
-- 850 방송이 켜져도 알림이 가지 않았다 (불라방 링크 · 다시보기는 제대로 열린다). 운영에서 본 것: 이 모양의 반은 이 둘뿐이고 아직 배정된 학생은 없다.
--
-- 고침: 그 조건을 뺀다. 인강 시간 반은 함수 맨 앞(`r.recorded`)에서 이미 돌아가므로 인강 학생에게 새로 가는 알림은 없다 —
-- 달라지는 것은 "인강으로 표시된 반이 라이브 시간 반을 품을 때" 하나다. 나머지는 20261105100000 그대로 (운영 정의와 글자까지 같은 것을 확인하고 옮겼다).

create or replace function private.notify_live_session(p_section_id bigint, p_date date, p_part int default 1)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  r      record;
  v_n    int;
  v_subj text;
begin
  select d.seq, s.time_block, s.recorded, s.subject, c.name as course_name
    into r
    from public.session_dates d
    join public.class_sections s on s.id = d.section_id
    join public.courses c on c.id = s.course_id
   where d.section_id = p_section_id and d.date = p_date;
  -- 그 날 회차가 없거나 인강 반이면 라이브가 없다
  if not found or r.recorded then
    return 0;
  end if;
  -- 본문의 과목 (20261015120000 — 120분 학생은 교시마다 RC 한 번 · LC 한 번 받는다): 두 교시 반은 그 교시 과목에 '교시' 를 붙인다, 시간 단위 반은 반의 과목
  v_subj := case when private.section_parts(p_section_id) = 2 then upper(private.part_subject(p_section_id, p_part)) || ' 교시' else upper(r.subject) end;

  -- 이미 보낸 (반, 날짜, 교시) 면 아무것도 넣지 않는다 — 크론·트리거가 여러 번 불러도 한 번만 간다
  insert into private.live_start_notices (section_id, class_date, part)
  values (p_section_id, p_date, p_part)
  on conflict (section_id, class_date, part) do nothing;
  if not found then
    return 0;
  end if;

  -- 이 시간 단위 반을 볼 수 있는 불라방 학생: 직접 배정 + 이 반을 품는 묶음 반·속성반 배정.
  -- 한 학생에게 한 번 (묶음 반과 시간 단위 반에 함께 배정돼 있어도).
  -- 인강인지는 **방송하는 이 시간 반**으로만 본다(맨 위 r.recorded). 배정된 반의 인강 표시로 거르지 않는다 (2026-12-30) —
  -- 저녁 속성반(15:40~20:40 화목금)은 저녁 시간 때문에 인강으로 표시되지만 품은 850 15:40 은 라이브다
  insert into public.student_messages (user_id, sender_id, sender_name, title, body, kind, related)
  select distinct on (e.student_id)
         e.student_id,
         null,
         '',   -- 사람이 보낸 것이 아니라 자동 알림이다. 화면은 이름이 비면 시각만 적는다
         left(r.course_name || ' 불라방이 시작됐어요', 80),
         left(concat_ws(' · ', r.time_block, r.seq || '회차', v_subj) || ' 방송이 시작됐어요. 불라방에서 바로 입장해 주세요.', 1000),
         'live_start',
         jsonb_build_object('sectionId', p_section_id, 'date', p_date, 'part', p_part)
    from public.enrollments e
    join public.enrollment_orders o on o.id = e.order_id
    join public.class_sections es on es.id = e.section_id
   where e.mode = 'live'
     and e.status = 'active'
     and o.status = 'active'
     and private.today_kst() between es.enrollment_opens_at and es.closes_at
     and (e.section_id = p_section_id or private.section_includes(e.section_id, p_section_id))
   order by e.student_id;
  get diagnostics v_n = row_count;

  update private.live_start_notices
     set recipients = v_n
   where section_id = p_section_id and class_date = p_date and part = p_part;

  return v_n;
end;
$$;
