-- The structure of the database of the TCK as one JSON (catalog.py writes the schema of λORM from it): the columns of
-- each table, its primary key and its foreign keys.
select json_build_object(
  'columns', (select json_agg(json_build_object('t', table_name, 'c', column_name, 'type', data_type, 'length', character_maximum_length,
      'nullable', is_nullable = 'YES', 'serial', coalesce(column_default like 'nextval(%', false) or is_identity = 'YES') order by table_name, ordinal_position)
    from information_schema.columns where table_schema = 'public'),
  'pks', (select json_agg(json_build_object('t', tc.table_name, 'c', k.column_name) order by tc.table_name, k.ordinal_position)
    from information_schema.table_constraints tc
    join information_schema.key_column_usage k on k.constraint_name = tc.constraint_name and k.table_schema = tc.table_schema
    where tc.constraint_type = 'PRIMARY KEY' and tc.table_schema = 'public'),
  'fks', (select json_agg(json_build_object('name', c.conname, 't', cl.relname, 'rt', rcl.relname,
      'cols', (select json_agg(a.attname order by k.n) from unnest(c.conkey) with ordinality k(attnum, n)
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum),
      'rcols', (select json_agg(a.attname order by k.n) from unnest(c.confkey) with ordinality k(attnum, n)
        join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.attnum)) order by cl.relname, c.conname)
    from pg_constraint c join pg_class cl on cl.oid = c.conrelid join pg_class rcl on rcl.oid = c.confrelid
    join pg_namespace ns on ns.oid = cl.relnamespace where c.contype = 'f' and ns.nspname = 'public')
);
