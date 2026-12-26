-- Run in the private accounts schema, inside the service's migration transaction.
CREATE TABLE IF NOT EXISTS retention_settings (
 id smallint PRIMARY KEY CHECK (id=1), started_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO retention_settings (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE users ADD COLUMN IF NOT EXISTS joined_at timestamptz;
ALTER TABLE users ALTER COLUMN joined_at SET DEFAULT now();
ALTER TABLE users ADD COLUMN IF NOT EXISTS storage_plan text NOT NULL DEFAULT 'free' CHECK(storage_plan IN ('free','standard'));
ALTER TABLE projects ADD COLUMN IF NOT EXISTS expires_at timestamptz;
UPDATE projects SET expires_at=(SELECT started_at FROM retention_settings WHERE id=1)+interval '30 days' WHERE expires_at IS NULL;
ALTER TABLE projects ALTER COLUMN expires_at SET DEFAULT (now()+interval '24 hours');
ALTER TABLE projects ALTER COLUMN expires_at SET NOT NULL;
ALTER TABLE storage_objects ADD COLUMN IF NOT EXISTS expires_at timestamptz;
UPDATE storage_objects SET expires_at=(SELECT started_at FROM retention_settings WHERE id=1)+interval '30 days' WHERE expires_at IS NULL;
ALTER TABLE storage_objects ALTER COLUMN expires_at SET DEFAULT (now()+interval '24 hours');
ALTER TABLE storage_objects ALTER COLUMN expires_at SET NOT NULL;
CREATE INDEX IF NOT EXISTS storage_expiry ON storage_objects(expires_at);
CREATE INDEX IF NOT EXISTS project_expiry ON projects(expires_at);
CREATE TABLE IF NOT EXISTS member_events (
 receipt uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('joined','requested','retry','completed')),
 happened_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(receipt,kind)
);
-- Historical receipt UUIDs remain valid for accounts that already received them.
ALTER TABLE member_events ADD COLUMN IF NOT EXISTS receipt_no text;
CREATE UNIQUE INDEX IF NOT EXISTS withdrawal_receipt_number ON member_events(receipt_no) WHERE kind='requested';
CREATE TABLE IF NOT EXISTS deletion_requests (
 user_id text PRIMARY KEY REFERENCES users(id), receipt uuid NOT NULL UNIQUE,
 requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION record_member_join() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,aiadcast_accounts AS $$
 BEGIN INSERT INTO member_events(receipt,kind) VALUES(gen_random_uuid(),'joined'); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS record_new_membership ON users;
CREATE TRIGGER record_new_membership AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION record_member_join();
CREATE TABLE IF NOT EXISTS protected_complaints (
 case_id text PRIMARY KEY, received_at timestamptz NOT NULL, description text NOT NULL,
 resolution text, erase_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS retired_generation_keys (
 digest text PRIMARY KEY, expires_at timestamptz NOT NULL
);

-- Stamp delivery in the same transaction that first makes the result available.
-- Jobs keep independent deadlines when identical bytes are generated twice.
CREATE OR REPLACE FUNCTION set_delivery_deadline() RETURNS trigger LANGUAGE plpgsql
 SET search_path=pg_catalog,aiadcast_accounts AS $delivery$
DECLARE deadline timestamptz; raw_hash text;
BEGIN
 IF NEW.status='ready' AND OLD.status IS DISTINCT FROM 'ready' AND OLD.artifact_id IS NULL THEN
  NEW.expires_at := ceil(extract(epoch FROM (clock_timestamp()+interval '24 hours'))*1000)::bigint;
  deadline := to_timestamp(NEW.expires_at/1000.0);
  EXECUTE format('SELECT metadata_json::json->''planarReport''->>''originalHash'' FROM %I.generation_records WHERE id=$1',TG_TABLE_SCHEMA)
    INTO raw_hash USING NEW.id;
  UPDATE storage_objects SET expires_at=greatest(expires_at,deadline)
   WHERE user_id=TG_ARGV[0] AND split_part(split_part(path,'/',2),'.',1) IN (NEW.artifact_id,raw_hash);
 END IF;
 RETURN NEW;
END $delivery$;
REVOKE ALL ON FUNCTION set_delivery_deadline() FROM PUBLIC;
-- Members with something to clean up now, found in one call. Mirrors Membership.expire().
-- Each member's reads are undone at once so their table locks are not kept.
CREATE OR REPLACE FUNCTION aiadcast_accounts.members_due_for_cleanup()
RETURNS SETOF text LANGUAGE plpgsql SET search_path=pg_catalog,aiadcast_accounts AS $due$
DECLARE member record; tenant text; due boolean; started timestamptz;
BEGIN
 SELECT started_at INTO started FROM retention_settings WHERE id=1;
 FOR member IN SELECT u.id,(EXISTS(SELECT 1 FROM projects p WHERE p.user_id=u.id AND p.expires_at<=now())
   OR EXISTS(SELECT 1 FROM storage_objects o WHERE o.user_id=u.id AND o.expires_at<=now())
   OR EXISTS(SELECT 1 FROM kept_results k WHERE k.user_id=u.id AND k.expires_at<=now())) AS due
  FROM users u ORDER BY u.id LOOP
  due := member.due;
  IF NOT due AND member.id ~ '^[a-f0-9-]{36}$' THEN
   tenant := 'aiadcast_user_'||replace(member.id,'-','');
   BEGIN
    IF to_regclass(format('%I.generation_records',tenant)) IS NOT NULL THEN
     EXECUTE format('SELECT EXISTS(SELECT 1 FROM %1$I.generation_records g JOIN %1$I.jobs j ON j.id=g.id WHERE CASE WHEN to_timestamp(g.created_at/1000.0)<$1 THEN $1+interval ''30 days'' ELSE to_timestamp(j.expires_at/1000.0) END<=now())
      OR EXISTS(SELECT 1 FROM %1$I.assistant_requests WHERE response_json IS NOT NULL AND created_at<extract(epoch FROM now()-interval ''24 hours'')*1000 AND (created_at>=extract(epoch FROM $1)*1000 OR now()>=$1+interval ''30 days''))',tenant) INTO due USING started;
     IF NOT due AND to_regclass(format('%I.higgsfield_video_jobs',tenant)) IS NOT NULL THEN
      EXECUTE format('SELECT EXISTS(SELECT 1 FROM %1$I.higgsfield_video_jobs v JOIN %1$I.jobs j ON j.id=v.id WHERE v.images_json IS NOT NULL AND j.expires_at<=extract(epoch FROM now())*1000)',tenant) INTO due;
     END IF;
    END IF;
    RAISE EXCEPTION USING ERRCODE='AIA01';
   EXCEPTION WHEN SQLSTATE 'AIA01' THEN NULL; END;
  END IF;
  IF due THEN RETURN NEXT member.id; END IF;
 END LOOP;
END $due$;
REVOKE ALL ON FUNCTION aiadcast_accounts.members_due_for_cleanup() FROM PUBLIC;
