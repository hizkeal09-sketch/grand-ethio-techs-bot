/**
 * Grand Ethio Techs - Vercel Webhook Handler (Self-Contained)
 */

const { Telegraf } = require('telegraf');
const { Pool } = require('pg');

const { pool } = require('../database/connection');

// Bot instance
const bot = new Telegraf(process.env.BOT_TOKEN);

// In-memory rate limiting
const rateLimitMap = new Map();
function checkRateLimit(userId, maxMessages = 20, windowMs = 60000) {
  const now = Date.now();
  const key = String(userId);
  if (!rateLimitMap.has(key)) rateLimitMap.set(key, []);
  const timestamps = rateLimitMap.get(key);
  const valid = timestamps.filter(ts => now - ts < windowMs);
  rateLimitMap.set(key, valid);
  if (valid.length >= maxMessages) return false;
  valid.push(now);
  rateLimitMap.set(key, valid);
  return true;
}

// Translation helper (English)
function t(key, vars, lang = 'en') {
  const dict = {
    en: {
      admin_only: 'This command is for administrators only.',
      not_admin: 'You are not an administrator of this group.',
      bot_added: 'Grand Ethio Techs Bot has been added to {group}! Use /admin to configure.',
      help: 'Grand Ethio Techs Bot Help:\n/start - Start the bot\n/help - Show this help\n/check - Check your verification status\n/instructions - Show verification instructions\n/language - Change language (en/am)',
      welcome_new_member: 'Welcome {name} to {group}! You are restricted until you directly add {target} new member(s). Progress: {current}/{target}. Remaining: {remaining}.',
      welcome_exempt: 'Welcome {name} to {group}! You are exempt from verification.',
      addition_counted: 'Great! You directly added {name}. Your progress is now {current}/{target}.',
      target_completed: 'Congratulations! You have completed the direct member addition requirement ({target}/{target}). You can now send messages.',
      channel_required: 'You must also join all required channels to participate.',
      verification_success: 'Verification complete! You are now unlocked and can send messages.',
      verification_status: 'Your verification status: {status}. Additions: {current}/{target}.',
      target_set: 'Direct addition target set to {target} for this group.',
      invalid_target: 'Invalid target number. Please provide a positive number.',
      error_occurred: 'An error occurred. Please try again later.',
      channel_mode_enabled: 'Channel subscription verification is now ENABLED for this group.',
      channel_mode_disabled: 'Channel subscription verification is now DISABLED for this group.',
      verify_member: 'Manual verification for user {user} completed.',
      exempt_added: 'User {user} is now exempt from verification.',
      count_set: 'Manual count for user {user} set to {count}.',
      count_reset: 'Count for user {user} reset to 0.',
      stats_title: 'Group Statistics for {group}',
      stats_total_additions: 'Total direct additions: {count}',
      stats_verified: 'Verified members: {count}',
      stats_pending: 'Pending verification: {count}',
      stats_channels: 'Required channels: {count}',
      leaderboard_title: 'Leaderboard - Top Direct Member Adders',
      leaderboard_entry: '#{rank}. {name} - {count} additions',
      leaderboard_empty: 'No additions recorded yet.',
      language_set: 'Language set to {lang}.',
      language_current: 'Current language: {lang}',
      already_verified: 'You are already verified and can send messages.',
      already_exempt: 'You are already exempt from verification.',
      not_exempt: 'You are not exempt from verification.',
      member_not_found: 'Member not found in this group.',
      broadcast_sent: 'Broadcast sent to {count} recipients.',
      permission_needed: 'I need administrator permissions with the ability to restrict members to work properly.',
      welcome_enabled: 'Welcome messages are now ENABLED.',
      welcome_disabled: 'Welcome messages are now DISABLED.',
      warning_added: 'Warning added to {user}. Total warnings: {count}/{limit}.',
      warning_limit: '{user} has reached the warning limit and will be muted.',
      unmuted: '{user} has been unmuted.',
      banned: '{user} has been banned.',
      unbanned: '{user} has been unbanned.',
      settings_title: 'Group Settings',
      settings_target: 'Target additions: {target}',
      settings_channel_mode: 'Channel verification: {mode}',
      settings_language: 'Language: {lang}',
      settings_anti_spam: 'Anti-spam: {status}',
      settings_warning_limit: 'Warning limit: {limit}',
      admin_dashboard: 'Grand Ethio Techs Administrator Dashboard',
      admin_menu_stats: 'Statistics',
      admin_menu_channels: 'Manage Channels',
      admin_menu_settings: 'Settings',
      admin_menu_leaderboard: 'Leaderboard',
      admin_menu_moderation: 'Moderation',
      admin_menu_welcome: 'Welcome Message',
      admin_menu_exempt: 'Manage Exemptions',
      admin_menu_activity: 'Activity Logs',
      back_to_menu: 'Back to Menu',
      action_completed: 'Action completed successfully.'
    }
  };
  let text = dict[lang][key] || dict.en[key] || key;
  if (vars) {
    Object.keys(vars).forEach(k => {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), vars[k]);
    });
  }
  return text;
}

