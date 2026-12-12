"""Build the standalone Pages artifact using only explicitly referenced public files."""
from hashlib import sha256
import json
from pathlib import Path
import re
import shutil

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'dist'
CONTENT = ROOT / 'content'
SITE = ROOT / 'site'
SIZE = 5
PRIVATE = re.compile(r'(/Users/|/home/|file://|localhost:|\.epub\b|\.fb2\b|-----BEGIN .*PRIVATE KEY|github_pat_|ghp_[A-Za-z0-9]{20}|sk-[A-Za-z0-9]{20}|[\w.+-]+@[\w.-]+\.[a-z]{2,})',re.I)


def compact(obj):
    return json.dumps(obj,ensure_ascii=False,separators=(',',':'))


def write(path, data):
    dest = OUT/path
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_text(data, encoding='utf-8')


def check(ok, label):
    if not ok:
        raise ValueError(f'Unexpected publication input in {label}')


def publish():
    """Validate references and excerpt sizes, then produce a static, subpath-safe site."""
    if OUT.exists():
        shutil.rmtree(OUT)
    expected = set()
    def data(name, serve=True):
        expected.add(name)
        raw = (CONTENT/name).read_text(encoding='utf-8')
        check(not PRIVATE.search(raw),name)
        obj = json.loads(raw)
        if serve:
            write('data/'+name,compact(obj))
        return obj

    def asset(base, name, dest):
        src = base/name
        check(not src.is_symlink() and src.is_file(),name)
        if name.endswith('.webp'):
            check(src.read_bytes()[8:12]==b'WEBP',name)
        (OUT/dest).parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(src,OUT/dest)
        if base == CONTENT:
            expected.add(name)

    rows = data('order.json',False)
    categories = data('index.json')['categories']
    questions = {}
    ready = quotes = 0
    for cat in categories:
        n = int(cat['n'])
        category = data(f'c/{n}.json')
        for s in category['sections']:
            for q in s['questions']:
                qid = q['id']
                check(re.fullmatch('[A-Za-z0-9_-]+',qid) and qid not in questions,qid)
                questions[qid] = dict(q,c=n)
                check('partial' not in q['a'] and q['a'].get('v'),qid)
                answer = data(f'a/{qid}.json')
                check(answer.get('text','').strip(),qid)
                versions = [answer]
                for v in answer.get('versions',[]):
                    version = int(v['v'])
                    if version != answer['v']:
                        versions.append(data(f'a/{qid}.v{version}.json'))
                for a in versions:
                    check(str(a['id'])==qid,qid)
                    check(set(a)<=set('id question title text ideas next books versions v asked'.split()),qid)
                    for b in a.get('books',[]):
                        check(set(b)<=set(['title','author']),qid)
                    for idea in a['ideas']:
                        check(set(idea)<=set('n title text quotes'.split()),qid)
                        for quote in idea['quotes']:
                            check(set(quote)<=set('text author book chapter'.split()) and len(quote['text'])<=340,qid)
                ready += 1
                quotes += sum(len(idea['quotes']) for idea in answer['ideas'])
    check(len(rows)==len(questions)==len({r['art'] for r in rows}) and {r['id'] for r in rows}==set(questions),'order')
    for row in rows:
        q = questions[row['id']]
        check(row['c']==q['c'] and row['q']==q['q'] and 'partial' not in row,row['id'])
        art = row['art']
        if re.fullmatch(r'data/feed/[a-f0-9]{20}\.webp',art):
            asset(CONTENT,art[5:],art)
        else:
            check(re.fullmatch(r'landscapes/[0-5]\.webp',art),art)
            asset(SITE,art,art)
        for key in ('paper','ink'):
            check(re.fullmatch('#[a-fA-F0-9]{6}',row[key]),key)
    for path in CONTENT.rglob('*'):
        check(not path.is_symlink() and (path.is_dir() or path.relative_to(CONTENT).as_posix() in expected),path)
    write('data/search.json',compact(list(questions.values())))
    version = sha256(compact(rows).encode()).hexdigest()[:14]
    meta = dict(total=len(rows),size=SIZE,ready=ready,topics=len(categories),quotes=quotes,version=version)
    for i in range(SIZE,len(rows),SIZE):
        write(f'data/feed/{i//SIZE}.json',compact(rows[i:i+SIZE]))
    initial = compact(dict(meta=meta,first=rows[:SIZE])).replace('<',r'\u003c')
    for path in ['vendor/wheel-gestures-2.3.0.js','vendor/wheel-gestures-LICENSE.txt','favicon.svg','landscapes/grain.png','fonts/golos-text-LICENSE.txt','fonts/literata-LICENSE.txt']:
        asset(SITE,path,path)
    html = (SITE/'index.html').read_text().replace('__INITIAL__',initial).replace('__COVER__',rows[0]['art'])
    for filename in ['app.js','style.css']:
        source = (SITE/filename).read_text()
        for font in re.findall(r"url\('(fonts/[a-z0-9-]+\.woff2)'\)",source):
            asset(SITE,font,font)
        key = sha256(source.encode()).hexdigest()[:12]
        name = f'{key}.{filename}'
        html = html.replace('"'+filename+'"','"'+name+'"')
        write(name,source)
    write('index.html',html)
    write('.nojekyll','')
    print(meta)


if __name__ == '__main__':
    publish()
