#!/usr/bin/env python3
import json, subprocess
import os
SP=os.environ['VERIFY_DIR']  # 운영에서 받은 자료를 두는 폴더 (저장소 밖 — 학생 이름이 든다)
def q(sql, uid=None):
    pre = f"begin; select set_config('request.jwt.claims', '{{\"sub\":\"{uid}\",\"role\":\"authenticated\"}}', true); set local role authenticated; " if uid else ''
    r=subprocess.run(['psql','-h','/var/run/postgresql','-p','54329','-U','postgres','-q','-At','-d','replica','-c',pre+sql+(' rollback;' if uid else '')],capture_output=True,text=True)
    if r.stderr.strip(): print('ERR', r.stderr[:300])
    return r.stdout.strip().splitlines()[-1]
W={}
W['today']=q("select private.today_kst()")
W['sections']=json.loads(q("""select jsonb_agg(jsonb_build_object('id', s.id, 'term_id', s.term_id, 'course_id', s.course_id, 'track', s.track, 'start_time', s.start_time, 'time_block', s.time_block,
  'subject', s.subject, 'book_set', s.book_set, 'recorded', s.recorded, 'enrollment_opens_at', s.enrollment_opens_at, 'closes_at', s.closes_at,
  'term', jsonb_build_object('year', t.year, 'month', t.month),
  'course', jsonb_build_object('name', c.name, 'target_score', c.target_score, 'program', c.program, 'course_type', c.course_type, 'includes_levels', c.includes_levels)) order by s.id)
  from public.class_sections s join public.terms t on t.id = s.term_id join public.courses c on c.id = s.course_id"""))
W['includes']=json.loads(q("select jsonb_agg(jsonb_build_array(i.section_id, i.included_id)) from public.term_section_includes((select id from public.terms limit 1)) i"))
W['people']=json.loads(q("select jsonb_object_agg(p.id, jsonb_build_object('name', p.name, 'role', p.role)) from public.profiles p"))
W['enrollments']=json.loads(q("select jsonb_agg(jsonb_build_object('id', e.id, 'student_id', e.student_id, 'section_id', e.section_id, 'mode', e.mode) order by e.id) from public.enrollments e where e.status = 'active'"))
W['sessions']=json.loads(q("select jsonb_object_agg(x.section_id, x.v) from (select section_id, jsonb_agg(jsonb_build_object('seq', seq, 'date', date) order by seq) v from public.session_dates group by 1) x"))
fake=json.load(open(SP+'/fake-users.json',encoding='utf-8'))
W['fake']=fake
W['my']={}
for k,v in fake.items():
    W['my'][v['id']]=json.loads(q("select to_jsonb(public.my_section_ids());", v['id']))
json.dump(W, open(SP+'/world.json','w',encoding='utf-8'), ensure_ascii=False)
print({k:(len(v) if hasattr(v,'__len__') else v) for k,v in W.items()})
