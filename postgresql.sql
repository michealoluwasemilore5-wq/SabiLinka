-- SabiLinka PostgreSQL setup
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  role TEXT NOT NULL DEFAULT 'customer',
  profile_photo_data TEXT,
  profile_photo_mime TEXT,
  failed_login_attempts INTEGER NOT NULL DEFAULT 0,
  login_lock_level INTEGER NOT NULL DEFAULT 0,
  login_locked_until TIMESTAMPTZ,
  login_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Migrate older production databases before creating indexes.
-- CREATE TABLE IF NOT EXISTS does not add columns to an existing users table.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'password';
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_data TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_mime TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'customer';
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_lock_level INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_locked_until TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_blocked BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS users_email_idx ON users(email);
CREATE INDEX IF NOT EXISTS users_login_lock_idx ON users(login_blocked, login_locked_until);
CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_uidx ON users(google_id) WHERE google_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS auth_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('verify_email','reset_password')),
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS auth_codes_user_purpose_idx ON auth_codes(user_id,purpose,created_at DESC);
CREATE INDEX IF NOT EXISTS auth_codes_expiry_idx ON auth_codes(expires_at);
ALTER TABLE auth_codes ADD COLUMN IF NOT EXISTS code TEXT DEFAULT '';
ALTER TABLE auth_codes ALTER COLUMN purpose SET DEFAULT 'verify_email';
ALTER TABLE auth_codes ALTER COLUMN code_hash SET DEFAULT '';
ALTER TABLE auth_codes ALTER COLUMN attempts SET DEFAULT 0;
ALTER TABLE auth_codes ALTER COLUMN expires_at SET DEFAULT NOW();
ALTER TABLE auth_codes ALTER COLUMN created_at SET DEFAULT NOW();

CREATE TABLE IF NOT EXISTS listings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  city TEXT NOT NULL,
  description TEXT DEFAULT '',
  email TEXT,
  owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  featured BOOLEAN NOT NULL DEFAULT FALSE,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  rating NUMERIC(2,1) NOT NULL DEFAULT 0,
  reviews INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payment_reference TEXT UNIQUE,
  payment_amount INTEGER,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  listing_expires_at TIMESTAMPTZ,
  last_payment_reference TEXT,
  referral_code_used TEXT,
  referral_code_owner TEXT,
  state TEXT DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS listings_status_idx ON listings(status);
CREATE INDEX IF NOT EXISTS listings_city_idx ON listings(city);
CREATE INDEX IF NOT EXISTS listings_category_idx ON listings(category);
CREATE INDEX IF NOT EXISTS listings_featured_idx ON listings(featured);
CREATE INDEX IF NOT EXISTS listings_created_at_idx ON listings(created_at DESC);
CREATE INDEX IF NOT EXISTS listings_email_idx ON listings(email);
CREATE INDEX IF NOT EXISTS listings_owner_user_idx ON listings(owner_user_id);
CREATE INDEX IF NOT EXISTS listings_referral_owner_idx ON listings(referral_code_owner);

CREATE TABLE IF NOT EXISTS referral_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  owner_listing_id UUID REFERENCES listings(id) ON DELETE SET NULL,
  owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  owner_email TEXT NOT NULL,
  owner_name TEXT NOT NULL,
  successful_referrals INTEGER NOT NULL DEFAULT 0,
  free_credits INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS referral_codes_owner_email_idx ON referral_codes(owner_email);
CREATE INDEX IF NOT EXISTS referral_codes_owner_user_idx ON referral_codes(owner_user_id);
CREATE INDEX IF NOT EXISTS referral_codes_code_idx ON referral_codes(code);
CREATE INDEX IF NOT EXISTS referral_codes_owner_user_code_idx ON referral_codes(owner_user_id, code);

CREATE TABLE IF NOT EXISTS payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  amount_kobo INTEGER NOT NULL,
  currency TEXT NOT NULL DEFAULT 'NGN',
  purpose TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'initialized' CHECK (status IN ('initialized','processed','failed')),
  paystack_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  verified_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS payment_intents_status_idx ON payment_intents(status);
CREATE INDEX IF NOT EXISTS payment_intents_email_idx ON payment_intents(email);

