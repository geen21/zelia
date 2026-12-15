import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import {
  activeSelection,
  nationalSchoolTargets,
  partnerRecommendations,
  selectionSignature
} from '../email/automations.js'
import { BrevoEmailError, readBrevoStatus, sendBrevoEmail } from '../email/brevo.js'
import { renderAutomationPreview } from '../email/templates/index.js'
import { processDelivery } from '../email/worker.js'
import { expandEmailRun } from '../email/queue.js'
import { storeProviderEvent } from '../email/tracking.js'

const JORIS = '11111111-1111-4111-8111-111111111111'
const STUDENT = '33333333-3333-4333-8333-333333333333'
const PARTNER = '44444444-4444-4444-8444-444444444444'
const LATE_STUDENT = '55555555-5555-4555-8555-555555555555'
const WELCOME = 'welcome'
const RECAP = 'selection_recap'
const SCHOOL = 'school_lead_invite'

function selection() {
  return [
    {
      id: 'formation-10',
      rawId: '10',
      type: 'formation',
      sourceTable: 'formation_france',
      title: 'BTS Informatique',
      schoolName: 'Lycée Exemple',
      city: 'Lyon',
      requestMoreInformation: true
    },
    {
      id: 'formation-11',
      rawId: '11',
      type: 'formation',
      sourceTable: 'formation_france',
      title: 'Bachelor numérique',
      schoolName: 'École Exemple',
      city: 'Grenoble',
      requestMoreInformation: true
    },
    {
      id: 'partner-a',
      rawId: PARTNER,
      type: 'formation',
      sourceTable: 'ecoles_partenaires',
      title: 'Bachelor Développement web',
      requestMoreInformation: false
    }
  ]
}

