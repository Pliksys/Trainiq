-- Actividades con la distancia corregida a mano antes de que el ritmo se recalculara: el
-- ritmo guardado aún cuadra con la distancia de las vueltas (la original), pero no con la
-- corregida. Solo esas (más de un 0,3 % de diferencia), y las manuales, que no tienen vueltas.
UPDATE "activities" AS a
SET "avg_speed" = a."distance_m"::float8 / x.secs
FROM (
  SELECT
    "id",
    coalesce(nullif("moving_time_s", 0), "duration_s")::float8 AS secs,
    CASE WHEN "source" = 'manual' THEN NULL ELSE (
      SELECT sum((l->>'distanceM')::float8)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof("laps") = 'array' THEN "laps" ELSE '[]'::jsonb END) AS l
    ) END AS laps_m
  FROM "activities"
) AS x
WHERE a."id" = x."id"
  AND a."distance_m" > 0 AND a."avg_speed" > 0 AND x.secs > 0
  AND abs(a."avg_speed" * x.secs / a."distance_m" - 1) > 0.003
  AND (
    a."source" = 'manual'
    OR (x.laps_m > 0 AND abs(a."avg_speed" * x.secs / x.laps_m - 1) < 0.003)
  );
