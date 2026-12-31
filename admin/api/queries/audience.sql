-- Who the visitors are, by dimension, in [start, end). The check beacons (/deploy-check, /depth-check)
-- are left out, and so is every page load (id) that is a bot's or a crawler's (the shared test in
-- _bot.sql).
WITH beacons AS (
  SELECT
    JSON_VALUE(json_payload.n) AS n,
    JSON_VALUE(json_payload.id) AS id,
    json_payload AS j,
    -- The shared bot test, queries/_bot.sql: the collector's flag, a Headless brand, an impossible
    -- device, the Linux fleet from google.com and Day Hike's tooling lobby, over the whole page load.
    {{bot}} AS bot
  FROM `csarko-sh.csarko_visits._AllLogs`
  WHERE timestamp >= TIMESTAMP(@start) AND timestamp < TIMESTAMP(@end)
    AND JSON_VALUE(json_payload.p) NOT IN ('/deploy-check', '/depth-check')
),
-- The page loads that the browser or an extension recoloured (fronts/seen.js, the store page alone).
darkened AS (
  SELECT DISTINCT id FROM beacons WHERE n = 'display' AND JSON_VALUE(j.d.dark) IN ('browser', 'extension')
),
views AS (
  SELECT
    COALESCE(JSON_VALUE(j.s.visit), id) AS visit,
    JSON_VALUE(j.s.cc) AS country,
    JSON_VALUE(j.sw) AS size,
    JSON_VALUE(j.s.bn) AS browser,
    JSON_VALUE(j.s.os) AS system,
    COALESCE(JSON_VALUE(j.lg), JSON_VALUE(j.s.lg)) AS language,
    IF(JSON_VALUE(j.th) = 'light' AND id IN (SELECT id FROM darkened), 'light, darkened by the browser', JSON_VALUE(j.th)) AS theme,
    CASE
      WHEN SAFE_CAST(JSON_VALUE(j.vw) AS INT64) < 400 THEN 'under 400'
      WHEN SAFE_CAST(JSON_VALUE(j.vw) AS INT64) < 800 THEN '400 to 799'
      WHEN SAFE_CAST(JSON_VALUE(j.vw) AS INT64) < 1200 THEN '800 to 1199'
      WHEN SAFE_CAST(JSON_VALUE(j.vw) AS INT64) IS NOT NULL THEN '1200 and up'
    END AS viewport,
    IF(JSON_VALUE(j.tp) = 'true', 'touch', 'pointer') AS touch,
    JSON_VALUE(j.tz) AS timezone,
    -- The network (lib-visits v0.7.0, 2026-11-21): its number and owner as `asn|owner`, its kind
    -- (an ISP or a company when the collector names none), and Chromium's connection hints.
    IF(JSON_VALUE(j.s.an) IS NULL, NULL, CONCAT(JSON_VALUE(j.s.an), '|', IFNULL(JSON_VALUE(j.s.ao), ''))) AS network,
    IF(JSON_VALUE(j.s.an) IS NULL AND JSON_VALUE(j.s.nk) IS NULL, NULL, IFNULL(JSON_VALUE(j.s.nk), 'isp')) AS netkind,
    JSON_VALUE(j.s.ect) AS connection,
    CASE
      WHEN SAFE_CAST(JSON_VALUE(j.s.rtt) AS INT64) < 100 THEN 'under 100 ms'
      WHEN SAFE_CAST(JSON_VALUE(j.s.rtt) AS INT64) < 300 THEN '100 to 299 ms'
      WHEN SAFE_CAST(JSON_VALUE(j.s.rtt) AS INT64) < 1000 THEN '300 to 999 ms'
      WHEN SAFE_CAST(JSON_VALUE(j.s.rtt) AS INT64) IS NOT NULL THEN '1 s and up'
    END AS rtt
  FROM beacons WHERE n = 'view' AND NOT bot
)
SELECT dim, name, COUNT(DISTINCT visit) AS visitors FROM (
  SELECT 'countries' AS dim, country AS name, visit FROM views
  UNION ALL SELECT 'sizes', size, visit FROM views
  UNION ALL SELECT 'browsers', browser, visit FROM views
  UNION ALL SELECT 'systems', system, visit FROM views
  UNION ALL SELECT 'languages', language, visit FROM views
  UNION ALL SELECT 'themes', theme, visit FROM views
  UNION ALL SELECT 'viewports', viewport, visit FROM views
  UNION ALL SELECT 'touch', touch, visit FROM views
  UNION ALL SELECT 'timezones', timezone, visit FROM views
  UNION ALL SELECT 'networks', network, visit FROM views
  UNION ALL SELECT 'netkinds', netkind, visit FROM views
  UNION ALL SELECT 'connections', connection, visit FROM views
  UNION ALL SELECT 'rtts', rtt, visit FROM views
)
WHERE name IS NOT NULL AND name != ''
GROUP BY dim, name
ORDER BY dim, visitors DESC
