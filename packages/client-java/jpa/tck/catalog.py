#!/usr/bin/env python3
"""The lambdaORM.yaml of the database of the TCK from its catalog (catalog.sql): an entity for each table, named as
the table, with a property for each column, its primary key, a relation for each foreign key (and its list back, which
λORM completes), and the mapping to the tables and columns. The provider associates the classes of each test by their
@Table and @Column (P1a). It does what pull of λORM would do: L18 (pull pluralizes the target of a relation twice).
The relations the classes of the TCK declare and the database doesn't (no foreign key for them: tck.Relations writes
them) are added: a relation for each, and its table of links is intermediate; one of a one-to-one (every class that
declares it, a @OneToOne) is oneToOne, whose inverse λORM makes to one. An id that a class generates
(@GeneratedValue) is autoIncrement, its column an identity (identity.sql, next to the schema).
    catalog.py <catalog.json> <lambdaORM.yaml> [relations.json]"""
import json
import re
import os
import sys

TYPES = {
    'integer': 'integer', 'bigint': 'integer', 'smallint': 'integer',
    'numeric': 'decimal', 'real': 'decimal', 'double precision': 'decimal',
    'boolean': 'boolean', 'date': 'date', 'bytea': 'buffer',
    'time without time zone': 'time', 'time with time zone': 'time',
    'timestamp without time zone': 'dateTime', 'timestamp with time zone': 'dateTime',
}


PROCEDURE_TYPES = {'int': 'integer', 'integer': 'integer', 'bigint': 'integer', 'smallint': 'integer', 'text': 'string',
                   'varchar': 'string', 'date': 'date', 'timestamp': 'dateTime', 'numeric': 'decimal', 'real': 'number',
                   'double': 'number', 'boolean': 'boolean'}


def procedures(sprocs, tables):
    """The procedures of the TCK (its sprocs file for PostgreSQL), declared in the domain as the TCK names them (the
    database keeps them in lower case, their mapping): a last out refcursor is no parameter, its rows are the entity of
    the table its body reads (L10)."""
    if not sprocs or not os.path.exists(sprocs):
        return [], []
    text = open(sprocs).read()
    declared, mapped = [], []
    for m in re.finditer(r"CREATE OR REPLACE PROCEDURE\s+(\w+)\s*\(([^)]*)\)(.*?);\s*$", text, re.I | re.M | re.S):
        name, signature, body = m.group(1), m.group(2), m.group(3)
        parameters, rows = [], False
        for part in [p.strip() for p in signature.split(',') if p.strip()]:
            words = part.split()
            mode = words[0].lower() if words[0].lower() in ('in', 'out', 'inout') else 'in'
            if words[0].lower() in ('in', 'out', 'inout'):
                words = words[1:]
            pname, ptype = words[0], (words[1] if len(words) > 1 else 'text').lower()
            if ptype == 'refcursor':
                rows = True
                continue
            parameters.append({'name': pname, 'type': PROCEDURE_TYPES.get(ptype, 'string'), 'mode': mode})
        procedure = {'name': name, 'parameters': parameters}
        if rows:
            read = re.search(r'\bfrom\s+(\w+)', body, re.I)
            if read and read.group(1).lower() in tables:
                procedure['result'] = read.group(1).lower()
        declared.append(procedure)
        mapped.append({'name': name, 'mapping': name.lower(),
                       'parameters': [{'name': p['name'], 'mapping': p['name'].lower()} for p in parameters]})
    return declared, mapped


