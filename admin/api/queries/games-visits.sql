-- The games' page loads (admin/CONTRACT.md, Games): one row a page load (`sid`), newest first.
-- @start and @end are instants as strings. A load's rows carry different fields (gpu, ua and os
-- only from `load` on, the place on the server's `geo` row, `path` on page rows), so a rule that
-- drops a load drops it on any row of it: a deploy check, a tester that is not the owner, a
-- SwiftShader card, a robot's user agent, a stills shoot (`cmd`) or a page served on this Mac.
WITH r AS (
  SELECT timestamp AS ts, json_payload AS j, JSON_VALUE(json_payload.sid) AS sid, IFNULL(JSON_VALUE(json_payload.n), '') AS n
  FROM `fps-csarko.dayhike_telemetry._AllLogs`
  WHERE timestamp >= CAST(@start AS TIMESTAMP) AND timestamp < CAST(@end AS TIMESTAMP)
    AND JSON_VALUE(json_payload.svc) = 'telemetry'
    AND IFNULL(JSON_VALUE(json_payload.sid), '') != ''
),
s AS (
  SELECT
    sid,
    MAX(NULLIF(JSON_VALUE(j.vid), '')) AS vid,
    ARRAY_AGG(NULLIF(JSON_VALUE(j.path), '') IGNORE NULLS ORDER BY ts LIMIT 1)[SAFE_OFFSET(0)] AS first_path,
    LOGICAL_OR(n = 'page') AS has_page,
    MIN(ts) AS first_ts,
    MAX(ts) AS last_ts,
    LOGICAL_OR(IFNULL(JSON_VALUE(j.build), '') = 'verify' OR IFNULL(JSON_VALUE(j.verify), '') = 'true'
      OR IFNULL(JSON_VALUE(j.preview), '') = 'true' OR IFNULL(JSON_VALUE(j.wd), '') = 'true') AS checked,
    LOGICAL_OR(IFNULL(JSON_VALUE(j.tester), '') = 'true') AS tester,
    LOGICAL_OR(IFNULL(JSON_VALUE(j.owner), '') = 'true') AS owner,
    LOGICAL_OR(CONTAINS_SUBSTR(IFNULL(JSON_VALUE(j.gpu), ''), 'swiftshader')) AS software,
    -- Cubot is a maker of phones, not a robot.
    LOGICAL_OR(REGEXP_CONTAINS(REGEXP_REPLACE(IFNULL(JSON_VALUE(j.ua), ''), r'(?i)cubot', ''), r'(?i)headlesschrome|bot|crawler|spider|webindex|lighthouse')) AS robot,
    LOGICAL_OR(n = 'cmd') AS shoot,
    LOGICAL_OR(REGEXP_CONTAINS(IFNULL(JSON_VALUE(j.ref), ''), r'^(?:[a-z]+://)?(?:localhost|127\.0\.0\.1)(?:[:/?#]|$)')) AS on_this_mac,
    MAX(JSON_VALUE(j.os)) AS os,
    MAX(JSON_VALUE(j.browser)) AS browser,
    MAX(JSON_VALUE(j.gpu)) AS gpu,
    LOGICAL_OR(JSON_VALUE(j.mobile) = 'true') AS mobile,
    -- The graphics, and `mobile` with them, are read later than the user agent is sent.
    MAX(REGEXP_EXTRACT(IFNULL(JSON_VALUE(j.ua), ''), r'\b(iPhone|iPad|Android)\b')) AS handset,
    -- One row's place, whole: the first that has a country.
    ARRAY_AGG(
      IF(NULLIF(JSON_VALUE(j.cc), '') IS NULL, NULL, STRUCT(
        JSON_VALUE(j.ct) AS city, JSON_VALUE(j.rg) AS region, JSON_VALUE(j.cc) AS country,
        SAFE_CAST(JSON_VALUE(j.la) AS FLOAT64) AS la, SAFE_CAST(JSON_VALUE(j.lo) AS FLOAT64) AS lo))
      IGNORE NULLS ORDER BY ts LIMIT 1)[SAFE_OFFSET(0)] AS place,
    LOGICAL_OR(n IN ('play', 'start_click')) AS pressed,
    LOGICAL_OR(n = 'match_start') AS started,
    LOGICAL_OR(n IN ('win', 'victory') OR IFNULL(JSON_VALUE(j.result), '') = 'won' OR IFNULL(JSON_VALUE(j.outcome), '') = 'escaped') AS finished,
    COUNTIF(n = 'death') AS deaths,
    -- A beat at 0 fps drew nothing (the tab was hidden): neither play time nor in the median.
    COUNTIF(n = 'hb' AND IFNULL(SAFE_CAST(JSON_VALUE(j.fps) AS FLOAT64), -1) != 0) AS beats,
    APPROX_QUANTILES(IF(n = 'hb', NULLIF(SAFE_CAST(JSON_VALUE(j.fps) AS FLOAT64), 0), NULL), 2)[SAFE_OFFSET(1)] AS fps,
    MAX(SAFE_CAST(JSON_VALUE(j.p) AS FLOAT64)) AS far,
    MAX(IF(n = 'end', SAFE_CAST(JSON_VALUE(j.dur) AS FLOAT64), NULL)) AS dur_ms,
    MAX(IF(n = 'ready', SAFE_CAST(JSON_VALUE(j.ms) AS FLOAT64), NULL)) AS ready_ms,
    COUNTIF(n IN ('error', 'device_lost', 'engine_failed', 'connect_fail', 'start_fail', 'webgpu_start_failed')) AS errors,
    LOGICAL_OR(n = 'turned_away') AS away,
    MAX(IF(n = 'turned_away', JSON_VALUE(j.reason), NULL)) AS why,
    MAX(IF(n = 'checkpoint', SAFE_CAST(JSON_VALUE(j.light) AS INT64), NULL)) AS light,
    MAX(IF(n = 'checkpoint', SAFE_CAST(JSON_VALUE(j.checkpoint) AS INT64), NULL)) AS checkpoint,
    STRING_AGG(DISTINCT IF(n = 'phase', JSON_VALUE(j.phase), NULL), ',') AS phases,
    STRING_AGG(DISTINCT IF(n = 'act', JSON_VALUE(j.act), NULL), ',') AS acts
  FROM r
  GROUP BY sid
),
g AS (
  -- The game is the first path's first segment. Rows from before 2026-12-09 carry no path: Day Hike's then.
  SELECT *, IF(first_path IS NULL, IF(has_page, 'dayhike', NULL), REGEXP_EXTRACT(first_path, r'^/([a-z0-9-]+)(?:[/?#]|$)')) AS game
  FROM s
  WHERE NOT checked AND NOT (tester AND NOT owner) AND NOT software AND NOT robot AND NOT shoot AND NOT on_this_mac
)
SELECT
  sid, vid, game,
  FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', first_ts) AS first_at,
  FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%SZ', last_ts) AS last_at,
  owner, os, browser, gpu, mobile OR handset IS NOT NULL AS mobile, handset,
  place.city AS city, place.region AS region, place.country AS country, place.la AS la, place.lo AS lo,
  pressed, started, finished, deaths, beats, fps, far, dur_ms, ready_ms, errors, away, why, light, checkpoint, phases, acts
FROM g
WHERE game IS NOT NULL
ORDER BY first_at DESC, sid
