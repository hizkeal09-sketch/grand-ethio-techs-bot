/**
 * Grand Ethio Techs - Database Service Layer
 * All database operations for the bot
 */

const { pool } = require('../database/connection');

// ===========================================================================
// USERS
// ===========================================================================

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
  const values = [id, username || null, first_name || null, last_name || null, !!is_bot, language_code || 'en'];
  const result = await pool.query(query, values);
  return result.rows[0];
}

async function getUserByTelegramId(telegramId) {
  const query = 'SELECT * FROM users WHERE telegram_id = $1';
  const result = await pool.query(query, [telegramId]);
  return result.rows[0] || null;
}

async function setUserLanguage(telegramId, lang) {
  const query = `
    UPDATE users SET language_code = $1, updated_at = CURRENT_TIMESTAMP
    WHERE telegram_id = $2
    RETURNING *
  `;
  const result = await pool.query(query, [lang, telegramId]);
  return result.rows[0] || null;
}

// ===========================================================================
// GROUPS
// ===========================================================================

async function upsertGroup(chat) {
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
  const values = [chat.id, chat.title || null, chat.type, chat.username || null];
  const result = await pool.query(query, values);
  return result.rows[0];
}

async function ensureGroup(chat) {
  if (!chat || (chat.type !== 'group' && chat.type !== 'supergroup')) return null;
  await upsertGroup(chat);
  await ensureGroupSettings(chat.id);
  return true;
}

async function getGroupByTelegramId(telegramId) {
  const query = 'SELECT * FROM groups WHERE telegram_id = $1';
  const result = await pool.query(query, [telegramId]);
  return result.rows[0] || null;
}

async function getAllActiveGroups() {
  const query = 'SELECT * FROM groups WHERE is_active = TRUE ORDER BY id';
  const result = await pool.query(query);
  return result.rows;
}

// ===========================================================================
// GROUP SETTINGS
// ===========================================================================

async function ensureGroupSettings(telegramGroupId) {
  const group = await getGroupByTelegramId(telegramGroupId);
  if (!group) return null;
  const existing = await getGroupSettings(group.id);
  if (existing) return existing;
  const query = `
    INSERT INTO group_settings (group_id, updated_at)
    VALUES ($1, CURRENT_TIMESTAMP)
    RETURNING *
  `;
  const result = await pool.query(query, [group.id]);
  return result.rows[0];
}

async function getGroupSettings(groupId) {
  const query = 'SELECT * FROM group_settings WHERE group_id = $1';
  const result = await pool.query(query, [groupId]);
  return result.rows[0] || null;
}

