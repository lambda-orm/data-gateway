#!/usr/bin/env python3
"""The third-party licenses of the gateway (crates) and of dgw (modules of Go).

  scripts/licenses.py          writes THIRD_PARTY_LICENSES.txt in packages/data-gateway and packages/cli
  scripts/licenses.py check    fails if they are out of date, if a license can't go in them, or if the LICENSE of a client is not the one it must have

Those of @lambdaorm/ui and the IDE are written by their builds (scripts/viteLicenses.mjs).
"""
import hashlib, json, os, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUST, CLI = ROOT / 'packages/data-gateway', ROOT / 'packages/cli'
APACHE = 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4'  # sha256 of its text
CLIENTS = ['client-node', 'client-go', 'client-rust', 'client-csharp', 'client-java', 'client-java/jpa', 'client-python', 'cli']
TEXT = re.compile(r'^(licen[sc]e|copying|copyright|notice|unlicense|patents)([-_.].*)?$', re.I)
CODE = {'.rs', '.c', '.h', '.py', '.go', '.pl', '.sh', '.toml', '.json', '.yml', '.yaml', '.html'}
# where there is a choice (`MIT OR Apache-2.0 OR LGPL-2.1-or-later`), the permissive one is taken
SKIP = re.compile(r'gpl', re.I)
ALLOWED = {'MIT', 'MIT-0', 'Apache-2.0', 'Apache-2.0 WITH LLVM-exception', 'BSD-1-Clause', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', '0BSD', 'Zlib', 'BSL-1.0',
           'Unlicense', 'CC0-1.0', 'Unicode-3.0', 'CDLA-Permissive-2.0', 'UPL-1.0'}
LINE = '=' * 100
# the license of Go (its runtime and standard library are in dgw)
GO = """Copyright 2009 The Go Authors.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google LLC nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE."""


def allowed(expression):
    """Whether what the license asks for can be met with those of ALLOWED: every AND, one of each OR."""
    tokens = re.findall(r'\(|\)|[^\s()]+', (expression or '').replace('/', ' OR ').replace(' WITH ', '~'))
    def either():
        value = both()
        while tokens and tokens[0] == 'OR': tokens.pop(0); value = both() or value
        return value
    def both():
        value = one()
        while tokens and tokens[0] == 'AND': tokens.pop(0); value = one() and value
        return value
    def one():
        token = tokens.pop(0) if tokens else ''
        if token != '(': return token.replace('~', ' WITH ') in ALLOWED
        value = either(); tokens.pop(0)
        return value
    return either()


def texts(root):
    """The license texts of a package, those of the code of others it carries included."""
    for f in sorted(root.rglob('*')):
        if not f.is_file() or not TEXT.match(f.name) or f.suffix.lower() in CODE: continue
        text = f.read_text('utf8', 'replace').replace('\r\n', '\n').strip('\n')
        if SKIP.search(f.name) or re.match(r'\s*GNU (LESSER |LIBRARY )?GENERAL PUBLIC LICENSE', text): continue
        if text.strip(): yield str(f.relative_to(root)), '\n'.join(l.rstrip() for l in text.split('\n'))


def crates(errors):
    """The crates in the binary of the gateway, on any platform. Of λORM (same author and license), only its notices."""
    meta = json.loads(subprocess.check_output(['cargo', 'metadata', '--format-version', '1', '--locked'], cwd=RUST))
    by_id, nodes = {p['id']: p for p in meta['packages']}, {n['id']: n for n in meta['resolve']['nodes']}
    pending, seen = list(meta['workspace_members']), set()
    while pending:
        i = pending.pop()
        if i in seen: continue
        seen.add(i)
        pending += [d['pkg'] for d in nodes[i]['deps'] if any(k['kind'] != 'dev' for k in d['dep_kinds'])]
    for p in sorted((by_id[i] for i in seen if by_id[i]['source']), key=lambda p: (p['name'], p['version'])):
        name, root = f"{p['name']} {p['version']}", Path(p['manifest_path']).parent
        if p['license'] == 'Elastic-2.0':
            notices = root / 'THIRD_PARTY_NOTICES.md'
            if notices.exists(): yield name, None, None, [(notices.name, notices.read_text('utf8').strip())], ''
            continue
        if not allowed(p['license']): errors.append(f"{name}: its license ({p['license']}) can't go in the gateway")
        yield name, p['license'], p['repository'] or 'https://crates.io/crates/' + p['name'], list(texts(root)), ', '.join(p['authors'])


