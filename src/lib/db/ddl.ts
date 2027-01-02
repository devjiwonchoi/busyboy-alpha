export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS "user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS session (
  id text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ip_address text,
  user_agent text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS session_user_id_idx ON session(user_id);

CREATE TABLE IF NOT EXISTS account (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS account_user_id_idx ON account(user_id);

CREATE TABLE IF NOT EXISTS verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS verification_identifier_idx ON verification(identifier);

CREATE TABLE IF NOT EXISTS projects (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS projects_user_id_idx ON projects(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS projects_user_name_idx ON projects(user_id, name);

CREATE TABLE IF NOT EXISTS tasks (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  project_id text,
  intention text NOT NULL,
  end_state text NOT NULL,
  steps jsonb NOT NULL,
  priority text NOT NULL DEFAULT 'medium',
  status text NOT NULL,
  result text,
  current_step integer NOT NULL DEFAULT 0,
  last_seen_memory_at timestamptz,
  tokens_used integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_user_id_idx ON tasks(user_id);
CREATE INDEX IF NOT EXISTS tasks_user_status_idx ON tasks(user_id, status);
CREATE INDEX IF NOT EXISTS tasks_project_id_idx ON tasks(project_id);

CREATE TABLE IF NOT EXISTS github_installations (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  installation_id text NOT NULL,
  account_login text NOT NULL,
  account_type text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS github_installations_user_id_idx ON github_installations(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS github_installations_user_installation_idx
  ON github_installations(user_id, installation_id);

CREATE TABLE IF NOT EXISTS attachments (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  message_id text,
  task_id text,
  filename text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL,
  kind text NOT NULL,
  storage_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attachments_user_id_idx ON attachments(user_id);
CREATE INDEX IF NOT EXISTS attachments_message_id_idx ON attachments(message_id);
CREATE INDEX IF NOT EXISTS attachments_task_id_idx ON attachments(task_id);
CREATE UNIQUE INDEX IF NOT EXISTS attachments_storage_key_idx ON attachments(storage_key);

CREATE TABLE IF NOT EXISTS messages (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  seq bigint NOT NULL,
  role text NOT NULL,
  kind text NOT NULL,
  content text NOT NULL,
  task_id text,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_user_id_idx ON messages(user_id);
CREATE INDEX IF NOT EXISTS messages_user_seq_idx ON messages(user_id, seq);

CREATE TABLE IF NOT EXISTS task_events (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  seq bigint NOT NULL,
  task_id text NOT NULL,
  type text NOT NULL,
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS task_events_user_id_idx ON task_events(user_id);
CREATE INDEX IF NOT EXISTS task_events_user_seq_idx ON task_events(user_id, seq);
CREATE INDEX IF NOT EXISTS task_events_task_id_idx ON task_events(task_id);

CREATE TABLE IF NOT EXISTS memories (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  scope text NOT NULL,
  project_id text,
  content text NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS memories_user_id_idx ON memories(user_id);
CREATE INDEX IF NOT EXISTS memories_user_scope_idx ON memories(user_id, scope);
CREATE INDEX IF NOT EXISTS memories_project_id_idx ON memories(project_id);

CREATE TABLE IF NOT EXISTS stream_meta (
  id text PRIMARY KEY,
  next_seq bigint NOT NULL
);
INSERT INTO stream_meta (id, next_seq) VALUES ('global', 1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS usage_logs (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  task_id text,
  role text NOT NULL,
  model text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  total_tokens integer NOT NULL DEFAULT 0,
  cost_usd double precision NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS usage_logs_user_id_idx ON usage_logs(user_id);
CREATE INDEX IF NOT EXISTS usage_logs_user_created_idx ON usage_logs(user_id, created_at);
CREATE INDEX IF NOT EXISTS usage_logs_task_id_idx ON usage_logs(task_id);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  main_model text,
  worker_model text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS connector_oauth_clients (
  id text PRIMARY KEY,
  connector_id text NOT NULL,
  redirect_uri text NOT NULL,
  client_id text NOT NULL,
  client_secret_enc text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS connector_oauth_clients_connector_redirect_idx
  ON connector_oauth_clients(connector_id, redirect_uri);

CREATE TABLE IF NOT EXISTS connector_connections (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  connector_id text NOT NULL,
  account_name text NOT NULL,
  account_id text,
  access_token_enc text NOT NULL,
  refresh_token_enc text,
  token_expires_at timestamptz,
  scopes text,
  status text NOT NULL DEFAULT 'connected',
  client_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connector_connections_user_id_idx ON connector_connections(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS connector_connections_user_connector_idx
  ON connector_connections(user_id, connector_id);

CREATE TABLE IF NOT EXISTS connector_oauth_pending (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  connector_id text NOT NULL,
  state text NOT NULL UNIQUE,
  code_verifier_enc text NOT NULL,
  redirect_uri text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connector_oauth_pending_user_id_idx ON connector_oauth_pending(user_id);
CREATE INDEX IF NOT EXISTS connector_oauth_pending_expires_idx ON connector_oauth_pending(expires_at);

CREATE TABLE IF NOT EXISTS connector_actions (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  connector_id text NOT NULL,
  tool_name text NOT NULL,
  args jsonb NOT NULL,
  summary text NOT NULL,
  status text NOT NULL,
  result text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connector_actions_user_id_idx ON connector_actions(user_id);
CREATE INDEX IF NOT EXISTS connector_actions_user_status_idx ON connector_actions(user_id, status);

CREATE TABLE IF NOT EXISTS task_checks (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  task_id text NOT NULL,
  text text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL,
  checked_at timestamptz,
  how_checked text,
  failure text,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  session_id text,
  step_id text,
  edit_request text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS task_checks_user_id_idx ON task_checks(user_id);
CREATE INDEX IF NOT EXISTS task_checks_task_id_idx ON task_checks(task_id);
CREATE INDEX IF NOT EXISTS task_checks_session_id_idx ON task_checks(session_id);
`;

export const TASK_CHECKS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS task_checks (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  task_id text NOT NULL,
  text text NOT NULL,
  kind text NOT NULL,
  status text NOT NULL,
  checked_at timestamptz,
  how_checked text,
  failure text,
  evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  session_id text,
  step_id text,
  edit_request text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

export const TASK_CHECKS_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS task_checks_user_id_idx ON task_checks(user_id)`,
  `CREATE INDEX IF NOT EXISTS task_checks_task_id_idx ON task_checks(task_id)`,
  `CREATE INDEX IF NOT EXISTS task_checks_session_id_idx ON task_checks(session_id)`,
] as const;

export const EMAIL_VERIFIED_TYPE_SQL = `
SELECT data_type AS "dataType"
FROM information_schema.columns
WHERE table_schema = current_schema()
  AND table_name = 'user'
  AND column_name = 'email_verified'
`;

export const EMAIL_VERIFIED_BOOLEAN_MIGRATION_SQL = [
  `ALTER TABLE "user" ALTER COLUMN email_verified DROP DEFAULT`,
  `ALTER TABLE "user" ALTER COLUMN email_verified TYPE boolean USING (email_verified <> 0)`,
  `ALTER TABLE "user" ALTER COLUMN email_verified SET DEFAULT false`,
  `ALTER TABLE "user" ALTER COLUMN email_verified SET NOT NULL`,
] as const;

export const TASK_COLUMNS_SQL = `
SELECT column_name AS "columnName", data_type AS "dataType"
FROM information_schema.columns
WHERE table_schema = current_schema()
  AND table_name = 'tasks'
`;

export const TASK_MODEL_ADD_COLUMNS_SQL = [
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS parent_task_id text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS ref_number integer`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS edit_requested boolean NOT NULL DEFAULT false`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS cost_usd DOUBLE PRECISION NOT NULL DEFAULT 0`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS repo_full_name text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS loop_phase text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS pr_url text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS pr_number integer`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS head_branch text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS ci_state text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS pr_draft boolean NOT NULL DEFAULT false`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS loop_attempt integer NOT NULL DEFAULT 0`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS loop_error text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS milestone_id text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS typed_request text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS approved_hash text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS leased_by text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS lease_expires_at timestamptz`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS attempt integer NOT NULL DEFAULT 0`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS head_commit text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS last_progress_at timestamptz`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS workflow_run_id text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recovery_attempt integer NOT NULL DEFAULT 0`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recovery_active boolean NOT NULL DEFAULT false`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recovery_started_at timestamptz`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recovery_strategy text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS preferred_runner text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recovery_worker_model text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS recovery_fresh_sandbox boolean NOT NULL DEFAULT false`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS needs_you_action jsonb`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS short_title text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS pr_state text`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS coding_sessions jsonb`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS research_brief jsonb`,
  `ALTER TABLE tasks ADD COLUMN IF NOT EXISTS deleted_at timestamptz`,
  `CREATE INDEX IF NOT EXISTS tasks_pr_url_idx ON tasks(pr_url)`,
  `CREATE INDEX IF NOT EXISTS tasks_milestone_id_idx ON tasks(milestone_id)`,
] as const;

export const TASK_PROGRESS_TABLE_SQL = [
  `CREATE TABLE IF NOT EXISTS task_steps (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  task_id text NOT NULL,
  sort_order integer NOT NULL,
  title text NOT NULL,
  status text NOT NULL,
  recovery_note text,
  started_at timestamptz,
  finished_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
)`,
] as const;

export const TASK_PROGRESS_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS task_steps_user_task_idx ON task_steps(user_id, task_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS task_steps_task_order_idx ON task_steps(task_id, sort_order)`,
] as const;

export const TASK_CHECKS_SORT_SQL = `ALTER TABLE task_checks ADD COLUMN IF NOT EXISTS sort_order integer`;

export const TASK_CHECKS_MERGE_SQL = `
INSERT INTO task_checks (
  id, user_id, task_id, text, kind, status, checked_at, how_checked,
  evidence, sort_order, created_at, updated_at
)
SELECT
  id,
  user_id,
  task_id,
  criterion,
  checker,
  CASE status
    WHEN 'pass' THEN 'passed'
    WHEN 'fail' THEN 'failed'
    ELSE status
  END,
  checked_at,
  how_checked,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('kind', 'log', 'text', item))
    FROM jsonb_array_elements_text(COALESCE(evidence_refs, '[]'::jsonb)) AS item
  ), '[]'::jsonb),
  sort_order,
  COALESCE(updated_at, now()),
  COALESCE(updated_at, now())
FROM task_progress_checks
ON CONFLICT (id) DO NOTHING
`;

export const TASK_CHECKS_DROP_PROGRESS_SQL = `DROP TABLE IF EXISTS task_progress_checks`;

export const TASK_CHECKS_ORDER_INDEX_SQL = `CREATE UNIQUE INDEX IF NOT EXISTS task_checks_task_order_idx ON task_checks(task_id, sort_order) WHERE sort_order IS NOT NULL`;

export const RUNNER_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS runner (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  kind text NOT NULL,
  name text NOT NULL,
  last_heartbeat_at timestamptz,
  capabilities jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

export const RUNNER_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS runner_user_id_idx ON runner(user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS runner_user_kind_name_idx ON runner(user_id, kind, name)`,
] as const;

export const TASK_RETROS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS task_retros (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  task_id text NOT NULL,
  project_id text,
  pr_url text,
  pr_number integer,
  repo_full_name text,
  outcome text NOT NULL,
  went_well text NOT NULL,
  remember_next text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
)`;

export const TASK_RETROS_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS task_retros_user_id_idx ON task_retros(user_id)`,
  `CREATE INDEX IF NOT EXISTS task_retros_task_id_idx ON task_retros(task_id)`,
  `CREATE INDEX IF NOT EXISTS task_retros_project_id_idx ON task_retros(project_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS task_retros_task_id_uidx ON task_retros(task_id)`,
] as const;

export const TASK_RETRO_CLAIMS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS task_retro_claims (
  task_id text PRIMARY KEY,
  user_id text NOT NULL,
  claimed_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
)`;

export const TASK_RETRO_CLAIMS_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS task_retro_claims_user_id_idx ON task_retro_claims(user_id)`,
  `CREATE INDEX IF NOT EXISTS task_retro_claims_expires_at_idx ON task_retro_claims(expires_at)`,
] as const;

export const PROJECT_MODEL_SQL = [
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'workspace'`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active'`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS goal text`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS completion_criterion text`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS next_step text`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS agent_id text`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS repo_full_name text`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS typed_request text`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`,
  `CREATE TABLE IF NOT EXISTS agents (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    kind text NOT NULL,
    project_id text,
    status text NOT NULL DEFAULT 'active',
    created_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS agents_user_id_idx ON agents(user_id)`,
  `CREATE INDEX IF NOT EXISTS agents_project_id_idx ON agents(project_id)`,
  `CREATE TABLE IF NOT EXISTS milestones (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    project_id text NOT NULL,
    title text NOT NULL,
    completion_criterion text NOT NULL,
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS milestones_user_id_idx ON milestones(user_id)`,
  `CREATE INDEX IF NOT EXISTS milestones_project_id_idx ON milestones(project_id)`,
  `CREATE TABLE IF NOT EXISTS project_plans (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    project_id text NOT NULL,
    status text NOT NULL DEFAULT 'needs_you',
    goal text NOT NULL,
    completion_criterion text NOT NULL,
    milestones jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS project_plans_user_id_idx ON project_plans(user_id)`,
  `CREATE INDEX IF NOT EXISTS project_plans_project_id_idx ON project_plans(project_id)`,
  `CREATE TABLE IF NOT EXISTS agent_handoffs (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    from_agent_id text NOT NULL,
    to_agent_id text NOT NULL,
    from_project_id text,
    to_project_id text,
    content text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS agent_handoffs_user_id_idx ON agent_handoffs(user_id)`,
  `CREATE INDEX IF NOT EXISTS agent_handoffs_to_agent_idx ON agent_handoffs(to_agent_id)`,
  `ALTER TABLE messages ADD COLUMN IF NOT EXISTS project_id text`,
  `ALTER TABLE messages ADD COLUMN IF NOT EXISTS thread text NOT NULL DEFAULT 'main'`,
  `CREATE INDEX IF NOT EXISTS messages_project_id_idx ON messages(project_id)`,
  `ALTER TABLE memories ADD COLUMN IF NOT EXISTS agent_id text`,
  `ALTER TABLE memories ADD COLUMN IF NOT EXISTS task_id text`,
  `ALTER TABLE memories ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'note'`,
  `ALTER TABLE memories ADD COLUMN IF NOT EXISTS writer text NOT NULL DEFAULT 'main'`,
  `CREATE INDEX IF NOT EXISTS memories_task_id_idx ON memories(task_id)`,
  `CREATE INDEX IF NOT EXISTS tasks_milestone_id_idx ON tasks(milestone_id)`,
  `ALTER TABLE project_plans ADD COLUMN IF NOT EXISTS review_hash text`,
  `ALTER TABLE project_plans ADD COLUMN IF NOT EXISTS approved_hash text`,
  `ALTER TABLE project_plans ADD COLUMN IF NOT EXISTS approved_snapshot jsonb`,
] as const;

export const GITHUB_INSTALLATION_ALLOWED_REPOS_SQL =
  `ALTER TABLE github_installations ADD COLUMN IF NOT EXISTS allowed_repos jsonb NOT NULL DEFAULT '[]'::jsonb`;

export const GITHUB_INSTALLATION_WRITABLE_REPOS_SQL =
  `ALTER TABLE github_installations ADD COLUMN IF NOT EXISTS writable_repos jsonb NOT NULL DEFAULT '[]'::jsonb`;

export const GITHUB_INSTALLATION_USER_ID_SQL =
  `ALTER TABLE github_installations ADD COLUMN IF NOT EXISTS github_user_id bigint`;

export const GITHUB_INSTALLATION_USER_LOGIN_SQL =
  `ALTER TABLE github_installations ADD COLUMN IF NOT EXISTS github_user_login text`;

export const CONNECTOR_ACTION_ARGS_HASH_SQL = [
  `ALTER TABLE connector_actions ADD COLUMN IF NOT EXISTS args_hash text`,
  `UPDATE connector_actions SET args_hash = '' WHERE args_hash IS NULL`,
  `ALTER TABLE connector_actions ALTER COLUMN args_hash SET NOT NULL`,
] as const;

export const CONNECTOR_CONNECTION_GENERATION_SQL = [
  `ALTER TABLE connector_connections ADD COLUMN IF NOT EXISTS generation integer`,
  `UPDATE connector_connections SET generation = 1 WHERE generation IS NULL`,
  `ALTER TABLE connector_connections ALTER COLUMN generation SET DEFAULT 1`,
  `ALTER TABLE connector_connections ALTER COLUMN generation SET NOT NULL`,
  `ALTER TABLE connector_actions ADD COLUMN IF NOT EXISTS connection_id text`,
  `ALTER TABLE connector_actions ADD COLUMN IF NOT EXISTS connection_generation integer`,
  `ALTER TABLE connector_actions ADD COLUMN IF NOT EXISTS account_id text`,
  `UPDATE connector_actions SET connection_id = '' WHERE connection_id IS NULL`,
  `UPDATE connector_actions SET connection_generation = 0 WHERE connection_generation IS NULL`,
  `ALTER TABLE connector_actions ALTER COLUMN connection_id SET NOT NULL`,
  `ALTER TABLE connector_actions ALTER COLUMN connection_generation SET NOT NULL`,
  `UPDATE connector_actions SET status = 'expired' WHERE status IN ('needs_you', 'held') AND (connection_id = '' OR connection_generation = 0)`,
] as const;

export const USER_SETTINGS_AI_GATEWAY_KEY_SQL =
  `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS ai_gateway_api_key_enc text`;

export const USER_SETTINGS_REMINDER_MINUTES_SQL =
  `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS reminder_minutes integer NOT NULL DEFAULT 30`;

export const USER_SETTINGS_TIMEZONE_SQL =
  `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS timezone text`;

export const USER_SETTINGS_SHARED_CREDIT_CAP_SQL =
  `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS shared_credit_cap_usd double precision`;

export const USAGE_LOGS_CREDIT_SOURCE_SQL =
  `ALTER TABLE usage_logs ADD COLUMN IF NOT EXISTS credit_source text NOT NULL DEFAULT 'shared'`;

export const USAGE_AND_DIFFICULTY_MIGRATION_SQL = [
  `ALTER TABLE usage_logs ADD COLUMN IF NOT EXISTS requested_model text`,
  `ALTER TABLE usage_logs ADD COLUMN IF NOT EXISTS generation_id text`,
  `ALTER TABLE usage_logs ADD COLUMN IF NOT EXISTS auto_tier text`,
  `ALTER TABLE usage_logs ADD COLUMN IF NOT EXISTS routing jsonb`,
  `ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS difficulty_models jsonb`,
  `CREATE UNIQUE INDEX IF NOT EXISTS usage_logs_generation_id_uidx ON usage_logs(generation_id) WHERE generation_id IS NOT NULL`,
] as const;

export const ATTACHMENTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS attachments (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  message_id text,
  task_id text,
  filename text NOT NULL,
  content_type text NOT NULL,
  size_bytes integer NOT NULL,
  kind text NOT NULL,
  storage_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
)`;

export const ATTACHMENTS_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS attachments_user_id_idx ON attachments(user_id)`,
  `CREATE INDEX IF NOT EXISTS attachments_message_id_idx ON attachments(message_id)`,
  `CREATE INDEX IF NOT EXISTS attachments_task_id_idx ON attachments(task_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS attachments_storage_key_idx ON attachments(storage_key)`,
] as const;

export const ATTACHMENTS_PURPOSE_SQL =
  `ALTER TABLE attachments ADD COLUMN IF NOT EXISTS purpose text NOT NULL DEFAULT 'upload'`;

export const PUSH_SUBSCRIPTIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  endpoint text NOT NULL,
  p256dh text NOT NULL,
  auth text NOT NULL,
  user_agent text,
  expiration_time timestamptz,
  last_success_at timestamptz,
  failure_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

export const PUSH_SUBSCRIPTIONS_INDEX_SQL = [
  `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS last_success_at timestamptz`,
  `ALTER TABLE push_subscriptions ADD COLUMN IF NOT EXISTS failure_count integer NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS push_subscriptions_user_id_idx ON push_subscriptions(user_id)`,
  `DELETE FROM push_subscriptions
     WHERE id IN (
       SELECT id FROM (
         SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY endpoint
             ORDER BY updated_at DESC, created_at DESC
           ) AS rn
         FROM push_subscriptions
       ) ranked
       WHERE rn > 1
     )`,
  `DROP INDEX IF EXISTS push_subscriptions_user_endpoint_idx`,
  `CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_endpoint_idx ON push_subscriptions(endpoint)`,
] as const;

export const NOTIFY_EVENTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS notify_events (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  url text NOT NULL,
  task_id text,
  project_id text,
  project_plan_id text,
  connector_action_id text,
  message_id text,
  dedupe_key text,
  reminder_due_at timestamptz,
  reminder_sent_at timestamptz,
  answered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
)`;

export const NOTIFY_EVENTS_INDEX_SQL = [
  `ALTER TABLE notify_events ADD COLUMN IF NOT EXISTS project_plan_id text`,
  `CREATE INDEX IF NOT EXISTS notify_events_user_id_idx ON notify_events(user_id)`,
  `CREATE INDEX IF NOT EXISTS notify_events_reminder_due_idx ON notify_events(reminder_due_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS notify_events_user_dedupe_idx ON notify_events(user_id, dedupe_key)`,
] as const;

export const OWNER_USER_ID = "fi8jtKQ6fblQKmFCWmO4u5iFiyxe2OLU";

export const OWNER_EMAIL_VERIFIED_SQL =
  `UPDATE "user" SET email_verified = true, updated_at = now() WHERE id = '${OWNER_USER_ID}' AND email_verified = false`;

export const TASK_PRIORITY_TO_TEXT_SQL = [
  `ALTER TABLE tasks ALTER COLUMN priority DROP DEFAULT`,
  `ALTER TABLE tasks ALTER COLUMN priority TYPE text USING (
    CASE priority::text
      WHEN '1' THEN 'urgent'
      WHEN '2' THEN 'high'
      WHEN '3' THEN 'medium'
      WHEN '4' THEN 'low'
      WHEN '5' THEN 'none'
      WHEN 'urgent' THEN 'urgent'
      WHEN 'high' THEN 'high'
      WHEN 'medium' THEN 'medium'
      WHEN 'low' THEN 'low'
      WHEN 'none' THEN 'none'
      ELSE 'medium'
    END
  )`,
  `ALTER TABLE tasks ALTER COLUMN priority SET DEFAULT 'medium'`,
  `ALTER TABLE tasks ALTER COLUMN priority SET NOT NULL`,
] as const;

export const TASK_LOOP_PHASE_MIGRATION_SQL = [
  `UPDATE tasks SET loop_phase = CASE loop_phase
    WHEN 'implement' THEN 'execute'
    WHEN 'self_review' THEN 'review'
    WHEN 'publish' THEN 'push'
    WHEN 'monitor' THEN 'moniterate'
    WHEN 'fix_ci' THEN 'moniterate'
    ELSE loop_phase
  END
  WHERE loop_phase IN ('implement', 'self_review', 'publish', 'monitor', 'fix_ci')`,
] as const;

export const TASK_STATUS_MIGRATION_SQL = [
  `UPDATE tasks SET edit_requested = true WHERE status = 'editing'`,
  `UPDATE tasks SET status = CASE status
    WHEN 'pending_confirmation' THEN 'needs_you'
    WHEN 'editing' THEN 'needs_you'
    WHEN 'held' THEN 'todo'
    WHEN 'approved' THEN 'in_progress'
    WHEN 'running' THEN 'in_progress'
    WHEN 'completed' THEN 'done'
    ELSE status
  END
  WHERE status IN (
    'pending_confirmation',
    'editing',
    'held',
    'approved',
    'running',
    'completed'
  )`,
] as const;

export const TASK_REF_BACKFILL_SQL = `
UPDATE tasks AS target
SET ref_number = numbered.n
FROM (
  SELECT id, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY created_at ASC, id ASC) AS n
  FROM tasks
) AS numbered
WHERE target.id = numbered.id
  AND (target.ref_number IS NULL OR target.ref_number = 0)
`;

export const MESSAGE_TAINTED_MARKER_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS schema_markers (
  id text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
)`;

export const MESSAGE_TAINTED_ADD_SQL =
  `ALTER TABLE messages ADD COLUMN IF NOT EXISTS tainted boolean`;

export const MESSAGE_TAINTED_MARKER_SELECT_SQL =
  `SELECT id FROM schema_markers WHERE id = 'messages_tainted_provenance'`;

export const MESSAGE_TAINTED_BACKFILL_SQL = `
UPDATE messages
SET tainted = CASE
  WHEN role = 'user'
   AND kind = 'user'
   AND (
     payload IS NULL
     OR NOT (payload ? 'attachments')
     OR payload->'attachments' = '[]'::jsonb
   )
   AND NOT EXISTS (
     SELECT 1 FROM attachments
     WHERE attachments.message_id = messages.id
   )
  THEN false
  ELSE true
END`;

export const MESSAGE_TAINTED_NULL_SQL =
  `UPDATE messages SET tainted = true WHERE tainted IS NULL`;

export const MESSAGE_TAINTED_CONSTRAINT_SQL = [
  `ALTER TABLE messages ALTER COLUMN tainted SET DEFAULT false`,
  `ALTER TABLE messages ALTER COLUMN tainted SET NOT NULL`,
] as const;

export const MESSAGE_TAINTED_MARKER_INSERT_SQL =
  `INSERT INTO schema_markers (id) VALUES ('messages_tainted_provenance') ON CONFLICT (id) DO NOTHING`;

export const TASK_REF_CONSTRAINT_SQL = [
  `ALTER TABLE tasks ALTER COLUMN ref_number SET DEFAULT 0`,
  `UPDATE tasks SET ref_number = 0 WHERE ref_number IS NULL`,
  `ALTER TABLE tasks ALTER COLUMN ref_number SET NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS tasks_user_ref_idx ON tasks(user_id, ref_number)`,
  `CREATE INDEX IF NOT EXISTS tasks_parent_task_id_idx ON tasks(parent_task_id)`,
] as const;

export const OPEN_TASK_CARD_CLEANUP_SQL = `
UPDATE messages AS older
SET payload = COALESCE(older.payload, '{}'::jsonb) || '{"superseded": true}'::jsonb
WHERE older.kind = 'confirmation'
  AND older.task_id IS NOT NULL
  AND (older.payload->>'decision' IS NULL OR older.payload->>'decision' = '')
  AND COALESCE(older.payload->>'superseded', 'false') <> 'true'
  AND COALESCE(older.payload->>'skipped', 'false') <> 'true'
  AND EXISTS (
    SELECT 1
    FROM messages AS newer
    WHERE newer.user_id = older.user_id
      AND newer.task_id = older.task_id
      AND newer.kind = 'confirmation'
      AND newer.seq > older.seq
      AND (newer.payload->>'decision' IS NULL OR newer.payload->>'decision' = '')
      AND COALESCE(newer.payload->>'superseded', 'false') <> 'true'
      AND COALESCE(newer.payload->>'skipped', 'false') <> 'true'
  )
`;

export const OPEN_TASK_CARD_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS messages_one_open_task_card_idx
ON messages (user_id, task_id)
WHERE kind = 'confirmation'
  AND task_id IS NOT NULL
  AND (payload->>'decision' IS NULL OR payload->>'decision' = '')
  AND COALESCE(payload->>'superseded', 'false') <> 'true'
  AND COALESCE(payload->>'skipped', 'false') <> 'true'
`;

export const OWNER_GATEWAY_BUDGET_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS owner_gateway_budget (
  id text PRIMARY KEY,
  spent_usd double precision NOT NULL DEFAULT 0,
  reserved_usd double precision NOT NULL DEFAULT 0,
  recorded_usd double precision NOT NULL DEFAULT 0,
  gateway_delta_usd double precision NOT NULL DEFAULT 0,
  baseline_total_used double precision,
  gateway_total_used double precision,
  cap_usd double precision NOT NULL DEFAULT 300,
  alert_threshold_usd double precision NOT NULL DEFAULT 100,
  alert_usd_claimed_at timestamptz,
  alert_usd_sent_at timestamptz,
  alert_cap_claimed_at timestamptz,
  alert_cap_sent_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

export const OWNER_GATEWAY_BUDGET_SEED_SQL = `
INSERT INTO owner_gateway_budget (id) VALUES ('owner')
ON CONFLICT (id) DO NOTHING`;

export const OWNER_GATEWAY_RESERVATIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS owner_gateway_reservations (
  id text PRIMARY KEY,
  user_id text NOT NULL DEFAULT '',
  reserved_usd double precision NOT NULL,
  applies_user_cap boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
)`;

export const OWNER_GATEWAY_RESERVATIONS_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS owner_gateway_reservations_expires_at_idx
ON owner_gateway_reservations (expires_at)`;

export const OWNER_GATEWAY_BUDGET_RESERVED_SQL = `
ALTER TABLE owner_gateway_budget
ADD COLUMN IF NOT EXISTS reserved_usd double precision NOT NULL DEFAULT 0`;

export const OWNER_GATEWAY_USER_BUDGET_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS owner_gateway_user_budget (
  user_id text PRIMARY KEY,
  spent_usd double precision NOT NULL DEFAULT 0,
  reserved_usd double precision NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
)`;

export const OWNER_GATEWAY_RESERVE_FUNCTION_DROP_SQL = `
DROP FUNCTION IF EXISTS reserve_owner_gateway_budget(
  text, text, double precision, boolean, double precision, double precision, timestamptz
)`;

export const OWNER_GATEWAY_RESERVE_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION reserve_owner_gateway_budget(
  reservation_id text,
  caller_id text,
  owner_user_id text,
  amount double precision,
  applies_user_cap boolean,
  aggregate_cap double precision,
  user_cap double precision,
  expires_at timestamptz
) RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  recorded double precision;
  user_spent double precision;
  aggregate_spent double precision;
  aggregate_reserved double precision;
  user_reserved double precision;
BEGIN
  PERFORM 1 FROM owner_gateway_budget WHERE id = 'owner' FOR UPDATE;
  SELECT coalesce(sum(cost_usd), 0) INTO recorded
  FROM usage_logs
  WHERE credit_source = 'owner'
     OR (owner_user_id <> '' AND credit_source = 'user' AND user_id = owner_user_id);
  UPDATE owner_gateway_budget
  SET spent_usd = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded THEN recorded
        ELSE greatest(spent_usd, recorded)
      END,
      recorded_usd = greatest(recorded_usd, recorded),
      gateway_delta_usd = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded THEN 0
        ELSE gateway_delta_usd
      END,
      alert_usd_claimed_at = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded AND recorded < alert_threshold_usd
          THEN NULL
        ELSE alert_usd_claimed_at
      END,
      alert_usd_sent_at = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded AND recorded < alert_threshold_usd
          THEN NULL
        ELSE alert_usd_sent_at
      END,
      alert_cap_claimed_at = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded AND recorded < cap_usd
          THEN NULL
        ELSE alert_cap_claimed_at
      END,
      alert_cap_sent_at = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded AND recorded < cap_usd
          THEN NULL
        ELSE alert_cap_sent_at
      END,
      updated_at = now()
  WHERE id = 'owner';

  IF applies_user_cap THEN
    INSERT INTO owner_gateway_user_budget (user_id, spent_usd, reserved_usd, updated_at)
    VALUES (caller_id, 0, 0, now())
    ON CONFLICT (user_id) DO NOTHING;
    PERFORM 1 FROM owner_gateway_user_budget WHERE user_id = caller_id FOR UPDATE;
    SELECT coalesce(sum(cost_usd), 0) INTO user_spent
    FROM usage_logs
    WHERE user_id = caller_id
      AND coalesce(credit_source, 'shared') IN ('shared', 'owner');
    UPDATE owner_gateway_user_budget
    SET spent_usd = greatest(spent_usd, user_spent),
        updated_at = now()
    WHERE user_id = caller_id;
  END IF;

  SELECT spent_usd, reserved_usd INTO aggregate_spent, aggregate_reserved
  FROM owner_gateway_budget
  WHERE id = 'owner';
  IF aggregate_spent + aggregate_reserved + amount > aggregate_cap THEN
    RETURN NULL;
  END IF;

  IF applies_user_cap THEN
    SELECT spent_usd, reserved_usd INTO user_spent, user_reserved
    FROM owner_gateway_user_budget
    WHERE user_id = caller_id;
    IF user_spent + user_reserved + amount > user_cap THEN
      RETURN NULL;
    END IF;
    UPDATE owner_gateway_user_budget
    SET reserved_usd = reserved_usd + amount,
        updated_at = now()
    WHERE user_id = caller_id;
  END IF;

  UPDATE owner_gateway_budget
  SET reserved_usd = reserved_usd + amount
  WHERE id = 'owner';

  INSERT INTO owner_gateway_reservations (
    id, user_id, reserved_usd, applies_user_cap, expires_at
  ) VALUES (
    reservation_id, caller_id, amount, applies_user_cap, expires_at
  );
  RETURN reservation_id;
END;
$$`;

export const OWNER_GATEWAY_SETTLE_FUNCTION_SQL = `
CREATE OR REPLACE FUNCTION settle_owner_gateway_reservation(
  reservation_id text,
  owner_user_id text
) RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  recorded double precision;
  held_user text;
  held_amount double precision;
  held_user_cap boolean;
  user_spent double precision;
BEGIN
  PERFORM 1 FROM owner_gateway_budget WHERE id = 'owner' FOR UPDATE;
  SELECT coalesce(sum(cost_usd), 0) INTO recorded
  FROM usage_logs
  WHERE credit_source = 'owner'
     OR (owner_user_id <> '' AND credit_source = 'user' AND user_id = owner_user_id);
  UPDATE owner_gateway_budget
  SET spent_usd = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded THEN recorded
        ELSE greatest(spent_usd, recorded)
      END,
      recorded_usd = greatest(recorded_usd, recorded),
      gateway_delta_usd = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded THEN 0
        ELSE gateway_delta_usd
      END,
      alert_usd_claimed_at = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded AND recorded < alert_threshold_usd
          THEN NULL
        ELSE alert_usd_claimed_at
      END,
      alert_usd_sent_at = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded AND recorded < alert_threshold_usd
          THEN NULL
        ELSE alert_usd_sent_at
      END,
      alert_cap_claimed_at = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded AND recorded < cap_usd
          THEN NULL
        ELSE alert_cap_claimed_at
      END,
      alert_cap_sent_at = CASE
        WHEN gateway_delta_usd > 0 AND spent_usd > recorded AND recorded < cap_usd
          THEN NULL
        ELSE alert_cap_sent_at
      END,
      updated_at = now()
  WHERE id = 'owner';

  SELECT user_id, reserved_usd, applies_user_cap
    INTO held_user, held_amount, held_user_cap
  FROM owner_gateway_reservations
  WHERE id = reservation_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF held_user_cap THEN
    PERFORM 1 FROM owner_gateway_user_budget WHERE user_id = held_user FOR UPDATE;
    SELECT coalesce(sum(cost_usd), 0) INTO user_spent
    FROM usage_logs
    WHERE user_id = held_user
      AND coalesce(credit_source, 'shared') IN ('shared', 'owner');
    UPDATE owner_gateway_user_budget
    SET spent_usd = greatest(spent_usd, user_spent),
        reserved_usd = greatest(0, reserved_usd - held_amount),
        updated_at = now()
    WHERE user_id = held_user;
  END IF;

  DELETE FROM owner_gateway_reservations WHERE id = reservation_id;
  UPDATE owner_gateway_budget
  SET reserved_usd = greatest(0, reserved_usd - held_amount)
  WHERE id = 'owner';
END;
$$`;

export const OWNER_GATEWAY_SPEND_CORRECTION_SQL = `
UPDATE owner_gateway_budget
SET spent_usd = recorded_usd,
    gateway_delta_usd = 0,
    alert_usd_claimed_at = CASE
      WHEN recorded_usd < alert_threshold_usd THEN NULL
      ELSE alert_usd_claimed_at
    END,
    alert_usd_sent_at = CASE
      WHEN recorded_usd < alert_threshold_usd THEN NULL
      ELSE alert_usd_sent_at
    END,
    alert_cap_claimed_at = CASE
      WHEN recorded_usd < cap_usd THEN NULL
      ELSE alert_cap_claimed_at
    END,
    alert_cap_sent_at = CASE
      WHEN recorded_usd < cap_usd THEN NULL
      ELSE alert_cap_sent_at
    END,
    updated_at = now()
WHERE id = 'owner'
  AND gateway_delta_usd > 0
  AND spent_usd > recorded_usd`;

export const AGENT_WORK_LOG_SQL = [
  `CREATE TABLE IF NOT EXISTS agent_runs (
    id text PRIMARY KEY,
    user_id text NOT NULL,
    task_id text,
    role text NOT NULL,
    attempt integer NOT NULL DEFAULT 0,
    model text,
    status text NOT NULL,
    stop_reason text,
    error text,
    context jsonb,
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz
  )`,
  `CREATE INDEX IF NOT EXISTS agent_runs_user_id_idx ON agent_runs(user_id)`,
  `CREATE INDEX IF NOT EXISTS agent_runs_task_id_idx ON agent_runs(task_id)`,
  `CREATE INDEX IF NOT EXISTS agent_runs_user_started_idx ON agent_runs(user_id, started_at)`,
  `CREATE TABLE IF NOT EXISTS agent_run_events (
    id text PRIMARY KEY,
    run_id text NOT NULL,
    user_id text NOT NULL,
    seq integer NOT NULL,
    kind text NOT NULL,
    payload jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS agent_run_events_run_id_idx ON agent_run_events(run_id)`,
  `CREATE INDEX IF NOT EXISTS agent_run_events_user_id_idx ON agent_run_events(user_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS agent_run_events_run_seq_idx ON agent_run_events(run_id, seq)`,
] as const;

export const COST_MEASUREMENT_VIEW_SQL = [
  `DROP VIEW IF EXISTS busyboy_cost_summary`,
  `DROP VIEW IF EXISTS busyboy_cost_by_model`,
  `DROP VIEW IF EXISTS busyboy_cost_by_role`,
  `DROP VIEW IF EXISTS busyboy_session_cost`,
  `DROP VIEW IF EXISTS busyboy_unattributed_spend`,
  `DROP VIEW IF EXISTS busyboy_usage_calls`,
  `DROP VIEW IF EXISTS busyboy_task_cost`,
  `DROP VIEW IF EXISTS busyboy_agent_run_events`,
  `DROP VIEW IF EXISTS busyboy_agent_runs`,
  `CREATE VIEW busyboy_usage_calls AS
SELECT
  u.id,
  u.user_id,
  u.task_id,
  u.role,
  u.model,
  u.requested_model,
  u.generation_id,
  u.auto_tier,
  u.input_tokens,
  u.output_tokens,
  u.total_tokens,
  NULL::integer AS cached_input_tokens,
  NULL::integer AS reasoning_tokens,
  u.cost_usd,
  u.credit_source,
  u.created_at
FROM usage_logs u`,
  `CREATE VIEW busyboy_task_cost AS
SELECT
  t.user_id,
  t.id AS task_id,
  t.ref_number,
  t.project_id,
  t.intention,
  t.status,
  t.pr_url,
  t.pr_state,
  t.deleted_at,
  t.attempt,
  t.loop_attempt,
  t.recovery_attempt,
  t.created_at,
  t.updated_at,
  EXTRACT(EPOCH FROM (t.updated_at - t.created_at))::double precision AS duration_seconds,
  CASE
    WHEN t.pr_url IS NOT NULL AND (
      lower(coalesce(t.pr_state, '')) = 'merged'
      OR r.outcome = 'merged'
      OR t.status = 'done'
    ) THEN 'merged'
    WHEN t.pr_url IS NOT NULL AND (
      lower(coalesce(t.pr_state, '')) = 'closed'
      OR r.outcome = 'closed'
    ) THEN 'failed'
    WHEN t.status = 'done' THEN 'completed'
    WHEN t.status = 'failed' THEN 'failed'
    WHEN t.status = 'canceled' THEN 'cancelled'
    WHEN t.deleted_at IS NOT NULL THEN 'cancelled'
    WHEN t.status = 'needs_you' THEN 'waiting'
    ELSE 'open'
  END AS outcome,
  CASE
    WHEN t.pr_url IS NOT NULL AND (
      lower(coalesce(t.pr_state, '')) = 'merged'
      OR r.outcome = 'merged'
      OR t.status = 'done'
    ) THEN true
    WHEN t.status = 'done' AND (t.pr_url IS NULL OR t.pr_url = '') THEN true
    ELSE false
  END AS succeeded,
  coalesce(u.cost_usd, 0)::double precision AS cost_usd,
  coalesce(t.cost_usd, 0)::double precision AS recorded_cost_usd,
  coalesce(u.input_tokens, 0)::bigint AS input_tokens,
  coalesce(u.output_tokens, 0)::bigint AS output_tokens,
  coalesce(u.total_tokens, 0)::bigint AS total_tokens,
  NULL::bigint AS cached_input_tokens,
  NULL::bigint AS reasoning_tokens,
  coalesce(u.calls, 0)::bigint AS calls,
  u.models,
  u.roles,
  (
    SELECT count(*)::integer
    FROM task_events e
    WHERE e.user_id = t.user_id
      AND e.task_id = t.id
      AND e.type = 'retried'
  ) AS retry_count,
  r.outcome AS retro_outcome,
  r.went_well,
  r.remember_next
FROM tasks t
LEFT JOIN task_retros r
  ON r.user_id = t.user_id
 AND r.task_id = t.id
LEFT JOIN (
  SELECT
    user_id,
    task_id,
    sum(cost_usd) AS cost_usd,
    sum(input_tokens) AS input_tokens,
    sum(output_tokens) AS output_tokens,
    sum(total_tokens) AS total_tokens,
    count(*) AS calls,
    string_agg(DISTINCT model, ', ' ORDER BY model) AS models,
    string_agg(DISTINCT role, ', ' ORDER BY role) AS roles
  FROM usage_logs
  WHERE task_id IS NOT NULL
  GROUP BY user_id, task_id
) u
  ON u.user_id = t.user_id
 AND u.task_id = t.id`,
  `CREATE VIEW busyboy_unattributed_spend AS
SELECT
  user_id,
  role,
  model,
  count(*)::bigint AS calls,
  sum(input_tokens)::bigint AS input_tokens,
  sum(output_tokens)::bigint AS output_tokens,
  sum(total_tokens)::bigint AS total_tokens,
  sum(cost_usd)::double precision AS cost_usd
FROM usage_logs
WHERE task_id IS NULL
GROUP BY user_id, role, model`,
  `CREATE VIEW busyboy_session_cost AS
WITH step_windows AS (
  SELECT
    user_id,
    task_id,
    (payload->>'index')::integer AS step_index,
    min(created_at) AS started_at,
    max(created_at) AS ended_at,
    count(*)::bigint AS event_count
  FROM task_events
  WHERE payload ? 'index'
    AND (payload->>'index') ~ '^[0-9]+$'
  GROUP BY user_id, task_id, (payload->>'index')::integer
)
SELECT
  w.user_id,
  w.task_id,
  'step'::text AS session_kind,
  w.step_index::text AS session_key,
  w.step_index,
  NULL::text AS role,
  w.started_at,
  w.ended_at,
  EXTRACT(EPOCH FROM (w.ended_at - w.started_at))::double precision AS duration_seconds,
  w.event_count,
  coalesce(sum(u.cost_usd), 0)::double precision AS cost_usd,
  coalesce(sum(u.input_tokens), 0)::bigint AS input_tokens,
  coalesce(sum(u.output_tokens), 0)::bigint AS output_tokens,
  coalesce(sum(u.total_tokens), 0)::bigint AS total_tokens,
  NULL::bigint AS cached_input_tokens,
  NULL::bigint AS reasoning_tokens,
  coalesce(count(u.id), 0)::bigint AS calls,
  string_agg(DISTINCT u.model, ', ' ORDER BY u.model) AS models
FROM step_windows w
LEFT JOIN usage_logs u
  ON u.user_id = w.user_id
 AND u.task_id = w.task_id
 AND u.created_at >= w.started_at
 AND u.created_at <= w.ended_at
GROUP BY
  w.user_id,
  w.task_id,
  w.step_index,
  w.started_at,
  w.ended_at,
  w.event_count
UNION ALL
SELECT
  u.user_id,
  u.task_id,
  'role'::text AS session_kind,
  u.role AS session_key,
  NULL::integer AS step_index,
  u.role,
  min(u.created_at) AS started_at,
  max(u.created_at) AS ended_at,
  EXTRACT(EPOCH FROM (max(u.created_at) - min(u.created_at)))::double precision AS duration_seconds,
  NULL::bigint AS event_count,
  sum(u.cost_usd)::double precision AS cost_usd,
  sum(u.input_tokens)::bigint AS input_tokens,
  sum(u.output_tokens)::bigint AS output_tokens,
  sum(u.total_tokens)::bigint AS total_tokens,
  NULL::bigint AS cached_input_tokens,
  NULL::bigint AS reasoning_tokens,
  count(*)::bigint AS calls,
  string_agg(DISTINCT u.model, ', ' ORDER BY u.model) AS models
FROM usage_logs u
WHERE u.task_id IS NOT NULL
GROUP BY u.user_id, u.task_id, u.role
UNION ALL
SELECT
  r.user_id,
  r.task_id,
  'run'::text AS session_kind,
  r.id AS session_key,
  NULL::integer AS step_index,
  r.role,
  r.started_at,
  r.finished_at AS ended_at,
  EXTRACT(EPOCH FROM (coalesce(r.finished_at, now()) - r.started_at))::double precision AS duration_seconds,
  (
    SELECT count(*)::bigint
    FROM agent_run_events e
    WHERE e.run_id = r.id
  ) AS event_count,
  0::double precision AS cost_usd,
  0::bigint AS input_tokens,
  0::bigint AS output_tokens,
  0::bigint AS total_tokens,
  NULL::bigint AS cached_input_tokens,
  NULL::bigint AS reasoning_tokens,
  0::bigint AS calls,
  r.model AS models
FROM agent_runs r`,
  `CREATE VIEW busyboy_cost_by_model AS
SELECT
  user_id,
  model,
  count(*)::bigint AS calls,
  sum(input_tokens)::bigint AS input_tokens,
  sum(output_tokens)::bigint AS output_tokens,
  sum(total_tokens)::bigint AS total_tokens,
  sum(cost_usd)::double precision AS cost_usd
FROM usage_logs
GROUP BY user_id, model`,
  `CREATE VIEW busyboy_cost_by_role AS
SELECT
  user_id,
  role,
  count(*)::bigint AS calls,
  sum(input_tokens)::bigint AS input_tokens,
  sum(output_tokens)::bigint AS output_tokens,
  sum(total_tokens)::bigint AS total_tokens,
  sum(cost_usd)::double precision AS cost_usd
FROM usage_logs
GROUP BY user_id, role`,
  `CREATE VIEW busyboy_cost_summary AS
SELECT
  t.user_id,
  count(*)::bigint AS tasks,
  count(*) FILTER (WHERE t.outcome IN ('merged', 'completed'))::bigint AS completed_tasks,
  count(*) FILTER (WHERE t.outcome IN ('failed', 'cancelled'))::bigint AS unsuccessful_tasks,
  count(*) FILTER (WHERE t.outcome IN ('open', 'waiting'))::bigint AS open_tasks,
  coalesce(sum(t.cost_usd), 0)::double precision AS task_spend_usd,
  coalesce(sum(t.cost_usd) FILTER (WHERE t.outcome IN ('failed', 'cancelled')), 0)::double precision AS wasted_spend_usd,
  coalesce(sum(t.cost_usd) FILTER (WHERE t.outcome IN ('open', 'waiting')), 0)::double precision AS in_flight_spend_usd,
  coalesce((
    SELECT sum(u.cost_usd)
    FROM usage_logs u
    WHERE u.user_id = t.user_id
      AND u.task_id IS NULL
  ), 0)::double precision AS unattributed_spend_usd,
  CASE
    WHEN count(*) FILTER (WHERE t.outcome IN ('merged', 'completed')) = 0 THEN NULL
    ELSE coalesce(sum(t.cost_usd), 0)
      / count(*) FILTER (WHERE t.outcome IN ('merged', 'completed'))
  END AS cost_per_completed_task_usd,
  CASE
    WHEN count(*) FILTER (WHERE t.outcome IN ('merged', 'completed', 'failed', 'cancelled')) = 0 THEN NULL
    ELSE count(*) FILTER (WHERE t.outcome IN ('merged', 'completed'))::double precision
      / count(*) FILTER (WHERE t.outcome IN ('merged', 'completed', 'failed', 'cancelled'))
  END AS completion_rate
FROM busyboy_task_cost t
GROUP BY t.user_id`,
  `CREATE VIEW busyboy_agent_runs AS
SELECT
  id,
  user_id,
  task_id,
  role,
  attempt,
  model,
  status,
  stop_reason,
  error,
  context,
  started_at,
  finished_at,
  EXTRACT(EPOCH FROM (coalesce(finished_at, now()) - started_at))::double precision AS duration_seconds
FROM agent_runs`,
  `CREATE VIEW busyboy_agent_run_events AS
SELECT
  id,
  run_id,
  user_id,
  seq,
  kind,
  payload,
  created_at
FROM agent_run_events`,
] as const;