async function updateGroupSetting(groupId, field, value) {
  const query = `
    UPDATE group_settings
    SET ${field} = $2, updated_at = CURRENT_TIMESTAMP
    WHERE group_id = $1
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, value]);
  return result.rows[0] || null;
}

async function setTargetAdditions(groupId, target) {
  return updateGroupSetting(groupId, 'target_additions', parseInt(target, 10));
}

async function toggleChannelVerification(groupId, enabled) {
  return updateGroupSetting(groupId, 'channel_verification', !!enabled);
}

// ===========================================================================
// MEMBER ADDITIONS (permanent counting)
// ===========================================================================

async function recordMemberAddition(groupId, inviterTelegramId, addedMemberTelegramId, sourceEvent = 'new_chat_members') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const query = `
      INSERT INTO member_additions (group_id, inviter_telegram_id, added_member_telegram_id, source_event, is_valid)
      VALUES ($1, $2, $3, $4, TRUE)
      ON CONFLICT (group_id, inviter_telegram_id, added_member_telegram_id)
      DO NOTHING
      RETURNING id
    `;
    const result = await client.query(query, [groupId, inviterTelegramId, addedMemberTelegramId, sourceEvent]);
    await client.query('COMMIT');
    return result.rows.length > 0;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function getAdditionCount(groupId, inviterTelegramId) {
  const query = `
    SELECT COUNT(*) AS count
    FROM member_additions
    WHERE group_id = $1 AND inviter_telegram_id = $2 AND is_valid = TRUE
  `;
  const result = await pool.query(query, [groupId, inviterTelegramId]);
  return parseInt(result.rows[0].count, 10);
}

async function getAdditionCountForUser(groupId, userTelegramId) {
  return getAdditionCount(groupId, userTelegramId);
}

async function getAdditionsByInviter(groupId, inviterTelegramId, limit = 50) {
  const query = `
    SELECT ma.*, u.username, u.first_name
    FROM member_additions ma
    LEFT JOIN users u ON u.telegram_id = ma.added_member_telegram_id
    WHERE ma.group_id = $1 AND ma.inviter_telegram_id = $2 AND ma.is_valid = TRUE
    ORDER BY ma.added_at DESC
    LIMIT $3
  `;
  const result = await pool.query(query, [groupId, inviterTelegramId, limit]);
  return result.rows;
}

async function getAllAdditionsCount(groupId) {
  const query = `
    SELECT COUNT(*) AS count
    FROM member_additions
    WHERE group_id = $1 AND is_valid = TRUE
  `;
  const result = await pool.query(query, [groupId]);
  return parseInt(result.rows[0].count, 10);
}

async function getLeaderboard(groupId, limit = 10) {
  const query = `
    SELECT inviter_telegram_id AS user_id, COUNT(*) AS additions
    FROM member_additions
    WHERE group_id = $1 AND is_valid = TRUE
    GROUP BY inviter_telegram_id
    ORDER BY additions DESC
    LIMIT $2
  `;
  const result = await pool.query(query, [groupId, limit]);
  return result.rows;
}

async function setManualCount(groupId, userTelegramId, newCount, adjustedBy) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM member_additions WHERE group_id = $1 AND inviter_telegram_id = $2', [groupId, userTelegramId]);
    for (let i = 0; i < newCount; i++) {
      await client.query(
        `INSERT INTO member_additions (group_id, inviter_telegram_id, added_member_telegram_id, source_event, is_valid)
         VALUES ($1, $2, $3, 'manual_adjustment', TRUE)
         ON CONFLICT DO NOTHING`,
        [groupId, userTelegramId, 0]
      );
    }
    await logActivityClient(client, groupId, adjustedBy, 'set_count', `Set count for user ${userTelegramId} to ${newCount}`);
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function resetCount(groupId, userTelegramId, resetBy) {
  return setManualCount(groupId, userTelegramId, 0, resetBy);
}

// ===========================================================================
// VERIFICATIONS
// ===========================================================================

async function ensureVerification(groupId, userTelegramId) {
  const existing = await getVerification(groupId, userTelegramId);
  if (existing) return existing;
  const query = `
    INSERT INTO verifications (group_id, user_telegram_id, created_at, updated_at)
    VALUES ($1, $2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, userTelegramId]);
  return result.rows[0];
}

async function getVerification(groupId, userTelegramId) {
  const query = 'SELECT * FROM verifications WHERE group_id = $1 AND user_telegram_id = $2';
  const result = await pool.query(query, [groupId, userTelegramId]);
  return result.rows[0] || null;
}

async function updateVerificationStatus(groupId, userTelegramId, fields) {
  const setParts = [];
  const values = [groupId, userTelegramId];
  let idx = 3;
  for (const [key, val] of Object.entries(fields)) {
    setParts.push(`${key} = $${idx++}`);
    values.push(val);
  }
  setParts.push(`updated_at = CURRENT_TIMESTAMP`);
  if (fields.verified === true) {
    setParts.push(`verified_at = CURRENT_TIMESTAMP`);
  }
  const query = `
    UPDATE verifications
    SET ${setParts.join(', ')}
    WHERE group_id = $1 AND user_telegram_id = $2
    RETURNING *
  `;
  const result = await pool.query(query, values);
  return result.rows[0] || null;
}

async function setAdditionsCompleted(groupId, userTelegramId, completed) {
  return updateVerificationStatus(groupId, userTelegramId, { additions_completed: completed });
}

async function setChannelsSubscribed(groupId, userTelegramId, subscribed) {
  return updateVerificationStatus(groupId, userTelegramId, { channels_subscribed: subscribed });
}

async function setVerified(groupId, userTelegramId, verified) {
  return updateVerificationStatus(groupId, userTelegramId, { verified });
}

async function getPendingVerifications(groupId) {
  const query = `
    SELECT v.*, u.username, u.first_name
    FROM verifications v
    LEFT JOIN users u ON u.telegram_id = v.user_telegram_id
    WHERE v.group_id = $1 AND v.verified = FALSE
    ORDER BY v.created_at ASC
  `;
  const result = await pool.query(query, [groupId]);
  return result.rows;
}