const SUPER_ADMIN_IDS = (process.env.SUPER_ADMIN_IDS || '').split(',').map(id => id.trim()).filter(Boolean);

function isSuperAdmin(userId) {
  return SUPER_ADMIN_IDS.includes(String(userId));
}

// Ensure database tables exist
async function ensureDatabase() {
  await pool.query(`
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
    CREATE TABLE IF NOT EXISTS exemptions (
      id SERIAL PRIMARY KEY,
      group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
      user_telegram_id BIGINT NOT NULL,
      reason TEXT,
      exempted_by BIGINT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(group_id, user_telegram_id)
    );
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY,
      group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
      user_telegram_id BIGINT NOT NULL,
      role VARCHAR(50) DEFAULT 'admin',
      added_by BIGINT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(group_id, user_telegram_id)
    );
    CREATE TABLE IF NOT EXISTS warnings (
      id SERIAL PRIMARY KEY,
      group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
      user_telegram_id BIGINT NOT NULL,
      warned_by BIGINT,
      reason TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS campaigns (
      id SERIAL PRIMARY KEY,
      group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
      message_text TEXT NOT NULL,
      sent_by BIGINT,
      sent_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      recipient_count INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS activity_logs (
      id SERIAL PRIMARY KEY,
      group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
      user_telegram_id BIGINT,
      action VARCHAR(255) NOT NULL,
      details TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS prohibited_words (
      id SERIAL PRIMARY KEY,
      group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
      word VARCHAR(255) NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(group_id, word)
    );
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
    CREATE TABLE IF NOT EXISTS competition_participants (
      id SERIAL PRIMARY KEY,
      competition_id INTEGER REFERENCES competitions(id) ON DELETE CASCADE,
      user_telegram_id BIGINT NOT NULL,
      additions INTEGER DEFAULT 0,
      joined_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(competition_id, user_telegram_id)
    );
  `);
}

// ============================================================================
// BOT COMMANDS
// ============================================================================

async function upsertUser(telegramUser) {
  if (!telegramUser) return null;
  const { id, username, first_name, last_name, is_bot, language_code } = telegramUser;
  const query = `
    INSERT INTO users (telegram_id, username, first_name, last_name, is_bot, language_code, updated_at)
    VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
    ON CONFLICT (telegram_id)
    DO UPDATE SET
      username = EXCLUDED.username,
      first_name = EXCLUDED.first_name,
      last_name = EXCLUDED.last_name,
      is_bot = EXCLUDED.is_bot,
      language_code = COALESCE(users.language_code, EXCLUDED.language_code),
      updated_at = CURRENT_TIMESTAMP
    RETURNING id, telegram_id, username, first_name, last_name, language_code, is_bot
  `;
  const result = await pool.query(query, [id, username || null, first_name || null, last_name || null, !!is_bot, language_code || 'en']);
  return result.rows[0];
}