async function createDatabaseFixture() {
  const db = new PGlite()
  const migration = await readFile(new URL('../database/migration_email_automations.sql', import.meta.url), 'utf8')
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated, service_role;
    CREATE TABLE auth.users (
      id uuid PRIMARY KEY,
      email text,
      raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
      raw_app_meta_data jsonb DEFAULT '{}'::jsonb,
      created_at timestamptz DEFAULT now()
    );
    CREATE TABLE public.profiles (
      id uuid PRIMARY KEY REFERENCES auth.users(id),
      first_name text,
      last_name text
    );
    CREATE TABLE public.informations_complementaires (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
      question_id text NOT NULL,
      question_text text NOT NULL,
      answer_text text,
      created_at timestamptz DEFAULT now()
    );
    CREATE TABLE public.backoffice_audit (
      id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      actor_id uuid REFERENCES auth.users(id),
      action text NOT NULL,
      resource_type text NOT NULL,
      resource_id text NOT NULL,
      reason text,
      changed_fields text[] DEFAULT '{}',
      created_at timestamptz DEFAULT now()
    );
    CREATE TABLE public.ecoles_partenaires (
      id uuid PRIMARY KEY,
      school_name text,
      formation_name text,
      is_active boolean DEFAULT true,
      show_in_results boolean DEFAULT true
    );
    CREATE FUNCTION public.school_selection_array(p_text text)
    RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
    DECLARE value jsonb;
    BEGIN
      value := p_text::jsonb;
      IF jsonb_typeof(value) = 'object' THEN value := value->'candidates'; END IF;
      RETURN CASE WHEN jsonb_typeof(value) = 'array' THEN value ELSE '[]'::jsonb END;
    END $$;
    CREATE FUNCTION public.school_save_selection(p_user uuid, p_text text, p_question text)
    RETURNS void LANGUAGE plpgsql AS $$
    BEGIN
      DELETE FROM public.informations_complementaires
      WHERE user_id = p_user AND question_id = 'orientation_final_selection';
      INSERT INTO public.informations_complementaires(user_id, question_id, question_text, answer_text)
      VALUES(p_user, 'orientation_final_selection', p_question, p_text);
    END $$;
    INSERT INTO auth.users(id, email, raw_user_meta_data, raw_app_meta_data) VALUES
      ('${JORIS}', 'joris.geerdes@21datas.ch', '{}'::jsonb, '{}'::jsonb),
      ('${STUDENT}', 'student@example.com', '{"first_name":"Camille"}'::jsonb, '{"registration_channel":"student_registration"}'::jsonb);
    INSERT INTO public.profiles(id, first_name, last_name)
    VALUES ('${STUDENT}', 'Camille', 'Martin');
    INSERT INTO public.ecoles_partenaires(id, school_name, formation_name)
    VALUES ('${PARTNER}', 'École partenaire', 'Bachelor Développement web');
    GRANT USAGE, SELECT ON SEQUENCE public.backoffice_audit_id_seq TO service_role;
  `)
  await db.exec(migration)
  return { db, migration }
}

function postgresValue(value) {
  return value && typeof value === 'object' && !(value instanceof Date) ? JSON.stringify(value) : value
}

function createSupabaseAdapter(pg) {
  function from(table) {
    const state = { action: 'select', columns: '*', filters: [], payload: null }
    async function execute() {
      const parameters = []
      const where = state.filters.map(([column, value]) => {
        parameters.push(value)
        return `${column} = $${parameters.length}`
      }).join(' AND ')
      const whereSql = where ? ` WHERE ${where}` : ''
      try {
        if (state.action === 'insert') {
          const rows = Array.isArray(state.payload) ? state.payload : [state.payload]
          const result = []
          for (const row of rows) {
            const columns = Object.keys(row)
            const values = Object.values(row).map(postgresValue)
            const placeholders = columns.map((_, index) => `$${index + 1}`)
            const inserted = await pg.query(
              `INSERT INTO public.${table} (${columns.join(',')}) VALUES (${placeholders.join(',')}) RETURNING *`,
              values
            )
            result.push(...inserted.rows)
          }
          return { data: result, error: null }
        }
        if (state.action === 'update') {
          const entries = Object.entries(state.payload)
          const values = entries.map(([, value]) => postgresValue(value))
          const setSql = entries.map(([column], index) => `${column} = $${index + 1}`).join(', ')
          state.filters.forEach(([, value]) => values.push(value))
          const updated = await pg.query(
            `UPDATE public.${table} SET ${setSql}${whereSql.replace(/\$(\d+)/g, (_, number) => `$${Number(number) + entries.length}`)} RETURNING *`,
            values
          )
          return { data: updated.rows, error: null }
        }
        const selected = await pg.query(
          `SELECT ${state.columns || '*'} FROM public.${table}${whereSql}`,
          parameters
        )
        return { data: selected.rows, error: null }
      } catch (error) {
        return { data: null, error }
      }
    }
    const builder = {
      select(columns = '*') { state.columns = columns; return builder },
      eq(column, value) { state.filters.push([column, value]); return builder },
      limit() { return builder },
      maybeSingle: async () => {
        const result = await execute()
        return { data: result.data?.[0] || null, error: result.error }
      },
      single: async () => {
        const result = await execute()
        return { data: result.data?.[0] || null, error: result.error }
      },
      insert(payload) { state.action = 'insert'; state.payload = payload; return builder },
      upsert(payload) { state.action = 'insert'; state.payload = payload; return builder },
      update(payload) { state.action = 'update'; state.payload = payload; return builder },
      then(resolve, reject) { return execute().then(resolve, reject) }
    }
    return builder
  }
  return { from, async rpc(name, args) {
    assert.equal(name, 'email_begin_dispatch')
    const result = await pg.query('SELECT email_begin_dispatch($1,$2) ok', [args.p_delivery, args.p_worker])
    return { data: result.rows[0].ok }
  } }
}

test('email migration seeds disabled automations and queues idempotent signup/selection runs', async () => {
  const { db, migration } = await createDatabaseFixture()
  try {
    await db.exec(migration)
    const automations = (await db.query('SELECT id, enabled, delay_minutes FROM email_automations ORDER BY id')).rows
    assert.equal(automations.length, 3)
    assert.ok(automations.every((row) => row.enabled === false))
    const welcomeContent = (await db.query("SELECT content FROM email_automations WHERE id='welcome'")).rows[0].content
    assert.equal(welcomeContent.headline, 'Bienvenue sur Zélia.')

    await db.exec(`UPDATE email_automations SET enabled = true`)
    const firstWelcome = (await db.query('SELECT email_enqueue_welcome($1) id', [STUDENT])).rows[0].id
    const secondWelcome = (await db.query('SELECT email_enqueue_welcome($1) id', [STUDENT])).rows[0].id
    assert.equal(firstWelcome, secondWelcome)
    assert.equal((await db.query("SELECT count(*)::int count FROM email_runs WHERE automation_id=$1", [WELCOME])).rows[0].count, 1)

    const payload = JSON.stringify(selection())
    await db.query('SELECT school_save_orientation_selection($1,$2,$3)', [
      STUDENT,
      payload,
      'Sélection finale orientation'
    ])
    await db.query('SELECT school_save_orientation_selection($1,$2,$3)', [
      STUDENT,
      JSON.stringify(selection().reverse()),
      'Sélection finale orientation'
    ])
    await db.query('SELECT school_save_orientation_selection($1,$2,$3)', [
      STUDENT,
      payload,
      'Sélection finale orientation'
    ])
    assert.equal((await db.query("SELECT count(*)::int count FROM email_runs WHERE automation_id=$1", [RECAP])).rows[0].count, 1)
    assert.equal((await db.query("SELECT count(*)::int count FROM email_runs WHERE automation_id=$1", [SCHOOL])).rows[0].count, 1)

    const runCount = (await db.query('SELECT count(*)::int count FROM email_runs')).rows[0].count
    await db.query('SELECT school_save_selection($1,$2,$3)', [
      STUDENT,
      JSON.stringify(selection().map((item) => ({ ...item, confirmationPending: true }))),
      'Formations qui m’intéressent'
    ])
    assert.equal((await db.query('SELECT count(*)::int count FROM email_runs')).rows[0].count, runCount, 'Likes do not enqueue emails.')

    await db.exec("UPDATE email_runs SET due_at=now()-interval '1 minute' WHERE status='scheduled'")
    const claimed = (await db.query("SELECT email_claim_runs('fixture-worker', 10) result")).rows[0].result
    assert.equal(claimed.length, 3)
    assert.ok(claimed.every(({ run }) => run.status === 'processing' && run.locked_by === 'fixture-worker'))
    assert.deepEqual((await db.query("SELECT email_claim_runs('fixture-worker-2', 10) result")).rows[0].result, [])
  } finally {
    await db.close()
  }
})

test('email studio migration adds reusable templates, custom workflows and manual runs', async () => {
  const { db } = await createDatabaseFixture()
  try {
    const studio = await readFile(new URL('../database/migration_email_studio.sql', import.meta.url), 'utf8')
    await db.exec("UPDATE email_automations SET subject='Mon ancien sujet' WHERE id='welcome'")
    await db.exec(studio)
    await db.exec(studio)
    assert.equal((await db.query("SELECT subject FROM email_templates WHERE renderer='welcome'")).rows[0].subject,'Mon ancien sujet')
    const state = (await db.query('SELECT id,trigger_type,template_id,is_system,enabled FROM email_automations ORDER BY id')).rows
    assert.equal(state.length, 3)
    assert.ok(state.every((row) => row.enabled === false && row.template_id && row.is_system))
    assert.deepEqual(state.map((row) => row.trigger_type).sort(), [
      'school_selection',
      'selection_confirmed',
      'user_registered'
    ])
    assert.equal((await db.query('SELECT count(*)::int count FROM email_templates')).rows[0].count, 4)

    await db.query("UPDATE email_automations SET enabled=true,enabled_at=now() WHERE id IN ('welcome','selection_recap')")
    const welcomeRun = (await db.query('SELECT email_enqueue_welcome($1) id', [STUDENT])).rows[0].id
    assert.ok(welcomeRun)
    await db.query('SELECT school_save_orientation_selection($1,$2,$3)', [
      STUDENT,
      JSON.stringify(selection()),
      'Sélection studio'
    ])
    assert.equal((await db.query("SELECT count(*)::int count FROM email_runs WHERE automation_id='selection_recap'")).rows[0].count, 1)
    await db.query('DELETE FROM email_runs')

    const template = (await db.query(
      'SELECT email_admin_save_template($1,NULL,$2,$3,$4,$5,$6,$7,$8,$9,$10) result',
      [
        JORIS,
        'Campagne test',
        'Message manuel éditable',
        'simple',
        'Sujet test',
        'Préheader test',
        'Introduction test',
        'Ouvrir Zélia',
        JSON.stringify({ badge: 'TEST', headline: 'Bonjour studio', body: 'Corps personnalisé' }),
        'Création du modèle'
      ]
    )).rows[0].result
    await assert.rejects(
      db.query('SELECT email_admin_create_automation($1,$2,$3,$4,$5,$6,$7)', [
        JORIS,
        'Combinaison invalide',
        'Un modèle bienvenue ne peut pas être manuel.',
        'manual',
        '10000000-0000-4000-8000-000000000001',
        0,
        'Refus attendu'
      ]),
      /EMAIL_TEMPLATE_TRIGGER_CONFLICT/
    )
    const workflow = (await db.query(
      'SELECT email_admin_create_automation($1,$2,$3,$4,$5,$6,$7) result',
      [
        JORIS,
        'Relance manuelle',
        'Envoi créé depuis le studio',
        'manual',
        template.id,
        0,
        'Création du workflow'
      ]
    )).rows[0].result
    assert.equal(workflow.trigger_type, 'manual')
    assert.equal(workflow.is_system, false)
    assert.equal(workflow.enabled, false)

    const runId = (await db.query(
      'SELECT email_admin_enqueue_manual($1,$2,$3,NULL,$4) result',
      [
        JORIS,
        workflow.id,
        JSON.stringify({ templateId: template.id, version: template.updated_at, email: 'manual@example.com', firstName: 'Camille', body: 'Message ponctuel' }),
        'Envoi manuel de contrôle'
      ]
    )).rows[0].result
    const preservedDueAt = '2099-06-10T09:00:00.000Z'
    await db.query("SELECT email_change_schedule($1,$2,$3,'Reporter')", [JORIS,runId,preservedDueAt])
    await db.query('SELECT email_admin_update_automation($1,$2,$3,$4)', [
      JORIS,
      workflow.id,
      JSON.stringify({ delay_minutes: 120 }),
      'Changement de délai sans déplacement de l’envoi manuel'
    ])
    assert.equal(
      new Date((await db.query('SELECT due_at FROM email_runs WHERE id=$1', [runId])).rows[0].due_at).toISOString(),
      preservedDueAt
    )
    await db.query('UPDATE email_runs SET due_at=now() WHERE id=$1', [runId])
    assert.deepEqual((await db.query("SELECT email_claim_runs('paused', 5) result")).rows[0].result, [])
    await db.query("UPDATE email_templates SET subject='Sujet suivant' WHERE id=$1", [template.id])
    await db.query("UPDATE email_automations SET enabled=true,send_window_start='00:00',send_window_end='24:00' WHERE id=$1", [workflow.id])
    const claimed = (await db.query("SELECT email_claim_runs('studio-worker', 5) result")).rows[0].result
    assert.equal(claimed.length, 1)
    assert.equal(claimed[0].run.id, runId)
    assert.equal(claimed[0].automation.trigger_type, 'manual')
    assert.equal(claimed[0].automation.template.name, 'Campagne test')
    await expandEmailRun(createSupabaseAdapter(db), claimed[0], { clientUrl: 'https://zelia.io' })
    const claim = async () => (await db.query("SELECT email_claim_deliveries('studio', 5) result")).rows[0].result[0]
    const pending = await claim()
    await db.query('UPDATE email_automations SET enabled=false WHERE id=$1', [workflow.id])
    assert.equal((await db.query("SELECT email_begin_dispatch($1,'studio') ok",[pending.delivery.id])).rows[0].ok,false)
    assert.equal(await claim(), undefined)
    await db.query('UPDATE email_automations SET enabled=true WHERE id=$1', [workflow.id])
    const sent = []
    await processDelivery(
      createSupabaseAdapter(db),
      await claim(),
      {
        clientUrl: 'https://zelia.io',
        sendEmail: async (message) => {
          sent.push(message)
          return { messageId: 'studio-manual-message' }
        }
      }
    )
    assert.equal(sent.length, 1)
    assert.equal(sent[0].subject, 'Sujet test')
    assert.match(sent[0].html, /Corps personnalisé|Message ponctuel/u)

    const queuedBeforeArchive = (await db.query(
      'SELECT email_admin_enqueue_manual($1,$2,$3,NULL,$4) result',
      [
        JORIS,
        workflow.id,
        JSON.stringify({ templateId: template.id, version: template.updated_at, email: 'later@example.com', body: 'À annuler' }),
        'Envoi puis archivage'
      ]
    )).rows[0].result
    const cancelled = (await db.query(`INSERT INTO email_runs(automation_id,trigger_key) VALUES($1,'cancel-me') RETURNING id`, [workflow.id])).rows[0].id
    await db.query("SELECT email_change_schedule($1,$2,NULL,'Annuler')", [JORIS,cancelled])
    assert.equal((await db.query('SELECT status FROM email_runs WHERE id=$1', [cancelled])).rows[0].status, 'cancelled')
    await db.query("UPDATE email_templates SET updated_at=now()+interval '1 hour' WHERE id=$1", [template.id])
    await assert.rejects(db.query('SELECT email_admin_enqueue_manual($1,$2,$3,NULL,$4)', [
      JORIS, workflow.id, JSON.stringify({ templateId: template.id, version: template.updated_at, email: 'later@example.com' }), 'Ancien aperçu'
    ]), /modèle a changé/)
    await db.query('SELECT email_admin_archive_automation($1,$2,$3)', [
      JORIS,
      workflow.id,
      'Archivage du workflow personnalisé'
    ])
    assert.equal((await db.query('SELECT status FROM email_runs WHERE id=$1', [queuedBeforeArchive])).rows[0].status, 'cancelled')
  } finally {
    await db.close()
  }
})

test('email admin updates are audited, future due dates move and public roles stay denied', async () => {
  const { db } = await createDatabaseFixture()
  try {
    const publicRead = await (async () => {
      await db.exec('SET ROLE authenticated')
      try {
        await db.query('SELECT * FROM email_automations')
        return true
      } catch {
        return false
      } finally {
        await db.exec('RESET ROLE')
      }
    })()
    assert.equal(publicRead, false)

    await db.exec(`UPDATE email_automations SET enabled=true WHERE id='${WELCOME}'`)
    await db.query('SELECT email_enqueue_welcome($1)', [STUDENT])
    await db.query('SELECT email_admin_update_automation($1,$2,$3,$4)', [
      JORIS,
      WELCOME,
      JSON.stringify({
        enabled: true,
        delay_minutes: 90,
        send_window_start: '09:00',
        send_window_end: '18:00',
        content: { headline: 'Bienvenue depuis le back-office.' }
      }),
      'Réglage horaire du test'
    ])
    const automation = (await db.query('SELECT * FROM email_automations WHERE id=$1', [WELCOME])).rows[0]
    assert.equal(automation.delay_minutes, 90)
    assert.equal(automation.updated_by, JORIS)
    assert.equal(automation.content.headline, 'Bienvenue depuis le back-office.')
    const audit = (await db.query("SELECT * FROM backoffice_audit WHERE action='update:email_automation'")).rows[0]
    assert.equal(audit.resource_id, WELCOME)
    assert.ok(audit.changed_fields.includes('delay_minutes'))
    assert.ok(audit.changed_fields.includes('content'))

    await assert.rejects(
      db.query('SELECT email_admin_update_automation($1,$2,$3,$4)', [
        STUDENT,
        WELCOME,
        JSON.stringify({ delay_minutes: 120 }),
        'Refus attendu'
      ]),
      /ADMIN_ACCESS_DENIED/
    )
  } finally {
    await db.close()
  }
})

test('enabled welcome automation reconciles registrations missed by the request path', async () => {
  const { db } = await createDatabaseFixture()
  try {
    await db.query('SELECT email_admin_update_automation($1,$2,$3,$4)', [
      JORIS,
      WELCOME,
      JSON.stringify({ enabled: true }),
      'Activation du scénario de bienvenue'
    ])
    await db.query(`
      INSERT INTO auth.users(id,email,raw_user_meta_data,raw_app_meta_data,created_at)
      VALUES($1,'late@example.com','{"first_name":"Late"}','{"registration_channel":"student_registration"}',now())
    `, [LATE_STUDENT])
    await db.query('INSERT INTO profiles(id,first_name,last_name) VALUES($1,$2,$3)', [
      LATE_STUDENT,
      'Late',
      'Student'
    ])
    const first = (await db.query('SELECT email_reconcile_welcome() result')).rows[0].result
    const second = (await db.query('SELECT email_reconcile_welcome() result')).rows[0].result
    assert.equal(first.created, 1)
    assert.equal(second.created, 0)
    assert.equal((await db.query('SELECT count(*)::int count FROM email_runs WHERE user_id=$1', [LATE_STUDENT])).rows[0].count, 1)
  } finally {
    await db.close()
  }
})

test('past-due work is moved to the next Paris sending window', async () => {
  const { db } = await createDatabaseFixture()
  try {
    const hour = Number(new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Europe/Paris',
      hour: '2-digit',
      hourCycle: 'h23'
    }).format(new Date()))
    const windowStart = hour === 1 ? '20:00' : '01:00'
    const windowEnd = hour === 1 ? '21:00' : '02:00'
    await db.query('SELECT email_admin_update_automation($1,$2,$3,$4)', [
      JORIS,
      WELCOME,
      JSON.stringify({
        enabled: true,
        send_window_start: windowStart,
        send_window_end: windowEnd
      }),
      'Fenêtre de recette'
    ])
    const runId = (await db.query('SELECT email_enqueue_welcome($1) id', [STUDENT])).rows[0].id
    await db.query("UPDATE email_runs SET due_at=now()-interval '2 hours' WHERE id=$1", [runId])
    const moved = (await db.query('SELECT email_reschedule_outside_window() result')).rows[0].result
    assert.equal(moved.runs, 1)
    assert.equal(Date.parse((await db.query('SELECT due_at FROM email_runs WHERE id=$1', [runId])).rows[0].due_at) > Date.now(), true)
  } finally {
    await db.close()
  }
})

test('tracked links record clicks and global unsubscribes atomically', async () => {
  const { db } = await createDatabaseFixture()
  try {
    await db.query("UPDATE email_automations SET enabled=true WHERE id='welcome'")
    const runId = await db.query('SELECT email_enqueue_welcome($1) id', [STUDENT]).then(({ rows }) => rows[0].id)
    const delivery = (await db.query(`
      INSERT INTO email_deliveries(
        run_id, recipient_type, recipient_email, recipient_key, idempotency_key, payload, due_at
      ) VALUES($1,'student','student@example.com',$2,'fixture-delivery','{}',now())
      RETURNING id
    `, [runId, STUDENT])).rows[0]
    await db.query(`
      INSERT INTO email_tracked_links(delivery_id,token,purpose,label,target_url)
      VALUES($1,'fixture-token','unsubscribe','global-unsubscribe','https://zelia.io/legal/conditions')
    `, [delivery.id])

    const clicked = (await db.query("SELECT email_record_tracked_click('fixture-token') result")).rows[0].result
    assert.equal(clicked.targetUrl, 'https://zelia.io/legal/conditions')
    const unsubscribed = (await db.query("SELECT email_record_unsubscribe('fixture-token') result")).rows[0].result
    assert.equal(unsubscribed.email, 'student@example.com')
    assert.equal((await db.query('SELECT click_count::int count FROM email_tracked_links')).rows[0].count, 2)
    assert.equal((await db.query('SELECT unsubscribed FROM email_preferences WHERE email=$1', ['student@example.com'])).rows[0].unsubscribed, true)
    assert.equal((await db.query("SELECT count(*)::int count FROM email_events WHERE event_type IN ('link_clicked','unsubscribed')")).rows[0].count, 2)
  } finally {
    await db.close()
  }
})

test('worker sends a welcome delivery, records tracked links and completes its run', async () => {
  const { db } = await createDatabaseFixture()
  try {
    await db.exec(await readFile(new URL('../database/migration_email_studio.sql', import.meta.url), 'utf8'))
    await db.exec("UPDATE email_automations SET send_window_start='00:00',send_window_end='24:00'")
    await db.exec("ALTER TABLE email_deliveries ALTER COLUMN locked_by SET DEFAULT 'fixture'")
    await db.query("UPDATE email_automations SET enabled=true WHERE id='welcome'")
    const runId = (await db.query('SELECT email_enqueue_welcome($1) id', [STUDENT])).rows[0].id
    await db.query(`
      UPDATE email_runs
      SET status='expanded', due_at=now()-interval '1 minute'
      WHERE id=$1
    `, [runId])
    const deliveryId = (await db.query(`
      INSERT INTO email_deliveries(
        run_id, recipient_type, recipient_email, recipient_key, recipient_name,
        idempotency_key, payload, status, due_at, attempts
      ) VALUES(
        $1, 'student', 'student@example.com', $2, 'Camille',
        'fixture-worker-delivery',
        '{"firstName":"Camille","email":"student@example.com"}',
        'processing', now(), 1
      ) RETURNING id
    `, [runId, STUDENT])).rows[0].id
    const claimed = {
      delivery: (await db.query('SELECT * FROM email_deliveries WHERE id=$1', [deliveryId])).rows[0],
      run: (await db.query('SELECT * FROM email_runs WHERE id=$1', [runId])).rows[0],
      automation: (await db.query('SELECT a.*,r.template_snapshot AS template FROM email_automations a JOIN email_runs r ON a.id=r.automation_id WHERE r.id=$1', [runId])).rows[0]
    }
    const sent = []
    const result = await processDelivery(
      createSupabaseAdapter(db),
      claimed,
      {
        clientUrl: 'https://zelia.io',
        sendEmail: async (payload) => {
          sent.push(payload)
          return { messageId: 'worker-brevo-message' }
        }
      }
    )
    assert.equal(result.status, 'sent')
    assert.equal(sent.length, 1)
    assert.equal(sent[0].to, 'student@example.com')
    assert.match(sent[0].html, /api\/email\/unsubscribe\//u)
    const delivery = (await db.query('SELECT status,provider_message_id FROM email_deliveries WHERE id=$1', [deliveryId])).rows[0]
    assert.deepEqual(delivery, { status: 'sent', provider_message_id: 'worker-brevo-message' })
    assert.equal((await db.query('SELECT status FROM email_runs WHERE id=$1', [runId])).rows[0].status, 'completed')
    assert.equal((await db.query('SELECT count(*)::int count FROM email_tracked_links WHERE delivery_id=$1', [deliveryId])).rows[0].count, 2)
    assert.equal((await db.query("SELECT count(*)::int count FROM email_events WHERE delivery_id=$1 AND event_type='accepted'", [deliveryId])).rows[0].count, 1)

    const webhook = await storeProviderEvent(createSupabaseAdapter(db), {
      event: 'delivered',
      messageId: 'worker-brevo-message',
      email: 'student@example.com',
      date: '2026-12-15T10:01:00Z',
      id: 'brevo-delivered-1'
    })
    assert.equal(webhook.eventType, 'delivered')
    assert.equal((await db.query('SELECT status FROM email_deliveries WHERE id=$1', [deliveryId])).rows[0].status, 'delivered')
    assert.equal((await db.query("SELECT count(*)::int count FROM email_events WHERE delivery_id=$1 AND event_type='delivered'", [deliveryId])).rows[0].count, 1)

    const uncertainRunId = (await db.query(`
      INSERT INTO email_runs(automation_id,user_id,trigger_key,payload,due_at,status)
      VALUES('welcome',$1,'registration:uncertain','{"email":"student@example.com"}',now(),'expanded')
      RETURNING id
    `, [STUDENT])).rows[0].id
    const uncertainDeliveryId = (await db.query(`
      INSERT INTO email_deliveries(
        run_id,recipient_type,recipient_email,recipient_key,idempotency_key,payload,status,due_at,attempts
      ) VALUES($1,'student','student@example.com',$2,'uncertain-delivery','{}','processing',now(),1)
      RETURNING id
    `, [uncertainRunId, STUDENT])).rows[0].id
    let ambiguousCalls = 0
    const ambiguous = await processDelivery(
      createSupabaseAdapter(db),
      {
        delivery: (await db.query('SELECT * FROM email_deliveries WHERE id=$1', [uncertainDeliveryId])).rows[0],
        run: (await db.query('SELECT * FROM email_runs WHERE id=$1', [uncertainRunId])).rows[0],
        automation: claimed.automation
      },
      {
        clientUrl: 'https://zelia.io',
        sendEmail: async () => {
          ambiguousCalls += 1
          throw new BrevoEmailError('Délai réseau après envoi potentiel.', {
            code: 'BREVO_TIMEOUT',
            retryable: true,
            ambiguous: true
          })
        }
      }
    )
    assert.equal(ambiguous.status, 'uncertain')
    assert.equal(ambiguousCalls, 1)
    assert.equal((await db.query('SELECT status FROM email_deliveries WHERE id=$1', [uncertainDeliveryId])).rows[0].status, 'uncertain')
    await db.query('SELECT email_admin_delivery_action($1,$2,$3,$4)', [
      JORIS,
      uncertainDeliveryId,
      'resolve',
      'Message confirmé dans le tableau Brevo.'
    ])
    assert.equal((await db.query('SELECT status FROM email_deliveries WHERE id=$1', [uncertainDeliveryId])).rows[0].status, 'sent')
    assert.equal((await db.query('SELECT status FROM email_runs WHERE id=$1', [uncertainRunId])).rows[0].status, 'completed')
    assert.equal((await db.query("SELECT count(*)::int count FROM email_events WHERE delivery_id=$1 AND event_type='admin_reconciled'", [uncertainDeliveryId])).rows[0].count, 1)
  } finally {
    await db.close()
  }
})

test('selection helpers retain explicit formations and create private school fanout', () => {
  const candidates = selection()
  assert.equal(activeSelection(candidates).length, 2)
  assert.equal(selectionSignature(candidates), selectionSignature([...candidates].reverse()))

  const targets = nationalSchoolTargets(candidates, [
    { id: 10, nmc: 'BTS SIO', etab_nom: 'Lycée A', commune: 'Lyon', email: 'contact@ecole.fr' },
    { id: 11, nmc: 'Bachelor Web', etab_nom: 'École B', commune: 'Lyon', email: 'contact@ecole.fr' }
  ])
  assert.equal(targets.valid.length, 1)
  assert.equal(targets.valid[0].formations.length, 2)
  assert.match(targets.valid[0].recipientName, /Lycée A/)
  assert.match(targets.valid[0].recipientName, /École B/)

  const missing = nationalSchoolTargets(candidates, [
    { id: 10, nmc: 'BTS SIO', etab_nom: 'Lycée A', commune: 'Lyon', email: '' },
    { id: 11, nmc: 'Bachelor Web', etab_nom: 'École B', commune: 'Lyon', email: 'bad-address' }
  ])
  assert.equal(missing.valid.length, 0)
  assert.equal(missing.skipped.length, 2)
  assert.ok(missing.skipped.every((row) => row.code === 'SCHOOL_EMAIL_MISSING'))

  const unavailable = nationalSchoolTargets(candidates, [
    { id: 10, nmc: 'BTS SIO', etab_nom: 'Lycée A', commune: 'Lyon', email: 'contact@ecole.fr' }
  ])
  assert.equal(unavailable.valid.length, 1)
  assert.equal(unavailable.skipped.length, 1)
  assert.equal(unavailable.skipped[0].code, 'SCHOOL_FORMATION_NOT_FOUND')
  assert.equal(unavailable.skipped[0].recipientName, 'École Exemple')
})

test('partner recommendations are limited to two distinct unselected schools', () => {
  const ranked = [
    { id: PARTNER, school_name: 'Déjà retenue', formation_name: 'Même offre' },
    { id: 'p1b', school_name: 'Déjà retenue', formation_name: 'Autre offre déjà connue' },
    { id: 'p2', school_name: 'École Alpha', formation_name: 'A' },
    { id: 'p3', school_name: 'École Alpha', formation_name: 'B' },
    { id: 'p4', school_name: 'École Beta', formation_name: 'C' },
    { id: 'p5', school_name: 'École Gamma', formation_name: 'D' }
  ]
  const retained = selection().map((item) => item.sourceTable === 'ecoles_partenaires'
    ? { ...item, schoolName: 'Déjà retenue', requestMoreInformation: true }
    : item)
  const recommendations = partnerRecommendations(ranked, retained)
  assert.equal(recommendations.length, 2)
  assert.deepEqual(recommendations.map((item) => item.id), ['p2', 'p4'])
})

test('Zelia templates escape dynamic values and contain the expected content', () => {
  const welcome = renderAutomationPreview({
    id: WELCOME,
    subject: 'Bienvenue',
    preheader: 'Préheader',
    intro_text: '<script>alert(1)</script>',
    cta_label: 'Entrer',
    content: {
      badge: 'Texte admin',
      headline: 'Bienvenue <b>Camille</b>',
      cardText: '<script>alert(2)</script>',
      closingText: 'À bientôt.',
      unsubscribeText: 'Arrêter ces emails ?',
      footerNote: 'Note personnalisée.'
    }
  })
  assert.match(welcome.html, /Bricolage|font-family:Arial/u)
  assert.match(welcome.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/u)
  assert.match(welcome.html, /#c1ff72/u)
  assert.doesNotMatch(welcome.html, /<script>alert\(1\)<\/script>/u)
  assert.match(welcome.html, /Bienvenue &lt;b&gt;Camille&lt;\/b&gt;/u)
  assert.doesNotMatch(welcome.html, /<b>Camille<\/b>/u)
  assert.match(welcome.html, /&lt;script&gt;alert\(2\)&lt;\/script&gt;/u)
  assert.match(welcome.text, /Bienvenue <b>Camille<\/b>/u)

  const recap = renderAutomationPreview({
    id: RECAP,
    subject: 'Tes choix',
    preheader: 'Préheader',
    intro_text: 'Les formations retenues.',
    cta_label: 'Revoir'
  })
  assert.match(recap.html, /BTS Services informatiques/u)
  assert.match(recap.html, /Deux pistes partenaires/u)
})

test('Brevo adapter sends one transactional email and classifies temporary failures', async () => {
  assert.deepEqual(
    readBrevoStatus({
      BREVO_API_KEY: 'fixture-key',
      BREVO_SENDER_EMAIL: 'no-reply@example.com'
    }).missing,
    ['BREVO_WEBHOOK_TOKEN']
  )
  const calls = []
  const response = await sendBrevoEmail(
    {
      to: 'STUDENT@example.com',
      subject: 'Sujet',
      html: '<p>Message</p>',
      idempotencyKey: 'delivery-1'
    },
    {
      environment: {
        BREVO_API_KEY: 'fixture-key',
        BREVO_SENDER_EMAIL: 'no-reply@example.com',
        BREVO_SENDER_NAME: 'Zélia',
        BREVO_WEBHOOK_TOKEN: 'fixture-webhook-token-1234567890'
      },
      fetchImpl: async (url, options) => {
        calls.push({ url, options })
        return new Response(JSON.stringify({ messageId: 'brevo-1' }), {
          status: 201,
          headers: { 'Content-Type': 'application/json' }
        })
      }
    }
  )
  assert.equal(response.messageId, 'brevo-1')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].options.headers['api-key'], 'fixture-key')
  const request = JSON.parse(calls[0].options.body)
  assert.equal(request.to[0].email, 'student@example.com')
  assert.equal(request.headers['X-Zelia-Email-Id'], 'delivery-1')

  await assert.rejects(
    sendBrevoEmail(
      { to: 'student@example.com', subject: 'Sujet', html: '<p>Message</p>' },
      {
        environment: {
          BREVO_API_KEY: 'fixture-key',
          BREVO_SENDER_EMAIL: 'no-reply@example.com',
          BREVO_WEBHOOK_TOKEN: 'fixture-webhook-token-1234567890'
        },
        fetchImpl: async () => new Response(JSON.stringify({ message: 'Rate limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json' }
        })
      }
    ),
    (error) => error instanceof BrevoEmailError && error.retryable && error.code === 'BREVO_TEMPORARY_FAILURE'
  )
})