async function getVerificationStats(groupId) {
  const query = `
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN verified THEN 1 ELSE 0 END) AS verified,
      SUM(CASE WHEN NOT verified THEN 1 ELSE 0 END) AS pending
    FROM verifications
    WHERE group_id = $1
  `;
  const result = await pool.query(query, [groupId]);
  return result.rows[0];
}

// ===========================================================================
// CHANNELS
// ===========================================================================

async function addChannel(groupId, channelId, channelUsername, channelTitle) {
  const query = `
    INSERT INTO channels (group_id, channel_id, channel_username, channel_title, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, channel_id)
    DO UPDATE SET
      channel_username = EXCLUDED.channel_username,
      channel_title = EXCLUDED.channel_title,
      created_at = CURRENT_TIMESTAMP
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, channelId, channelUsername || null, channelTitle || null]);
  return result.rows[0];
}

async function getChannels(groupId) {
  const query = 'SELECT * FROM channels WHERE group_id = $1 AND is_required = TRUE ORDER BY id';
  const result = await pool.query(query, [groupId]);
  return result.rows;
}

async function removeChannel(groupId, channelId) {
  const query = 'DELETE FROM channels WHERE group_id = $1 AND channel_id = $2 RETURNING *';
  const result = await pool.query(query, [groupId, channelId]);
  return result.rows[0] || null;
}

// ===========================================================================
// EXEMPTIONS
// ===========================================================================

async function addExemption(groupId, userTelegramId, reason, exemptedBy) {
  const query = `
    INSERT INTO exemptions (group_id, user_telegram_id, reason, exempted_by, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id)
    DO UPDATE SET reason = EXCLUDED.reason, exempted_by = EXCLUDED.exempted_by, created_at = CURRENT_TIMESTAMP
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, userTelegramId, reason || null, exemptedBy || null]);
  return result.rows[0];
}

async function removeExemption(groupId, userTelegramId) {
  const query = 'DELETE FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2 RETURNING *';
  const result = await pool.query(query, [groupId, userTelegramId]);
  return result.rows[0] || null;
}

async function getExemptions(groupId) {
  const query = 'SELECT * FROM exemptions WHERE group_id = $1 ORDER BY created_at DESC';
  const result = await pool.query(query, [groupId]);
  return result.rows;
}

async function isExempt(groupId, userTelegramId) {
  const query = 'SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2';
  const result = await pool.query(query, [groupId, userTelegramId]);
  return result.rows.length > 0;
}

// ===========================================================================
// ADMINS
// ===========================================================================

async function addAdmin(groupId, userTelegramId, role, addedBy) {
  const query = `
    INSERT INTO admins (group_id, user_telegram_id, role, added_by, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id)
    DO UPDATE SET role = EXCLUDED.role
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, userTelegramId, role || 'admin', addedBy || null]);
  return result.rows[0];
}

async function getAdmins(groupId) {
  const query = 'SELECT * FROM admins WHERE group_id = $1 ORDER BY created_at DESC';
  const result = await pool.query(query, [groupId]);
  return result.rows;
}

// ===========================================================================
// WARNINGS
// ===========================================================================

async function addWarning(groupId, userTelegramId, warnedBy, reason) {
  const query = `
    INSERT INTO warnings (group_id, user_telegram_id, warned_by, reason, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, userTelegramId, warnedBy || null, reason || null]);
  return result.rows[0];
}

async function getWarnings(groupId, userTelegramId) {
  const query = 'SELECT * FROM warnings WHERE group_id = $1 AND user_telegram_id = $2 ORDER BY created_at DESC';
  const result = await pool.query(query, [groupId, userTelegramId]);
  return result.rows;
}

async function getWarningCount(groupId, userTelegramId) {
  const query = 'SELECT COUNT(*) AS count FROM warnings WHERE group_id = $1 AND user_telegram_id = $2';
  const result = await pool.query(query, [groupId, userTelegramId]);
  return parseInt(result.rows[0].count, 10);
}

async function clearWarnings(groupId, userTelegramId) {
  const query = 'DELETE FROM warnings WHERE group_id = $1 AND user_telegram_id = $2 RETURNING *';
  const result = await pool.query(query, [groupId, userTelegramId]);
  return result.rows;
}

// ===========================================================================
// ACTIVITY LOGS
// ===========================================================================