def main(source, target, declared=None, sprocs=None):
    catalog = json.load(open(source))
    extra = json.load(open(declared)) if declared else []
    tables = {}
    for c in catalog['columns'] or []:
        t = tables.setdefault(c['t'], {'columns': [], 'pk': [], 'fks': []})
        t['columns'].append(c)
    for p in catalog['pks'] or []:
        tables[p['t']]['pk'].append(p['c'])
    for f in catalog['fks'] or []:
        tables[f['t']]['fks'].append(f)
    # the relations of the classes the database doesn't declare: by their table and columns (in lower case, as the
    # catalog of PostgreSQL has them)
    columns_of = {name: {c['c'] for c in t['columns']} for name, t in tables.items()}
    intermediate = set()
    one_to_one = {}
    added = 0
    generated = set()
    for r in extra:
        table = r['table'].lower()
        if table not in tables:
            continue
        if r.get('generated'):
            column = r['generated'].lower()
            c = next((c for c in tables[table]['columns'] if c['c'] == column), None)
            if c and not c['serial'] and c['type'] in ('integer', 'bigint', 'smallint'):
                generated.add((table, column))
                c['serial'] = True
            continue
        if r.get('intermediate'):
            intermediate.add(table)
            continue
        # the key of a class: the primary key of a table the DDL declares without one (its columns, if it has them)
        if 'primaryKey' in r:
            pk = [c.lower() for c in r['primaryKey']]
            if not tables[table]['pk'] and pk and set(pk) <= columns_of[table]:
                tables[table]['pk'] = pk
            continue
        target_table = r['targetTable'].lower()
        cols = [c.lower() for c in r['from']]
        rcols = [c.lower() for c in r['to']]
        if target_table not in tables or not set(cols) <= columns_of[table] or not set(rcols) <= columns_of[target_table]:
            continue
        # a one-to-one when every class that declares it says so (several packages share the tables): its inverse is
        # to one
        votes = one_to_one.setdefault((table, tuple(cols), target_table), set())
        votes.add(bool(r.get('oneToOne')))
        if any(f['cols'] == cols and f['rt'] == target_table for f in tables[table]['fks']):
            continue
        tables[table]['fks'].append({'name': 'rel_' + '_'.join(cols), 't': table, 'rt': target_table, 'cols': cols, 'rcols': rcols})
        added += 1
    entities, mapped = [], []
    for name, t in sorted(tables.items()):
        props = []
        for c in t['columns']:
            p = {'name': c['c'], 'type': TYPES.get(c['type'], 'string')}
            if p['type'] == 'string' and c['length']:
                p['length'] = c['length']
            if not c['nullable']:
                p['required'] = True
            if c['serial']:
                p['autoIncrement'] = True
            props.append(p)
        e = {'name': name, 'properties': props}
        if t['pk']:
            e['primaryKey'] = t['pk']
        fk_columns = {col for f in t['fks'] for col in f['cols']}
        # a table of links: two foreign keys and no other column
        if name in intermediate or len(t['fks']) == 2 and fk_columns == {c['c'] for c in t['columns']}:
            e['intermediate'] = True
        relations = []
        for f in t['fks']:
            one = lambda keys: keys[0] if len(keys) == 1 else keys
            relation = {'name': f['name'], 'from': one(f['cols']), 'entity': f['rt'], 'to': one(f['rcols']),
                        'target': name + '_' + f['name']}
            if one_to_one.get((name, tuple(f['cols']), f['rt'])) == {True}:
                relation['type'] = 'oneToOne'
            relations.append(relation)
        if relations:
            e['relations'] = relations
        entities.append(e)
        mapped.append({'name': name, 'mapping': name,
                       'properties': [{'name': c['c'], 'mapping': c['c']} for c in t['columns']]})
    declared_procedures, mapped_procedures = procedures(sprocs, tables)
    schema = {
        'domain': {'entities': entities, 'procedures': declared_procedures},
        'infrastructure': {
            'mappings': [{'name': 'default', 'entities': mapped, 'procedures': mapped_procedures}],
            'sources': [{'name': 'default', 'dialect': 'PostgreSQL', 'mapping': 'default', 'connection': '${CNN_POSTGRES}'}],
            'stages': [{'name': 'default', 'sources': [{'name': 'default'}]}],
        },
    }
    with open(target, 'w') as out:
        out.write('# Generated by catalog.py from the database of the TCK (YAML is JSON too)\n')
        json.dump(schema, out, indent=1)
    # the ids some class generates and the database doesn't: generated by it (identity), which the DDL of the TCK leaves
    # to the provider (a table of generators); tck.sh runs this
    with open(os.path.join(os.path.dirname(os.path.abspath(target)), 'identity.sql'), 'w') as out:
        for table, column in sorted(generated):
            out.write(f'ALTER TABLE "{table}" ALTER COLUMN "{column}" ADD GENERATED BY DEFAULT AS IDENTITY;\n')
    print(f'{len(generated)} ids generated by the database; ' + f'{len(entities)} entities, {sum(len(t["fks"]) for t in tables.values())} relations ({added} of the classes)')


if __name__ == '__main__':
    main(*sys.argv[1:5])
