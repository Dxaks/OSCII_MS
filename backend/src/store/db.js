import crypto from "node:crypto";
import { Pool } from "pg";
import { DATABASE_URL } from "../config.js";

const connectionString =
  DATABASE_URL || "postgres://oscii_ms:oscii_ms@127.0.0.1:5432/oscii_ms";

const pool = new Pool({
  connectionString,
  max: Number(process.env.PGPOOL_MAX || 10),
});

// Snapshot rewrites must coordinate with result writes across all backend
// processes. Shared locks let student saves proceed concurrently; the
// exclusive lock prevents a snapshot rewrite from racing those saves.
const WRITE_LOCK_NAMESPACE = 19796;
const WRITE_LOCK_ID = 1;

let schemaReady = false;

export async function ensureDb() {
  if (schemaReady) {
    return;
  }

  const client = await connectSchemaClient();

  try {
    await client.query("BEGIN");
    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id text PRIMARY KEY,
        surname text NOT NULL,
        firstname text NOT NULL,
        username text NOT NULL UNIQUE,
        role text NOT NULL,
        admission_no text,
        image text NOT NULL DEFAULT '',
        password_hash jsonb NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS stations (
        id text PRIMARY KEY,
        name text NOT NULL UNIQUE,
        description text NOT NULL DEFAULT '',
        question_name TEXT NOT NULL DEFAULT '',
        procedure_name TEXT NOT NULL DEFAULT '',
        procedure_items jsonb NOT NULL DEFAULT '[]'::jsonb,
        assigned_examiner_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
        questions jsonb NOT NULL DEFAULT '[]'::jsonb,
        question_timer jsonb NOT NULL DEFAULT '{"enabled":false,"duration":0}'::jsonb,
        procedure_timer jsonb NOT NULL DEFAULT '{"enabled":false,"duration":0}'::jsonb,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);

    await client.query(`
      ALTER TABLE stations
      ADD COLUMN IF NOT EXISTS question_name text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS procedure_name text NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS assigned_examiner_ids jsonb NOT NULL DEFAULT '[]'::jsonb
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS results (
        id text PRIMARY KEY,
        student_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        station_id text NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
        procedure_results jsonb NOT NULL DEFAULT '[]'::jsonb,
        question_results jsonb NOT NULL DEFAULT '[]'::jsonb,
        procedure_total numeric NOT NULL DEFAULT 0,
        question_total numeric NOT NULL DEFAULT 0,
        procedure_percentage numeric NOT NULL DEFAULT 0,
        question_percentage numeric NOT NULL DEFAULT 0,
        status jsonb NOT NULL DEFAULT '{"procedure":"in-progress","question":"in-progress"}'::jsonb,
        student_answers jsonb NOT NULL DEFAULT '{}'::jsonb,
        current_question_index integer NOT NULL DEFAULT 0,
        time_remaining integer,
        procedure_time_remaining integer,
        procedure_scores jsonb NOT NULL DEFAULT '{}'::jsonb,
        procedure_revision integer NOT NULL DEFAULT 0,
        question_revision integer NOT NULL DEFAULT 0,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(student_id, station_id)
      );
    `);

    await client.query(`
      ALTER TABLE results
      ADD COLUMN IF NOT EXISTS procedure_revision integer NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS question_revision integer NOT NULL DEFAULT 0
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS global_assessment_configs (
        assessment_type text PRIMARY KEY CHECK (assessment_type IN ('viva', 'research')),
        enabled boolean NOT NULL DEFAULT false,
        maximum_mark integer NOT NULL DEFAULT 10 CHECK (maximum_mark > 0),
        locked boolean NOT NULL DEFAULT false,
        updated_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    await client.query(`
      ALTER TABLE global_assessment_configs
      ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS global_assessment_results (
        id text PRIMARY KEY,
        student_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        assessment_type text NOT NULL CHECK (assessment_type IN ('viva', 'research')),
        score integer NOT NULL CHECK (score >= 0),
        maximum_mark integer NOT NULL CHECK (maximum_mark > 0),
        revision integer NOT NULL DEFAULT 1,
        assessed_by text REFERENCES users(id) ON DELETE SET NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(student_id, assessment_type),
        CHECK (score <= maximum_mark)
      );
    `);
    await client.query(`
      INSERT INTO global_assessment_configs (assessment_type, enabled, maximum_mark)
      VALUES ('viva', false, 10), ('research', false, 10)
      ON CONFLICT (assessment_type) DO NOTHING
    `);
    await client.query(`
      UPDATE global_assessment_configs config
      SET locked = true
      WHERE EXISTS (
        SELECT 1 FROM global_assessment_results result
        WHERE result.assessment_type = config.assessment_type
      )
    `);

    await client.query("COMMIT");
    schemaReady = true;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function connectSchemaClient() {
  try {
    return await pool.connect();
  } catch (error) {
    if (!isMissingDatabaseError(error)) {
      throw error;
    }

    await createDatabaseIfMissing();
    return pool.connect();
  }
}

async function createDatabaseIfMissing() {
  const databaseName = getDatabaseName(connectionString);

  if (!databaseName) {
    throw new Error("DATABASE_URL must include a database name");
  }

  const maintenanceConnectionString = setDatabaseName(connectionString, "postgres");
  const maintenancePool = new Pool({
    connectionString: maintenanceConnectionString,
    max: 1,
  });

  const client = await maintenancePool.connect();

  try {
    const exists = await client.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [databaseName],
    );

    if (exists.rowCount > 0) {
      return;
    }

    await client.query(`CREATE DATABASE ${escapeIdentifier(databaseName)}`);
  } finally {
    client.release();
    await maintenancePool.end();
  }
}

function getDatabaseName(url) {
  try {
    const parsed = new URL(url);
    const databaseName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
    return databaseName || "";
  } catch {
    return "";
  }
}

function setDatabaseName(url, databaseName) {
  const parsed = new URL(url);
  parsed.pathname = `/${databaseName}`;
  return parsed.toString();
}

function escapeIdentifier(identifier) {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function isMissingDatabaseError(error) {
  return (
    error?.code === "3D000" ||
    /database .* does not exist/i.test(error?.message || "")
  );
}

export async function readDb(queryClient = pool) {
  await ensureDb();

  const usersResult = await queryClient.query(
    "SELECT * FROM users ORDER BY created_at ASC"
  );

  const stationsResult = await queryClient.query(
    "SELECT * FROM stations ORDER BY created_at ASC"
  );

  const resultsResult = await queryClient.query(
    "SELECT * FROM results ORDER BY created_at ASC"
  );
  const assessmentConfigsResult = await queryClient.query(
    "SELECT * FROM global_assessment_configs ORDER BY assessment_type ASC",
  );
  const globalAssessmentResultsResult = await queryClient.query(
    "SELECT * FROM global_assessment_results ORDER BY created_at ASC",
  );

  return {
    users: usersResult.rows.map(mapUserRow),
    stations: stationsResult.rows.map(mapStationRow),
    results: resultsResult.rows.map(mapResultRow),
    assessmentConfigs: assessmentConfigsResult.rows.map(mapAssessmentConfigRow),
    globalAssessmentResults: globalAssessmentResultsResult.rows.map(mapGlobalAssessmentResultRow),
  };
}



export async function writeDb(db, queryClient = null) {
  await ensureDb();

  const users = normalizeCollection(db?.users);
  const stations = normalizeCollection(db?.stations);
  const results = filterValidResults(
    dedupeResults(normalizeCollection(db?.results)),
    users,
    stations,
  );
  const assessmentConfigs = normalizeCollection(db?.assessmentConfigs);
  const globalAssessmentResults = filterValidGlobalAssessmentResults(
    dedupeGlobalAssessmentResults(normalizeCollection(db?.globalAssessmentResults)),
    users,
  );

  const ownsClient = queryClient == null;
  const client = queryClient || await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query(`
      TRUNCATE TABLE
        global_assessment_results,
        global_assessment_configs,
        results,
        stations,
        users
      RESTART IDENTITY CASCADE
    `);

    for (const user of users) {
      await client.query(
        `
          INSERT INTO users (
            id,
            surname,
            firstname,
            username,
            role,
            admission_no,
            image,
            password_hash,
            created_at,
            updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
        `,
        [
          user.id || makeId(),
          user.surname || "",
          user.firstname || "",
          user.username || "",
          user.role || "student",
          user.admissionNo ?? user.admission_no ?? null,
          user.image || "",
          user.passwordHash || user.password_hash || null,
          user.createdAt || user.created_at || new Date().toISOString(),
          user.updatedAt || user.updated_at || new Date().toISOString(),
        ],
      );
    }

    for (const station of stations) {
      await client.query(
        `
          INSERT INTO stations (
            id,
            name,
            description,
            question_name,
            procedure_name,
            procedure_items,
            assigned_examiner_ids,
            questions,
            question_timer,
            procedure_timer,
            created_at,
            updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12)
        `,
        [
          station.id || makeId(),
          station.name || "",
          station.description || "",
          station.questionName || station.question_name || `Question ${station.name}`,
          station.procedureName || station.procedure_name || `Procedure ${station.name}`,
          JSON.stringify(normalizeCollection(station.procedureItems ?? station.procedure_items)),
          JSON.stringify(normalizeCollection(station.assignedExaminerIds ?? station.assigned_examiner_ids)),
          JSON.stringify(normalizeCollection(station.questions)),
          JSON.stringify(station.questionTimer ?? station.question_timer ?? { enabled: false, duration: 0 }),
          JSON.stringify(station.procedureTimer ?? station.procedure_timer ?? { enabled: false, duration: 0 }),
          station.createdAt || station.created_at || new Date().toISOString(),
          station.updatedAt || station.updated_at || new Date().toISOString(),
        ],
      );
    }

    for (const result of results) {
      await client.query(
        `
          INSERT INTO results (
            id,
            student_id,
            station_id,
            procedure_results,
            question_results,
            procedure_total,
            question_total,
            procedure_percentage,
            question_percentage,
            status,
            student_answers,
            current_question_index,
            time_remaining,
            procedure_time_remaining,
            procedure_scores,
            procedure_revision,
            question_revision,
            created_at,
            updated_at
          ) VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15::jsonb,$16,$17,$18,$19)
        `,
        [
          result.id || makeId(),
          result.studentId || result.student_id,
          result.stationId || result.station_id,
          JSON.stringify(normalizeCollection(result.procedureResults ?? result.procedure_results)),
          JSON.stringify(normalizeCollection(result.questionResults ?? result.question_results)),
          numberOrZero(result.procedureTotal ?? result.procedure_total),
          numberOrZero(result.questionTotal ?? result.question_total),
          numberOrZero(result.procedurePercentage ?? result.procedure_percentage),
          numberOrZero(result.questionPercentage ?? result.question_percentage),
          JSON.stringify(result.status || { procedure: "in-progress", question: "in-progress" }),
          JSON.stringify(result.studentAnswers ?? result.student_answers ?? {}),
          Number(result.currentQuestionIndex ?? result.current_question_index ?? 0),
          result.timeRemaining ?? result.time_remaining ?? null,
          result.procedureTimeRemaining ?? result.procedure_time_remaining ?? null,
          JSON.stringify(result.procedureScores ?? result.procedure_scores ?? {}),
          Number(result.procedureRevision ?? result.procedure_revision ?? 0),
          Number(result.questionRevision ?? result.question_revision ?? 0),
          result.createdAt || result.created_at || new Date().toISOString(),
          result.updatedAt || result.updated_at || new Date().toISOString(),
        ],
      );
    }

    for (const config of assessmentConfigs) {
      if (!["viva", "research"].includes(config.assessmentType ?? config.assessment_type)) continue;
      await client.query(
        `INSERT INTO global_assessment_configs (assessment_type, enabled, maximum_mark, locked, updated_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          config.assessmentType ?? config.assessment_type,
          Boolean(config.enabled),
          Math.max(1, Math.trunc(Number(config.maximumMark ?? config.maximum_mark) || 10)),
          Boolean(config.locked),
          config.updatedAt || config.updated_at || new Date().toISOString(),
        ],
      );
    }

    for (const result of globalAssessmentResults) {
      await client.query(
        `INSERT INTO global_assessment_results (
          id, student_id, assessment_type, score, maximum_mark, revision,
          assessed_by, created_at, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          result.id || makeId(),
          result.studentId,
          result.assessmentType,
          result.score,
          result.maximumMark,
          result.revision,
          result.assessedBy || null,
          result.createdAt || new Date().toISOString(),
          result.updatedAt || new Date().toISOString(),
        ],
      );
    }

    await client.query("COMMIT");
    return structuredClone({
      users: users.map(normalizeUserLike),
      stations: stations.map(normalizeStationLike),
      results: results.map(normalizeResultLike),
      assessmentConfigs: assessmentConfigs.map(normalizeAssessmentConfigLike),
      globalAssessmentResults: globalAssessmentResults.map(normalizeGlobalAssessmentResultLike),
    });
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    if (ownsClient) {
      client.release();
    }
  }
}

export async function updateDb(
  mutator,
  { preserveResults = true, preserveGlobalAssessments = true } = {},
) {
  await ensureDb();
  const client = await pool.connect();
  let lockAcquired = false;

  try {
    await acquireWriteLock(client, false);
    lockAcquired = true;

    // Read and rewrite while holding the exclusive lock. Result POST/PATCH
    // operations use the matching shared lock, so no result save can slip
    // between this read and the TRUNCATE/reinsert transaction.
    const db = await readDb(client);
    const nextDb = await mutator(db) || db;

    // Current admin mutations change users/stations, not results. Preserve
    // result rows read under the lock so callbacks holding an older snapshot
    // cannot restore stale answers, scores, or statuses.
    if (preserveResults) {
      nextDb.results = db.results;
    }
    if (preserveGlobalAssessments) {
      nextDb.assessmentConfigs = db.assessmentConfigs;
      nextDb.globalAssessmentResults = db.globalAssessmentResults;
    }

    return await writeDb(nextDb, client);
  } finally {
    if (lockAcquired) {
      await releaseWriteLock(client, false);
    } else {
      client.release();
    }
  }
}

export async function updateGlobalAssessmentConfig(assessmentType, config) {
  await ensureDb();
  const client = await pool.connect();
  let lockAcquired = false;
  let transactionStarted = false;

  try {
    await acquireWriteLock(client, false);
    lockAcquired = true;
    await client.query("BEGIN");
    transactionStarted = true;

    const existingConfig = await client.query(
      "SELECT * FROM global_assessment_configs WHERE assessment_type = $1 FOR UPDATE",
      [assessmentType],
    );
    if (existingConfig.rowCount === 0) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return { notFound: true };
    }

    if (existingConfig.rows[0].locked) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return {
        locked: true,
        config: mapAssessmentConfigRow(existingConfig.rows[0]),
      };
    }

    const updated = await client.query(
      `UPDATE global_assessment_configs
       SET enabled = $2, maximum_mark = $3, updated_at = NOW()
       WHERE assessment_type = $1
       RETURNING *`,
      [assessmentType, config.enabled, config.maximumMark],
    );
    await client.query("COMMIT");
    transactionStarted = false;
    return { config: mapAssessmentConfigRow(updated.rows[0]) };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    if (lockAcquired) {
      await releaseWriteLock(client, false);
    } else {
      client.release();
    }
  }
}

export async function saveGlobalAssessmentResult({
  assessmentType,
  studentId,
  score,
  expectedRevision,
  assessedBy,
}) {
  await ensureDb();
  const client = await pool.connect();
  let lockAcquired = false;
  let transactionStarted = false;

  try {
    // This exclusive lock coordinates scoring with config changes and station
    // result saves, making the readiness check and first score one operation.
    await acquireWriteLock(client, false);
    lockAcquired = true;
    await client.query("BEGIN");
    transactionStarted = true;

    const userResult = await client.query(
      "SELECT role FROM users WHERE id = $1",
      [assessedBy],
    );
    if (userResult.rows[0]?.role !== "moderator") {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return { forbidden: true };
    }

    const studentResult = await client.query(
      "SELECT role FROM users WHERE id = $1",
      [studentId],
    );
    if (studentResult.rows[0]?.role !== "student") {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return { studentNotFound: true };
    }

    const configResult = await client.query(
      "SELECT * FROM global_assessment_configs WHERE assessment_type = $1 FOR UPDATE",
      [assessmentType],
    );
    const config = configResult.rows[0];
    if (!config || !config.enabled) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return { disabled: true };
    }
    if (!Number.isInteger(score) || score < 0 || score > config.maximum_mark) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return { invalidScore: true, maximumMark: config.maximum_mark };
    }

    const currentResult = await client.query(
      `SELECT * FROM global_assessment_results
       WHERE student_id = $1 AND assessment_type = $2
       FOR UPDATE`,
      [studentId, assessmentType],
    );
    const current = currentResult.rows[0];

    if (!current) {
      const stationsResult = await client.query("SELECT id FROM stations");
      if (stationsResult.rowCount === 0) {
        await client.query("ROLLBACK");
        transactionStarted = false;
        return { notReady: true };
      }
      const incompleteResult = await client.query(
        `SELECT 1
         FROM stations station
         LEFT JOIN results result
           ON result.station_id = station.id AND result.student_id = $1
         WHERE result.id IS NULL
            OR result.status ->> 'procedure' IS DISTINCT FROM 'completed'
            OR result.status ->> 'question' IS DISTINCT FROM 'completed'
         LIMIT 1`,
        [studentId],
      );
      if (incompleteResult.rowCount > 0) {
        await client.query("ROLLBACK");
        transactionStarted = false;
        return { notReady: true };
      }
    }

    if ((!current && expectedRevision !== 0) ||
        (current && Number(current.revision) !== expectedRevision)) {
      await client.query("ROLLBACK");
      transactionStarted = false;
      return {
        conflict: true,
        current: current ? mapGlobalAssessmentResultRow(current) : null,
      };
    }

    let savedResult;
    if (current) {
      await client.query(
        `UPDATE global_assessment_configs
         SET locked = true, updated_at = NOW()
         WHERE assessment_type = $1`,
        [assessmentType],
      );
      const updated = await client.query(
        `UPDATE global_assessment_results
         SET score = $3, maximum_mark = $4, assessed_by = $5,
             revision = revision + 1, updated_at = NOW()
         WHERE student_id = $1 AND assessment_type = $2
         RETURNING *`,
        [studentId, assessmentType, score, config.maximum_mark, assessedBy],
      );
      savedResult = mapGlobalAssessmentResultRow(updated.rows[0]);
    } else {
      await client.query(
        `UPDATE global_assessment_configs
         SET locked = true, updated_at = NOW()
         WHERE assessment_type = $1`,
        [assessmentType],
      );
      const inserted = await client.query(
        `INSERT INTO global_assessment_results (
           id, student_id, assessment_type, score, maximum_mark, revision,
           assessed_by, created_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5,1,$6,NOW(),NOW())
         RETURNING *`,
        [makeId(), studentId, assessmentType, score, config.maximum_mark, assessedBy],
      );
      savedResult = mapGlobalAssessmentResultRow(inserted.rows[0]);
    }

    await client.query("COMMIT");
    transactionStarted = false;
    return { result: savedResult };
  } catch (error) {
    if (transactionStarted) await client.query("ROLLBACK");
    throw error;
  } finally {
    if (lockAcquired) {
      await releaseWriteLock(client, false);
    } else {
      client.release();
    }
  }
}

export function makeId() {
  return crypto.randomUUID();
}

async function acquireWriteLock(client, shared) {
  const lockFunction = shared ? "pg_advisory_lock_shared" : "pg_advisory_lock";
  await client.query(`SELECT ${lockFunction}($1, $2)`, [
    WRITE_LOCK_NAMESPACE,
    WRITE_LOCK_ID,
  ]);
}

async function releaseWriteLock(client, shared) {
  const unlockFunction = shared
    ? "pg_advisory_unlock_shared"
    : "pg_advisory_unlock";

  try {
    const result = await client.query(
      `SELECT ${unlockFunction}($1, $2) AS unlocked`,
      [WRITE_LOCK_NAMESPACE, WRITE_LOCK_ID],
    );

    if (!result.rows[0]?.unlocked) {
      throw new Error("PostgreSQL write lock was not held by this connection.");
    }

    client.release();
  } catch (error) {
    // Destroy the connection if its session lock could not be released.
    client.release(error);
    throw error;
  }
}

function mapUserRow(row) {
  return {
    id: row.id,
    surname: row.surname,
    firstname: row.firstname,
    username: row.username,
    role: row.role,
    admissionNo: row.admission_no,
    image: row.image || "",
    passwordHash: row.password_hash,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapStationRow(row) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    questionName: row.question_name || `Question ${row.name}`,
    procedureName: row.procedure_name || `Procedure ${row.name}`,
    procedureItems: parseJson(row.procedure_items, []),
    assignedExaminerIds: parseJson(row.assigned_examiner_ids, []),
    questions: parseJson(row.questions, []),
    questionTimer: parseJson(row.question_timer, { enabled: false, duration: 0 }),
    procedureTimer: parseJson(row.procedure_timer, { enabled: false, duration: 0 }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapResultRow(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    stationId: row.station_id,
    procedureResults: parseJson(row.procedure_results, []),
    questionResults: parseJson(row.question_results, []),
    procedureTotal: numberOrZero(row.procedure_total),
    questionTotal: numberOrZero(row.question_total),
    procedurePercentage: numberOrZero(row.procedure_percentage),
    questionPercentage: numberOrZero(row.question_percentage),
    status: parseJson(row.status, { procedure: "in-progress", question: "in-progress" }),
    studentAnswers: parseJson(row.student_answers, {}),
    currentQuestionIndex: Number(row.current_question_index || 0),
    timeRemaining: row.time_remaining,
    procedureTimeRemaining: row.procedure_time_remaining,
    procedureScores: parseJson(row.procedure_scores, {}),
    procedureRevision: Number(row.procedure_revision || 0),
    questionRevision: Number(row.question_revision || 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapAssessmentConfigRow(row) {
  return {
    assessmentType: row.assessment_type,
    enabled: Boolean(row.enabled),
    maximumMark: Number(row.maximum_mark),
    locked: Boolean(row.locked),
    updatedAt: row.updated_at,
  };
}

function mapGlobalAssessmentResultRow(row) {
  return {
    id: row.id,
    studentId: row.student_id,
    assessmentType: row.assessment_type,
    score: Number(row.score),
    maximumMark: Number(row.maximum_mark),
    revision: Number(row.revision),
    assessedBy: row.assessed_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}


export async function updateResultById(resultId, payload) {
  await ensureDb();
  const client = await pool.connect();
  let lockAcquired = false;

  try {
  await acquireWriteLock(client, true);
  lockAcquired = true;

  const phase = payload.assessmentPhase;
  if (phase !== "procedure" && phase !== "question") {
    throw new Error("assessmentPhase must be procedure or question");
  }

  const isProcedure = phase === "procedure";
  const expectedRevision = Number(payload.revision ?? 0);
  const result = isProcedure
    ? await client.query(
        `
          UPDATE results
          SET
            procedure_results = COALESCE($1::jsonb, procedure_results),
            procedure_total = COALESCE($2::numeric, procedure_total),
            procedure_percentage = COALESCE($3::numeric, procedure_percentage),
            procedure_time_remaining = COALESCE($4::integer, procedure_time_remaining),
            procedure_scores = COALESCE($5::jsonb, procedure_scores),
            status = jsonb_set(
              status,
              '{procedure}',
              to_jsonb(COALESCE($6::jsonb ->> 'procedure', status ->> 'procedure', 'in-progress'))
            ),
            procedure_revision = procedure_revision + 1,
            updated_at = NOW()
          WHERE id = $7
            AND procedure_revision = $8
            AND status ->> 'procedure' <> 'completed'
          RETURNING *
        `,
        [
          payload.procedureResults == null ? null : JSON.stringify(payload.procedureResults),
          payload.procedureTotal ?? null,
          payload.procedurePercentage ?? null,
          payload.procedureTimeRemaining ?? null,
          payload.procedureScores == null ? null : JSON.stringify(payload.procedureScores),
          payload.status == null ? null : JSON.stringify(payload.status),
          resultId,
          expectedRevision,
        ],
      )
    : await client.query(
        `
          UPDATE results
          SET
            question_results = COALESCE($1::jsonb, question_results),
            question_total = COALESCE($2::numeric, question_total),
            question_percentage = COALESCE($3::numeric, question_percentage),
            student_answers = COALESCE($4::jsonb, student_answers),
            current_question_index = COALESCE($5::integer, current_question_index),
            time_remaining = COALESCE($6::integer, time_remaining),
            status = jsonb_set(
              status,
              '{question}',
              to_jsonb(COALESCE($7::jsonb ->> 'question', status ->> 'question', 'in-progress'))
            ),
            question_revision = question_revision + 1,
            updated_at = NOW()
          WHERE id = $8
            AND question_revision = $9
            AND status ->> 'question' <> 'completed'
          RETURNING *
        `,
        [
          payload.questionResults == null ? null : JSON.stringify(payload.questionResults),
          payload.questionTotal ?? null,
          payload.questionPercentage ?? null,
          payload.studentAnswers == null ? null : JSON.stringify(payload.studentAnswers),
          payload.currentQuestionIndex ?? null,
          payload.timeRemaining ?? null,
          payload.status == null ? null : JSON.stringify(payload.status),
          resultId,
          expectedRevision,
        ],
      );

  if (result.rowCount === 0) {
    const currentResult = await client.query(
      "SELECT * FROM results WHERE id = $1",
      [resultId],
    );
    if (currentResult.rowCount === 0) return null;
    return {
      conflict: true,
      current: mapResultRow(currentResult.rows[0]),
    };
  }

  return mapResultRow(result.rows[0]);
  } finally {
    if (lockAcquired) {
      await releaseWriteLock(client, true);
    } else {
      client.release();
    }
  }
}


export async function createResultIfNotExists(result) {
    await ensureDb();
    const client = await pool.connect();
    let lockAcquired = false;

    try {
    await acquireWriteLock(client, true);
    lockAcquired = true;

    const queryResult = await client.query(
        `
        INSERT INTO results (
            id,
            student_id,
            station_id,
            procedure_results,
            question_results,
            procedure_total,
            question_total,
            procedure_percentage,
            question_percentage,
            status,
            student_answers,
            current_question_index,
            time_remaining,
            procedure_time_remaining,
            procedure_scores,
            created_at,
            updated_at
        )
        VALUES (
            $1, $2, $3, $4::jsonb, $5::jsonb,
            $6, $7, $8, $9, $10::jsonb,
            $11::jsonb, $12, $13, $14,
            $15::jsonb, NOW(), NOW()
        )
        ON CONFLICT (student_id, station_id)
        DO UPDATE SET id = results.id
        RETURNING *
        `,
        [
            result.id,
            result.studentId,
            result.stationId,
            JSON.stringify(result.procedureResults),
            JSON.stringify(result.questionResults),
            result.procedureTotal,
            result.questionTotal,
            result.procedurePercentage,
            result.questionPercentage,
            JSON.stringify(result.status),
            JSON.stringify(result.studentAnswers),
            result.currentQuestionIndex,
            result.timeRemaining,
            result.procedureTimeRemaining,
            JSON.stringify(result.procedureScores),
        ],
    );

    return mapResultRow(queryResult.rows[0]);
    } finally {
      if (lockAcquired) {
        await releaseWriteLock(client, true);
      } else {
        client.release();
      }
    }
}


function normalizeCollection(value) {
  if (Array.isArray(value)) {
    return value;
  }

  if (value && typeof value === "object") {
    return Object.values(value);
  }

  return [];
}

function dedupeResults(results) {
  const deduped = new Map();

  for (const result of results) {
    if (!result || typeof result !== "object") {
      continue;
    }

    const key =
      result.id ||
      (result.studentId && result.stationId
        ? `${result.studentId}:${result.stationId}`
        : makeId());

    deduped.set(key, result);
  }

  return Array.from(deduped.values());
}

function dedupeGlobalAssessmentResults(results) {
  const deduped = new Map();
  for (const result of results) {
    if (!result || typeof result !== "object") continue;
    const studentId = result.studentId ?? result.student_id;
    const assessmentType = result.assessmentType ?? result.assessment_type;
    if (studentId && ["viva", "research"].includes(assessmentType)) {
      deduped.set(`${studentId}:${assessmentType}`, result);
    }
  }
  return [...deduped.values()];
}

function filterValidGlobalAssessmentResults(results, users) {
  const studentIds = new Set(
    users.filter((user) => user?.role === "student").map((user) => user.id),
  );
  const userIds = new Set(users.map((user) => user?.id).filter(Boolean));
  return results.filter((result) => {
    const score = Number(result.score);
    const maximumMark = Number(result.maximumMark ?? result.maximum_mark);
    return (
      studentIds.has(result.studentId ?? result.student_id) &&
      ["viva", "research"].includes(result.assessmentType ?? result.assessment_type) &&
      Number.isInteger(score) &&
      Number.isInteger(maximumMark) &&
      maximumMark > 0 &&
      score >= 0 &&
      score <= maximumMark
    );
  }).map((result) => ({
    ...normalizeGlobalAssessmentResultLike(result),
    assessedBy: userIds.has(result.assessedBy ?? result.assessed_by)
      ? result.assessedBy ?? result.assessed_by
      : null,
  }));
}

function filterValidResults(results, users, stations) {
  const validUserIds = new Set(users.map((user) => user?.id).filter(Boolean));
  const validStationIds = new Set(
    stations.map((station) => station?.id).filter(Boolean),
  );

  return results.filter((result) => {
    if (!result || typeof result !== "object") {
      return false;
    }

    return (
      validUserIds.has(result.studentId) &&
      validStationIds.has(result.stationId)
    );
  });
}

function parseJson(value, fallback) {
  if (value == null) {
    return fallback;
  }

  if (typeof value === "object") {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function numberOrZero(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function normalizeUserLike(user) {
  return {
    id: user.id,
    surname: user.surname,
    firstname: user.firstname,
    username: user.username,
    role: user.role,
    admissionNo: user.admissionNo ?? null,
    image: user.image || "",
    passwordHash: user.passwordHash || null,
    createdAt: user.createdAt || new Date().toISOString(),
    updatedAt: user.updatedAt || new Date().toISOString(),
  };
}

function normalizeStationLike(station) {
  return {
    id: station.id,
    name: station.name,
    description: station.description || "",
    procedureItems: normalizeCollection(station.procedureItems),
    assignedExaminerIds: normalizeCollection(station.assignedExaminerIds),
    questions: normalizeCollection(station.questions),
    questionTimer: station.questionTimer || { enabled: false, duration: 0 },
    procedureTimer: station.procedureTimer || { enabled: false, duration: 0 },
    createdAt: station.createdAt || new Date().toISOString(),
    updatedAt: station.updatedAt || new Date().toISOString(),
  };
}

function normalizeResultLike(result) {
  return {
    id: result.id,
    studentId: result.studentId,
    stationId: result.stationId,
    procedureResults: normalizeCollection(result.procedureResults),
    questionResults: normalizeCollection(result.questionResults),
    procedureTotal: numberOrZero(result.procedureTotal),
    questionTotal: numberOrZero(result.questionTotal),
    procedurePercentage: numberOrZero(result.procedurePercentage),
    questionPercentage: numberOrZero(result.questionPercentage),
    status: result.status || { procedure: "in-progress", question: "in-progress" },
    studentAnswers: result.studentAnswers || {},
    currentQuestionIndex: Number(result.currentQuestionIndex || 0),
    timeRemaining: result.timeRemaining ?? null,
    procedureTimeRemaining: result.procedureTimeRemaining ?? null,
    procedureScores: result.procedureScores || {},
    procedureRevision: Number(result.procedureRevision || 0),
    questionRevision: Number(result.questionRevision || 0),
    createdAt: result.createdAt || new Date().toISOString(),
    updatedAt: result.updatedAt || new Date().toISOString(),
  };
}

function normalizeAssessmentConfigLike(config) {
  return {
    assessmentType: config.assessmentType ?? config.assessment_type,
    enabled: Boolean(config.enabled),
    maximumMark: Math.max(
      1,
      Math.trunc(Number(config.maximumMark ?? config.maximum_mark) || 10),
    ),
    locked: Boolean(config.locked),
    updatedAt: config.updatedAt || config.updated_at || new Date().toISOString(),
  };
}

function normalizeGlobalAssessmentResultLike(result) {
  return {
    id: result.id || makeId(),
    studentId: result.studentId ?? result.student_id,
    assessmentType: result.assessmentType ?? result.assessment_type,
    score: Number(result.score),
    maximumMark: Number(result.maximumMark ?? result.maximum_mark),
    revision: Math.max(1, Number(result.revision) || 1),
    assessedBy: result.assessedBy ?? result.assessed_by ?? null,
    createdAt: result.createdAt || result.created_at || new Date().toISOString(),
    updatedAt: result.updatedAt || result.updated_at || new Date().toISOString(),
  };
}