-- Backward-compatible migrations for earlier SabiLinka databases.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'customer';
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone TEXT DEFAULT '';
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'password';
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_url TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_data TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS profile_photo_mime TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS referral_code_used TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS referral_code_owner TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS public_owner_slug TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS public_business_slug TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS listing_expires_at TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS last_payment_reference TEXT;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS state TEXT DEFAULT '';
ALTER TABLE listings ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;
UPDATE listings SET listing_expires_at = created_at + INTERVAL '2 months' WHERE listing_expires_at IS NULL;
CREATE INDEX IF NOT EXISTS listings_expiry_idx ON listings(listing_expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS listings_public_link_idx ON listings(public_owner_slug, public_business_slug) WHERE public_owner_slug IS NOT NULL AND public_business_slug IS NOT NULL;
ALTER TABLE referral_codes ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS listings_owner_user_idx2 ON listings(owner_user_id);
CREATE INDEX IF NOT EXISTS referral_codes_owner_user_idx2 ON referral_codes(owner_user_id);

-- Useful cleanup job can be run periodically by the host:
-- DELETE FROM auth_codes WHERE expires_at < NOW();

-- Internal SabiLinka customer-to-worker chat
CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  customer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  worker_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_address TEXT NOT NULL DEFAULT '',
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(listing_id, customer_user_id)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL DEFAULT '',
  attachment_name TEXT, attachment_mime TEXT, attachment_size INTEGER, attachment_data BYTEA,
  delivered_at TIMESTAMPTZ, read_at TIMESTAMPTZ, edited_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE chat_messages ALTER COLUMN body SET DEFAULT '';
ALTER TABLE chat_messages ALTER COLUMN body DROP NOT NULL;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_name TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_mime TEXT;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_size INTEGER;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS attachment_data BYTEA;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS read_at TIMESTAMPTZ;
ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
-- Remove legacy worker contact fields and add customer service-location fields.
ALTER TABLE listings DROP COLUMN IF EXISTS phone;
ALTER TABLE listings DROP COLUMN IF EXISTS whatsapp;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS service_address TEXT NOT NULL DEFAULT '';
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS latitude DOUBLE PRECISION;
ALTER TABLE conversations ADD COLUMN IF NOT EXISTS longitude DOUBLE PRECISION;

CREATE INDEX IF NOT EXISTS conversations_customer_idx ON conversations(customer_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS conversations_worker_idx ON conversations(worker_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx ON chat_messages(conversation_id, created_at);

-- Portfolio photos required for every business listing.
CREATE TABLE IF NOT EXISTS listing_portfolio_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID REFERENCES listings(id) ON DELETE CASCADE,
  payment_reference TEXT,
  image_data TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS listing_portfolio_listing_idx ON listing_portfolio_images(listing_id);
CREATE INDEX IF NOT EXISTS listing_portfolio_payment_idx ON listing_portfolio_images(payment_reference);


-- Extended marketplace features (no new environment variables required)
CREATE TABLE IF NOT EXISTS reviews (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE, reviewer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, booking_id UUID, rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5), body TEXT NOT NULL DEFAULT '', photos JSONB NOT NULL DEFAULT '[]'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(listing_id, reviewer_user_id, booking_id));
CREATE TABLE IF NOT EXISTS favourites (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), UNIQUE(user_id, listing_id));
CREATE TABLE IF NOT EXISTS bookings (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), listing_id UUID REFERENCES listings(id) ON DELETE SET NULL, customer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, worker_user_id UUID REFERENCES users(id) ON DELETE SET NULL, scheduled_at TIMESTAMPTZ, service_address TEXT NOT NULL DEFAULT '', latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, notes TEXT NOT NULL DEFAULT '', agreed_amount_kobo INTEGER, status TEXT NOT NULL DEFAULT 'requested', service_request_id UUID, quote_id UUID, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), completed_at TIMESTAMPTZ);
CREATE TABLE IF NOT EXISTS service_requests (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), customer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, category TEXT NOT NULL, city TEXT NOT NULL, state TEXT NOT NULL DEFAULT '', description TEXT NOT NULL, budget_kobo INTEGER, latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, status TEXT NOT NULL DEFAULT 'open', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS quotes (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), request_id UUID NOT NULL REFERENCES service_requests(id) ON DELETE CASCADE, worker_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, amount_kobo INTEGER NOT NULL, message TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
ALTER TABLE bookings ALTER COLUMN listing_id DROP NOT NULL;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS service_request_id UUID;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS quote_id UUID;
-- Foreign-key constraints are added by the Node migration runner so this SQL file contains no dollar-quoted DO blocks.
CREATE INDEX IF NOT EXISTS bookings_service_request_idx ON bookings(service_request_id);
CREATE INDEX IF NOT EXISTS bookings_quote_idx ON bookings(quote_id);

CREATE TABLE IF NOT EXISTS notifications (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, type TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', data JSONB NOT NULL DEFAULT '{}'::jsonb, read_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS tracking_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  customer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  worker_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active',
  customer_sharing BOOLEAN NOT NULL DEFAULT FALSE,
  worker_sharing BOOLEAN NOT NULL DEFAULT FALSE,
  customer_latitude DOUBLE PRECISION,
  customer_longitude DOUBLE PRECISION,
  worker_latitude DOUBLE PRECISION,
  worker_longitude DOUBLE PRECISION,
  last_customer_at TIMESTAMPTZ,
  last_worker_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ,
  UNIQUE(listing_id, customer_user_id, worker_user_id)
);
CREATE INDEX IF NOT EXISTS tracking_listing_idx ON tracking_sessions(listing_id,status);
CREATE INDEX IF NOT EXISTS tracking_customer_idx ON tracking_sessions(customer_user_id,status);
CREATE INDEX IF NOT EXISTS tracking_worker_idx ON tracking_sessions(worker_user_id,status);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  user_agent TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id,endpoint)
);
CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id);

