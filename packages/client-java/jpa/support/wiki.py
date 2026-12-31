#!/usr/bin/env python3
"""The page of the wiki "what the JPA provider supports", in its four languages, from support-3.1.json and support-3.2.json (support.sh).

  jpa/support/wiki.py <the folder of the wiki> --provider 0.5.0 --gateway 9.52.1

What works comes from the runs; here are only the texts. A name of a case or of a feature without its translation is an error.
"""
import argparse, json, re, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LANGS = ['en', 'es', 'pt', 'de']
T = json.loads((HERE / 'wiki-texts.json').read_text())
missing = set()


def tr(group, key, lang):
    if lang == 'en' and group != 'notes':
        return key if group == 'cases' else T[group].get(key, [key])[0]
    entry = T[group].get(key)
    if entry is None:
        missing.add(f'{group}: {key}')
        return key
    return entry[LANGS.index(lang) - (1 if group == 'cases' else 0)]


CODE = re.compile(r'(\b(?:LEFT JOIN|GROUP BY|ORDER BY|NULLS FIRST|NULLS LAST)\b|\bLong\b|\bEntityManager\b|\b[A-Z]\w+Exception\b|\bAttributeConverter\b|\bCriteria(?:Update|Delete)\b|\bSchemaManager\b|\bMap\b|\bIN\b|@\w+(?:\([\w.]+\))?|\b(?!JPQL\b|JTA\b|SQL\b)[A-Z][A-Z_0-9]{2,}\b(?:\(…\)|\(\))?|\|\||(?:<> < <= > >=)|\b[a-z]+[A-Z]\w*\b(?:\(\w*\))?)')


def spans(text):
    """What is code of a text, as code; what already is stays"""
    return ''.join(x if i % 2 else CODE.sub(r'`\1`', x) for i, x in enumerate(re.split(r'(`[^`]*`)', text)))


def case(name, lang):
    """The name of a case: translated when it has words, as code what is code"""
    if name in T['code']:
        return ', '.join(f'`{x}`' for x in name.split(', '))
    return spans(tr('cases', name, lang))


def main():
    a = argparse.ArgumentParser()
    a.add_argument('wiki', type=Path)
    a.add_argument('--provider', required=True)
    a.add_argument('--gateway', required=True)
    o = a.parse_args()
    v31, v32 = (json.loads((HERE / f'support-{v}.json').read_text())['features'] for v in ('3.1', '3.2'))
    before = {f['id']: f for f in v31}
    different = [f['id'] for f in v32 if f['id'] in before and before[f['id']]['cases'] != f['cases']]
    if different:
        sys.exit(f'3.1 and 3.2 are not alike: the page says they are: {different}')
    n = {s: sum(f['status'] == s for f in v32) for s in ('yes', 'partial', 'no')}
    for i, lang in enumerate(LANGS):
        w = {k: v[i] for k, v in T['page'].items()}
        out = [w['title'], '', w['intro'], '', w['measured'].format(provider=o.provider, gateway=o.gateway, cases=sum(len(f['cases']) for f in v32), cases31=sum(len(f['cases']) for f in v31)), '',
               w['legend'].format(**n), '', w['silent'], '', w['times'], '']
        area = None
        for f in v32:
            if f['area'] != area:
                area = f['area']
                title, anchor = T['areas'][area][i], T['areas'][area][4]
                out += ([''] if out[-1] else []) + [f'## {title} {{#{anchor}}}', '', '| ' + ' | '.join(w['head'].split('|')) + ' |', '| --- | :---: | --- | --- |']
            yes = ' · '.join(case(c['name'], lang) for c in f['cases'] if c['works']) or '—'
            no = ' · '.join(case(c['name'], lang) for c in f['cases'] if not c['works'])
            if no:
                note = tr('notes', f['id'], lang)
                no += '.<br>' + note if note else ''
            cells = [spans(tr('features', f['title'], lang)), w[f['status']], yes, no or '—']
            out.append('| ' + ' | '.join(x.replace('||', '\\|\\|') for x in cells) + ' |')
        out += ['', w['own'], '']
        if not missing:
            (o.wiki / 'docs/clients/java' / ('JpaSupport.md' if lang == 'en' else f'JpaSupport.{lang}.md')).write_text('\n'.join(out))
    if missing:
        sys.exit('without a translation:\n' + '\n'.join(sorted(missing)))


main()