async function ensureGroup(chat) {
  if (!chat || (chat.type !== 'group' && chat.type !== 'supergroup')) return null;
  const query = `
    INSERT INTO groups (telegram_id, title, type, username, updated_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    ON CONFLICT (telegram_id)
    DO UPDATE SET
      title = EXCLUDED.title,
      type = EXCLUDED.type,
      username = EXCLUDED.username,
      updated_at = CURRENT_TIMESTAMP
    RETURNING id, telegram_id, title, type, username, is_active
  `;
  const result = await pool.query(query, [chat.id, chat.title || null, chat.type, chat.username || null]);
  const group = result.rows[0];
  
  await pool.query(`
    INSERT INTO group_settings (group_id, updated_at)
    VALUES ($1, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id) DO NOTHING
  `, [group.id]);
  
  return group;
}

async function getGroupByTelegramId(telegramId) {
  const result = await pool.query('SELECT * FROM groups WHERE telegram_id = $1', [telegramId]);
  return result.rows[0] || null;
}

async function getGroupSettings(groupId) {
  const result = await pool.query('SELECT * FROM group_settings WHERE group_id = $1', [groupId]);
  return result.rows[0] || null;
}

async function isAdminCheck(userId, groupTelegramId) {
  if (isSuperAdmin(userId)) return true;
  if (!groupTelegramId) return false;
  try {
    const group = await getGroupByTelegramId(groupTelegramId);
    if (!group) return false;
    const result = await pool.query('SELECT * FROM admins WHERE group_id = $1 AND user_telegram_id = $2', [group.id, userId]);
    return result.rows.length > 0;
  } catch (e) {
    return false;
  }
}

