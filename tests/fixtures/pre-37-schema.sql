-- Production snapshot from cf69aba (#32), the pre-#37 deployment.
-- This schema has milestone_id and no pr_url. Used by the upgrade regression.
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
  kind text NOT NULL DEFAULT 'workspace',
  status text NOT NULL DEFAULT 'active',
  goal text,
  completion_criterion text,
  next_step text,
  agent_id text,
  repo_full_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS projects_user_id_idx ON projects(user_id);
CREATE UNIQUE INDEX IF NOT EXISTS projects_user_name_idx ON projects(user_id, name);

CREATE TABLE IF NOT EXISTS agents (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  kind text NOT NULL,
  project_id text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE INDEX IF NOT EXISTS agents_user_id_idx ON agents(user_id);
CREATE INDEX IF NOT EXISTS agents_project_id_idx ON agents(project_id);

CREATE TABLE IF NOT EXISTS milestones (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  project_id text NOT NULL,
  title text NOT NULL,
  completion_criterion text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS milestones_user_id_idx ON milestones(user_id);
CREATE INDEX IF NOT EXISTS milestones_project_id_idx ON milestones(project_id);

CREATE TABLE IF NOT EXISTS project_plans (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  project_id text NOT NULL,
  status text NOT NULL DEFAULT 'needs_you',
  goal text NOT NULL,
  completion_criterion text NOT NULL,
  milestones jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS project_plans_user_id_idx ON project_plans(user_id);
CREATE INDEX IF NOT EXISTS project_plans_project_id_idx ON project_plans(project_id);

CREATE TABLE IF NOT EXISTS agent_handoffs (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  from_agent_id text NOT NULL,
  to_agent_id text NOT NULL,
  from_project_id text,
  to_project_id text,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS agent_handoffs_user_id_idx ON agent_handoffs(user_id);
CREATE INDEX IF NOT EXISTS agent_handoffs_to_agent_idx ON agent_handoffs(to_agent_id);

CREATE TABLE IF NOT EXISTS tasks (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  project_id text,
  milestone_id text,
  parent_task_id text,
  ref_number integer NOT NULL DEFAULT 0,
  intention text NOT NULL,
  end_state text NOT NULL,
  steps jsonb NOT NULL,
  priority text NOT NULL DEFAULT 'medium',
  status text NOT NULL,
  edit_requested boolean NOT NULL DEFAULT false,
  result text,
  current_step integer NOT NULL DEFAULT 0,
  last_seen_memory_at timestamptz,
  tokens_used integer NOT NULL DEFAULT 0,
  cost_usd double precision NOT NULL DEFAULT 0,
  repo_full_name text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS tasks_user_id_idx ON tasks(user_id);
CREATE INDEX IF NOT EXISTS tasks_user_status_idx ON tasks(user_id, status);
CREATE INDEX IF NOT EXISTS tasks_project_id_idx ON tasks(project_id);
CREATE INDEX IF NOT EXISTS tasks_milestone_id_idx ON tasks(milestone_id);

CREATE TABLE IF NOT EXISTS github_installations (
  id text PRIMARY KEY,
  user_id text NOT NULL,
  installation_id text NOT NULL,
  account_login text NOT NULL,
  account_type text NOT NULL,
  allowed_repos jsonb NOT NULL DEFAULT '[]'::jsonb,
  writable_repos jsonb NOT NULL DEFAULT '[]'::jsonb,
  github_user_id bigint,
  github_user_login text,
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
  purpose text NOT NULL DEFAULT 'upload',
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
  project_id text,
  thread text NOT NULL DEFAULT 'main',
  payload jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_user_id_idx ON messages(user_id);
CREATE INDEX IF NOT EXISTS messages_user_seq_idx ON messages(user_id, seq);
CREATE INDEX IF NOT EXISTS messages_project_id_idx ON messages(project_id);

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
  agent_id text,
  task_id text,
  kind text NOT NULL DEFAULT 'note',
  writer text NOT NULL DEFAULT 'main',
  content text NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS memories_user_id_idx ON memories(user_id);
CREATE INDEX IF NOT EXISTS memories_user_scope_idx ON memories(user_id, scope);
CREATE INDEX IF NOT EXISTS memories_project_id_idx ON memories(project_id);
CREATE INDEX IF NOT EXISTS memories_task_id_idx ON memories(task_id);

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
  ai_gateway_api_key_enc text,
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
  generation integer NOT NULL DEFAULT 1,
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
  args_hash text NOT NULL,
  connection_id text NOT NULL,
  connection_generation integer NOT NULL,
  account_id text,
  summary text NOT NULL,
  status text NOT NULL,
  result text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS connector_actions_user_id_idx ON connector_actions(user_id);
CREATE INDEX IF NOT EXISTS connector_actions_user_status_idx ON connector_actions(user_id, status);
