"""Export only the reader-facing catalogue. Never copy a directory from the authoring workspace."""
import json
from pathlib import Path
import re
import shutil
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
LIMIT = 340


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def dump(path, obj):
    path.parent.mkdir(exist_ok=True, parents=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def fields(item, names):
    return {name: item[name] for name in names.split() if name in item}


def excerpt(text, context):
    """Select a contiguous passage with a sentence related to the cited idea."""
    text = text.strip()
    if len(text) <= LIMIT:
        return text
    terms = set(re.findall(r"\b[а-яё]{5}", context.lower()))
    starts = [0] + [m.end() for m in re.finditer(r'[.!?…][»”]?\s+', text)]
    def score(i):
        terms_here = set(re.findall(r"\b[а-яё]{5}", text[i:i+LIMIT-2].lower()))
        return len(terms & terms_here)
    start = max(starts, key=score)
    end = min(start+LIMIT-2, len(text))
    if end < len(text):
        end = max([i for i in starts if start+120 <= i <= end] or [text.rfind(' ', start, end)])
        if end <= start:
            end = start+LIMIT-2
    return ('…' if start else '') + text[start:end].strip() + ('…' if end<len(text) else '')


def clean_answer(raw):
    answer = fields(raw, 'id question')
    answer['ideas'] = []
    for item in raw['ideas']:
        idea = fields(item, 'n title text')
        idea['quotes'] = [dict(fields(q,'author book chapter'), text=excerpt(q['text'], idea['title']+' '+idea['text'])) for q in item['quotes']]
        answer['ideas'].append(idea)
    answer.update(fields(raw,'title text next v'))
    answer['books'] = [fields(b,'title author') for b in raw['books']]
    answer['versions'] = [fields(v,'date depth v') for v in raw['versions']]
    answer['asked'] = fields(raw['asked'],'date depth')
    return answer


def export(src, out):
    index = read(src/'index.json')
    meta = read(src/'feed/meta.json')
    catalogue = {}
    topics = []
    for c in index['categories']:
        n = int(c['n'])
        category = fields(c, 'n title tags')
        category['sections'] = []
        for s in read(src/f'c/{n}.json')['sections']:
            section = dict(title=s['title'], questions=[])
            for q in s['questions']:
                if q['a'].get('partial') is not False:
                    continue
                qid = q['id']
                if not re.fullmatch('[A-Za-z0-9_-]+', qid) or qid in catalogue:
                    raise ValueError('Invalid question ID')
                item = fields(q,'id q tags idx num')
                item['a'] = fields(q['a'],'books ideas quotes v')
                section['questions'].append(item)
                catalogue[qid] = (item,n)
                path = f'a/{qid}.json'
                answer = clean_answer(read(src/path))
                if not answer['text'].strip():
                    raise ValueError(f'Empty answer: {qid}')
                dump(out/path,answer)
                for v in answer.get('versions',[]):
                    if v['v'] == answer['v']:
                        continue
                    path = f"a/{qid}.v{int(v['v'])}.json"
                    dump(out/path,clean_answer(read(src/path)))
            if section['questions']:
                category['sections'].append(section)
        published = [q for s in category['sections'] for q in s['questions']]
        if not published:
            continue
        dump(out/f'c/{n}.json',category)
        topics.append(dict(fields(c,'n title'), count=len(published), top=[fields(max(published, key=lambda x:x['idx']),'q')]))
    dump(out/'index.json',dict(categories=topics))
    rows = []
    for page in range(0,meta['total'],meta['size']):
        for row in read(src/f"feed/{page//meta['size']}.json"):
            if row.get('partial') is not False:
                continue
            item,n = catalogue[row['id']]
            if n != row['c'] or item['q'] != row['q']:
                raise ValueError('Catalogue changed during export. Retry.')
            art = row['art']
            if re.fullmatch(r'data/feed/[a-f0-9]{20}\.webp',art):
                target = out/'feed'/Path(art).name
                target.parent.mkdir(exist_ok=True)
                shutil.copyfile(src/'feed'/target.name,target)
            elif not re.fullmatch(r'landscapes/[0-5]\.webp',art):
                raise ValueError('Unknown artwork')
            rows.append(fields(row,'id c topic q books ideas paper ink art'))
    if len(rows) != len(catalogue) or len({r['id'] for r in rows})!=len(rows) or meta!=read(src/'feed/meta.json'):
        raise ValueError('Inconsistent snapshot. Retry.')
    dump(out/'order.json',rows)


def main():
    """Stage a complete snapshot before updating the tracked public files."""
    source = Path(sys.argv[1]).resolve()/'data'
    folder = ROOT/'content'
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp)
        export(source,stage)
        for path in stage.rglob('*'):
            if path.is_file():
                dest = folder/path.relative_to(stage)
                dest.parent.mkdir(exist_ok=True,parents=True)
                if not dest.exists() or dest.read_bytes()!=path.read_bytes():
                    shutil.copyfile(path,dest)
        for path in folder.rglob('*'):
            if path.is_file() and path.suffix in ('.json','.webp') and not (stage/path.relative_to(folder)).exists():
                path.unlink()
    print('Published questions:',len(read(folder/'order.json')))


if __name__ == '__main__':
    main()
