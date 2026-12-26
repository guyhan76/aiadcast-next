-- One row per Google Play subscription purchase token. The token is needed to ask
-- Google about renewals while the member is away, and is erased with the row.
CREATE TABLE IF NOT EXISTS play_subscriptions (
 token_key text PRIMARY KEY, account_id text NOT NULL, purchase_token text NOT NULL,
 product text NOT NULL, state text NOT NULL, auto_renew boolean NOT NULL DEFAULT false,
 expires_at timestamptz NOT NULL, last_order text, acknowledged boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(), checked_at timestamptz NOT NULL DEFAULT now(), next_check_at timestamptz
);
CREATE INDEX IF NOT EXISTS play_subscription_account ON play_subscriptions(account_id);
CREATE INDEX IF NOT EXISTS play_subscription_due ON play_subscriptions(next_check_at) WHERE next_check_at IS NOT NULL;
ALTER TABLE play_subscriptions ENABLE ROW LEVEL SECURITY;
