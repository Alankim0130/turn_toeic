-- 2027년 1월 속성반 — 수강증의 괄호 짝대로 배정과 교재주문을 바로잡는다 (2026-12-30 Alan — 불라방 교재를 보내려다
-- "스파르타 반 책이 잘못 되있어서요 … 650 스파르타는 650 rc, lc A,B + 750 rc, lc A,B (8권) · 750 스파르타는 650 4권 + 850 2권 ·
-- 850 스파르타는 750 4권 + 850 2권 이렇게 다 맞춰줘")
--
-- 까닭: 1월(방학달) 수강증은 과정 이름이 평달과 다르다. 쌤들이 부르는 이름(= 수강증의 목표 숫자)과 듣는 반은
--   650 스파르타 = `650 목표 · 중급속성 · 프리미어반 (650+750)` → 650반 + 750반  = 사이트 `스파르타 650+750 속성반`(combo)
--   750 스파르타 = `750 목표 · 실전속성 · 프리미어반 (650+850)` → 650반 + 850반  = 사이트 `스파르타 650+ 중급속성`(sparta 650)
--   850 스파르타 = `850 목표 · … · 프리미어반 (750+850)`      → 750반 + 850반  = 사이트 `스파르타 750+ 실전속성`(sparta 750)
-- 인데, 자동 대조가 이름(실전속성 = 750)으로 맞춰 `750 목표 (650+850)` 수강증을 사이트의 750 실전속성(750+850) 반에 붙였다.
-- 교재는 배정된 반이 품는 시간의 과목 × 과정이라(`booksForSections`) 그 학생 주문에 650 책 대신 750 책이 들어갔고,
-- 그대로 개강(1/4)하면 불라방 · 다시보기 · 숙제 · LC 음원도 750반 것이 열린다. 앞으로 오는 수강증은 앱이 괄호 짝으로 맞춘다
-- (`matchSections` 의 `spartaPair`) — 여기서는 **이미 배정된 1월 학생**과 **이미 들어온 1월 교재주문**을 고친다.
--
-- **운영 DB 를 이 작업 환경에서 못 보므로 근거가 있을 때만, 되돌릴 수 있는 만큼만** 고친다. 부분마다 따로 되돌리고 배포를 막지 않는다.
--
-- 1. 배정 — 1월 속성반(program sparta)에 배정된 등록 중 **그 등록을 만든 수강증**이 말하는 반과 다른 것을 같은 트랙 · 같은 시간의 맞는 속성반으로 옮긴다.
--    근거는 (1) 수강증 원문(`ocr_raw.text`)의 괄호 짝 `650+850` · `750+850` (둘 다 있으면 모른다), 없으면 (2) 판독한 목표 숫자 —
--    1월은 750 목표 = 650+850, 850 목표 = 750+850 (쌤들 답). 수강증이 없는 배정 · 속성반으로 읽히지 않은 수강증 · 650 목표는 건드리지 않는다.
--    맞는 반(공개된 반)이 정확히 하나일 때만, 이미 그 반에 배정이 없을 때만. 옮기는 것은 관리자 화면의 `배정 수정` 과 같은 한 줄이다
--    (등록 기간은 트리거 `enrollments_order_window` 가 다시 맞춘다).
-- 2. 교재주문 — 1월 속성반(스파르타 · 합반) 불라방 학생의 **배송 전** 주문(금액확인 전 · 배송 대기)을 지금 반의 교재로 바꾼다.
--    학생 주문 화면과 같은 계산이다: 배정된 반이 품는 반(`term_section_includes`, 비공개 반 빼고 — 없으면 그 반 자신)의 레벨 × 과목 × 과정마다 쓰는 중인 교재.
--    **교재의 가격 · 입금 계좌가 예전 주문과 똑같이 짝지어질 때만** 바꾼다(750 책 4권 → 650 책 4권처럼 권수 · 금액이 같은 경우) —
--    금액이 달라지는 주문, 교재를 정하지 못한 반(시간표의 과목 · 과정이 빔), 등록 안 된 교재가 있는 주문은 그대로 둔다(사람이 본다).
--    이미 보낸 주문(배송완료) · 취소한 주문도 그대로다.

do $jan_sparta$
declare
  v_term    bigint;
  r         record;
  o         record;
  v_has650  boolean;
  v_has750  boolean;
  v_base    int;
  v_target  bigint;
  v_count   int;
  v_moved   int := 0;
  v_kept    int := 0;
  v_fixed   int := 0;
  v_left    int := 0;
  v_default bigint;
  v_secs    bigint[];
  v_bad     boolean;
  v_missing boolean;
  v_items   jsonb;
  v_n       int;
  v_old_ids jsonb;
  v_new_ids jsonb;
  v_old_pay jsonb;
  v_new_pay jsonb;
begin
  select t.id into v_term from public.terms t where t.year = 2027 and t.month = 1;
  if v_term is null then
    raise notice '2027년 1월 기수가 없어 건너뜀';
    return;
  end if;

  -- ─── 1. 배정 ─────────────────────────────────────────────────────────────
  begin
    for r in
      select e.id as enrollment_id, e.student_id, e.section_id, s.track, s.time_block, c.target_score as cur_level,
             regexp_replace(coalesce(v.ocr_raw ->> 'text', ''), '\s+', '', 'g') as compact,
             v.parsed ->> 'program' as program,
             v.parsed ->> 'level' as level,
             case when jsonb_typeof(v.parsed -> 'levels') = 'array' then jsonb_array_length(v.parsed -> 'levels') else 0 end as level_count
        from public.enrollments e
        join public.class_sections s on s.id = e.section_id
        join public.courses c on c.id = s.course_id
        join public.enrollment_orders ord on ord.id = e.order_id
        join public.enrollment_verifications v on v.id = ord.verification_id
       where s.term_id = v_term
         and c.program = 'sparta'
         and e.status = 'active'
       order by e.id
    loop
      -- 괄호 짝 (앱 `parseSpartaPair` 와 같은 꼴 — 금액 · 시각에 붙은 숫자는 아니다)
      v_has650 := r.compact ~ '(^|[^0-9,:])650[+＋]850($|[^0-9,:])';
      v_has750 := r.compact ~ '(^|[^0-9,:])750[+＋]850($|[^0-9,:])';
      v_base := case
        when v_has650 and v_has750 then null
        when v_has650 then 650
        when v_has750 then 750
        -- 짝을 못 읽은 속성반 수강증 — 1월은 750 목표 = 650+850 · 850 목표 = 750+850 (목표 숫자가 하나로 읽혔을 때만)
        when r.program = 'sparta' and r.level_count <= 1 and r.level = '750' then 650
        when r.program = 'sparta' and r.level_count <= 1 and r.level = '850' then 750
        else null
      end;
      if v_base is null or v_base = r.cur_level then
        v_kept := v_kept + 1;
        continue;
      end if;

      select count(*), min(s2.id)
        into v_count, v_target
        from public.class_sections s2
        join public.courses c2 on c2.id = s2.course_id
       where s2.term_id = v_term
         and c2.program = 'sparta'
         and c2.target_score = v_base
         and s2.track = r.track
         and s2.time_block is not distinct from r.time_block
         and s2.status <> 'draft';
      if v_count <> 1 then
        raise notice '배정 % — % 속성반 % % 반이 %개라 옮기지 않음', r.enrollment_id, v_base, r.track, r.time_block, v_count;
        v_kept := v_kept + 1;
        continue;
      end if;
      if exists (select 1 from public.enrollments x where x.student_id = r.student_id and x.section_id = v_target) then
        raise notice '배정 % — 이미 맞는 반(%)에 배정이 있어 옮기지 않음', r.enrollment_id, v_target;
        v_kept := v_kept + 1;
        continue;
      end if;

      update public.enrollments set section_id = v_target where id = r.enrollment_id;
      v_moved := v_moved + 1;
    end loop;
    raise notice '1월 속성반 배정: %건 옮김 · %건 그대로', v_moved, v_kept;
  exception when others then
    raise notice '1월 속성반 배정을 바로잡지 못함: % (%)', sqlerrm, sqlstate;
  end;

  -- ─── 2. 교재주문 ─────────────────────────────────────────────────────────
  begin
    -- 기본 계좌 (create_textbook_order 와 같은 규칙 — 설정의 계좌가 쓰는 중이면 그것, 아니면 쓰는 중인 첫 계좌)
    select s.default_account_id into v_default from public.textbook_settings s where s.id;
    if v_default is null or not exists (select 1 from public.textbook_accounts a where a.id = v_default and a.active) then
      select a.id into v_default from public.textbook_accounts a where a.active order by a.sort_order, a.id limit 1;
    end if;

    for o in
      select t.id, t.user_id, t.items
        from public.textbook_orders t
       where t.term_id = v_term
         and t.status in ('requested', 'confirmed')
         and exists (
           select 1
             from public.enrollments e
             join public.enrollment_orders ord on ord.id = e.order_id
             join public.class_sections s on s.id = e.section_id
             join public.courses c on c.id = s.course_id
            where e.student_id = t.user_id
              and e.mode = 'live'
              and e.status = 'active'
              and ord.status in ('preliminary', 'active')
              and s.term_id = v_term
              and c.program in ('sparta', 'combo')
         )
       order by t.id
    loop
      -- 그 달 불라방 배정 전부 (create_textbook_order 와 같은 조건 · 같은 순서 — 월수금 먼저)
      select coalesce(array_agg(e.section_id order by (s.track = 'mwf') desc, s.id), '{}')
        into v_secs
        from public.enrollments e
        join public.enrollment_orders ord on ord.id = e.order_id
        join public.class_sections s on s.id = e.section_id
       where e.student_id = o.user_id
         and e.mode = 'live'
         and e.status = 'active'
         and ord.status in ('preliminary', 'active')
         and s.term_id = v_term;

      -- 내 반 교재 자리 = 배정된 반이 품는 반(없으면 그 반 자신)의 레벨 × 과목 × 과정 (`booksForSections`)
      with leaves as (
        select coalesce(inc.included_id, d.id) as leaf
          from unnest(v_secs) as d(id)
          left join (
            select i.section_id, i.included_id
              from public.term_section_includes(v_term) i
              join public.class_sections c on c.id = i.included_id and c.status <> 'draft'
          ) inc on inc.section_id = d.id
      ),
      keys as (
        select distinct c.target_score as level, s.subject, s.book_set,
               (c.target_score is null or s.subject is null or s.book_set is null
                or s.subject not in ('lc', 'rc') or s.book_set not in ('A', 'B')) as bad
          from leaves l
          join public.class_sections s on s.id = l.leaf
          join public.courses c on c.id = s.course_id
      ),
      picked as (
        select distinct i.id, i.name, i.price, i.sort_order,
               case when a.active then i.account_id else v_default end as account_id
          from keys k
          join public.textbook_items i
            on i.active and i.level = k.level and i.subject = k.subject and i.book_set = k.book_set
          left join public.textbook_accounts a on a.id = i.account_id
         where not k.bad
      )
      select
        coalesce((select bool_or(k.bad) from keys k), true),
        exists (
          select 1 from keys k
           where not k.bad
             and not exists (select 1 from public.textbook_items i
                              where i.active and i.level = k.level and i.subject = k.subject and i.book_set = k.book_set)
        ),
        coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'price', p.price, 'account_id', p.account_id)
                                   order by p.sort_order, p.id) from picked p), '[]'::jsonb),
        (select count(*) from picked)
        into v_bad, v_missing, v_items, v_n;

      if v_bad or v_missing or v_n = 0 then
        raise notice '교재주문 % — 지금 반의 교재를 정하지 못해 그대로 둠', o.id;
        v_left := v_left + 1;
        continue;
      end if;

      select coalesce(jsonb_agg(e -> 'id' order by (e ->> 'id')::bigint), '[]'::jsonb) into v_old_ids from jsonb_array_elements(o.items) e;
      select coalesce(jsonb_agg(e -> 'id' order by (e ->> 'id')::bigint), '[]'::jsonb) into v_new_ids from jsonb_array_elements(v_items) e;
      if v_old_ids = v_new_ids then
        continue;  -- 이미 지금 반의 교재다
      end if;

      -- 가격 · 입금 계좌가 똑같이 짝지어질 때만 — 합계 · 계좌별 금액(pay_to)이 그대로다
      select coalesce(jsonb_agg(jsonb_build_array((e ->> 'price')::int, coalesce((e ->> 'account_id')::bigint, v_default))
                                order by (e ->> 'price')::int, coalesce((e ->> 'account_id')::bigint, v_default)), '[]'::jsonb)
        into v_old_pay from jsonb_array_elements(o.items) e;
      select coalesce(jsonb_agg(jsonb_build_array((e ->> 'price')::int, coalesce((e ->> 'account_id')::bigint, v_default))
                                order by (e ->> 'price')::int, coalesce((e ->> 'account_id')::bigint, v_default)), '[]'::jsonb)
        into v_new_pay from jsonb_array_elements(v_items) e;
      if v_old_pay is distinct from v_new_pay then
        raise notice '교재주문 % — 지금 반의 교재와 권수 · 금액이 달라 그대로 둠', o.id;
        v_left := v_left + 1;
        continue;
      end if;

      update public.textbook_orders
         set items = v_items, section_id = v_secs[1], section_ids = v_secs
       where id = o.id;
      v_fixed := v_fixed + 1;
    end loop;
    raise notice '1월 속성반 교재주문: %건 바꿈 · %건 그대로(사람이 볼 것)', v_fixed, v_left;
  exception when others then
    raise notice '1월 속성반 교재주문을 바로잡지 못함: % (%)', sqlerrm, sqlstate;
  end;
end
$jan_sparta$;
