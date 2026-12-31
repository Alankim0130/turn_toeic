#!/usr/bin/env python3
"""반 유형마다 가상의 신규 학생을 넣고, 그 학생으로 로그인했을 때(RLS) 열리는 것을 기대값과 견준다."""
import json, subprocess, sys
import os
SP=os.environ['VERIFY_DIR']  # 운영에서 받은 자료를 두는 폴더 (저장소 밖 — 학생 이름이 든다)
DB=sys.argv[1] if len(sys.argv)>1 else 'replica'
J=json.load(open(SP+'/jan.json',encoding='utf-8'))
COURSE={c['id']:c for c in J['courses']}
SEC={}
for s in J['sections']:
    c=COURSE[s[1]]
    SEC[s[0]]=dict(id=s[0], level=c['target_score'], program=c['program'], code=c['code'], track=s[3], tb=s[6], set=s[15], rec=s[16], l2r=s[17], subj=s[18])
LEAF={(v['level'], v['tb'].split('~')[0], v['track']):k for k,v in SEC.items() if v['program']=='score' and v['set']}
TR={'mwf':'월','ttf':'화'}
def lab(i):
    v=SEC[i]; return f"{v['level']} {v['tb'].split('~')[0]}{TR[v['track']]}" if (v['program']=='score' and v['set']) else f"[{v['code']} {v['tb']}{TR[v['track']]}]"
def psql(sql, role_uid=None):
    pre = f"begin; select set_config('request.jwt.claims', '{{\"sub\":\"{role_uid}\",\"role\":\"authenticated\"}}', true); set local role authenticated; " if role_uid else ''
    post = ' rollback;' if role_uid else ''
    r=subprocess.run(['psql','-h','/var/run/postgresql','-p','54329','-U','postgres','-q','-At','-d',DB,'-c',pre+sql+post],capture_output=True,text=True)
    return r.stdout.strip(), r.stderr.strip()
def leaves(spec, tracks):
    return {LEAF[(lv, t, tr)] for lv, times in spec.items() for t in times for tr in tracks}
PAIR={'18:30':'10:00','19:40':'11:10'}
def expect(spec, tracks):
    lf=leaves(spec, tracks)
    live={i for i in lf if not SEC[i]['rec']}
    replay=set()
    for i in lf:
        v=SEC[i]; t=v['tb'].split('~')[0]
        if t in PAIR: replay.add(LEAF[(v['level'], PAIR[t], v['track'])])       # 저녁 반 → 오전 짝 녹화본
        elif v['l2r'] and not v['rec']: replay.add(i)
    lc={}
    for i in lf:
        v=SEC[i]
        if v['subj']=='lc': lc[f"{v['level']} {v['set']}"]=[1,2]
    return lf, live, replay, lc
