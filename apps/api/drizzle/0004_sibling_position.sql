ALTER TABLE "union_children" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Ordem dos irmãos já existentes: os criados por uma descrição seguem a ordem do texto (lista de
-- pessoas novas confirmada), identificados pelo nome com que foram criados (histórico); os
-- restantes seguem a ordem de criação.
WITH np AS (
  SELECT d.tree_id, d.created_at AS dc, e.ord,
         trim(coalesce(e.v->>'firstName', '') || coalesce(' ' || nullif(e.v->>'lastName', ''), '')) AS nm
  FROM descriptions d, jsonb_array_elements(d.applied->'newPeople') WITH ORDINALITY AS e(v, ord)
  WHERE d.status = 'applied' AND e.v->>'mergeInto' IS NULL
),
created AS (
  SELECT a.person_id, a.tree_id, a.created_at, a.meta->>'personName' AS nm
  FROM audit_log a WHERE a.action = 'person.create' AND a.person_id IS NOT NULL
),
matched AS (
  SELECT DISTINCT ON (c.person_id) c.person_id, np.dc, np.ord
  FROM created c JOIN np ON np.tree_id = c.tree_id AND np.nm = c.nm AND c.created_at >= np.dc
  ORDER BY c.person_id, np.dc DESC
),
ranked AS (
  SELECT uc.union_id, uc.child_id,
         row_number() OVER (
           PARTITION BY uc.union_id
           ORDER BY coalesce(m.dc, p.created_at), coalesce(m.ord, 0), p.created_at, p.id
         ) - 1 AS pos
  FROM union_children uc
  JOIN persons p ON p.id = uc.child_id
  LEFT JOIN matched m ON m.person_id = uc.child_id
)
UPDATE union_children uc SET position = r.pos
FROM ranked r WHERE r.union_id = uc.union_id AND r.child_id = uc.child_id;