async function logActivity(groupId, userTelegramId, action, details) {
  const query = `
    INSERT INTO activity_logs (group_id, user_telegram_id, action, details, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, userTelegramId || null, action, details || null]);
  return result.rows[0];
}

async function logActivityClient(client, groupId, userTelegramId, action, details) {
  const query = `
    INSERT INTO activity_logs (group_id, user_telegram_id, action, details, created_at)
    VALUES ($1, $2, $3, $4, CURRENT_TIMESTAMP)
    RETURNING *
  `;
  const result = await client.query(query, [groupId, userTelegramId || null, action, details || null]);
  return result.rows[0];
}

async function getActivityLogs(groupId, limit = 50) {
  const query = `
    SELECT al.*, u.username, u.first_name
    FROM activity_logs al
    LEFT JOIN users u ON u.telegram_id = al.user_telegram_id
    WHERE al.group_id = $1
    ORDER BY al.created_at DESC
    LIMIT $2
  `;
  const result = await pool.query(query, [groupId, limit]);
  return result.rows;
}

// ===========================================================================
// STATS
// ===========================================================================

async function getGroupStats(groupId) {
  const totalAdditions = await getAllAdditionsCount(groupId);
  const verificationStats = await getVerificationStats(groupId);
  const channels = await getChannels(groupId);
  const exemptions = await getExemptions(groupId);
  return {
    totalAdditions,
    totalMembers: verificationStats.total || 0,
    verifiedMembers: verificationStats.verified || 0,
    pendingMembers: verificationStats.pending || 0,
    requiredChannels: channels.length,
    exemptedMembers: exemptions.length
  };
}

// ---------------------------------------------------------------------------
// Extended statistics with time periods
// ---------------------------------------------------------------------------

async function getExtendedStats(groupId) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const totalAdditions = await getAllAdditionsCount(groupId);
  const verificationStats = await getVerificationStats(groupId);
  const channels = await getChannels(groupId);
  const exemptions = await getExemptions(groupId);

  // New members today
  const todayMembers = await pool.query(
    `SELECT COUNT(*) AS count FROM verifications 
     WHERE group_id = $1 AND created_at >= $2`,
    [groupId, todayStart]
  );

  // New members this week
  const weekMembers = await pool.query(
    `SELECT COUNT(*) AS count FROM verifications 
     WHERE group_id = $1 AND created_at >= $2`,
    [groupId, weekStart]
  );

  // New members this month
  const monthMembers = await pool.query(
    `SELECT COUNT(*) AS count FROM verifications 
     WHERE group_id = $1 AND created_at >= $2`,
    [groupId, monthStart]
  );

  // Additions today
  const todayAdditions = await pool.query(
    `SELECT COUNT(*) AS count FROM member_additions 
     WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE`,
    [groupId, todayStart]
  );

  // Additions this week
  const weekAdditions = await pool.query(
    `SELECT COUNT(*) AS count FROM member_additions 
     WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE`,
    [groupId, weekStart]
  );

  // Additions this month
  const monthAdditions = await pool.query(
    `SELECT COUNT(*) AS count FROM member_additions 
     WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE`,
    [groupId, monthStart]
  );

  return {
    totalAdditions,
    totalMembers: verificationStats.total || 0,
    verifiedMembers: verificationStats.verified || 0,
    pendingMembers: verificationStats.pending || 0,
    requiredChannels: channels.length,
    exemptedMembers: exemptions.length,
    newMembersToday: parseInt(todayMembers.rows[0].count, 10),
    newMembersThisWeek: parseInt(weekMembers.rows[0].count, 10),
    newMembersThisMonth: parseInt(monthMembers.rows[0].count, 10),
    additionsToday: parseInt(todayAdditions.rows[0].count, 10),
    additionsThisWeek: parseInt(weekAdditions.rows[0].count, 10),
    additionsThisMonth: parseInt(monthAdditions.rows[0].count, 10)
  };
}

// ---------------------------------------------------------------------------
// Verification lists
// ---------------------------------------------------------------------------

async function getVerificationList(groupId, verified) {
  const query = `
    SELECT v.*, u.username, u.first_name, u.last_name
    FROM verifications v
    LEFT JOIN users u ON u.telegram_id = v.user_telegram_id
    WHERE v.group_id = $1 AND v.verified = $2
    ORDER BY v.created_at DESC
  `;
  const result = await pool.query(query, [groupId, verified]);
  return result.rows;
}

// ---------------------------------------------------------------------------
// Time-based leaderboards
// ---------------------------------------------------------------------------

async function getLeaderboardByPeriod(groupId, period, limit = 10) {
  let dateFilter = '';
  const now = new Date();

  if (period === 'daily') {
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    dateFilter = `AND ma.added_at >= $3`;
  } else if (period === 'weekly') {
    const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
    dateFilter = `AND ma.added_at >= $3`;
  } else if (period === 'monthly') {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    dateFilter = `AND ma.added_at >= $3`;
  }

  const query = `
    SELECT ma.inviter_telegram_id AS user_id, COUNT(*) AS additions
    FROM member_additions ma
    WHERE ma.group_id = $1 AND ma.is_valid = TRUE ${dateFilter}
    GROUP BY ma.inviter_telegram_id
    ORDER BY additions DESC
    LIMIT $2
  `;

  const values = period === 'all-time' ? [groupId, limit] : [groupId, limit, period === 'daily' 
    ? new Date(now.getFullYear(), now.getMonth(), now.getDate())
    : period === 'weekly' 
      ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay())
      : new Date(now.getFullYear(), now.getMonth(), 1)];

  const result = await pool.query(query, values);
  return result.rows;
}

// ---------------------------------------------------------------------------
// Prohibited words
// ---------------------------------------------------------------------------

async function addProhibitedWord(groupId, word) {
  const query = `
    INSERT INTO prohibited_words (group_id, word, created_at)
    VALUES ($1, $2, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, word) DO NOTHING
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, word.toLowerCase()]);
  return result.rows[0];
}