def modules(errors):
    """The modules in dgw, on the three systems it is built for."""
    yield 'Go (runtime and standard library)', 'BSD-3-Clause', 'https://go.dev', [('LICENSE', GO)], ''
    found = {}
    for system in ('linux', 'darwin', 'windows'):
        out = subprocess.check_output(['go', 'list', '-deps', '-f', '{{with .Module}}{{.Path}}|{{.Version}}|{{.Dir}}{{end}}', './cmd/dgw'], cwd=CLI, text=True,
                                      env={**os.environ, 'GOOS': system, 'GOARCH': 'amd64', 'CGO_ENABLED': '0'})
        found.update({tuple(l.split('|')[:2]): l.split('|')[2] for l in out.split('\n') if l and not l.startswith('github.com/lambda-orm/')})
    for (path, version), folder in sorted(found.items()):
        own = list(texts(Path(folder)))
        if not own: errors.append(f'{path} {version}: without a license')
        yield f'{path} {version}', 'see its text', f'https://{path}', own, ''


def build(what, license, packages):
    groups, index, without = {}, [], []
    for name, spdx, url, found, authors in packages:
        if spdx: index.append(f'{name} | {spdx} | {url}')
        for file, text in found: groups.setdefault(text, []).append(f'{name} ({file})')
        if not found: without.append(f"{name} | {spdx} | {authors or 'its authors'}")
    out = ['THIRD-PARTY LICENSES', '', f'{what} contains the software listed here, each under its own license. {what} itself is under the {license},',
           'which does not apply to this software. Where a license gives a choice, the permissive one is taken (never the GPL or the LGPL).', '',
           LINE, 'SOFTWARE', LINE, '', *index, '']
    if without: out += [LINE, 'WITHOUT A LICENSE FILE IN THEIR PACKAGE (license | authors); the standard texts are below', LINE, '', *without, '']
    for text, users in groups.items(): out += [LINE, *users, LINE, '', text, '']
    return '\n'.join(out), len(index), without


errors = []
built = {RUST / 'THIRD_PARTY_LICENSES.txt': build('The gateway', 'Elastic License 2.0', crates(errors)),
         CLI / 'THIRD_PARTY_LICENSES.txt': build('dgw', 'Elastic License 2.0', modules(errors))}
if sys.argv[1:] == ['check']:
    errors += [f'{f.relative_to(ROOT)} is out of date: scripts/licenses.py' for f, (content, *_) in built.items() if not f.exists() or f.read_text('utf8') != content]
    # dgw has the license of the root; the clients, the Apache License 2.0
    for c in CLIENTS:
        f = ROOT / 'packages' / c / 'LICENSE'
        text = f.read_bytes() if f.exists() else b''
        if c == 'cli' and text != (ROOT / 'LICENSE').read_bytes(): errors.append(f'{f.relative_to(ROOT)}: missing, or not the LICENSE of the root')
        if c != 'cli' and hashlib.sha256(text).hexdigest() != APACHE: errors.append(f'{f.relative_to(ROOT)}: missing, or not the Apache License 2.0')
else:
    for f, (content, count, without) in built.items():
        f.write_text(content, 'utf8')
        print(f'{f.relative_to(ROOT)}: {count}, {len(content) // 1024} KB', *(f'  without a text: {w}' for w in without), sep='\n')
if errors: sys.exit('licenses:\n  ' + '\n  '.join(errors))
if sys.argv[1:] == ['check']: print('licenses: ok (' + ', '.join(f'{f.parent.name} {count}' for f, (_, count, _) in built.items()) + ')')