BOTH=['mwf','ttf']
TYPES=[
 ("650 종합 10:00~12:10 주5일",        [635,623], {650:['10:00','11:10']}, BOTH),
 ("650 종합 10:00~12:10 월수금",       [635],     {650:['10:00','11:10']}, ['mwf']),
 ("650 종합 12:30~14:40 주5일",        [632,620], {650:['12:30','13:40']}, BOTH),
 ("750 종합 10:00~12:10 주5일",        [614,644], {750:['10:00','11:10']}, BOTH),
 ("750 종합 12:30~14:40 화목금",       [641],     {750:['12:30','13:40']}, ['ttf']),
 ("750 단과 11:10 월수금 (RC)",        [612],     {750:['11:10']}, ['mwf']),
 ("650 60분 10:00 주5일",              [634,622], {650:['10:00']}, BOTH),
 ("850 15:40~17:00 주5일",             [624,600], {850:['15:40']}, BOTH),
 ("850 15:40~17:00 월수금 (RC)",       [624],     {850:['15:40']}, ['mwf']),
 ("650 저녁 18:30~20:40 주5일",        [629,617], {650:['18:30','19:40']}, BOTH),
 ("750 저녁 18:30~20:40 화목금 (인강)", [638],     {750:['18:30','19:40']}, ['ttf']),
 ("750 저녁 18:30~20:40 월수금",       [608],     {750:['18:30','19:40']}, ['mwf']),
 ("650 스파르타 (650+750) 10:00~14:40 주5일", [605,645], {650:['10:00','11:10'], 750:['12:30','13:40']}, BOTH),
 ("750 스파르타 (650+850) 12:30~17:00 주5일", [604,647], {650:['12:30','13:40'], 850:['15:40']}, BOTH),
 ("750 스파르타 (650+850) 15:40~20:40 주5일", [603,646], {850:['15:40'], 650:['18:30','19:40']}, BOTH),
 ("850 스파르타 (750+850) 12:30~17:00 주5일", [602,649], {750:['12:30','13:40'], 850:['15:40']}, BOTH),
 ("850 스파르타 (750+850) 15:40~20:40 주5일", [601,648], {850:['15:40'], 750:['18:30','19:40']}, BOTH),
 ("850 2주완성 주5일",                 [625,598], {850:['15:40']}, BOTH),
 ("750 스파르타 12:30~17:00 월수금만",  [604],     {650:['12:30','13:40'], 850:['15:40']}, ['mwf']),
]
rows=[]; bad=0; made={}
for mode in ('onsite','live'):
    for name, direct, spec, tracks in TYPES:
        if mode=='live' and '스파르타' not in name and '주5일' not in name: continue
        n=len(made)+1
        uid,err=psql(f"select t.add_student('가상{n:02d}', array{direct}::bigint[], '{mode}')")
        if err or not uid: print('만들기 실패', name, err[:200]); bad+=1; continue
        made[f"{name}|{mode}"]={'id':uid,'name':f'가상{n:02d}','direct':direct}
        out,err=psql("select t.report();", uid)
        if err: print('조회 실패', name, err[:300]); bad+=1; continue
        r=json.loads(out.splitlines()[-1])
        lf, live, replay, lc = expect(spec, tracks)
        got_sec=set(r['sections']); got_leaf={i for i in got_sec if i in LEAF.values()}
        checks={
          '반':   (got_leaf==lf and set(direct)<=got_sec, sorted(got_leaf ^ lf)),
          '방송': (set(r['live'])==live, sorted(set(r['live']) ^ live)),
          '다시보기': (set(r['replay'])==replay, sorted(set(r['replay']) ^ replay)),
          'LC음원': (r['lc']==lc, {'got':r['lc'], 'want':lc}),
          '등급': (r['role']=='student', r['role']),
        }
        ok=all(v[0] for v in checks.values())
        bad+= (not ok)
        rows.append((name, mode, ok, checks, r, lf, replay))
json.dump(made, open(SP+'/fake-users.json','w',encoding='utf-8'), ensure_ascii=False)
for name, mode, ok, checks, r, lf, replay in rows:
    if mode=='onsite' or not ok:
        print(('OK  ' if ok else 'FAIL'), f"{name} [{'현장' if mode=='onsite' else '불라방'}]")
        if ok:
            print('      열리는 수업:', ', '.join(lab(i) for i in sorted(lf, key=lambda i:(SEC[i]['track'],SEC[i]['tb'],SEC[i]['level']))))
            print('      다시보기:', ', '.join(lab(i) for i in sorted(replay, key=lambda i:(SEC[i]['track'],SEC[i]['tb'],SEC[i]['level']))) or '-', '| LC음원:', ', '.join(f"{k} Day{v}" for k,v in sorted(r['lc'].items())) or '없음(LC 수업 없음)')
        else:
            for k,(good,detail) in checks.items():
                if not good: print('      ✗', k, [lab(i) for i in detail] if isinstance(detail,list) else detail)
live_ok=sum(1 for row in rows if row[1]=='live' and row[2]); live_n=sum(1 for row in rows if row[1]=='live')
print(f"\n현장 {sum(1 for r in rows if r[1]=='onsite')}가지 · 불라방 {live_n}가지(통과 {live_ok}) · 실패 {bad}")
