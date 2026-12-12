#!/usr/bin/env python3
"""TCK_STATUS.md from the reports of the runner (runner/target/surefire-reports): what passes by area (the package of
the tests under ee.jakarta.tck.persistence), and the most frequent reasons of what fails, to prioritize by them.
    status.py <reports> <exclude-list> <out.md> <title>"""
import collections
import glob
import re
import sys
import xml.etree.ElementTree as ET


def area(classname):
    parts = classname.split('.')
    i = parts.index('persistence') + 1 if 'persistence' in parts else 0
    rest = parts[i:-1]
    return '.'.join(rest[:2]) if rest else '?'


def kinds(text):
    """The problems of the association of the classes (one line each after 'not the domain of the gateway'), without
    the names of the classes, fields and entities: what blocks the test, as a kind"""
    if 'not the domain of the gateway' not in (text or ''):
        return []
    out = set()
    after = text.split('not the domain of the gateway:', 1)[1]
    for line in after.split('\n'):
        if not line.startswith('  ') or line.strip().startswith('at '):
            if out:
                break
            continue
        k = line.strip()
        k = re.sub(r'; it has .*', '', k)
        k = re.sub(r'\b(?:[a-z][a-z0-9_]*\.)+[A-Z][\w$]*(?:\.\w+)*', '<class>', k)
        k = re.sub(r'"[^"]*"', '"…"', k)
        k = re.sub(r'(entity|property|relation|properties|no) [A-Za-z_][\w]*', r'\1 <name>', k)
        k = re.sub(r'\([^)]*\)', '(…)', k)
        out.add(k[:160])
    return sorted(out)


def reason(text):
    """The deepest cause: the last 'Caused by', its message (or the line after it when it is there), without packages"""
    lines = [l.strip() for l in (text or '').strip().split('\n')]
    first = lines[0] if lines else ''
    for i, l in enumerate(lines):
        if l.startswith('Caused by:'):
            message = l.split(': ', 2)[2] if l.count(': ') >= 2 else ''
            if not message.strip() and i + 1 < len(lines) and not lines[i + 1].startswith('at '):
                message = lines[i + 1] + (' ' + lines[i + 2] if i + 2 < len(lines) and not lines[i + 2].startswith('at ') else '')
            first = l.split(': ')[1].split('.')[-1] + ': ' + message
    first = re.sub(r'\b(?:[a-z][a-z0-9_]*\.)+([A-Z])', r'\1', first)
    first = re.sub(r'\b\d+\b', 'N', first)
    first = re.sub(r'@[0-9a-f]+', '@…', first)
    return first[:180]


def main(reports, exclude_list, out, title):
    excluded = set()
    for line in open(exclude_list):
        line = line.strip()
        if line and not line.startswith('#'):
            cls, _, method = line.partition('#')
            excluded.add((cls.replace('/', '.').removesuffix('.java'), method))
    by_area = collections.defaultdict(lambda: collections.Counter())
    reasons = collections.Counter()
    association = collections.Counter()
    examples = {}
    for f in glob.glob(reports + '/TEST-*.xml'):
        for case in ET.parse(f).getroot().iter('testcase'):
            cls, name = case.get('classname'), case.get('name').split('(')[0]
            a = area(cls)
            if (cls, name) in excluded:
                by_area[a]['excluded'] += 1
                continue
            bad = case.find('failure') if case.find('failure') is not None else case.find('error')
            if case.find('skipped') is not None:
                by_area[a]['skipped'] += 1
            elif bad is not None:
                by_area[a]['failed'] += 1
                blocked = kinds(bad.text)
                if blocked:
                    for k in blocked:
                        association[k] += 1
                        examples.setdefault(k, f'{cls}#{name}')
                    r = 'the classes are not associated (below)'
                else:
                    r = reason(bad.get('message') or bad.text)
                reasons[r] += 1
                examples.setdefault(r, f'{cls}#{name}')
            else:
                by_area[a]['passed'] += 1
    total = collections.Counter()
    for c in by_area.values():
        total.update(c)
    run = total['passed'] + total['failed']
    lines = [f'# {title}', '',
             'The TCK of Jakarta Persistence 3.2.1 (Java SE, `RESOURCE_LOCAL`) on the provider of the λORM Data Gateway, by',
             '`jpa/tck/tck.sh`: a measure, not the criterion (§11 of the analysis). Excluded: the exclude list of the TCK.', '',
             f'**{total["passed"]} of {run} pass ({100 * total["passed"] // max(run, 1)}%)**; {total["failed"]} fail, '
             f'{total["skipped"]} skipped, {total["excluded"]} excluded.', '',
             '| Area | Passed | Failed | Skipped |', '| --- | ---: | ---: | ---: |']
    for a in sorted(by_area):
        c = by_area[a]
        lines.append(f'| `{a}` | {c["passed"]} | {c["failed"]} | {c["skipped"]} |')
    lines += ['', '## The most frequent reasons of the failures', '', '| Tests | Reason | One of them |', '| ---: | --- | --- |']
    for r, n in reasons.most_common(40):
        cell = r.replace('|', '\\|').replace('`', "'")
        lines.append(f'| {n} | {cell} | `{examples[r]}` |')
    lines += ['', '## What blocks the association of the classes', '',
              'A test whose classes are not associated fails at its setup; each problem, with the tests it blocks (a test can',
              'have several):', '', '| Tests | Problem | One of them |', '| ---: | --- | --- |']
    for k, n in association.most_common(40):
        cell = k.replace('|', '\\|').replace('`', "'")
        lines.append(f'| {n} | {cell} | `{examples[k]}` |')
    open(out, 'w').write('\n'.join(lines) + '\n')
    print(f'{total["passed"]} of {run} pass; {total["failed"]} fail')


if __name__ == '__main__':
    main(*sys.argv[1:5])