async function logActivity(groupId, userTelegramId, action, details) {
  await pool.query(
    `INSERT INTO activity_logs (group_id, user_telegram_id, action, details, created_at)
     VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
    [groupId, userTelegramId || null, action, details || null]
  );
}

async function getAdditionCount(groupId, inviterTelegramId) {
  const result = await pool.query(
    `SELECT COUNT(*) AS count FROM member_additions WHERE group_id = $1 AND inviter_telegram_id = $2 AND is_valid = TRUE`,
    [groupId, inviterTelegramId]
  );
  return parseInt(result.rows[0].count, 10);
}

async function recordMemberAddition(groupId, inviterTelegramId, addedMemberTelegramId, sourceEvent = 'new_chat_members') {
  const result = await pool.query(`
    INSERT INTO member_additions (group_id, inviter_telegram_id, added_member_telegram_id, source_event, is_valid)
    VALUES ($1, $2, $3, $4, TRUE)
    ON CONFLICT (group_id, inviter_telegram_id, added_member_telegram_id)
    DO NOTHING
    RETURNING id
  `, [groupId, inviterTelegramId, addedMemberTelegramId, sourceEvent]);
  return result.rows.length > 0;
}

async function setAdditionsCompleted(groupId, userTelegramId, completed) {
  await pool.query(`
    INSERT INTO verifications (group_id, user_telegram_id, additions_completed, created_at, updated_at)
    VALUES ($1, $2, $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id)
    DO UPDATE SET additions_completed = $3, updated_at = CURRENT_TIMESTAMP
  `, [groupId, userTelegramId, completed]);
}

async function setChannelsSubscribed(groupId, userTelegramId, subscribed) {
  await pool.query(`
    INSERT INTO verifications (group_id, user_telegram_id, channels_subscribed, created_at, updated_at)
    VALUES ($1, $2, $3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id)
    DO UPDATE SET channels_subscribed = $3, updated_at = CURRENT_TIMESTAMP
  `, [groupId, userTelegramId, subscribed]);
}

async function setVerified(groupId, userTelegramId, verified) {
  await pool.query(`
    INSERT INTO verifications (group_id, user_telegram_id, verified, verified_at, created_at, updated_at)
    VALUES ($1, $2, $3, CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE NULL END, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id)
    DO UPDATE SET verified = $3, verified_at = CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE verified_at END, updated_at = CURRENT_TIMESTAMP
  `, [groupId, userTelegramId, verified]);
}

async function isExempt(groupId, userTelegramId) {
  const result = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [groupId, userTelegramId]);
  return result.rows.length > 0;
}

async function ensureVerification(groupId, userTelegramId) {
  await pool.query(`
    INSERT INTO verifications (group_id, user_telegram_id, created_at, updated_at)
    VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id) DO NOTHING
  `, [groupId, userTelegramId]);
}

async function getChannels(groupId) {
  const result = await pool.query('SELECT * FROM channels WHERE group_id = $1 AND is_required = TRUE ORDER BY id', [groupId]);
  return result.rows;
}

async function toggleChannelVerification(groupId, enabled) {
  await pool.query('UPDATE group_settings SET channel_verification = $2, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1', [groupId, !!enabled]);
}

async function setTargetAdditions(groupId, target) {
  await pool.query('UPDATE group_settings SET target_additions = $2, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1', [groupId, parseInt(target, 10)]);
}

async function getLeaderboard(groupId, limit = 10) {
  const result = await pool.query(
    `SELECT inviter_telegram_id AS user_id, COUNT(*) AS additions
     FROM member_additions WHERE group_id = $1 AND is_valid = TRUE
     GROUP BY inviter_telegram_id ORDER BY additions DESC LIMIT $2`,
    [groupId, limit]
  );
  return result.rows;
}

async function getGroupStats(groupId) {
  const additionsResult = await pool.query('SELECT COUNT(*) AS count FROM member_additions WHERE group_id = $1 AND is_valid = TRUE', [groupId]);
  const verifResult = await pool.query(
    `SELECT COUNT(*) AS total, SUM(CASE WHEN verified THEN 1 ELSE 0 END) AS verified, SUM(CASE WHEN NOT verified THEN 1 ELSE 0 END) AS pending
     FROM verifications WHERE group_id = $1`, [groupId]);
  const channelsResult = await pool.query('SELECT COUNT(*) AS count FROM channels WHERE group_id = $1 AND is_required = TRUE', [groupId]);
  const exemptResult = await pool.query('SELECT COUNT(*) AS count FROM exemptions WHERE group_id = $1', [groupId]);
  return {
    totalAdditions: parseInt(additionsResult.rows[0].count, 10),
    totalMembers: parseInt(verifResult.rows[0].total, 10),
    verifiedMembers: parseInt(verifResult.rows[0].verified, 10),
    pendingMembers: parseInt(verifResult.rows[0].pending, 10),
    requiredChannels: parseInt(channelsResult.rows[0].count, 10),
    exemptedMembers: parseInt(exemptResult.rows[0].count, 10)
  };
}

async function addExemption(groupId, userTelegramId, reason, exemptedBy) {
  await pool.query(`
    INSERT INTO exemptions (group_id, user_telegram_id, reason, exempted_by, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id)
    DO UPDATE SET reason = EXCLUDED.reason, exempted_by = EXCLUDED.exempted_by, created_at = CURRENT_TIMESTAMP
  `, [groupId, userTelegramId, reason || null, exemptedBy || null]);
}

async function addWarning(groupId, userTelegramId, warnedBy, reason) {
  await pool.query(
    `INSERT INTO warnings (group_id, user_telegram_id, warned_by, reason, created_at) VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)`,
    [groupId, userTelegramId, warnedBy || null, reason || null]
  );
}

async function getWarningCount(groupId, userTelegramId) {
  const result = await pool.query('SELECT COUNT(*) AS count FROM warnings WHERE group_id = $1 AND user_telegram_id = $2', [groupId, userTelegramId]);
  return parseInt(result.rows[0].count, 10);
}

async function clearWarnings(groupId, userTelegramId) {
  await pool.query('DELETE FROM warnings WHERE group_id = $1 AND user_telegram_id = $2', [groupId, userTelegramId]);
}

async function addChannel(groupId, channelId, channelUsername, channelTitle) {
  await pool.query(`
    INSERT INTO channels (group_id, channel_id, channel_username, channel_title, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, channel_id)
    DO UPDATE SET channel_username = EXCLUDED.channel_username, channel_title = EXCLUDED.channel_title, created_at = CURRENT_TIMESTAMP
  `, [groupId, channelId, channelUsername || null, channelTitle || null]);
}

async function removeChannel(groupId, channelId) {
  await pool.query('DELETE FROM channels WHERE group_id = $1 AND channel_id = $2', [groupId, channelId]);
}

async function getAdmins(groupId) {
  const result = await pool.query('SELECT * FROM admins WHERE group_id = $1 ORDER BY created_at DESC', [groupId]);
  return result.rows;
}

async function addAdmin(groupId, userTelegramId, role, addedBy) {
  await pool.query(`
    INSERT INTO admins (group_id, user_telegram_id, role, added_by, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id)
    DO UPDATE SET role = EXCLUDED.role
  `, [groupId, userTelegramId, role || 'admin', addedBy || null]);
}

async function addProhibitedWord(groupId, word) {
  await pool.query(`
    INSERT INTO prohibited_words (group_id, word, created_at)
    VALUES ($1, $2, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, word) DO NOTHING
  `, [groupId, word.toLowerCase()]);
}

async function removeProhibitedWord(groupId, word) {
  await pool.query('DELETE FROM prohibited_words WHERE group_id = $1 AND word = $2', [groupId, word.toLowerCase()]);
}

async function getProhibitedWords(groupId) {
  const result = await pool.query('SELECT word FROM prohibited_words WHERE group_id = $1 ORDER BY word', [groupId]);
  return result.rows.map(r => r.word);
}

async function checkProhibitedWords(groupId, text) {
  const words = await getProhibitedWords(groupId);
  if (words.length === 0) return null;
  const lowerText = text.toLowerCase();
  for (const word of words) {
    if (lowerText.includes(word)) return word;
  }
  return null;
}

async function getActivityLogs(groupId, limit = 50) {
  const result = await pool.query(
    `SELECT al.*, u.username, u.first_name
     FROM activity_logs al
     LEFT JOIN users u ON u.telegram_id = al.user_telegram_id
     WHERE al.group_id = $1
     ORDER BY al.created_at DESC
     LIMIT $2`, [groupId, limit]);
  return result.rows;
}

async function getExtendedStats(groupId) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  
  const stats = await getGroupStats(groupId);
  
  const todayMembers = await pool.query('SELECT COUNT(*) AS count FROM verifications WHERE group_id = $1 AND created_at >= $2', [groupId, todayStart]);
  const weekMembers = await pool.query('SELECT COUNT(*) AS count FROM verifications WHERE group_id = $1 AND created_at >= $2', [groupId, weekStart]);
  const monthMembers = await pool.query('SELECT COUNT(*) AS count FROM verifications WHERE group_id = $1 AND created_at >= $2', [groupId, monthStart]);
  const todayAdditions = await pool.query('SELECT COUNT(*) AS count FROM member_additions WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE', [groupId, todayStart]);
  const weekAdditions = await pool.query('SELECT COUNT(*) AS count FROM member_additions WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE', [groupId, weekStart]);
  const monthAdditions = await pool.query('SELECT COUNT(*) AS count FROM member_additions WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE', [groupId, monthStart]);
  
  return {
    ...stats,
    newMembersToday: parseInt(todayMembers.rows[0].count, 10),
    newMembersThisWeek: parseInt(weekMembers.rows[0].count, 10),
    newMembersThisMonth: parseInt(monthMembers.rows[0].count, 10),
    additionsToday: parseInt(todayAdditions.rows[0].count, 10),
    additionsThisWeek: parseInt(weekAdditions.rows[0].count, 10),
    additionsThisMonth: parseInt(monthAdditions.rows[0].count, 10)
  };
}

async function getVerification(groupId, userTelegramId) {
  const result = await pool.query('SELECT * FROM verifications WHERE group_id = $1 AND user_telegram_id = $2', [groupId, userTelegramId]);
  return result.rows[0] || null;
}

async function isVerificationComplete(groupId, userTelegramId) {
  const verification = await getVerification(groupId, userTelegramId);
  if (!verification) return false;
  const settings = await getGroupSettings(groupId);
  const additionsDone = verification.additions_completed;
  const channelsDone = verification.channels_subscribed;
  const channelVerificationEnabled = settings ? settings.channel_verification : false;
  if (channelVerificationEnabled) return additionsDone && channelsDone;
  return additionsDone;
}

// ============================================================================
// REGISTER TELEGRAF COMMANDS
// ============================================================================

bot.command('start', async (ctx) => {
  await upsertUser(ctx.from);
  if (ctx.chat && (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup')) {
    await ensureDatabase();
    await ensureGroup(ctx.chat);
    const group = await getGroupByTelegramId(ctx.chat.id);
    await logActivity(group.id, ctx.from.id, 'start', 'Bot started in group');
    await ctx.reply(t('bot_added', { group: ctx.chat.title }, ctx.from.id, 'en'));
  } else {
    await ctx.reply(t('help', {}, ctx.from.id, 'en'), { parse_mode: 'Markdown' });
  }
});

bot.command('help', async (ctx) => {
  await upsertUser(ctx.from);
  await ctx.reply(t('help', {}, ctx.from.id, 'en'), { parse_mode: 'Markdown' });
});

bot.command('check', async (ctx) => {
  await upsertUser(ctx.from);
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) {
    await ctx.reply(t('not_admin', {}, ctx.from.id, 'en'));
    return;
  }
  await ensureDatabase();
  await ensureGroup(ctx.chat);
  const group = await getGroupByTelegramId(ctx.chat.id);
  const verification = await getVerification(group.id, ctx.from.id);
  const settings = await getGroupSettings(group.id);
  const target = settings ? settings.target_additions : 5;
  const current = await getAdditionCount(group.id, ctx.from.id);
  const additionsDone = verification ? verification.additions_completed : false;
  const channelStatus = settings && settings.channel_verification ? (verification ? verification.channels_subscribed : false) : true;
  const overall = isVerificationComplete(group.id, ctx.from.id) ? 'Verified' : 'Pending';
  await ctx.reply(t('verification_status', { status: overall, current: current, target: target, channelStatus: channelStatus ? 'Done' : 'Not done' }, ctx.from.id, 'en'));
});

bot.command('instructions', async (ctx) => {
  await upsertUser(ctx.from);
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
  await ensureDatabase();
  await ensureGroup(ctx.chat);
  const group = await getGroupByTelegramId(ctx.chat.id);
  const settings = await getGroupSettings(group.id);
  const target = settings ? settings.target_additions : 5;
  const current = await getAdditionCount(group.id, ctx.from.id);
  let text = t('verification_instructions', { target: target, current: current }, ctx.from.id, 'en');
  if (settings && settings.channel_verification) text += '\n\n' + t('channel_required', {}, ctx.from.id, 'en');
  await ctx.reply(text);
});

bot.command('language', async (ctx) => {
  await upsertUser(ctx.from);
  const args = ctx.message.text.trim().split(/\s+/).slice(1);
  const lang = args[0];
  if (lang === 'en' || lang === 'am') {
    await pool.query('UPDATE users SET language_code = $1, updated_at = CURRENT_TIMESTAMP WHERE telegram_id = $2', [lang, ctx.from.id]);
    await ctx.reply(t('language_set', { lang: lang.toUpperCase() }, ctx.from.id, 'en'));
  } else {
    await ctx.reply(t('language_current', { lang: 'en' }, ctx.from.id, 'en'));
  }
});

bot.command('admin', async (ctx) => {
  await upsertUser(ctx.from);
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) {
    await ctx.reply(t('not_admin', {}, ctx.from.id, 'en'));
    return;
  }
  const admin = await isAdminCheck(ctx.from.id, ctx.chat.id);
  if (!admin && !isSuperAdmin(ctx.from.id)) {
    await ctx.reply(t('admin_only', {}, ctx.from.id, 'en'));
    return;
  }
  await ensureDatabase();
  await ensureGroup(ctx.chat);
  const group = await getGroupByTelegramId(ctx.chat.id);
  const settings = await getGroupSettings(group.id);
  const target = settings ? settings.target_additions : 5;
  const channelMode = settings ? settings.channel_verification : false;
  
  const keyboard = {
    inline_keyboard: [
      [{ text: t('admin_menu_stats', {}, ctx.from.id, 'en'), callback_data: 'admin_stats' }, { text: t('admin_menu_channels', {}, ctx.from.id, 'en'), callback_data: 'admin_channels' }],
      [{ text: t('admin_menu_settings', {}, ctx.from.id, 'en'), callback_data: 'admin_settings' }, { text: t('admin_menu_leaderboard', {}, ctx.from.id, 'en'), callback_data: 'admin_leaderboard' }],
      [{ text: t('admin_menu_m