async function removeProhibitedWord(groupId, word) {
  const query = 'DELETE FROM prohibited_words WHERE group_id = $1 AND word = $2 RETURNING *';
  const result = await pool.query(query, [groupId, word.toLowerCase()]);
  return result.rows[0] || null;
}

async function getProhibitedWords(groupId) {
  const query = 'SELECT word FROM prohibited_words WHERE group_id = $1 ORDER BY word';
  const result = await pool.query(query, [groupId]);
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

// ---------------------------------------------------------------------------
// Campaigns
// ---------------------------------------------------------------------------

async function addCampaign(groupId, messageText, sentBy, recipientCount) {
  const query = `
    INSERT INTO campaigns (group_id, message_text, sent_by, sent_at, recipient_count)
    VALUES ($1, $2, $3, CURRENT_TIMESTAMP, $4)
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, messageText, sentBy || null, recipientCount || 0]);
  return result.rows[0];
}

async function getCampaigns(groupId, limit = 10) {
  const query = `
    SELECT c.*, u.username, u.first_name
    FROM campaigns c
    LEFT JOIN users u ON u.telegram_id = c.sent_by
    WHERE c.group_id = $1
    ORDER BY c.sent_at DESC
    LIMIT $2
  `;
  const result = await pool.query(query, [groupId, limit]);
  return result.rows;
}

// ---------------------------------------------------------------------------
// Competitions
// ---------------------------------------------------------------------------

async function createCompetition(groupId, name, targetAdditions, rewardDescription, createdBy) {
  const query = `
    INSERT INTO competitions (group_id, name, target_additions, reward_description, status, created_by, created_at)
    VALUES ($1, $2, $3, $4, 'active', $5, CURRENT_TIMESTAMP)
    RETURNING *
  `;
  const result = await pool.query(query, [groupId, name, targetAdditions, rewardDescription || null, createdBy || null]);
  return result.rows[0];
}

async function getActiveCompetitions(groupId) {
  const query = `
    SELECT * FROM competitions
    WHERE group_id = $1 AND status = 'active'
    ORDER BY created_at DESC
  `;
  const result = await pool.query(query, [groupId]);
  return result.rows;
}

async function getCompetition(competitionId) {
  const query = 'SELECT * FROM competitions WHERE id = $1';
  const result = await pool.query(query, [competitionId]);
  return result.rows[0] || null;
}

async function endCompetition(competitionId) {
  const query = `
    UPDATE competitions
    SET status = 'ended', ended_at = CURRENT_TIMESTAMP
    WHERE id = $1 AND status = 'active'
    RETURNING *
  `;
  const result = await pool.query(query, [competitionId]);
  return result.rows[0] || null;
}

async function getCompetitionLeaderboard(competitionId, limit = 10) {
  const query = `
    SELECT cp.user_telegram_id AS user_id, cp.additions
    FROM competition_participants cp
    WHERE cp.competition_id = $1
    ORDER BY cp.additions DESC
    LIMIT $2
  `;
  const result = await pool.query(query, [competitionId, limit]);
  return result.rows;
}

async function joinCompetition(competitionId, userTelegramId) {
  const query = `
    INSERT INTO competition_participants (competition_id, user_telegram_id, additions, joined_at)
    VALUES ($1, $2, 0, CURRENT_TIMESTAMP)
    ON CONFLICT (competition_id, user_telegram_id) DO NOTHING
    RETURNING *
  `;
  const result = await pool.query(query, [competitionId, userTelegramId]);
  return result.rows[0] || null;
}

async function updateCompetitionAdditions(competitionId, userTelegramId, additions) {
  const query = `
    UPDATE competition_participants
    SET additions = $3
    WHERE competition_id = $1 AND user_telegram_id = $2
    RETURNING *
  `;
  const result = await pool.query(query, [competitionId, userTelegramId, additions]);
  return result.rows[0] || null;
}

// ============================================================================
// LOCKS
// ============================================================================

async function getLock(groupId, lockType) {
  const result = await pool.query(
    'SELECT * FROM group_locks WHERE group_id = $1 AND lock_type = $2',
    [groupId, lockType]
  );
  return result.rows[0] || null;
}

async function setLock(groupId, lockType, isLocked) {
  const result = await pool.query(`
    INSERT INTO group_locks (group_id, lock_type, is_locked, created_at)
    VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, lock_type)
    DO UPDATE SET is_locked = $3, created_at = CURRENT_TIMESTAMP
    RETURNING *
  `, [groupId, lockType, isLocked]);
  return result.rows[0];
}

async function getAllLocks(groupId) {
  const result = await pool.query(
    'SELECT * FROM group_locks WHERE group_id = $1 ORDER BY lock_type',
    [groupId]
  );
  return result.rows;
}

// ============================================================================
// SILENT MODE
// ============================================================================

async function getSilentMode(groupId) {
  const result = await pool.query(
    'SELECT * FROM silent_mode WHERE group_id = $1',
    [groupId]
  );
  return result.rows[0] || null;
}

async function setSilentMode(groupId, isActive) {
  const result = await pool.query(`
    INSERT INTO silent_mode (group_id, is_active, created_at)
    VALUES ($1, $2, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id)
    DO UPDATE SET is_active = $2, created_at = CURRENT_TIMESTAMP
    RETURNING *
  `, [groupId, isActive]);
  return result.rows[0];
}

// ============================================================================
// AUTO SILENT
// ============================================================================

async function getAutoSilent(groupId) {
  const result = await pool.query(
    'SELECT * FROM auto_silent WHERE group_id = $1',
    [groupId]
  );
  return result.rows[0] || null;
}

async function setAutoSilent(groupId, isEnabled, timeZone) {
  const result = await pool.query(`
    INSERT INTO auto_silent (group_id, is_enabled, time_zone, created_at)
    VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id)
    DO UPDATE SET is_enabled = $2, time_zone = $3, created_at = CURRENT_TIMESTAMP
    RETURNING *
  `, [groupId, isEnabled, timeZone || '+3.30']);
  return result.rows[0];
}

// ============================================================================
// TEXT CONTROL
// ============================================================================

async function getTextControl(groupId) {
  const result = await pool.query(
    'SELECT * FROM text_control WHERE group_id = $1',
    [groupId]
  );
  return result.rows[0] || null;
}

async function setTextControl(groupId, maxTextLength, minTextLength, maxWordCount, minWordCount, maxEmojiCount) {
  const result = await pool.query(`
    INSERT INTO text_control (group_id, max_text_length, min_text_length, max_word_count, min_word_count, max_emoji_count, created_at)
    VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id)
    DO UPDATE SET
      max_text_length = $2,
      min_text_length = $3,
      max_word_count = $4,
      min_word_count = $5,
      max_emoji_count = $6,
      created_at = CURRENT_TIMESTAMP
    RETURNING *
  `, [groupId, maxTextLength, minTextLength, maxWordCount, minWordCount, maxEmojiCount]);
  return result.rows[0];
}

// ============================================================================
// FILTERS
// ============================================================================

async function addFilter(groupId, filterType, filterValue) {
  const result = await pool.query(`
    INSERT INTO filters (group_id, filter_type, filter_value, created_at)
    VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
    RETURNING *
  `, [groupId, filterType, filterValue]);
  return result.rows[0];
}

async function removeFilter(groupId, filterValue) {
  const result = await pool.query(
    'DELETE FROM filters WHERE group_id = $1 AND filter_value = $2 RETURNING *',
    [groupId, filterValue]
  );
  return result.rows[0] || null;
}

async function getFilters(groupId) {
  const result = await pool.query(
    'SELECT * FROM filters WHERE group_id = $1 AND is_active = TRUE ORDER BY filter_type, filter_value',
    [groupId]
  );
  return result.rows;
}

// ============================================================================
// SMART ANSWERS
// ============================================================================

async function addSmartAnswer(groupId, triggerText, responseText) {
  const result = await pool.query(`
    INSERT INTO smart_answers (group_id, trigger_text, response_text, created_at)
    VALUES ($1, $2, $3, CURRENT_TIMESTAMP)
    RETURNING *
  `, [groupId, triggerText, responseText]);
  return result.rows[0];
}

async function removeSmartAnswer(groupId, triggerText) {
  const result = await pool.query(
    'DELETE FROM smart_answers WHERE group_id = $1 AND trigger_text = $2 RETURNING *',
    [groupId, triggerText]
  );
  return result.rows[0] || null;
}

async function getSmartAnswers(groupId) {
  const result = await pool.query(
    'SELECT * FROM smart_answers WHERE group_id = $1 ORDER BY trigger_text',
    [groupId]
  );
  return result.rows;
}

// ============================================================================
// AUTO PIN
// ============================================================================

async function getAutoPin(groupId) {
  const result = await pool.query(
    'SELECT * FROM auto_pin WHERE group_id = $1',
    [groupId]
  );
  return result.rows[0] || null;
}

async function setAutoPin(groupId, messageId) {
  const result = await pool.query(`
    INSERT INTO auto_pin (group_id, message_id, created_at)
    VALUES ($1, $2, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id)
    DO UPDATE SET message_id = $2, created_at = CURRENT_TIMESTAMP
    RETURNING *
  `, [groupId, messageId]);
  return result.rows[0];
}

module.exports = {
  upsertUser,
  getUserByTelegramId,
  setUserLanguage,
  upsertGroup,
  ensureGroup,
  getGroupByTelegramId,
  getAllActiveGroups,
  ensureGroupSettings,
  getGroupSettings,
  updateGroupSetting,
  setTargetAdditions,
  toggleChannelVerification,
  recordMemberAddition,
  getAdditionCount,
  getAdditionCountForUser,
  getAdditionsByInviter,
  getAllAdditionsCount,
  getLeaderboard,
  setManualCount,
  resetCount,
  ensureVerification,
  getVerification,
  updateVerificationStatus,
  setAdditionsCompleted,
  setChannelsSubscribed,
  setVerified,
  getPendingVerifications,
  getVerificationStats,
  addChannel,
  getChannels,
  removeChannel,
  addExemption,
  removeExemption,
  getExemptions,
  isExempt,
  addAdmin,
  getAdmins,
  addWarning,
  getWarnings,
  getWarningCount,
  clearWarnings,
  logActivity,
  logActivityClient,
  getActivityLogs,
  getGroupStats,
  getExtendedStats,
  getVerificationList,
  getLeaderboardByPeriod,
  addProhibitedWord,
  removeProhibitedWord,
  getProhibitedWords,
  checkProhibitedWords,
  addCampaign,
  getCampaigns,
  createCompetition,
  getActiveCompetitions,
  getCompetition,
  endCompetition,
  getCompetitionLeaderboard,
  joinCompetition,
  updateCompetitionAdditions,
  // Locks
  getLock,
  setLock,
  getAllLocks,
  // Silent mode
  getSilentMode,
  setSilentMode,
  // Auto silent
  getAutoSilent,
  setAutoSilent,
  // Text control
  getTextControl,
  setTextControl,
  // Filters
  addFilter,
  removeFilter,
  getFilters,
  // Smart answers
  addSmartAnswer,
  removeSmartAnswer,
  getSmartAnswers,
  // Auto pin
  getAutoPin,
  setAutoPin
};
