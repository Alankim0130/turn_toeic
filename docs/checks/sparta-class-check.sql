-- 방학달 속성반(스파르타) 학생의 반 배정 · 교재주문 점검 (2026-12-30 Alan — 불라방 교재를 보내려다 "스파르타 반 책이 잘못 되있어서요")
--
-- 쓰는 법: Supabase → SQL Editor 에 아래 쿼리를 **하나씩** 붙여 넣고 Run. 둘 다 **읽기만** 한다 (아무것도 바꾸지 않는다).
-- 학생 이름이 나온다 — 결과를 밖에 붙여 넣지 말 것. 다른 달을 볼 때는 `year = … and month = …` 만 고친다.
--
-- 방학달 속성반 이름 (쌤들이 부르는 이름 = 수강증의 목표 숫자, docs/rules/d4-2-verify.md "속성반은 괄호 짝으로"):
--   650 스파르타 = 650반 + 750반 (사이트 강좌 `스파르타 650+750 속성반`) · 교재 650 넷 + 750 넷
--   750 스파르타 = 650반 + 850반 (사이트 강좌 `스파르타 650+ 중급속성`) · 교재 650 넷 + 850 둘
--   850 스파르타 = 750반 + 850반 (사이트 강좌 `스파르타 750+ 실전속성`) · 교재 750 넷 + 850 둘

-- ① 속성반 수강증을 낸 학생의 배정 — `수강증` 과 `지금_속성반` 이 다르거나 `지금_속성반` 이 비어 있으면 학생 관리의 반 배정에서 고친다.
--    `직접_배정된_시간_반` 은 속성반이 품는 시간에 따로 배정된 것이다 (수동 등업신청에서 시간을 하나씩 고른 학생) — 권한은 같고 명단 카드에서는 한 줄로 묶여 보인다.
with t as (
  select id from public.terms where year = 2027 and month = 1   -- ← 볼 달
),
receipt as (
  select distinct o.user_id,
         regexp_replace(coalesce(v.ocr_raw ->> 'text', ''), '\s+', '', 'g') as compact,
         v.parsed ->> 'program' as program,
         v.parsed ->> 'level' as level,
         v.parsed -> 'time' ->> 'timeBlock' as time_block
    from public.enrollment_orders o
    join public.enrollment_verifications v on v.id = o.verification_id
    join public.enrollments e on e.order_id = o.id
    join public.class_sections s on s.id = e.section_id
   where s.term_id = (select id from t)
),
want as (
  select r.user_id, r.time_block,
         case
           when r.compact ~ '(^|[^0-9,:])650[+＋]750($|[^0-9,:])' then '650 스파르타 (650+750)'
           when r.compact ~ '(^|[^0-9,:])650[+＋]850($|[^0-9,:])' then '750 스파르타 (650+850)'
           when r.compact ~ '(^|[^0-9,:])750[+＋]850($|[^0-9,:])' then '850 스파르타 (750+850)'
           when r.program in ('sparta', 'combo') and r.level = '650' then '650 스파르타 (650+750) · 목표 숫자로 봄'
           when r.program = 'sparta' and r.level = '750' then '750 스파르타 (650+850) · 목표 숫자로 봄'
           when r.program = 'sparta' and r.level = '850' then '850 스파르타 (750+850) · 목표 숫자로 봄'
         end as receipt_class
    from receipt r
)
select p.name as "학생",
       w.receipt_class as "수강증",
       w.time_block as "수강시간",
       (select string_agg(distinct (case c.program when 'combo' then c.target_score else c.target_score + 100 end) || ' 스파르타 ' || s.time_block, ', ')
          from public.enrollments e
          join public.class_sections s on s.id = e.section_id
          join public.courses c on c.id = s.course_id
         where e.student_id = w.user_id and s.term_id = (select id from t) and c.program in ('sparta', 'combo')) as "지금_속성반",
       (select string_agg(distinct c.target_score || ' ' || s.time_block, ', ')
          from public.enrollments e
          join public.class_sections s on s.id = e.section_id
          join public.courses c on c.id = s.course_id
         where e.student_id = w.user_id and s.term_id = (select id from t) and c.program not in ('sparta', 'combo')) as "직접_배정된_시간_반"
  from want w
  join public.profiles p on p.id = w.user_id
 where w.receipt_class is not null
 order by 2, 1;

-- ② 속성반 불라방 학생의 교재주문 중 **주문에 든 교재가 지금 반의 교재와 다른 것** — 결과가 비어 있으면 다 맞다.
--    `지금_반_교재` 가 쌤들 표와 같은지 보고(①을 먼저 고친 뒤), 금액이 다른 주문은 차액을 정리한 뒤 취소하고 다시 주문받는다.
with t as (
  select id from public.terms where year = 2027 and month = 1   -- ← 볼 달
),
direct as (
  select e.student_id, e.section_id, c.program
    from public.enrollments e
    join public.enrollment_orders o on o.id = e.order_id
    join public.class_sections s on s.id = e.section_id
    join public.courses c on c.id = s.course_id
   where s.term_id = (select id from t)
     and e.mode = 'live' and e.status = 'active' and o.status in ('preliminary', 'active')
),
leaves as (
  select d.student_id, coalesce(i.included_id, d.section_id) as leaf
    from direct d
    left join (
      select i.section_id, i.included_id
        from public.term_section_includes((select id from t)) i
        join public.class_sections c on c.id = i.included_id and c.status <> 'draft'
    ) i on i.section_id = d.section_id
),
books as (
  select distinct l.student_id, b.id, b.name, b.price
    from leaves l
    join public.class_sections s on s.id = l.leaf
    join public.courses c on c.id = s.course_id
    join public.textbook_items b on b.active and b.level = c.target_score and b.subject = s.subject and b.book_set = s.book_set
),
cmp as (
  select o.id, o.user_id, o.status, o.items_total,
         (select string_agg(e ->> 'name', ', ' order by e ->> 'name') from jsonb_array_elements(o.items) e) as ordered,
         (select string_agg(b.name, ', ' order by b.name) from books b where b.student_id = o.user_id) as now_books,
         (select coalesce(sum(b.price), 0) from books b where b.student_id = o.user_id) as now_total
    from public.textbook_orders o
   where o.term_id = (select id from t)
     and o.status <> 'cancelled'
     and o.user_id in (select d.student_id from direct d where d.program in ('sparta', 'combo'))
)
select p.name as "학생",
       case c.status when 'requested' then '금액확인 전' when 'confirmed' then '배송 대기' when 'shipped' then '배송완료' else c.status end as "상태",
       c.ordered as "주문에_든_교재",
       c.now_books as "지금_반_교재",
       c.items_total as "주문_교재비",
       c.now_total as "지금_반_교재비"
  from cmp c
  join public.profiles p on p.id = c.user_id
 where c.ordered is distinct from c.now_books
 order by 1;