-- Stable Web Push VAPID key pair. The server generates this once when no
-- VAPID_* environment variables are supplied and keeps it in PostgreSQL.
CREATE TABLE IF NOT EXISTS push_config (
  id INTEGER PRIMARY KEY CHECK (id=1),
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS availability (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6), start_time TIME, end_time TIME, available BOOLEAN NOT NULL DEFAULT TRUE, UNIQUE(user_id,weekday));
CREATE TABLE IF NOT EXISTS reports (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), reporter_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, listing_id UUID REFERENCES listings(id) ON DELETE CASCADE, reported_user_id UUID REFERENCES users(id) ON DELETE SET NULL, reason TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE IF NOT EXISTS promotions (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE, kind TEXT NOT NULL DEFAULT 'featured', starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), ends_at TIMESTAMPTZ NOT NULL, status TEXT NOT NULL DEFAULT 'active');
CREATE TABLE IF NOT EXISTS analytics_events (id BIGSERIAL PRIMARY KEY, listing_id UUID REFERENCES listings(id) ON DELETE CASCADE, user_id UUID REFERENCES users(id) ON DELETE SET NULL, event_type TEXT NOT NULL, metadata JSONB NOT NULL DEFAULT '{}'::jsonb, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());

-- SabiLinka trust & establishment upgrade (September 2026)
ALTER TABLE listings ADD COLUMN IF NOT EXISTS verification_level TEXT NOT NULL DEFAULT 'unverified';
ALTER TABLE listings ADD COLUMN IF NOT EXISTS trust_score INTEGER NOT NULL DEFAULT 0;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS response_time_minutes INTEGER;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS cancellation_rate NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS years_experience INTEGER;
CREATE INDEX IF NOT EXISTS listings_trust_score_idx ON listings(trust_score DESC);
CREATE INDEX IF NOT EXISTS listings_verification_level_idx ON listings(verification_level);

-- SabiLinka growth marketplace upgrade (September 2026)
ALTER TABLE listings ADD COLUMN IF NOT EXISTS starting_price_kobo INTEGER;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS service_area TEXT DEFAULT '';
ALTER TABLE listings ADD COLUMN IF NOT EXISTS emergency_available BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS response_rate INTEGER NOT NULL DEFAULT 0;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS completed_jobs INTEGER NOT NULL DEFAULT 0;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS pro_until TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS verification_requested_at TIMESTAMPTZ;
ALTER TABLE listings ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified';
CREATE INDEX IF NOT EXISTS listings_emergency_idx ON listings(emergency_available);
CREATE INDEX IF NOT EXISTS listings_pro_until_idx ON listings(pro_until);
CREATE INDEX IF NOT EXISTS listings_verification_idx ON listings(verification_status);

CREATE TABLE IF NOT EXISTS discover_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  listing_id UUID REFERENCES listings(id) ON DELETE SET NULL,
  caption TEXT NOT NULL DEFAULT '',
  image_data TEXT,
  image_mime TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS discover_posts_created_idx ON discover_posts(created_at DESC);
CREATE INDEX IF NOT EXISTS discover_posts_user_idx ON discover_posts(user_id,created_at DESC);

CREATE TABLE IF NOT EXISTS promotion_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'boost',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS promotion_requests_listing_idx ON promotion_requests(listing_id,created_at DESC);

-- One free launch boost per listing keeps the feature useful while SabiLinka's
-- September-November launch promotion is active. Paid promotion can be enabled later.
CREATE UNIQUE INDEX IF NOT EXISTS promotion_requests_free_boost_once
  ON promotion_requests(listing_id,kind) WHERE kind='launch_free_boost';
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS listing_id UUID REFERENCES listings(id) ON DELETE SET NULL;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS service_address TEXT NOT NULL DEFAULT '';
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS preferred_at TIMESTAMPTZ;
ALTER TABLE service_requests ADD COLUMN IF NOT EXISTS urgent BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS quotes_listing_idx ON quotes(listing_id);
CREATE INDEX IF NOT EXISTS service_requests_urgent_idx ON service_requests(urgent,status);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'unpaid';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS payment_reference TEXT UNIQUE;
CREATE INDEX IF NOT EXISTS bookings_payment_status_idx ON bookings(payment_status);
CREATE TABLE IF NOT EXISTS booking_disputes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  opened_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS booking_disputes_booking_idx ON booking_disputes(booking_id,created_at DESC);
CREATE INDEX IF NOT EXISTS booking_disputes_status_idx ON booking_disputes(status,created_at DESC);
