/**
 * Grand Ethio Techs - Database Setup Script
 * Run once to create all required tables.
 * Usage: node database/setup.js
 */

require('dotenv').config();
const { pool } = require('./connection');

const createTables = `
-- 1. users table - stores all bot users
-- Total: 12 tables
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  telegram_id BIGINT UNIQUE NOT NULL,
  username VARCHAR(255),
  first_name VARCHAR(255),
  last_name VARCHAR(255),
  language_code VARCHAR(10) DEFAULT 'en',
  is_bot BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. groups table - stores registered groups
CREATE TABLE IF NOT EXISTS groups (
  id SERIAL PRIMARY KEY,
  telegram_id BIGINT UNIQUE NOT NULL,
  title VARCHAR(255),
  type VARCHAR(50) DEFAULT 'supergroup',
  username VARCHAR(255),
  is_active BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. group_settings table - per-group configuration
CREATE TABLE IF NOT EXISTS group_settings (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  target_additions INTEGER DEFAULT 5 NOT NULL,
  channel_verification BOOLEAN DEFAULT FALSE NOT NULL,
  welcome_message TEXT,
  welcome_enabled BOOLEAN DEFAULT TRUE NOT NULL,
  language VARCHAR(10) DEFAULT 'en',
  anti_spam BOOLEAN DEFAULT TRUE NOT NULL,
  link_restrictions BOOLEAN DEFAULT FALSE NOT NULL,
  warning_limit INTEGER DEFAULT 3 NOT NULL,
  mute_duration_seconds INTEGER DEFAULT 3600 NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id)
);

-- 4. member_additions table - records every successful direct addition
CREATE TABLE IF NOT EXISTS member_additions (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  inviter_telegram_id BIGINT NOT NULL,
  added_member_telegram_id BIGINT NOT NULL,
  added_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  is_valid BOOLEAN DEFAULT TRUE NOT NULL,
  source_event VARCHAR(100) DEFAULT 'new_chat_members',
  UNIQUE(group_id, inviter_telegram_id, added_member_telegram_id)
);

-- 5. verifications table - tracks member verification status
CREATE TABLE IF NOT EXISTS verifications (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  user_telegram_id BIGINT NOT NULL,
  additions_completed BOOLEAN DEFAULT FALSE NOT NULL,
  channels_subscribed BOOLEAN DEFAULT TRUE NOT NULL,
  verified BOOLEAN DEFAULT FALSE NOT NULL,
  verified_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, user_telegram_id)
);

-- 6. channels table - required channels per group
CREATE TABLE IF NOT EXISTS channels (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  channel_id VARCHAR(255) NOT NULL,
  channel_username VARCHAR(255),
  channel_title VARCHAR(255),
  is_required BOOLEAN DEFAULT TRUE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, channel_id)
);

-- 7. exemptions table - exempted members
CREATE TABLE IF NOT EXISTS exemptions (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  user_telegram_id BIGINT NOT NULL,
  reason TEXT,
  exempted_by BIGINT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, user_telegram_id)
);

-- 8. admins table - group administrators
CREATE TABLE IF NOT EXISTS admins (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  user_telegram_id BIGINT NOT NULL,
  role VARCHAR(50) DEFAULT 'admin',
  added_by BIGINT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, user_telegram_id)
);

-- 9. warnings table - member warning system
CREATE TABLE IF NOT EXISTS warnings (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  user_telegram_id BIGINT NOT NULL,
  warned_by BIGINT,
  reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 10. campaigns table - broadcast campaigns
CREATE TABLE IF NOT EXISTS campaigns (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  message_text TEXT NOT NULL,
  sent_by BIGINT,
  sent_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  recipient_count INTEGER DEFAULT 0
);

-- 11. activity_logs table - audit log
CREATE TABLE IF NOT EXISTS activity_logs (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  user_telegram_id BIGINT,
  action VARCHAR(255) NOT NULL,
  details TEXT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 12. prohibited_words table - content filtering
CREATE TABLE IF NOT EXISTS prohibited_words (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  word VARCHAR(255) NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, word)
);

-- 13. competitions table - member addition competitions
CREATE TABLE IF NOT EXISTS competitions (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  target_additions INTEGER NOT NULL,
  reward_description TEXT,
  status VARCHAR(50) DEFAULT 'active',
  created_by BIGINT,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  ended_at TIMESTAMP WITH TIME ZONE
);

-- 14. competition_participants table - track competition progress
CREATE TABLE IF NOT EXISTS competition_participants (
  id SERIAL PRIMARY KEY,
  competition_id INTEGER REFERENCES competitions(id) ON DELETE CASCADE,
  user_telegram_id BIGINT NOT NULL,
  additions INTEGER DEFAULT 0,
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(competition_id, user_telegram_id)
);

-- 15. group_locks table - toggle locks for content types
CREATE TABLE IF NOT EXISTS group_locks (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  lock_type VARCHAR(50) NOT NULL,
  is_locked BOOLEAN DEFAULT FALSE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, lock_type)
);

-- 16. silent_mode table - group mute mode
CREATE TABLE IF NOT EXISTS silent_mode (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  is_active BOOLEAN DEFAULT FALSE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id)
);

-- 17. auto_silent table - automatic silent mode schedule
CREATE TABLE IF NOT EXISTS auto_silent (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  is_enabled BOOLEAN DEFAULT FALSE NOT NULL,
  time_zone VARCHAR(10) DEFAULT '+3.30',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id)
);

-- 18. text_control table - text length and word count limits
CREATE TABLE IF NOT EXISTS text_control (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  max_text_length INTEGER DEFAULT 0,
  min_text_length INTEGER DEFAULT 0,
  max_word_count INTEGER DEFAULT 0,
  min_word_count INTEGER DEFAULT 0,
  max_emoji_count INTEGER DEFAULT 0,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id)
);

-- 19. filters table - custom word filters
CREATE TABLE IF NOT EXISTS filters (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  filter_type VARCHAR(50) NOT NULL,
  filter_value TEXT NOT NULL,
  is_active BOOLEAN DEFAULT TRUE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 20. smart_answers table - trigger-response pairs
CREATE TABLE IF NOT EXISTS smart_answers (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  trigger_text TEXT NOT NULL,
  response_text TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 21. auto_pin table - auto-pinned message
CREATE TABLE IF NOT EXISTS auto_pin (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  message_id INTEGER NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id)
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_member_additions_group ON member_additions(group_id);
CREATE INDEX IF NOT EXISTS idx_member_additions_inviter ON member_additions(inviter_telegram_id);
CREATE INDEX IF NOT EXISTS idx_verifications_group ON verifications(group_id);
CREATE INDEX IF NOT EXISTS idx_warnings_group_user ON warnings(group_id, user_telegram_id);
CREATE INDEX IF NOT EXISTS idx_prohibited_words_group ON prohibited_words(group_id);
CREATE INDEX IF NOT EXISTS idx_competitions_group ON competitions(group_id);
CREATE INDEX IF NOT EXISTS idx_competition_participants_comp ON competition_participants(competition_id);
CREATE INDEX IF NOT EXISTS idx_group_locks_group ON group_locks(group_id);
CREATE INDEX IF NOT EXISTS idx_filters_group ON filters(group_id);
CREATE INDEX IF NOT EXISTS idx_smart_answers_group ON smart_answers(group_id);

-- Add timezone, auto_delete_seconds, flood_limit to group_settings if not exist
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='group_settings' AND column_name='timezone') THEN
    ALTER TABLE group_settings ADD COLUMN timezone VARCHAR(50) DEFAULT 'UTC';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='group_settings' AND column_name='auto_delete_seconds') THEN
    ALTER TABLE group_settings ADD COLUMN auto_delete_seconds INTEGER DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='group_settings' AND column_name='flood_limit') THEN
    ALTER TABLE group_settings ADD COLUMN flood_limit INTEGER DEFAULT 0;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='auto_silent' AND column_name='start_time') THEN
    ALTER TABLE auto_silent ADD COLUMN start_time TIME DEFAULT '00:00';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='auto_silent' AND column_name='end_time') THEN
    ALTER TABLE auto_silent ADD COLUMN end_time TIME DEFAULT '23:59';
  END IF;
END $$;

-- 22. group_definitions - /define /undefine /defines
CREATE TABLE IF NOT EXISTS group_definitions (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  word VARCHAR(255) NOT NULL,
  definition TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, word)
);

-- 23. group_exceptions - timed exceptions for specific users
CREATE TABLE IF NOT EXISTS group_exceptions (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  user_telegram_id BIGINT NOT NULL,
  restriction_type VARCHAR(50) NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, user_telegram_id, restriction_type)
);

-- 24. group_repetitive_settings - repetitive message detection config
CREATE TABLE IF NOT EXISTS group_repetitive_settings (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  enabled BOOLEAN DEFAULT FALSE NOT NULL,
  mode VARCHAR(20) DEFAULT 'copy',
  message_limit INTEGER DEFAULT 5,
  time_window_seconds INTEGER DEFAULT 60,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id)
);

-- 25. member_booster - member booster settings per group
CREATE TABLE IF NOT EXISTS member_booster (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  is_active BOOLEAN DEFAULT FALSE NOT NULL,
  max_add INTEGER DEFAULT 0,
  daily_limit INTEGER DEFAULT 0,
  daily_mode VARCHAR(20) DEFAULT 'reset24',
  max_mode VARCHAR(20) DEFAULT 'all',
  channel1 VARCHAR(255) DEFAULT '',
  channel1_enabled BOOLEAN DEFAULT FALSE,
  channel2 VARCHAR(255) DEFAULT '',
  channel2_enabled BOOLEAN DEFAULT FALSE,
  forced_boost BOOLEAN DEFAULT FALSE,
  btn_enabled BOOLEAN DEFAULT FALSE,
  btn_link TEXT DEFAULT '',
  btn_text VARCHAR(255) DEFAULT '',
  warn_text TEXT DEFAULT '',
  channel_text TEXT DEFAULT '',
  daily_text TEXT DEFAULT '',
  hard_mode BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id)
);

-- 26. member_booster_user_settings - per-user custom force-add requirement
CREATE TABLE IF NOT EXISTS member_booster_user_settings (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  user_telegram_id BIGINT NOT NULL,
  custom_max INTEGER,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, user_telegram_id)
);

-- Track which members the bot has restricted (for safe lifting)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='verifications' AND column_name='restricted') THEN
    ALTER TABLE verifications ADD COLUMN restricted BOOLEAN DEFAULT FALSE;
  END IF;
END $$;

-- Track Member Booster group notification messages for auto-delete cleanup
CREATE TABLE IF NOT EXISTS member_booster_notifications (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  message_id INTEGER NOT NULL,
  user_telegram_id BIGINT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_member_booster_notifications_group ON member_booster_notifications(group_id);
CREATE INDEX IF NOT EXISTS idx_member_booster_notifications_created ON member_booster_notifications(created_at);

-- 27. member_booster_exemptions - per-user force-add exemption (#max 0 on specific user)
CREATE TABLE IF NOT EXISTS member_booster_exemptions (
  id SERIAL PRIMARY KEY,
  group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
  user_telegram_id BIGINT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(group_id, user_telegram_id)
);

CREATE INDEX IF NOT EXISTS idx_member_booster_exemptions_group ON member_booster_exemptions(group_id);
CREATE INDEX IF NOT EXISTS idx_member_booster_exemptions_user ON member_booster_exemptions(user_telegram_id);

-- Index for 24h ranking queries
CREATE INDEX IF NOT EXISTS idx_member_additions_added_at ON member_additions(added_at);
CREATE INDEX IF NOT EXISTS idx_member_booster_user_settings_group ON member_booster_user_settings(group_id);

-- Indexes for new tables
CREATE INDEX IF NOT EXISTS idx_group_definitions_group ON group_definitions(group_id);
CREATE INDEX IF NOT EXISTS idx_group_exceptions_group ON group_exceptions(group_id);
CREATE INDEX IF NOT EXISTS idx_group_exceptions_user ON group_exceptions(user_telegram_id);
CREATE INDEX IF NOT EXISTS idx_group_exceptions_expires ON group_exceptions(expires_at);
CREATE INDEX IF NOT EXISTS idx_group_repetitive_settings_group ON group_repetitive_settings(group_id);
`;

console.log('All tables created successfully.');
pool.query(createTables)
  .then(() => {
    console.log('Database setup completed.');
    pool.end();
    process.exit(0);
  })
  .catch((err) => {
    console.error('Database setup failed:', err);
    pool.end();
    process.exit(1);
  });
