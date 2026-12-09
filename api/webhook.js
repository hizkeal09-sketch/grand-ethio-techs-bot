const { Telegraf } = require('telegraf');
const { Pool } = require('pg');

const bot = new Telegraf(process.env.BOT_TOKEN);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

async function upsertUser(u) {
  if (!u) return null;
  await pool.query(`INSERT INTO users (telegram_id, username, first_name, last_name, is_bot, language_code, updated_at)
    VALUES ($1,$2,$3,$4,$5,$6,CURRENT_TIMESTAMP)
    ON CONFLICT (telegram_id) DO UPDATE SET username=EXCLUDED.username, first_name=EXCLUDED.first_name, last_name=EXCLUDED.last_name, is_bot=EXCLUDED.is_bot, updated_at=CURRENT_TIMESTAMP`,
    [u.id, u.username || null, u.first_name || null, u.last_name || null, !!u.is_bot, u.language_code || 'en']);
}

async function ensureGroup(chat) {
  if (!chat || (chat.type !== 'group' && chat.type !== 'supergroup')) return null;
  const r = await pool.query(`INSERT INTO groups (telegram_id, title, type, username, updated_at)
    VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP)
    ON CONFLICT (telegram_id) DO UPDATE SET title=EXCLUDED.title, type=EXCLUDED.type, username=EXCLUDED.username, updated_at=CURRENT_TIMESTAMP
    RETURNING id, telegram_id`, [chat.id, chat.title || null, chat.type, chat.username || null]);
  await pool.query(`INSERT INTO group_settings (group_id, updated_at) VALUES ($1,CURRENT_TIMESTAMP) ON CONFLICT (group_id) DO NOTHING`, [r.rows[0].id]);
  return r.rows[0];
}

async function getGroupSettings(gid) {
  const r = await pool.query('SELECT * FROM group_settings WHERE group_id = $1', [gid]);
  return r.rows[0] || null;
}

async function getAllLocks(gid) {
  const r = await pool.query('SELECT * FROM group_locks WHERE group_id = $1 ORDER BY lock_type', [gid]);
  return r.rows;
}

async function getLock(gid, type) {
  const r = await pool.query('SELECT * FROM group_locks WHERE group_id = $1 AND lock_type = $2', [gid, type]);
  return r.rows[0] || null;
}

async function setLock(gid, type, locked) {
  const r = await pool.query(`INSERT INTO group_locks (group_id, lock_type, is_locked, created_at)
    VALUES ($1,$2,$3,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, lock_type) DO UPDATE SET is_locked = $3, created_at = CURRENT_TIMESTAMP RETURNING *`,
    [gid, type, locked]);
  return r.rows[0];
}

async function getMemberBooster(gid) {
  const r = await pool.query('SELECT * FROM member_booster WHERE group_id = $1', [gid]);
  return r.rows[0] || null;
}

async function setMemberBooster(gid, active) {
  const r = await pool.query(`INSERT INTO member_booster (group_id, is_active, created_at)
    VALUES ($1,$2,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id) DO UPDATE SET is_active = $2, created_at = CURRENT_TIMESTAMP RETURNING *`,
    [gid, active]);
  return r.rows[0];
}

async function getSilentMode(gid) {
  const r = await pool.query('SELECT * FROM silent_mode WHERE group_id = $1', [gid]);
  return r.rows[0] || null;
}

async function setSilentMode(gid, active) {
  const r = await pool.query(`INSERT INTO silent_mode (group_id, is_active, created_at)
    VALUES ($1,$2,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id) DO UPDATE SET is_active = $2, created_at = CURRENT_TIMESTAMP RETURNING *`,
    [gid, active]);
  return r.rows[0];
}

async function getTextControl(gid) {
  const r = await pool.query('SELECT * FROM text_control WHERE group_id = $1', [gid]);
  return r.rows[0] || null;
}

async function setTextControl(gid, mx, mn, mxw, mnw, mxemoji) {
  const r = await pool.query(`INSERT INTO text_control (group_id, max_text_length, min_text_length, max_word_count, min_word_count, max_emoji_count, created_at)
    VALUES ($1,$2,$3,$4,$5,$6,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id) DO UPDATE SET max_text_length=$2, min_text_length=$3, max_word_count=$4, min_word_count=$5, max_emoji_count=$6, created_at=CURRENT_TIMESTAMP RETURNING *`,
    [gid, mx, mn, mxw, mnw, mxemoji]);
  return r.rows[0];
}

async function addFilter(gid, type, val) {
  const r = await pool.query('INSERT INTO filters (group_id, filter_type, filter_value, created_at) VALUES ($1,$2,$3,CURRENT_TIMESTAMP) RETURNING *', [gid, type, val]);
  return r.rows[0];
}

async function removeFilter(gid, val) {
  const r = await pool.query('DELETE FROM filters WHERE group_id = $1 AND filter_value = $2 RETURNING *', [gid, val]);
  return r.rows[0] || null;
}

async function getFilters(gid) {
  const r = await pool.query('SELECT * FROM filters WHERE group_id = $1 AND is_active = TRUE ORDER BY filter_type, filter_value', [gid]);
  return r.rows;
}

async function addSmartAnswer(gid, trig, resp) {
  const r = await pool.query('INSERT INTO smart_answers (group_id, trigger_text, response_text, created_at) VALUES ($1,$2,$3,CURRENT_TIMESTAMP) RETURNING *', [gid, trig, resp]);
  return r.rows[0];
}

async function removeSmartAnswer(gid, trig) {
  const r = await pool.query('DELETE FROM smart_answers WHERE group_id = $1 AND trigger_text = $2 RETURNING *', [gid, trig]);
  return r.rows[0] || null;
}

async function getSmartAnswers(gid) {
  const r = await pool.query('SELECT * FROM smart_answers WHERE group_id = $1 ORDER BY trigger_text', [gid]);
  return r.rows;
}

async function getAutoPin(gid) {
  const r = await pool.query('SELECT * FROM auto_pin WHERE group_id = $1', [gid]);
  return r.rows[0] || null;
}

async function setAutoPin(gid, mid) {
  const r = await pool.query(`INSERT INTO auto_pin (group_id, message_id, created_at)
    VALUES ($1,$2,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id) DO UPDATE SET message_id = $2, created_at = CURRENT_TIMESTAMP RETURNING *`,
    [gid, mid]);
  return r.rows[0];
}

async function deleteAutoPin(gid) {
  await pool.query('DELETE FROM auto_pin WHERE group_id = $1', [gid]);
}

async function getDefinitions(gid) {
  const r = await pool.query('SELECT * FROM group_definitions WHERE group_id = $1 ORDER BY word', [gid]);
  return r.rows;
}

async function addDefinition(gid, word, def) {
  const r = await pool.query(`INSERT INTO group_definitions (group_id, word, definition, created_at)
    VALUES ($1,$2,$3,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, word) DO UPDATE SET definition = $3, created_at = CURRENT_TIMESTAMP RETURNING *`,
    [gid, word, def]);
  return r.rows[0];
}

async function removeDefinition(gid, word) {
  const r = await pool.query('DELETE FROM group_definitions WHERE group_id = $1 AND word = $2 RETURNING *', [gid, word]);
  return r.rows[0] || null;
}

async function cleanupExpiredExceptions() {
  await pool.query('DELETE FROM group_exceptions WHERE expires_at < CURRENT_TIMESTAMP');
}

async function isExceptionActive(gid, uid, restrictionType) {
  const r = await pool.query(
    'SELECT * FROM group_exceptions WHERE group_id = $1 AND user_telegram_id = $2 AND restriction_type = $3 AND expires_at > CURRENT_TIMESTAMP',
    [gid, uid, restrictionType]
  );
  return r.rows.length > 0;
}

async function addException(gid, uid, restrictionType, expiresAt) {
  const r = await pool.query(`INSERT INTO group_exceptions (group_id, user_telegram_id, restriction_type, expires_at, created_at)
    VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id, restriction_type)
    DO UPDATE SET expires_at = $4, created_at = CURRENT_TIMESTAMP RETURNING *`,
    [gid, uid, restrictionType, expiresAt]);
  return r.rows[0];
}

async function removeException(gid, uid, restrictionType) {
  const r = await pool.query(
    'DELETE FROM group_exceptions WHERE group_id = $1 AND user_telegram_id = $2 AND restriction_type = $3 RETURNING *',
    [gid, uid, restrictionType]
  );
  return r.rows[0] || null;
}

async function getExceptions(gid) {
  const r = await pool.query(
    'SELECT * FROM group_exceptions WHERE group_id = $1 AND expires_at > CURRENT_TIMESTAMP ORDER BY restriction_type, user_telegram_id',
    [gid]
  );
  return r.rows;
}

async function getRepetitiveSettings(gid) {
  const r = await pool.query('SELECT * FROM group_repetitive_settings WHERE group_id = $1', [gid]);
  return r.rows[0] || null;
}

async function setRepetitiveSettings(gid, enabled, mode, messageLimit, timeWindow) {
  const r = await pool.query(`INSERT INTO group_repetitive_settings (group_id, enabled, mode, message_limit, time_window_seconds, created_at)
    VALUES ($1,$2,$3,$4,$5,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id) DO UPDATE SET enabled = $2, mode = $3, message_limit = $4, time_window_seconds = $5, created_at = CURRENT_TIMESTAMP RETURNING *`,
    [gid, enabled, mode, messageLimit, timeWindow]);
  return r.rows[0];
}

async function logActivity(gid, uid, action, details) {
  await pool.query(`INSERT INTO activity_logs (group_id, user_telegram_id, action, details, created_at)
    VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP)`, [gid, uid || null, action, details || null]);
}

async function getAdminsList(gid) {
  const r = await pool.query('SELECT * FROM admins WHERE group_id = $1 ORDER BY created_at DESC', [gid]);
  return r.rows;
}

async function addAdmin(gid, uid, role, addedBy) {
  await pool.query(`INSERT INTO admins (group_id, user_telegram_id, role, added_by, created_at)
    VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id) DO UPDATE SET role = EXCLUDED.role`,
    [gid, uid, role || 'admin', addedBy || null]);
}

async function getAdditionCount(gid, uid) {
  const r = await pool.query('SELECT COUNT(*) AS count FROM member_additions WHERE group_id = $1 AND inviter_telegram_id = $2 AND is_valid = TRUE', [gid, uid]);
  return parseInt(r.rows[0].count, 10);
}

async function recordMemberAddition(gid, inviterId, addedId, source = 'new_chat_members') {
  const r = await pool.query(`INSERT INTO member_additions (group_id, inviter_telegram_id, added_member_telegram_id, source_event, is_valid)
    VALUES ($1,$2,$3,$4,TRUE)
    ON CONFLICT (group_id, inviter_telegram_id, added_member_telegram_id) DO NOTHING RETURNING id`,
    [gid, inviterId, addedId, source]);
  return r.rows.length > 0;
}

async function setAdditionsCompleted(gid, uid, completed) {
  await pool.query(`INSERT INTO verifications (group_id, user_telegram_id, additions_completed, created_at, updated_at)
    VALUES ($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id) DO UPDATE SET additions_completed = $3, updated_at = CURRENT_TIMESTAMP`,
    [gid, uid, completed]);
}

async function setChannelsSubscribed(gid, uid, subscribed) {
  await pool.query(`INSERT INTO verifications (group_id, user_telegram_id, channels_subscribed, created_at, updated_at)
    VALUES ($1,$2,$3,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id) DO UPDATE SET channels_subscribed = $3, updated_at = CURRENT_TIMESTAMP`,
    [gid, uid, subscribed]);
}

async function setVerified(gid, uid, verified) {
  await pool.query(`INSERT INTO verifications (group_id, user_telegram_id, verified, verified_at, created_at, updated_at)
    VALUES ($1,$2,$3,CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE NULL END,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id) DO UPDATE SET verified = $3, verified_at = CASE WHEN $3 THEN CURRENT_TIMESTAMP ELSE verified_at END, updated_at = CURRENT_TIMESTAMP`,
    [gid, uid, verified]);
}

async function isExempt(gid, uid) {
  const r = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
  return r.rows.length > 0;
}

async function isForceAddExempt(gid, uid) {
  const r = await pool.query('SELECT 1 FROM member_booster_exemptions WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
  return r.rows.length > 0;
}

async function addForceAddExemption(gid, uid) {
  await pool.query(`INSERT INTO member_booster_exemptions (group_id, user_telegram_id, created_at)
    VALUES ($1,$2,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id) DO NOTHING`, [gid, uid]);
}

async function removeForceAddExemption(gid, uid) {
  await pool.query('DELETE FROM member_booster_exemptions WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
}

async function ensureVerification(gid, uid) {
  await pool.query(`INSERT INTO verifications (group_id, user_telegram_id, created_at, updated_at)
    VALUES ($1,$2,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id) DO NOTHING`, [gid, uid]);
}

async function getChannels(gid) {
  const r = await pool.query('SELECT * FROM channels WHERE group_id = $1 AND is_required = TRUE ORDER BY id', [gid]);
  return r.rows;
}

async function toggleChannelVerification(gid, enabled) {
  await pool.query('UPDATE group_settings SET channel_verification = $2, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1', [gid, !!enabled]);
}

async function setTargetAdditions(gid, target) {
  await pool.query('UPDATE group_settings SET target_additions = $2, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1', [gid, parseInt(target, 10)]);
}

async function getVerification(gid, uid) {
  const r = await pool.query('SELECT * FROM verifications WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
  return r.rows[0] || null;
}

async function isVerificationComplete(gid, uid) {
  const s = await getGroupSettings(gid);
  const req = await getForceAddRequirement(gid, uid, s);
  const v = await getVerification(gid, uid);
  let additionsDone = true;
  if (req > 0) {
    // Check #max 0 per-user exemption - bypass force-add requirement
    const isForceAddExemptUser = await isForceAddExempt(gid, uid);
    if (isForceAddExemptUser) {
      additionsDone = true;
    } else {
      const count = await getAdditionCount(gid, uid);
      additionsDone = count >= req;
      try {
        if (v) {
          if (v.additions_completed !== additionsDone) await setAdditionsCompleted(gid, uid, additionsDone);
        } else if (!additionsDone) {
          await ensureVerification(gid, uid);
        }
      } catch (e) {}
    }
  }
  const ch = s ? s.channel_verification : false;
  if (ch) return additionsDone && !!v && v.channels_subscribed;
  return additionsDone;
}

// ============================================================================
// EthiBoost - core helpers
// ============================================================================

// Effective force-add requirement for a user: personal override, else group default.
async function getForceAddRequirement(gid, uid, preloadedSettings) {
  try {
    const u = await pool.query('SELECT custom_max FROM member_booster_user_settings WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
    if (u.rows.length > 0 && u.rows[0].custom_max !== null && u.rows[0].custom_max !== undefined) {
      return parseInt(u.rows[0].custom_max, 10);
    }
  } catch (e) {}
  const s = preloadedSettings || await getGroupSettings(gid);
  return s ? s.target_additions : 5;
}

async function setUserCustomMax(gid, uid, value) {
  await pool.query(`INSERT INTO member_booster_user_settings (group_id, user_telegram_id, custom_max, updated_at)
    VALUES ($1,$2,$3,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, user_telegram_id) DO UPDATE SET custom_max = $3, updated_at = CURRENT_TIMESTAMP`,
    [gid, uid, value]);
}

async function clearUserCustomMax(gid, uid) {
  await pool.query('DELETE FROM member_booster_user_settings WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
}

// Escape Markdown special characters
function escapeMd(text) {
  if (!text) return '';
  return String(text).replace(/[_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
}

// Helper: get user display name safely
function getUserName(u) {
  if (!u) return 'Unknown';
  if (u.username) return '@' + u.username;
  const n = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
  return n || ('User ' + (u.telegram_id || u.id || '?'));
}

async function recordBoosterNotification(gid, messageId, uid) {
  await pool.query(`INSERT INTO member_booster_notifications (group_id, message_id, user_telegram_id, created_at)
    VALUES ($1,$2,$3,CURRENT_TIMESTAMP)`, [gid, messageId, uid]);
}

async function getExpiredBoosterNotifications(secondsAgo) {
  const r = await pool.query(`SELECT id, group_id, message_id, user_telegram_id, created_at
    FROM member_booster_notifications
    WHERE created_at < NOW() - INTERVAL '${secondsAgo} seconds'`);
  return r.rows;
}

async function deleteBoosterNotificationRecord(id) {
  await pool.query('DELETE FROM member_booster_notifications WHERE id = $1', [id]);
}

async function cleanupExpiredBoosterNotifications(gid) {
  try {
    const expired = await getExpiredBoosterNotifications(60);
    const groupExpired = expired.filter((r) => r.group_id === gid);
    for (const row of groupExpired) {
      // Get telegram chat id
      const tg = await getGroupTelegramId(gid);
      if (!tg) continue;
      try {
        await bot.telegram.deleteMessage(tg, row.message_id);
      } catch (e) {
        // Ignore - already deleted or no permission
      }
      await deleteBoosterNotificationRecord(row.id);
    }
  } catch (e) {
    console.error('cleanupExpiredBoosterNotifications error:', e.message);
  }
}

const groupPermsCache = new Map();
async function getGroupTelegramId(gid) {
  try {
    const r = await pool.query('SELECT telegram_id FROM groups WHERE id = $1', [gid]);
    return r.rows.length ? r.rows[0].telegram_id : null;
  } catch (e) { return null; }
}
async function getGroupDefaultPermissions(gid) {
  const tg = await getGroupTelegramId(gid);
  if (!tg) return null;
  const cached = groupPermsCache.get(gid);
  if (cached && Date.now() - cached.ts < 300000) return cached.perms;
  try {
    const chat = await bot.telegram.getChat(tg);
    const perms = chat.permissions || null;
    groupPermsCache.set(gid, { perms, ts: Date.now() });
    return perms;
  } catch (e) { return null; }
}

// Lift restriction only if THIS bot restricted the user (verifications.restricted)
async function liftUserRestriction(gid, uid) {
  try {
    const v = await getVerification(gid, uid);
    if (!v || !v.restricted) return false;
    await pool.query('UPDATE verifications SET restricted = FALSE, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
    return true;
  } catch (e) { return false; }
}

async function restrictUserNow(gid, uid) {
  try {
    // Do NOT use Telegram's restrictChatMember API - we handle restriction at the bot level
    // by deleting messages and sending notifications instead
    await pool.query(`INSERT INTO verifications (group_id, user_telegram_id, restricted, created_at, updated_at)
      VALUES ($1,$2,TRUE,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
      ON CONFLICT (group_id, user_telegram_id) DO UPDATE SET restricted = TRUE, updated_at = CURRENT_TIMESTAMP`,
      [gid, uid]);
    return true;
  } catch (e) { return false; }
}

async function liftAllRestricted(gid, cap = 200) {
  const r = await pool.query('SELECT user_telegram_id FROM verifications WHERE group_id = $1 AND restricted = TRUE LIMIT $2', [gid, cap]);
  let lifted = 0;
  for (const row of r.rows) { if (await liftUserRestriction(gid, row.user_telegram_id)) lifted++; }
  return { lifted, capped: r.rows.length >= cap };
}

async function liftEligibleRestrictions(gid, requirement, cap = 100) {
  const r = await pool.query(`
    SELECT v.user_telegram_id FROM verifications v
    LEFT JOIN member_booster_user_settings u ON u.group_id = v.group_id AND u.user_telegram_id = v.user_telegram_id
    LEFT JOIN (
      SELECT inviter_telegram_id, COUNT(*) AS c FROM member_additions
      WHERE group_id = $1 AND is_valid = TRUE GROUP BY inviter_telegram_id
    ) m ON m.inviter_telegram_id = v.user_telegram_id
    WHERE v.group_id = $1 AND v.restricted = TRUE
      AND COALESCE(m.c, 0) >= CASE WHEN u.custom_max IS NOT NULL THEN u.custom_max ELSE $2 END
    LIMIT $3`, [gid, requirement, cap]);
  let lifted = 0;
  for (const row of r.rows) { if (await liftUserRestriction(gid, row.user_telegram_id)) lifted++; }
  return { lifted, capped: r.rows.length >= cap };
}

function displayUser(u) {
  if (!u) return 'Unknown user';
  if (u.username) return '@' + u.username;
  const n = [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
  return n || ('User ' + u.id);
}

async function safeReply(ctx, text) {
  try { await ctx.reply(text, { parse_mode: 'Markdown' }); return true; }
  catch (e) {
    try { await ctx.reply(String(text).replace(/[`*]/g, '')); return true; }
    catch (e2) { return false; }
  }
}

async function replyAdminOnly(ctx) {
  try { await ctx.reply('⛔ Only group administrators can use this command.'); } catch (e) {}
}

async function getMemberBoosterGuide(gid) {
  const mb = await getMemberBooster(gid);
  const s = await getGroupSettings(gid);
  const active = !!(mb && mb.is_active);
  const val = s ? s.target_additions : 5;
  const status = active ? '✅ Active (All)' : '❌ Inactive (All)';
  return `〽️ *Group EthiBoost Status:*
${status}

🔸 *Current Settings:*
Force Add Value: ${val}

🔸 *What is EthiBoost?*

Member Booster is a free group-growth feature that helps Telegram communities increase their membership.

Using this feature, group administrators can require members to invite a specified number of new members before they can send messages.

It provides an easy way for Telegram groups to grow their communities organically through member invitations.

*To activate this system, send the following command in your group:*

\`#start EthiBoost\`

🔸 *List of Commands*

▫️ *Set Custom Value for Force Add*

\`#add 5\` - Set the force-add requirement to 5 members.

\`#max 0\` - Disable the force-add requirement.

▫️ *Commands for Managing Individual Members*

The following commands must be used *in reply to a member's message* or by *mentioning their Telegram username*.

*You can use either method:*

*Method 1 – Reply to a Member*
Reply directly to the member's message and send the command.

*Method 2 – Mention a Username*
Send the command followed by the member's @username.

*Examples:*
\`#free\` or \`#free @username\`
\`##free\` or \`##free @username\`
\`#reset\` or \`#reset @username\`
\`##max\` or \`##max @username\`

*Available Commands:*

▫️ \`#free\` - Exempt the member from all Member Booster restrictions.

▫️ \`##free\` - Remove the member's exemption and restore the applicable force-add requirement.

▫️ \`#reset\` - Apply the group's current custom force-add setting to the member.

▫️ \`##max\` - Restore the member's default group requirement.

▫️ *Other Commands*

\`#EthiBoost\` - Display the Member Booster guide.

\`#top\` - Display the Top 50 users based on lifetime invitations.

\`#top24\` - Display the Top 50 users based on invitations during the last 24 hours.

🇪🇹 *Powered by Ethio Techs | Free for Telegram Communities*`;
}

async function getTopInviters(gid, last24) {
  let sql = `SELECT ma.inviter_telegram_id AS uid, COUNT(*) AS cnt,
      MAX(u.username) AS username, MAX(u.first_name) AS first_name, MAX(u.last_name) AS last_name
    FROM member_additions ma
    LEFT JOIN users u ON u.telegram_id = ma.inviter_telegram_id
    WHERE ma.group_id = $1 AND ma.is_valid = TRUE
      AND ma.inviter_telegram_id <> ma.added_member_telegram_id`;
  if (last24) sql += " AND ma.added_at >= NOW() - INTERVAL '24 hours'";
  sql += ' GROUP BY ma.inviter_telegram_id ORDER BY cnt DESC, ma.inviter_telegram_id ASC LIMIT 50';
  const r = await pool.query(sql, [gid]);
  return r.rows.map((row) => ({ ...row, cnt: parseInt(row.cnt, 10) || 0 }));
}

async function sendTop(ctx, g, last24) {
  try {
    const rows = await getTopInviters(g.id, last24);
    const title = last24 ? '🏆 Top 50 - invitations in the last 24 hours' : '🏆 Top 50 - lifetime invitations';
    let text = title + '\nGroup: ' + (escapeMd(g.title) || 'this group') + '\n';
    if (rows.length === 0) {
      text += '\nNo invitation records yet.';
    } else {
      rows.forEach((row, i) => {
        const name = row.username ? '@' + row.username
          : ((row.first_name || '') + ' ' + (row.last_name || '')).trim() || ('User ' + row.uid);
        text += '\n' + (i + 1) + '. ' + name + ' - ' + row.cnt;
      });
    }
    await ctx.reply(text);
  } catch (e) { console.log('sendTop error:', e.message); try { await ctx.reply('Could not load rankings right now.'); } catch (e2) {} }
}

async function resolveTargetUser(ctx, mentionName) {
  const reply = ctx.message.reply_to_message;
  if (reply && reply.from) {
    if (reply.from.is_bot) return { error: '⚠️ You cannot target a bot. Reply to a member\'s message instead.' };
    await upsertUser(reply.from);
    return { user: reply.from };
  }
  if (mentionName) {
    const ents = ctx.message.entities || [];
    for (const e of ents) {
      if (e.type === 'text_mention' && e.user && !e.user.is_bot) {
        await upsertUser(e.user);
        return { user: e.user };
      }
    }
    const r = await pool.query('SELECT telegram_id, username, first_name, last_name FROM users WHERE LOWER(username) = LOWER($1) ORDER BY updated_at DESC LIMIT 1', [mentionName]);
    if (r.rows.length === 0) {
      return { error: '⚠️ Could not find @' + mentionName + ' in my records.\n\nThey must send at least one message in this group first, or reply to their message with the command instead.' };
    }
    const row = r.rows[0];
    return { user: { id: row.telegram_id, username: row.username, first_name: row.first_name, last_name: row.last_name } };
  }
  return { error: '⚠️ Reply to the member\'s message or mention them first.\n\nExamples:\n- Reply to their message with: #free\n- Or: @username #free' };
}

async function setGroupRequirement(ctx, g, s, n) {
  await pool.query('UPDATE group_settings SET target_additions = $2, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1', [g.id, n]);
  await pool.query(`INSERT INTO member_booster (group_id, is_active, max_add, created_at)
    VALUES ($1, TRUE, $2, CURRENT_TIMESTAMP)
    ON CONFLICT (group_id) DO UPDATE SET is_active = TRUE, max_add = $2`, [g.id, n]);
  let lifted = 0; let capped = false;
  if (n <= 0) {
    await pool.query('DELETE FROM member_booster_user_settings WHERE group_id = $1', [g.id]);
    const r = await liftAllRestricted(g.id);
    lifted = r.lifted; capped = r.capped;
  } else {
    const r = await liftEligibleRestrictions(g.id, n);
    lifted = r.lifted; capped = r.capped;
  }
  await logActivity(g.id, ctx.from.id, 'booster_requirement', 'Force-add requirement set to ' + n);
  let msg;
  if (n <= 0) {
    msg = '✅ Force-add requirement disabled.\n\nAll members can now send messages without invitation requirements.\n\nInvitation history, exemptions and other group settings have been preserved.';
  } else {
    msg = '✅ Member Booster updated successfully!\n\nEvery group member is now required to invite ' + n + ' new members before sending messages.\n\nMembers who have already completed this requirement can continue messaging normally.';
  }
  if (lifted > 0) msg += '\n\n🔓 Messaging unlocked for ' + lifted + ' member(s) who already met the requirement' + (capped ? ' (batch limit reached, run again to unlock more)' : '') + '.';
  try { await ctx.reply(msg); } catch (e) {}
  return true;
}

// Returns true if the message was a Member Booster command (handled).
async function handleMemberBoosterCommand(ctx, g, s, isStaff) {
  const raw = (ctx.message.text || '').trim();
  // Plain form starts with '#', mention form starts with '@username #...'
  if (!raw.startsWith('#') && !raw.startsWith('@')) return false;

  // Activation
  if (/^#start\s+ethiboost$/i.test(raw)) {
    if (!isStaff) { await replyAdminOnly(ctx); return true; }
    const target = s ? s.target_additions : 5;
    await pool.query(`INSERT INTO member_booster (group_id, is_active, max_add, created_at)
      VALUES ($1, TRUE, $2, CURRENT_TIMESTAMP)
      ON CONFLICT (group_id) DO UPDATE SET is_active = TRUE, max_add = $2`, [g.id, target]);
    await logActivity(g.id, ctx.from.id, 'booster_activate', 'Member Booster activated');
    try {
      await ctx.reply('✅ Member Booster activated for this group!\n\nForce Add Value: ' + target + '\n\nEvery member must invite ' + target + ' new member(s) before sending messages.\n\nUse #add <number> to change it, or #max 0 to disable.');
    } catch (e) {}
    return true;
  }

  // Guide
  if (/^#ethiboost$/i.test(raw)) {
    const text = await getMemberBoosterGuide(g.id);
    await safeReply(ctx, text);
    return true;
  }

  // Rankings
  if (/^#top24$/i.test(raw)) { await sendTop(ctx, g, true); return true; }
  if (/^#top$/i.test(raw)) { await sendTop(ctx, g, false); return true; }

  // mention-first form: @username #cmd [n]
  const mMention = raw.match(/^@([A-Za-z0-9_]{4,})\s+(#{1,2})([A-Za-z0-9_]+)(?:\s+(\d{1,5}))?$/);
  // mention-last form: #cmd @username [n]
  const mMentionAfter = raw.match(/^(#{1,2})([A-Za-z0-9_]+)\s+@([A-Za-z0-9_]{4,})(?:\s+(\d{1,5}))?$/);
  // plain form: #cmd [n]
  const mPlain = raw.match(/^(#{1,2})([A-Za-z0-9_]+)(?:\s+(\d{1,5}))?$/);
  if (!mMention && !mMentionAfter && !mPlain) return false;

  const prefix = mMention ? mMention[2] : mMentionAfter ? mMentionAfter[1] : mPlain[1];
  const cmd = (mMention ? mMention[3] : mMentionAfter ? mMentionAfter[2] : mPlain[2]).toLowerCase();
  const numRaw = mMention ? mMention[4] : mMentionAfter ? mMentionAfter[4] : mPlain[3];
  const mentionName = mMention ? mMention[1] : mMentionAfter ? mMentionAfter[3] : null;
  const num = numRaw ? parseInt(numRaw, 10) : null;
  const isDouble = prefix.startsWith('##');

  const known = ['add', 'max', 'free', 'reset'];
  if (!known.includes(cmd)) return false;

  if (!isStaff) { await replyAdminOnly(ctx); return true; }

  // Group-level: #add N / #max N (single # only — ##max goes to user-target section)
  if ((cmd === 'add' || cmd === 'max') && !isDouble) {
    if (num === null) {
      try { await ctx.reply(cmd === 'add' ? 'Usage: #add <number>\nExample: #add 5' : 'Usage: #max <number>\nExample: #max 5 or #max 0 to disable'); } catch (e) {}
      return true;
    }
    return await setGroupRequirement(ctx, g, s, num);
  }

  // User-target commands: #free, ##free, #reset, ##max
  // ##max with no mention and no reply → show usage example
  if (cmd === 'max' && isDouble && !mentionName && !(ctx.message.reply_to_message && ctx.message.reply_to_message.from)) {
    try { await ctx.reply('Usage: ##max @username\nOr reply to a member\'s message with: ##max\n\nExample: ##max @Polytechs\n\nThis restores the member to the group\'s default requirement.'); } catch (e) {}
    return true;
  }
  const res = await resolveTargetUser(ctx, mentionName);
  if (res.error) { try { await ctx.reply(res.error); } catch (e) {} return true; }
  const tu = res.user;
  const label = displayUser(tu);

  if (cmd === 'free' && !isDouble) {
    await pool.query(`INSERT INTO exemptions (group_id, user_telegram_id, reason, exempted_by, created_at)
      VALUES ($1,$2,'member_booster',$3,CURRENT_TIMESTAMP)
      ON CONFLICT (group_id, user_telegram_id) DO NOTHING`, [g.id, tu.id, ctx.from.id]);
    await liftUserRestriction(g.id, tu.id);
    await logActivity(g.id, ctx.from.id, 'booster_free', 'Exempted user ' + tu.id);
    try { await ctx.reply('✅ ' + label + ' is now exempt from all Member Booster restrictions in this group.'); } catch (e) {}
    return true;
  }

  if (cmd === 'free' && isDouble) {
    await pool.query('DELETE FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g.id, tu.id]);
    await ensureVerification(g.id, tu.id);
    const req = await getForceAddRequirement(g.id, tu.id, s);
    const count = await getAdditionCount(g.id, tu.id);
    const complete = req <= 0 || count >= req;
    await setAdditionsCompleted(g.id, tu.id, complete);
    if (!complete) await restrictUserNow(g.id, tu.id);
    else await liftUserRestriction(g.id, tu.id);
    await logActivity(g.id, ctx.from.id, 'booster_unfree', 'Removed exemption for user ' + tu.id);
    try {
      await ctx.reply('🔒 ' + label + "'s exemption has been removed. The Member Booster requirement is now active again." +
        (complete ? ' (' + count + '/' + req + ' — they already meet the requirement).' : ' (' + count + '/' + req + ').'));
    } catch (e) {}
    return true;
  }

  if (cmd === 'reset' && !isDouble) {
    const customVal = s ? s.target_additions : 5;
    await setUserCustomMax(g.id, tu.id, customVal);
    await ensureVerification(g.id, tu.id);
    const count = await getAdditionCount(g.id, tu.id);
    const complete = customVal <= 0 || count >= customVal;
    await setAdditionsCompleted(g.id, tu.id, complete);
    if (complete) await liftUserRestriction(g.id, tu.id);
    else await restrictUserNow(g.id, tu.id);
    await logActivity(g.id, ctx.from.id, 'booster_zero', 'Applied custom requirement ' + customVal + ' to user ' + tu.id);
    try {
      await ctx.reply('✅ Custom force-add requirement (' + customVal + ') applied to ' + label + '.\nProgress: ' + count + '/' + customVal + '.');
    } catch (e) {}
    return true;
  }

  if (cmd === 'max' && isDouble) {
    // ##max @user / reply ##max → restore this member to the group default
    await clearUserCustomMax(g.id, tu.id);
    await ensureVerification(g.id, tu.id);
    const req = await getForceAddRequirement(g.id, tu.id, s);
    const count = await getAdditionCount(g.id, tu.id);
    const complete = req <= 0 || count >= req;
    await setAdditionsCompleted(g.id, tu.id, complete);
    if (complete) await liftUserRestriction(g.id, tu.id);
    else await restrictUserNow(g.id, tu.id);
    await logActivity(g.id, ctx.from.id, 'booster_default', 'Restored group default requirement for user ' + tu.id);
    try {
      await ctx.reply('✅ ' + label + ' restored to the group default requirement (' + req + ').\nProgress: ' + count + '/' + req + '.');
    } catch (e) {}
    return true;
  }

  try { await ctx.reply('Unknown Member Booster command. Try: #add, #max, #free, ##free, #reset, ##max, #top, #top24, #EthiBoost'); } catch (e) {}
  return true;
}

async function getLeaderboard(gid, limit = 10) {
  const r = await pool.query(`SELECT inviter_telegram_id AS user_id, COUNT(*) AS additions
    FROM member_additions WHERE group_id = $1 AND is_valid = TRUE
    GROUP BY inviter_telegram_id ORDER BY additions DESC LIMIT $2`, [gid, limit]);
  return r.rows;
}

async function getGroupStats(gid) {
  const ar = await pool.query('SELECT COUNT(*) AS count FROM member_additions WHERE group_id = $1 AND is_valid = TRUE', [gid]);
  const vr = await pool.query(`SELECT COUNT(*) AS total, SUM(CASE WHEN verified THEN 1 ELSE 0 END) AS verified, SUM(CASE WHEN NOT verified THEN 1 ELSE 0 END) AS pending
    FROM verifications WHERE group_id = $1`, [gid]);
  const cr = await pool.query('SELECT COUNT(*) AS count FROM channels WHERE group_id = $1 AND is_required = TRUE', [gid]);
  const er = await pool.query('SELECT COUNT(*) AS count FROM exemptions WHERE group_id = $1', [gid]);
  return {
    totalAdditions: parseInt(ar.rows[0].count, 10),
    totalMembers: parseInt(vr.rows[0].total, 10),
    verifiedMembers: parseInt(vr.rows[0].verified, 10),
    pendingMembers: parseInt(vr.rows[0].pending, 10),
    requiredChannels: parseInt(cr.rows[0].count, 10),
    exemptedMembers: parseInt(er.rows[0].count, 10)
  };
}

async function addWarning(gid, uid, by, reason) {
  await pool.query('INSERT INTO warnings (group_id, user_telegram_id, warned_by, reason, created_at) VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP)', [gid, uid, by || null, reason || null]);
}

async function getWarningCount(gid, uid) {
  const r = await pool.query('SELECT COUNT(*) AS count FROM warnings WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
  return parseInt(r.rows[0].count, 10);
}

async function clearWarnings(gid, uid) {
  await pool.query('DELETE FROM warnings WHERE group_id = $1 AND user_telegram_id = $2', [gid, uid]);
}

async function addChannel(gid, cid, uname, title) {
  await pool.query(`INSERT INTO channels (group_id, channel_id, channel_username, channel_title, created_at)
    VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP)
    ON CONFLICT (group_id, channel_id) DO UPDATE SET channel_username = EXCLUDED.channel_username, channel_title = EXCLUDED.channel_title, created_at = CURRENT_TIMESTAMP`,
    [gid, cid, uname || null, title || null]);
}

async function removeChannel(gid, cid) {
  await pool.query('DELETE FROM channels WHERE group_id = $1 AND channel_id = $2', [gid, cid]);
}

async function isAdminCheck(uid, gid) {
  try {
    const m = await bot.telegram.getChatMember(gid, uid);
    return m.status === 'creator' || m.status === 'administrator';
  } catch (e) { return false; }
}

async function getBotPermissions(gid) {
  try {
    const botInfo = await bot.telegram.getMe();
    const m = await bot.telegram.getChatMember(gid, botInfo.id);
    if (!m) return null;
    return {
      can_manage_chat: m.can_manage_chat || false,
      can_change_info: m.can_change_info || false,
      can_delete_messages: m.can_delete_messages || false,
      can_invite_users: m.can_invite_users || false,
      can_restrict_members: m.can_restrict_members || false,
      can_pin_messages: m.can_pin_messages || false,
      can_manage_video_chats: m.can_manage_video_chats || false,
      can_post_stories: m.can_post_stories || false,
      can_edit_stories: m.can_edit_stories || false,
      can_delete_stories: m.can_delete_stories || false,
      can_send_welcome_messages: m.can_send_welcome_messages || false,
      can_manage_voice_chats: m.can_manage_voice_chats || false,
      can_manage_tags: m.can_manage_tags || false
    };
  } catch (e) { return null; }
}

const SUPER_ADMIN_IDS = (process.env.SUPER_ADMIN_IDS || '').split(',').map(i => i.trim()).filter(Boolean);
function isSuperAdmin(uid) { return SUPER_ADMIN_IDS.includes(String(uid)); }

async function getUserAdminGroups(uid) {
  try {
    const r = await pool.query('SELECT id, telegram_id, title FROM groups ORDER BY title');
    const adminGroups = [];

    // All users (including super admins) only see groups where they're actually admin
    const seen = new Set();
    for (const row of r.rows) {
      // Deduplicate by telegram_id
      if (seen.has(row.telegram_id)) continue;
      seen.add(row.telegram_id);

      try {
        const m = await bot.telegram.getChatMember(row.telegram_id, uid);
        console.log('getChatMember:', row.title, row.telegram_id, 'user:', uid, 'status:', m.status);
        if (m.status === 'creator' || m.status === 'administrator') {
          adminGroups.push(row);
        }
      } catch (e) {
        console.log('getChatMember failed for group:', row.title, row.telegram_id, 'user:', uid, 'error:', e.message);
      }
    }
    console.log('getUserAdminGroups returning', adminGroups.length, 'groups for user', uid);
    return adminGroups;
  } catch (e) { console.error('getUserAdminGroups error:', e.message); return []; }
}

// Get total number of registered groups (global count for all users)
async function getTotalGroupsCount() {
  try {
    const r = await pool.query('SELECT COUNT(*) AS cnt FROM groups');
    return parseInt(r.rows[0].cnt, 10) || 0;
  } catch (e) { console.error('getTotalGroupsCount error:', e.message); return 0; }
}

// Resolve group from DM context - supports optional group_id as first arg
async function resolveDMGroup(ctx, rawArgs) {
  if (!ctx.chat || ctx.chat.type !== 'private') {
    await ctx.reply('⚠️ This command only works in direct message with the bot.\nPlease DM @EthiboostBot to configure your groups.');
    return null;
  }
  let groupIdArg = null;
  let remainingArgs = rawArgs;
  if (rawArgs.length > 0) {
    const potentialId = parseInt(rawArgs[0], 10);
    if (!isNaN(potentialId) && potentialId < 0) {
      groupIdArg = potentialId;
      remainingArgs = rawArgs.slice(1);
    }
  }
  if (groupIdArg) {
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [groupIdArg]);
    if (r.rows.length === 0) {
      await ctx.reply('❌ Group not found: ' + groupIdArg + '\nUse /groups to see your groups.');
      return null;
    }
    return { group: r.rows[0], args: remainingArgs };
  }
  const adminGroups = await getUserAdminGroups(ctx.from.id);
  if (adminGroups.length === 0) {
    await ctx.reply('❌ You are not an admin of any groups with this bot.');
    return null;
  }
  if (adminGroups.length === 1) {
    return { group: adminGroups[0], args: remainingArgs };
  }
  let text = '🔸 Select a group:\n\n';
  adminGroups.forEach((gr, i) => {
    text += (i + 1) + '. ' + gr.title + ' (`' + gr.telegram_id + '`)\n';
  });
  text += '\nUsage: /command <group_id> <args>';
  await ctx.reply(text);
  return null;
}

// /groups - List groups the user administers (DM only)
bot.command('groups', async (ctx) => {
  if (!ctx.chat || ctx.chat.type !== 'private') {
    await ctx.reply('⚠️ Use this command in direct message with the bot.');
    return;
  }
  const adminGroups = await getUserAdminGroups(ctx.from.id);
  if (adminGroups.length === 0) {
    await ctx.reply('❌ You are not an admin of any groups with this bot.');
    return;
  }
  let text = '🔸 Your Groups\n\n';
  adminGroups.forEach((gr, i) => {
    text += (i + 1) + '. ' + gr.title + '\n   ID: `' + gr.telegram_id + '`\n   DB ID: `' + gr.id + '`\n';
  });
  await ctx.reply(text);
});

// ============================================================================
// /owner - Owner Dashboard (SUPER_ADMIN only)
// ============================================================================

bot.command('owner', async (ctx) => {
  if (!isSuperAdmin(ctx.from.id)) {
    await ctx.reply('⛔ Owner-only command. You are not authorized.');
    return;
  }

  let totalGroups = 0;
  let activeGroups = 0;
  let totalContributors = 0;
  let totalMembersAdded = 0;
  let groupsToday = 0;
  let groupsThisMonth = 0;
  let membersAddedToday = 0;
  let botStatus = '🟢 Online';
  let databaseStatus = '🟢 Connected';

  try {
    // Total registered groups
    const gResult = await pool.query('SELECT COUNT(*) AS cnt FROM groups');
    totalGroups = parseInt(gResult.rows[0].cnt, 10) || 0;

    // Active groups: groups with activity_logs in last 30 days
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const activeResult = await pool.query(
      'SELECT COUNT(DISTINCT group_id) AS cnt FROM activity_logs WHERE created_at >= $1',
      [thirtyDaysAgo]
    );
    activeGroups = parseInt(activeResult.rows[0].cnt, 10) || 0;

    // Total unique contributors
    const cResult = await pool.query(
      'SELECT COUNT(DISTINCT inviter_telegram_id) AS cnt FROM member_additions WHERE is_valid = TRUE'
    );
    totalContributors = parseInt(cResult.rows[0].cnt, 10) || 0;

    // Total members added
    const mResult = await pool.query(
      'SELECT COUNT(*) AS cnt FROM member_additions WHERE is_valid = TRUE'
    );
    totalMembersAdded = parseInt(mResult.rows[0].cnt, 10) || 0;

    // Groups registered today
    const todayStart = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
    const gtResult = await pool.query(
      'SELECT COUNT(*) AS cnt FROM groups WHERE created_at >= $1',
      [todayStart]
    );
    groupsToday = parseInt(gtResult.rows[0].cnt, 10) || 0;

    // Groups registered this month
    const monthStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const gmResult = await pool.query(
      'SELECT COUNT(*) AS cnt FROM groups WHERE created_at >= $1',
      [monthStart]
    );
    groupsThisMonth = parseInt(gmResult.rows[0].cnt, 10) || 0;

    // Members added today
    const mtResult = await pool.query(
      'SELECT COUNT(*) AS cnt FROM member_additions WHERE added_at >= $1 AND is_valid = TRUE',
      [todayStart]
    );
    membersAddedToday = parseInt(mtResult.rows[0].cnt, 10) || 0;
  } catch (e) {
    databaseStatus = '🔴 Error: ' + e.message;
  }

  // Check bot status via Telegram API
  try {
    await bot.telegram.getMe();
  } catch (e) {
    botStatus = '🔴 Offline: ' + e.message;
  }

  const text = '🇪🇹 *ETHIBOOST – OWNER DASHBOARD*\n\n'
    + '👑 Welcome, Owner!\n\n'
    + '📊 *PLATFORM OVERVIEW* (all ' + totalGroups + ' group(s) platform-wide)\n\n'
    + '👥 Total Registered Groups: ' + totalGroups + '\n'
    + '🟢 Active Groups: ' + activeGroups + '\n'
    + '👤 Total Unique Contributors: ' + totalContributors + '\n'
    + '➕ Total Members Added: ' + totalMembersAdded + '\n\n'
    + '📈 *RECENT ACTIVITY*\n\n'
    + '🆕 Groups Registered Today: ' + groupsToday + '\n'
    + '📅 Groups Registered This Month: ' + groupsThisMonth + '\n'
    + '➕ Members Added Today: ' + membersAddedToday + '\n\n'
    + '⚙️ *SYSTEM STATUS*\n\n'
    + '🤖 Bot Status: ' + botStatus + '\n'
    + '🗄 Database Status: ' + databaseStatus;

  await ctx.reply(text, {
    parse_mode: 'Markdown',
    reply_markup: {
      inline_keyboard: [
        [{ text: '🔄 Refresh Dashboard', callback_data: 'owner_refresh' }]
      ]
    }
  });
});


// ============================================================================
// /start - Main menu (DM only)
// ============================================================================

bot.command('start', async (ctx) => {
  await upsertUser(ctx.from);
  if (ctx.chat && (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup')) {
    await ensureGroup(ctx.chat);
    await ctx.reply('🇪🇹 *EthiBoost* has been added to ' + (ctx.chat.title || 'this group') + '! Use /groups in DM to configure.', { parse_mode: 'Markdown' });
  } else {
    const adminGroups = await getUserAdminGroups(ctx.from.id);
    if (adminGroups.length === 0) {
      await ctx.reply('🇪🇹 *EthiBoost | GROUP CONTROL CENTER*\n\n👋 *Welcome, Admin!*\n\nYou are not an admin of any groups yet. Add me to a group and make me administrator to get started.', { parse_mode: 'Markdown' });
      return;
    }

    // Get total groups count globally (for all users)
    const totalGroupsGlobal = await getTotalGroupsCount();

    if (isSuperAdmin(ctx.from.id)) {
      // Super admin view: show all groups + owner options
      const page = 0;
      const perPage = 8;
      const totalPages = Math.ceil(adminGroups.length / perPage);
      const paginated = adminGroups.slice(page * perPage, (page + 1) * perPage);
      let text = '🇪🇹 *EthiBoost | GROUP CONTROL CENTER*\n\n';
      text += '👋 *Welcome, Owner!*\n\n';
      text += 'Manage and configure your Telegram communities from one place.\n\n';
      text += '👇 *SELECT A GROUP TO MANAGE:*\n';
      const keyboard = [];
      for (const g of paginated) {
        keyboard.push([{ text: '👥 ' + escapeMd(g.title), callback_data: 'selectgroup:' + g.telegram_id }]);
      }
      const actionRow = [];
      if (totalPages > 1) {
        actionRow.push({ text: '➡️ Next', callback_data: 'groups_page:1' });
      }
      actionRow.push({ text: '📊 My Dashboard', callback_data: 'menu_dashboard' });
      actionRow.push({ text: '👑 Owner Dashboard', callback_data: 'menu_owner_dashboard' });
      if (actionRow.length > 0) keyboard.push(actionRow);
      keyboard.push([{ text: '➕ Add Another Group', callback_data: 'menu_addgroup' }]);
      keyboard.push([{ text: 'ℹ️ Help & Instructions', callback_data: 'menu_help' }]);
      await ctx.reply(text, {
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: keyboard }
      });
      return;
    }

    // Group creator view: show only their own groups + global total
    let text = '🇪🇹 *EthiBoost | GROUP CONTROL CENTER*\n\n';
    text += '👋 *Welcome, Group Creator!*\n\n';
    text += '👥 *Your Groups:* ' + adminGroups.length + '\n';
    text += '🌍 *Total Groups Using EthioBoost:* ' + totalGroupsGlobal + '\n\n';
    text += 'Manage your group settings below:\n';

    const keyboard = [];
    for (const g of adminGroups.slice(0, 5)) {
      keyboard.push([{ text: '👥 ' + escapeMd(g.title), callback_data: 'selectgroup:' + g.telegram_id }]);
    }
    if (adminGroups.length > 5) {
      text += '\n... and ' + (adminGroups.length - 5) + ' more group(s)\n';
    }
    keyboard.push([{ text: '📊 My Dashboard', callback_data: 'menu_dashboard' }]);
    keyboard.push([{ text: 'ℹ️ Help & Instructions', callback_data: 'menu_help' }]);
    await ctx.reply(text, {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: keyboard }
    });
  }
});

// ============================================================================
// Callback Query Handler
// ============================================================================

bot.on('callback_query', async (ctx) => {
  const data = ctx.update.callback_query.data;
  const userId = ctx.update.callback_query.from.id;

  console.log('CALLBACK_QUERY:', data, 'from user:', userId);

  // Answer callback immediately to stop loading spinner
  try { await ctx.answerCbQuery(); } catch (e) {}

  try {
    // Main menu - show group selection first
  if (data === 'menu_main' || data === 'menu_start') {
    const adminGroups = await getUserAdminGroups(userId);
    if (adminGroups.length === 0) {
      await ctx.editMessageText('🇪🇹 *EthiBoost | GROUP CONTROL CENTER*\n\n👋 *Welcome, Admin!*\n\nYou are not an admin of any groups yet. Add me to a group and make me administrator to get started.', { parse_mode: 'Markdown' });
      return;
    }

    // Get total groups count globally (for all users)
    const totalGroupsGlobal = await getTotalGroupsCount();

    if (isSuperAdmin(userId)) {
      // Super admin view: show all groups + owner options
      const page = 0;
      const perPage = 8;
      const totalPages = Math.ceil(adminGroups.length / perPage);
      const paginated = adminGroups.slice(page * perPage, (page + 1) * perPage);
      let text = '🇪🇹 *EthiBoost | GROUP CONTROL CENTER*\n\n';
      text += '👋 *Welcome, Owner!*\n\n';
      text += 'Manage and configure your Telegram communities from one place.\n\n';
      text += '👇 *SELECT A GROUP TO MANAGE:*\n';
      const keyboard = [];
      for (const g of paginated) {
        keyboard.push([{ text: '👥 ' + escapeMd(g.title), callback_data: 'selectgroup:' + g.telegram_id }]);
      }
      const actionRow = [];
      if (totalPages > 1) {
        actionRow.push({ text: '➡️ Next', callback_data: 'groups_page:1' });
      }
      actionRow.push({ text: '📊 My Dashboard', callback_data: 'menu_dashboard' });
      actionRow.push({ text: '👑 Owner Dashboard', callback_data: 'menu_owner_dashboard' });
      if (actionRow.length > 0) keyboard.push(actionRow);
      keyboard.push([{ text: '➕ Add Another Group', callback_data: 'menu_addgroup' }]);
      keyboard.push([{ text: 'ℹ️ Help & Instructions', callback_data: 'menu_help' }]);
      keyboard.push([{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]);
      await ctx.editMessageText(text, {
        parse_mode: 'Markdown',
        reply_markup: { inline_keyboard: keyboard }
      });
      return;
    }

    // Group creator view: show only their own groups + global total
    let text = '🇪🇹 *EthiBoost | GROUP CONTROL CENTER*\n\n';
    text += '👋 *Welcome, Group Creator!*\n\n';
    text += '👥 *Your Groups:* ' + adminGroups.length + '\n';
    text += '🌍 *Total Groups Using EthioBoost:* ' + totalGroupsGlobal + '\n\n';
    text += 'Manage your group settings below:\n';

    const keyboard = [];
    for (const g of adminGroups.slice(0, 5)) {
      keyboard.push([{ text: '👥 ' + escapeMd(g.title), callback_data: 'selectgroup:' + g.telegram_id }]);
    }
    if (adminGroups.length > 5) {
      text += '\n... and ' + (adminGroups.length - 5) + ' more group(s)\n';
    }
    keyboard.push([{ text: '📊 My Dashboard', callback_data: 'menu_dashboard' }]);
    keyboard.push([{ text: 'ℹ️ Help & Instructions', callback_data: 'menu_help' }]);
    keyboard.push([{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]);
    await ctx.editMessageText(text, {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: keyboard }
    });
    return;
  }

  // Group selected - show configuration menu
  if (data.startsWith('selectgroup:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) {
      await ctx.editMessageText('❌ Group not found.');
      return;
    }
    const g = r.rows[0];
    // Get group stats for dashboard
    const mb = await getMemberBooster(g.id);
    const locks = await getAllLocks(g.id);
    const lockedCount = locks.filter(l => l.is_locked).length;
    const boosterStatus = mb && mb.is_active ? '✅ Active' : '❌ Inactive';
    let text = '🇪🇹 *EthiBoost | GROUP CONTROL CENTER*\n\n';
    text += '👥 *' + escapeMd(g.title) + '*\n\n';
    text += '🔧 *Configure settings for this group:*\n\n';
    text += '〽️ Member Booster: ' + boosterStatus + '\n';
    text += '🔒 Locks Enabled: ' + lockedCount + '/' + locks.length + '\n';
    await ctx.editMessageText(text, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '〽️ Member Booster', callback_data: 'menu_booster:' + g.telegram_id }],
          [{ text: '🔒 Locks', callback_data: 'menu_locks:' + g.telegram_id }],
          [{ text: '✂️ Filters', callback_data: 'menu_filters:' + g.telegram_id }],
          [{ text: '⚡ Silence Mode', callback_data: 'menu_silence:' + g.telegram_id }],
          [{ text: '📋 Administrators', callback_data: 'menu_admins:' + g.telegram_id }],
          [{ text: '🌂 Smart Answers', callback_data: 'menu_smartanswers:' + g.telegram_id }],
          [{ text: '🔄 Repetitive Messages', callback_data: 'menu_repetitive:' + g.telegram_id }],
          [{ text: '📌 Auto Pin', callback_data: 'menu_autopin:' + g.telegram_id }],
          [{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]
        ]
      }
    });
    return;
  }

  // Group-specific menu handlers
  if (data.startsWith('menu_booster:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { await ctx.editMessageText('❌ Group not found.'); return; }
    const g = r.rows[0];
    const mb = await getMemberBooster(g.id);
    const toggleBtn = mb && mb.is_active ? '❌ Deactivate Member Booster' : '✅ Activate Member Booster';
    const text = await getMemberBoosterGuide(g.id);
    await ctx.editMessageText(text, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: toggleBtn, callback_data: 'toggle_booster:' + g.telegram_id }],
          [{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  // Toggle MemberBooster on/off
  if (data.startsWith('toggle_booster:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { return; }
    const g = r.rows[0];
    const mb = await getMemberBooster(g.id);
    const newStatus = !(mb && mb.is_active);
    await setMemberBooster(g.id, newStatus);
    await logActivity(g.id, userId, 'toggle_booster', 'MemberBooster ' + (newStatus ? 'activated' : 'deactivated') + ' in ' + escapeMd(g.title));
    // Re-show booster screen
    const mb2 = await getMemberBooster(g.id);
    const toggleBtn2 = mb2 && mb2.is_active ? '❌ Deactivate Member Booster' : '✅ Activate Member Booster';
    const text2 = await getMemberBoosterGuide(g.id);
    await ctx.editMessageText(text2, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: toggleBtn2, callback_data: 'toggle_booster:' + g.telegram_id }],
          [{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  if (data.startsWith('menu_locks:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { await ctx.editMessageText('❌ Group not found.'); return; }
    const g = r.rows[0];
    const locks = await getAllLocks(g.id);
    const lockMap = {};
    locks.forEach(l => { lockMap[l.lock_type] = l.is_locked; });
    const lockTypes = [
      ['file','File'],['contact','Contact'],['game','Game'],['location','Location'],
      ['sticker','Sticker'],['gif','GIF'],['forward','Forwarded'],['link','Link'],
      ['site','Site'],['at','@ mention'],['welcome','Welcome'],['user_left','User left message'],
      ['join_message','Join message'],['add_user','Add user message'],['bot','Bot'],
      ['poll','Poll'],['rtl','Right to left languages']
    ];
    let text = 'Below you can see the status of group (lock), you can turn them on or off by clicking on them:\n\n';
    const keyboard = [];
    let row = [];
    for (const [lt, label] of lockTypes) {
      const status = lockMap[lt] ? '✅' : '✖️';
      const btnText = status + ' lock ' + lt;
      row.push({ text: btnText, callback_data: 'toggle_lock:' + g.telegram_id + ':' + lt });
      if (row.length === 2) {
        keyboard.push(row);
        row = [];
      }
    }
    if (row.length > 0) keyboard.push(row);
    keyboard.push([{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]);
    try {
      await ctx.editMessageText(text, {
        reply_markup: { inline_keyboard: keyboard }
      });
    } catch (e) {
      console.log('editMessageText locks error:', e.message);
      await ctx.answerCbQuery('Error loading locks: ' + e.message);
    }
    return;
  }

  // Toggle individual lock
  if (data.startsWith('toggle_lock:')) {
    const parts = data.split(':');
    const telegramId = parseInt(parts[1], 10);
    const lockType = parts[2];
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { return; }
    const g = r.rows[0];
    const existing = await getLock(g.id, lockType);
    const newStatus = !existing || !existing.is_locked;
    await setLock(g.id, lockType, newStatus);
    await logActivity(g.id, userId, 'toggle_lock', 'Toggled ' + lockType + ' to ' + newStatus + ' in ' + escapeMd(g.title));
    // Re-show locks menu with updated status
    const locks = await getAllLocks(g.id);
    const lockMap2 = {};
    locks.forEach(l => { lockMap2[l.lock_type] = l.is_locked; });
    const lockTypes2 = [
      ['file','File'],['contact','Contact'],['game','Game'],['location','Location'],
      ['sticker','Sticker'],['gif','GIF'],['forward','Forwarded'],['link','Link'],
      ['site','Site'],['at','@ mention'],['welcome','Welcome'],['user_left','User left message'],
      ['join_message','Join message'],['add_user','Add user message'],['bot','Bot'],
      ['poll','Poll'],['rtl','Right to left languages']
    ];
    let text2 = 'Below you can see the status of group (lock), you can turn them on or off by clicking on them:\n\n';
    const keyboard2 = [];
    let row2 = [];
    for (const [lt, label] of lockTypes2) {
      const status2 = lockMap2[lt] ? '✅' : '✖️';
      const btnText2 = status2 + ' lock ' + lt;
      row2.push({ text: btnText2, callback_data: 'toggle_lock:' + g.telegram_id + ':' + lt });
      if (row2.length === 2) {
        keyboard2.push(row2);
        row2 = [];
      }
    }
    if (row2.length > 0) keyboard2.push(row2);
    keyboard2.push([{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]);
    await ctx.editMessageText(text2, {
      reply_markup: { inline_keyboard: keyboard2 }
    });
    return;
  }

  if (data.startsWith('menu_filters:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { await ctx.editMessageText('❌ Group not found.'); return; }
    const g = r.rows[0];
    const filters = await getFilters(g.id);
    let text = '✂️ Filters\nGroup: ' + escapeMd(g.title) + '\n\n';
    if (filters.length === 0) text += 'No filters configured.';
    else {
      filters.forEach((f, i) => { text += (i + 1) + '. ' + f.filter_value + '\n'; });
    }
    text += '\nUse /filter <group_id> add <word> to add.';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  if (data.startsWith('menu_silence:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { await ctx.editMessageText('❌ Group not found.'); return; }
    const g = r.rows[0];
    const silent = await getSilentMode(g.id);
    let text = '⚡ Silence mode Settings\nGroup: ' + escapeMd(g.title) + '\n\n';
    text += 'Status: ' + (silent && silent.is_active ? '🔇 Active' : '🔊 Inactive') + '\n\n';
    text += 'Use /silent <group_id> to toggle.';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  if (data.startsWith('menu_admins:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { await ctx.editMessageText('❌ Group not found.'); return; }
    const g = r.rows[0];
    const admins = await getAdminsList(g.id);
    let text = '📋 List of administrators\nGroup: ' + escapeMd(g.title) + '\n\n';
    if (admins.length === 0) text += 'No administrators configured.';
    else {
      admins.forEach((a, i) => { text += (i + 1) + '. User ' + a.user_telegram_id + ' (' + a.role + ')\n'; });
    }
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  if (data.startsWith('menu_smartanswers:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { await ctx.editMessageText('❌ Group not found.'); return; }
    const g = r.rows[0];
    const answers = await getSmartAnswers(g.id);
    let text = '🌂 Smart answers\nGroup: ' + escapeMd(g.title) + '\n\n';
    if (answers.length === 0) text += 'No smart answers configured.';
    else {
      answers.forEach((a, i) => { text += (i + 1) + '. "' + a.trigger_text + '" → "' + a.response_text + '"\n'; });
    }
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  if (data.startsWith('menu_repetitive:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { await ctx.editMessageText('❌ Group not found.'); return; }
    const g = r.rows[0];
    const rep = await getRepetitiveSettings(g.id);
    let text = '🔄 Repetitive messages\nGroup: ' + escapeMd(g.title) + '\n\n';
    text += 'Status: ' + (rep && rep.enabled ? '✅ Enabled' : '✖️ Disabled') + '\n';
    text += 'Mode: ' + (rep ? rep.mode : 'copy') + '\n';
    text += 'Limit: ' + (rep ? rep.message_limit : 5) + '\n';
    text += 'Window: ' + (rep ? rep.time_window_seconds : 60) + 's\n\n';
    text += 'Use /repetitive <group_id> enable <mode> <limit> <window>.';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  if (data.startsWith('menu_autopin:')) {
    const telegramId = parseInt(data.split(':')[1], 10);
    const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [telegramId]);
    if (r.rows.length === 0) { await ctx.editMessageText('❌ Group not found.'); return; }
    const g = r.rows[0];
    const pin = await getAutoPin(g.id);
    let text = '📌 Auto pin\nGroup: ' + escapeMd(g.title) + '\n\n';
    text += 'Status: ' + (pin ? '✅ Enabled' : '✖️ Disabled') + '\n';
    if (pin) text += 'Pinned message ID: ' + pin.message_id + '\n';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '⬅️ Back to Group', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  // Non-group-specific menu handlers
  if (data === 'menu_pro') {
    await ctx.editMessageText('👑 *EthiBoost Pro*\n\nUpgrade to unlock premium features.\n\nContact @EthiboostBot for pricing.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_events') {
    await ctx.editMessageText('📋 *Events*\n\nGroup event logs will appear here.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_settings') {
    await ctx.editMessageText('⚙️ *Group Settings*\n\nSelect a group to configure settings.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_justs') {
    await ctx.editMessageText('📐 *Restrictions*\n\nRestriction settings will appear here.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_freeusers') {
    await ctx.editMessageText('📋 *Free Users*\n\nNo free users configured.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_captcha') {
    await ctx.editMessageText('🤖 *CAPTCHA*\n\nCAPTCHA settings will appear here.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_adder') {
    await ctx.editMessageText('🤖 *Robot Adder*\n\nRobot adder settings will appear here.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_booster') {
    await ctx.editMessageText('⚡ *Member Booster*\n\nMember booster settings will appear here.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_instructions') {
    await ctx.editMessageText('💎 *Help & Instructions*\n\nInstructions will appear here.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_dashboard') {
    let dashboardText = '';
    let dashboardKeyboard = null;
    try {
      const adminGroups = await getUserAdminGroups(userId);
      const groupIds = adminGroups.map((g) => g.id);
      let totalGroups = adminGroups.length;
      const totalGroupsGlobal = await getTotalGroupsCount();

      // Date ranges for stats
      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const monthStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

      if (totalGroups === 0) {
        dashboardText = '🇪🇹 *ETHIBOOST | ADMIN DASHBOARD*\n\n👋 Welcome, Admin!\n\nYou are not an admin of any groups yet.\n';
        dashboardKeyboard = {
          inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]]
        };
      } else if (isSuperAdmin(userId)) {
        // Owner view: platform-wide stats
        const statsResult = await pool.query(
          `SELECT
            COUNT(*) AS total_additions,
            COUNT(DISTINCT inviter_telegram_id) AS total_contributors,
            COUNT(*) FILTER (WHERE added_at >= $1) AS today_added,
            COUNT(*) FILTER (WHERE added_at >= $2) AS week_added,
            COUNT(*) FILTER (WHERE added_at >= $3) AS month_added
           FROM member_additions
           WHERE group_id = ANY($4) AND is_valid = TRUE`,
          [todayStart, weekStart, monthStart, groupIds]
        );
        const stats = statsResult.rows[0];
        const grandTotalAdded = parseInt(stats.total_added || stats.total_additions, 10) || 0;
        const grandTotalContributors = parseInt(stats.total_contributors, 10) || 0;
        const grandToday = parseInt(stats.today_added, 10) || 0;
        const grandWeek = parseInt(stats.week_added, 10) || 0;
        const grandMonth = parseInt(stats.month_added, 10) || 0;

        dashboardText = '🇪🇹 *ETHIBOOTH | OWNER DASHBOARD*\n\n';
        dashboardText += '👋 Welcome, Owner!\n\n';
        dashboardText += '📊 *PLATFORM STATISTICS*\n\n';
        dashboardText += '👥 Total Groups: ' + totalGroups + '\n';
        dashboardText += '👤 Total Contributors: ' + grandTotalContributors + '\n';
        dashboardText += '➕ Members Added: ' + grandTotalAdded + '\n';
        dashboardText += '📅 Today: ' + grandToday + ' | Week: ' + grandWeek + ' | Month: ' + grandMonth + '\n\n';

        dashboardKeyboard = {
          inline_keyboard: [
            [{ text: '🏆 Full Leaderboard', callback_data: 'menu_leaderboard' }],
            [{ text: '👥 Manage Groups', callback_data: 'menu_main' }],
            [{ text: '🔄 Refresh Dashboard', callback_data: 'menu_dashboard' }],
            [{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]
          ]
        };
      } else {
        // Group creator view: show only their own groups
        let text = '';

        if (totalGroups === 1) {
          const g = adminGroups[0];
          const gid = g.id;

          const gCount = await pool.query(
            'SELECT COUNT(*) AS cnt FROM member_additions WHERE group_id = $1 AND is_valid = TRUE',
            [gid]
          );
          const gAdded = parseInt(gCount.rows[0].cnt, 10) || 0;

          const gTarget = await pool.query(
            'SELECT target_additions FROM group_settings WHERE group_id = $1',
            [gid]
          );
          const gTargetVal = gTarget.rows.length > 0 ? gTarget.rows[0].target_additions : 0;

          const gTop = await pool.query(
            `SELECT ma.inviter_telegram_id, COUNT(*) AS cnt
             FROM member_additions ma
             WHERE ma.group_id = $1 AND ma.is_valid = TRUE
               AND ma.inviter_telegram_id <> ma.added_member_telegram_id
             GROUP BY ma.inviter_telegram_id
             ORDER BY cnt DESC, ma.inviter_telegram_id ASC
             LIMIT 1`,
            [gid]
          );
          let gTopName = 'None';
          let gTopCnt = 0;
          if (gTop.rows.length > 0) {
            gTopCnt = parseInt(gTop.rows[0].cnt, 10);
            const uRow = await pool.query('SELECT username, first_name, last_name FROM users WHERE telegram_id = $1', [gTop.rows[0].inviter_telegram_id]);
            if (uRow.rows.length > 0) {
              gTopName = getUserName(uRow.rows[0]);
            }
          }

          const gToday = await pool.query(
            'SELECT COUNT(*) AS cnt FROM member_additions WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE',
            [gid, todayStart]
          );
          const gTodayCnt = parseInt(gToday.rows[0].cnt, 10) || 0;

          const gWeek = await pool.query(
            'SELECT COUNT(*) AS cnt FROM member_additions WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE',
            [gid, weekStart]
          );
          const gWeekCnt = parseInt(gWeek.rows[0].cnt, 10) || 0;

          const gMonth = await pool.query(
            'SELECT COUNT(*) AS cnt FROM member_additions WHERE group_id = $1 AND added_at >= $2 AND is_valid = TRUE',
            [gid, monthStart]
          );
          const gMonthCnt = parseInt(gMonth.rows[0].cnt, 10) || 0;

          text = '🇪🇹 *ETHIBOOTH | GROUP DASHBOARD*\n\n';
          text += '👋 Welcome, Group Creator!\n\n';
          text += '👥 Group: ' + escapeMd(g.title) + '\n';
          text += '➕ Members Added: ' + gAdded + '\n';
          text += '🎯 Add Target: ' + gTargetVal + '\n';
          text += '🏆 Top Contributor: ' + escapeMd(gTopName) + ' (' + gTopCnt + ')\n';
          text += '📅 Today: ' + gTodayCnt + ' | Week: ' + gWeekCnt + ' | Month: ' + gMonthCnt + '\n\n';
          text += '🌍 *Total Groups Using EthioBoost:* ' + totalGroupsGlobal + '\n\n';

          dashboardKeyboard = {
            inline_keyboard: [
              [{ text: '🔄 Refresh Dashboard', callback_data: 'menu_dashboard' }],
              [{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]
            ]
          };
        } else {
          // Multiple groups - show summary list
          text = '🇪🇹 *ETHIBOOTH | GROUP DASHBOARD*\n\n';
          text += '👋 Welcome, Group Creator!\n\n';
          text += '👥 Your Groups (' + totalGroups + '):\n\n';
          for (const g of adminGroups.slice(0, 5)) {
            const gid = g.id;
            const gCount = await pool.query(
              'SELECT COUNT(*) AS cnt FROM member_additions WHERE group_id = $1 AND is_valid = TRUE',
              [gid]
            );
            const gAdded = parseInt(gCount.rows[0].cnt, 10) || 0;
            const gTarget = await pool.query(
              'SELECT target_additions FROM group_settings WHERE group_id = $1',
              [gid]
            );
            const gTargetVal = gTarget.rows.length > 0 ? gTarget.rows[0].target_additions : 0;
            text += '👥 ' + escapeMd(g.title) + ': ' + gAdded + ' members (target: ' + gTargetVal + ')\n';
          }
          if (totalGroups > 5) {
            text += '... and ' + (totalGroups - 5) + ' more group(s)\n';
          }
          text += '\n🌍 *Total Groups Using EthioBoost:* ' + totalGroupsGlobal + '\n\n';

          dashboardKeyboard = {
            inline_keyboard: [
              [{ text: '🔄 Refresh Dashboard', callback_data: 'menu_dashboard' }],
              [{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]
            ]
          };
        }

        dashboardText = text;
      }

      dashboardKeyboard = dashboardKeyboard || {
        inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]]
      };

    } catch (buildErr) {
      console.error('dashboard build error:', buildErr.message);
      dashboardText = '⚠️ Error loading dashboard. Please try again.';
      dashboardKeyboard = {
        inline_keyboard: [[{ text: '🔄 Retry', callback_data: 'menu_dashboard' }]]
      };
    }

    try {
      await ctx.editMessageText(dashboardText, {
        parse_mode: 'Markdown',
        reply_markup: dashboardKeyboard
      });
    } catch (editErr) {
      console.error('dashboard edit error:', editErr.message);
      try {
        await ctx.editMessageText(dashboardText.replace(/[*_`]/g, ''), {
          reply_markup: dashboardKeyboard
        });
      } catch (editErr2) {
        console.error('dashboard fallback error:', editErr2.message);
        await ctx.answerCbQuery('Error loading dashboard. Please try again.');
      }
    }
    return;
  }

  if (data === 'menu_leaderboard') {
    const adminGroups = await getUserAdminGroups(userId);
    const groupIds = adminGroups.map((g) => g.id);
    let rows = [];
    if (groupIds.length > 0) {
      const result = await pool.query(
        `SELECT ma.inviter_telegram_id AS uid, COUNT(*) AS cnt,
          MAX(u.username) AS username, MAX(u.first_name) AS first_name, MAX(u.last_name) AS last_name
         FROM member_additions ma
         LEFT JOIN users u ON u.telegram_id = ma.inviter_telegram_id
         WHERE ma.group_id = ANY($1) AND ma.is_valid = TRUE
           AND ma.inviter_telegram_id <> ma.added_member_telegram_id
         GROUP BY ma.inviter_telegram_id
         ORDER BY cnt DESC, ma.inviter_telegram_id ASC
         LIMIT 50`,
        [groupIds]
      );
      rows = result.rows.map((row) => ({ ...row, cnt: parseInt(row.cnt, 10) || 0 }));
    }

    let text = '🏆 *FULL LEADERBOARD - ALL MANAGED GROUPS*\n\n';
    text += 'Top 50 contributors across your groups:\n\n';
    if (rows.length === 0) {
      text += 'No invitation records yet.';
    } else {
      const medals = ['🥇', '🥈', '🥉'];
      rows.forEach((row, i) => {
        let name = row.username ? '@' + row.username
          : ((row.first_name || '') + ' ' + (row.last_name || '')).trim() || ('User ' + row.uid);
        const rank = i < 3 ? medals[i] : (i + 1) + '.';
        text += rank + ' ' + name + ' — ' + row.cnt + '\n';
      });
    }

    await ctx.editMessageText(text, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔄 Refresh Leaderboard', callback_data: 'menu_leaderboard' }],
          [{ text: '⬅️ Back to Dashboard', callback_data: 'menu_dashboard' }]
        ]
      }
    });
    return;
  }

  if (data === 'menu_owner_dashboard') {
    if (!isSuperAdmin(userId)) {
      await ctx.answerCbQuery('⛔ Owner-only command.');
      return;
    }
    try {
      const gResult = await pool.query('SELECT COUNT(*) AS cnt FROM groups');
      const totalGroups = parseInt(gResult.rows[0].cnt, 10) || 0;
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const activeResult = await pool.query(
        'SELECT COUNT(DISTINCT group_id) AS cnt FROM activity_logs WHERE created_at >= $1',
        [thirtyDaysAgo]
      );
      const activeGroups = parseInt(activeResult.rows[0].cnt, 10) || 0;
      const cResult = await pool.query(
        'SELECT COUNT(DISTINCT inviter_telegram_id) AS cnt FROM member_additions WHERE is_valid = TRUE'
      );
      const totalContributors = parseInt(cResult.rows[0].cnt, 10) || 0;
      const mResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM member_additions WHERE is_valid = TRUE'
      );
      const totalMembersAdded = parseInt(mResult.rows[0].cnt, 10) || 0;
      const todayStart = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
      const gtResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM groups WHERE created_at >= $1',
        [todayStart]
      );
      const groupsToday = parseInt(gtResult.rows[0].cnt, 10) || 0;
      const monthStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const gmResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM groups WHERE created_at >= $1',
        [monthStart]
      );
      const groupsThisMonth = parseInt(gmResult.rows[0].cnt, 10) || 0;
      const mtResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM member_additions WHERE added_at >= $1 AND is_valid = TRUE',
        [todayStart]
      );
      const membersAddedToday = parseInt(mtResult.rows[0].cnt, 10) || 0;
      let botStatus = '🟢 Online';
      try { await bot.telegram.getMe(); } catch (e) { botStatus = '🔴 Offline: ' + e.message; }
      let databaseStatus = '🟢 Connected';
      const text = '🇪🇹 *ETHIBOOST – OWNER DASHBOARD*\n\n'
        + '👑 Welcome, Owner!\n\n'
        + '📊 *PLATFORM OVERVIEW* (all ' + totalGroups + ' group(s) platform-wide)\n\n'
        + '👥 Total Registered Groups: ' + totalGroups + '\n'
        + '🟢 Active Groups: ' + activeGroups + '\n'
        + '👤 Total Unique Contributors: ' + totalContributors + '\n'
        + '➕ Total Members Added: ' + totalMembersAdded + '\n\n'
        + '📈 *RECENT ACTIVITY*\n\n'
        + '🆕 Groups Registered Today: ' + groupsToday + '\n'
        + '📅 Groups Registered This Month: ' + groupsThisMonth + '\n'
        + '➕ Members Added Today: ' + membersAddedToday + '\n\n'
        + '⚙️ *SYSTEM STATUS*\n\n'
        + '🤖 Bot Status: ' + botStatus + '\n'
        + '🗄 Database Status: ' + databaseStatus;
      await ctx.editMessageText(text, {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔄 Refresh Dashboard', callback_data: 'menu_owner_dashboard' }],
            [{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]
          ]
        }
      });
    } catch (e) {
      console.error('owner dashboard error:', e.message);
      await ctx.answerCbQuery('Error loading owner dashboard: ' + e.message);
    }
    return;
  }

  if (data === 'menu_leaderboard') {
    const adminGroups = await getUserAdminGroups(userId);
    const groupIds = adminGroups.map((g) => g.id);
    let rows = [];
    if (groupIds.length > 0) {
      const result = await pool.query(
        `SELECT ma.inviter_telegram_id AS uid, COUNT(*) AS cnt,
          MAX(u.username) AS username, MAX(u.first_name) AS first_name, MAX(u.last_name) AS last_name
         FROM member_additions ma
         LEFT JOIN users u ON u.telegram_id = ma.inviter_telegram_id
         WHERE ma.group_id = ANY($1) AND ma.is_valid = TRUE
           AND ma.inviter_telegram_id <> ma.added_member_telegram_id
         GROUP BY ma.inviter_telegram_id
         ORDER BY cnt DESC, ma.inviter_telegram_id ASC
         LIMIT 50`,
        [groupIds]
      );
      rows = result.rows.map((row) => ({ ...row, cnt: parseInt(row.cnt, 10) || 0 }));
    }

    let text = '🏆 *FULL LEADERBOARD - ALL MANAGED GROUPS*\n\n';
    text += 'Top 50 contributors across your groups:\n\n';
    if (rows.length === 0) {
      text += 'No invitation records yet.';
    } else {
      const medals = ['🥇', '🥈', '🥉'];
      rows.forEach((row, i) => {
        let name = row.username ? '@' + row.username
          : ((row.first_name || '') + ' ' + (row.last_name || '')).trim() || ('User ' + row.uid);
        const rank = i < 3 ? medals[i] : (i + 1) + '.';
        text += rank + ' ' + name + ' — ' + row.cnt + '\n';
      });
    }

    await ctx.editMessageText(text, {
      parse_mode: 'Markdown',
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔄 Refresh Leaderboard', callback_data: 'menu_leaderboard' }],
          [{ text: '⬅️ Back to Dashboard', callback_data: 'menu_dashboard' }]
        ]
      }
    });
    return;
  }

  if (data === 'menu_owner_dashboard') {
    if (!isSuperAdmin(userId)) {
      await ctx.answerCbQuery('⛔ Owner-only command.');
      return;
    }
    try {
      const gResult = await pool.query('SELECT COUNT(*) AS cnt FROM groups');
      const totalGroups = parseInt(gResult.rows[0].cnt, 10) || 0;
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const activeResult = await pool.query(
        'SELECT COUNT(DISTINCT group_id) AS cnt FROM activity_logs WHERE created_at >= $1',
        [thirtyDaysAgo]
      );
      const activeGroups = parseInt(activeResult.rows[0].cnt, 10) || 0;
      const cResult = await pool.query(
        'SELECT COUNT(DISTINCT inviter_telegram_id) AS cnt FROM member_additions WHERE is_valid = TRUE'
      );
      const totalContributors = parseInt(cResult.rows[0].cnt, 10) || 0;
      const mResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM member_additions WHERE is_valid = TRUE'
      );
      const totalMembersAdded = parseInt(mResult.rows[0].cnt, 10) || 0;
      const todayStart = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
      const gtResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM groups WHERE created_at >= $1',
        [todayStart]
      );
      const groupsToday = parseInt(gtResult.rows[0].cnt, 10) || 0;
      const monthStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const gmResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM groups WHERE created_at >= $1',
        [monthStart]
      );
      const groupsThisMonth = parseInt(gmResult.rows[0].cnt, 10) || 0;
      const mtResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM member_additions WHERE added_at >= $1 AND is_valid = TRUE',
        [todayStart]
      );
      const membersAddedToday = parseInt(mtResult.rows[0].cnt, 10) || 0;
      let botStatus = '🟢 Online';
      try { await bot.telegram.getMe(); } catch (e) { botStatus = '🔴 Offline'; }
      let databaseStatus = '🟢 Connected';
      const text = '🇪🇹 *ETHIBOOST – OWNER DASHBOARD*\n\n'
        + '👑 Welcome, Owner!\n\n'
        + '📊 *PLATFORM OVERVIEW* (all ' + totalGroups + ' group(s) platform-wide)*\n\n'
        + '👥 Total Registered Groups: ' + totalGroups + '\n'
        + '🟢 Active Groups: ' + activeGroups + '\n'
        + '👤 Total Unique Contributors: ' + totalContributors + '\n'
        + '➕ Total Members Added: ' + totalMembersAdded + '\n\n'
        + '📈 *RECENT ACTIVITY*\n\n'
        + '🆕 Groups Registered Today: ' + groupsToday + '\n'
        + '📅 Groups Registered This Month: ' + groupsThisMonth + '\n'
        + '➕ Members Added Today: ' + membersAddedToday + '\n\n'
        + '⚙️ *SYSTEM STATUS*\n\n'
        + '🤖 Bot Status: ' + botStatus + '\n'
        + '🗄 Database Status: ' + databaseStatus;
      await ctx.editMessageText(text, {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔄 Refresh Dashboard', callback_data: 'menu_owner_dashboard' }],
            [{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]
          ]
        }
      });
    } catch (e) {
      console.error('owner dashboard error:', e.message);
      await ctx.answerCbQuery('Error loading owner dashboard.');
    }
    return;
  }

  if (data === 'menu_addgroup') {
    await ctx.editMessageText('➕ *Add Another Group*\n\nAdd @EthiboostBot to a new group and make it administrator to manage it here.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_help') {
    await ctx.editMessageText('ℹ️ *Help & Instructions*\n\n1. Add @EthiboostBot to your group\n2. Make it administrator\n3. Use /groups in DM to configure\n4. Select a group to manage settings\n\nNeed help? Contact @EthiotechsBot', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_next') {
    await ctx.editMessageText('🇪🇹 *EthiBoost | GROUP CONTROL CENTER*\n\n👋 *Welcome, Admin!*\n\nManage and configure your Telegram communities from one place.\n\n👇 *SELECT A GROUP TO MANAGE:*\n\nMore features coming soon.', {
      parse_mode: 'Markdown',
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Back to Main Menu', callback_data: 'menu_main' }]] }
    });
    return;
  }

  // Owner dashboard refresh
  if (data === 'owner_refresh') {
    if (!isSuperAdmin(ctx.from.id)) {
      await ctx.answerCbQuery('⛔ Owner-only command.');
      return;
    }
    try {
      const gResult = await pool.query('SELECT COUNT(*) AS cnt FROM groups');
      const totalGroups = parseInt(gResult.rows[0].cnt, 10) || 0;
      const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const activeResult = await pool.query(
        'SELECT COUNT(DISTINCT group_id) AS cnt FROM activity_logs WHERE created_at >= $1',
        [thirtyDaysAgo]
      );
      const activeGroups = parseInt(activeResult.rows[0].cnt, 10) || 0;
      const cResult = await pool.query(
        'SELECT COUNT(DISTINCT inviter_telegram_id) AS cnt FROM member_additions WHERE is_valid = TRUE'
      );
      const totalContributors = parseInt(cResult.rows[0].cnt, 10) || 0;
      const mResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM member_additions WHERE is_valid = TRUE'
      );
      const totalMembersAdded = parseInt(mResult.rows[0].cnt, 10) || 0;
      const todayStart = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
      const gtResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM groups WHERE created_at >= $1',
        [todayStart]
      );
      const groupsToday = parseInt(gtResult.rows[0].cnt, 10) || 0;
      const monthStart = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const gmResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM groups WHERE created_at >= $1',
        [monthStart]
      );
      const groupsThisMonth = parseInt(gmResult.rows[0].cnt, 10) || 0;
      const mtResult = await pool.query(
        'SELECT COUNT(*) AS cnt FROM member_additions WHERE added_at >= $1 AND is_valid = TRUE',
        [todayStart]
      );
      const membersAddedToday = parseInt(mtResult.rows[0].cnt, 10) || 0;
      let botStatus = '🟢 Online';
      try { await bot.telegram.getMe(); } catch (e) { botStatus = '🔴 Offline'; }
      let databaseStatus = '🟢 Connected';
      const text = '🇪🇹 *ETHIBOOST – OWNER DASHBOARD*\n\n'
        + '👑 Welcome, Owner!\n\n'
        + '📊 *PLATFORM OVERVIEW*\n\n'
        + '👥 Total Registered Groups: ' + totalGroups + '\n'
        + '🟢 Active Groups: ' + activeGroups + '\n'
        + '👤 Total Unique Contributors: ' + totalContributors + '\n'
        + '➕ Total Members Added: ' + totalMembersAdded + '\n\n'
        + '📈 *RECENT ACTIVITY*\n\n'
        + '🆕 Groups Registered Today: ' + groupsToday + '\n'
        + '📅 Groups Registered This Month: ' + groupsThisMonth + '\n'
        + '➕ Members Added Today: ' + membersAddedToday + '\n\n'
        + '⚙️ *SYSTEM STATUS*\n\n'
        + '🤖 Bot Status: ' + botStatus + '\n'
        + '🗄 Database Status: ' + databaseStatus;
      await ctx.editMessageText(text, {
        parse_mode: 'Markdown',
        reply_markup: {
          inline_keyboard: [
            [{ text: '🔄 Refresh Dashboard', callback_data: 'owner_refresh' }]
          ]
        }
      });
    } catch (e) {
      await ctx.answerCbQuery('Error refreshing: ' + e.message);
    }
    return;
  }

  // Unknown callback
  await ctx.answerCbQuery('Unknown callback: ' + data);
  } catch (e) {
    console.log('callback handler error:', e.message);
    try { await ctx.answerCbQuery('Error: ' + e.message); } catch (e2) {}
  }
});

// ============================================================================
// Rate Limiter
// ============================================================================

const rateLimitMap = new Map();

// Member Booster notification cooldown: 30 seconds per user per group
const boosterNotifyCooldown = new Map();
function boosterNotifyAllowed(gid, uid, cooldownMs = 30000) {
  const key = gid + ':' + uid;
  const now = Date.now();
  const last = boosterNotifyCooldown.get(key);
  if (last !== undefined && now - last < cooldownMs) return false;
  boosterNotifyCooldown.set(key, now);
  return true;
}

function checkRateLimit(uid, max = 20, windowMs = 60000) {
  const now = Date.now();
  const key = String(uid);
  if (!rateLimitMap.has(key)) rateLimitMap.set(key, []);
  const ts = rateLimitMap.get(key);
  const valid = ts.filter(t => now - t < windowMs);
  rateLimitMap.set(key, valid);
  if (valid.length >= max) return false;
  valid.push(now);
  rateLimitMap.set(key, valid);
  return true;
}

// ============================================================================
// Message Handlers
// ============================================================================

bot.on('new_chat_members', async (ctx) => {
  try {
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    await upsertUser(ctx.from);
    await ensureGroup(ctx.chat);
    const g = await ensureGroup(ctx.chat);
    const s = await getGroupSettings(g.id);
    const target = s ? s.target_additions : 5;
    const newMembers = ctx.message.new_chat_members || [];

    // Join message / Add user message locks - delete the service message
    if (newMembers.length > 0) {
      const svcLocks = await getAllLocks(g.id);
      const svcMap = {};
      svcLocks.forEach(l => { svcMap[l.lock_type] = l.is_locked; });
      const isSelfJoin = ctx.from && newMembers.length > 0 && ctx.from.id === newMembers[0].id;
      if ((isSelfJoin && svcMap['join_message']) || (!isSelfJoin && svcMap['add_user'])) {
        try { await ctx.deleteMessage(); } catch (e) {}
        await logActivity(g.id, ctx.from.id, isSelfJoin ? 'lock_join_message' : 'lock_add_user', 'Deleted join/add service message');
      }
    }
    const adder = ctx.from;
    for (const member of newMembers) {
      if (member.is_bot) continue;
      await upsertUser(member);
      const isSelfJoin = adder && adder.id === member.id;
      const isBotAdd = adder && adder.is_bot;
      const isUnattributed = isSelfJoin || isBotAdd || !adder;
      const existingVerification = await pool.query('SELECT * FROM verifications WHERE group_id = $1 AND user_telegram_id = $2', [g.id, member.id]);
      const alreadyMember = existingVerification.rows.length > 0;
      // Never count a member who was already counted before (left and rejoined, etc.)
      const prevAdd = await pool.query('SELECT 1 FROM member_additions WHERE group_id = $1 AND added_member_telegram_id = $2 LIMIT 1', [g.id, member.id]);
      const previouslyCounted = prevAdd.rows.length > 0;
      let counted = false;
      if (!isUnattributed && !alreadyMember && !previouslyCounted && adder && !adder.is_bot) {
        counted = await recordMemberAddition(g.id, adder.id, member.id, 'new_chat_members');
      }
      await ensureVerification(g.id, member.id);

      // The new member's own requirement (personal override or group default)
      const memberReq = await getForceAddRequirement(g.id, member.id, s);
      const memberExempt = await isExempt(g.id, member.id);

      // Progress feedback to the person who added them
      if (counted && adder && !adder.is_bot) {
        const ac = await getAdditionCount(g.id, adder.id);
        const adderReq = await getForceAddRequirement(g.id, adder.id, s);
        const done = adderReq <= 0 || ac >= adderReq;
        await setAdditionsCompleted(g.id, adder.id, done);
        if (done) await liftUserRestriction(g.id, adder.id);
        try {
          const remaining = Math.max(0, adderReq - ac);
          await ctx.telegram.sendMessage(adder.id, 'Great! You directly added ' + (member.first_name || 'someone') + '. Progress: ' + ac + '/' + adderReq + '. Remaining: ' + remaining + '.');
        } catch (e) {}
      }

      if (memberExempt) {
        await setVerified(g.id, member.id, true);
        await setAdditionsCompleted(g.id, member.id, true);
        // No welcome DM on join - notification sent only when user tries to chat
      } else if (memberReq <= 0) {
        // Force-add requirement disabled for this member - no restriction
        await setAdditionsCompleted(g.id, member.id, true);
        // No welcome DM on join - notification sent only when user tries to chat
      } else {
        const currentCount = await getAdditionCount(g.id, member.id);
        if (currentCount >= memberReq) {
          // Already met the requirement (e.g. rejoining member with history)
          await setAdditionsCompleted(g.id, member.id, true);
          // No welcome DM on join - notification sent only when user tries to chat
        } else {
          await restrictUserNow(g.id, member.id);
          await setAdditionsCompleted(g.id, member.id, false);
          const remaining = Math.max(0, memberReq - currentCount);
          // No welcome DM on join - notification sent only when user tries to chat
        }
      }
      await logActivity(g.id, adder ? adder.id : null, 'new_member_join', 'New member ' + member.id + ' joined, counted=' + counted);
    }
  } catch (err) { console.error('new_chat_members error:', err.message); }
});

bot.on('left_chat_member', async (ctx) => {
  try {
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    await ensureGroup(ctx.chat);
    const leftMember = ctx.message.left_chat_member;
    if (leftMember && !leftMember.is_bot) {
      const g2 = await ensureGroup(ctx.chat);
      const leftLocks = await getAllLocks(g2.id);
      const leftMap = {};
      leftLocks.forEach(l => { leftMap[l.lock_type] = l.is_locked; });
      if (leftMap['user_left']) {
        try { await ctx.deleteMessage(); } catch (e) {}
        await logActivity(g2.id, leftMember.id, 'lock_user_left', 'Deleted user-left service message');
        return;
      }
      await logActivity(g2.id, leftMember.id, 'member_left', 'Member ' + leftMember.id + ' left');
    }
  } catch (err) { console.error('left_chat_member error:', err.message); }
});

bot.on('text', async (ctx) => {
  try {
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    await upsertUser(ctx.from);
    await ensureGroup(ctx.chat);
    const g = await ensureGroup(ctx.chat);
    const s = await getGroupSettings(g.id);
    // Lazy cleanup: delete expired booster notifications (>60s old) for this group
    await cleanupExpiredBoosterNotifications(g.id);
    const now = new Date();
    const isAdmin = await isAdminCheck(ctx.from.id, g.telegram_id);
    const isSuper = isSuperAdmin(ctx.from.id);

    // EthiBoost commands (admin ops checked inside)
    if (ctx.message.text && /^[#@]/.test(ctx.message.text.trim())) {
      const handled = await handleMemberBoosterCommand(ctx, g, s, isAdmin || isSuper);
      if (handled) return;
    }

    if (isAdmin || isSuper) return;
    const memberExempt = await isExempt(g.id, ctx.from.id);
    if (memberExempt) return;

    // Cleanup expired exceptions
    await cleanupExpiredExceptions();

    // Auto-silent mode scheduling check
    const autoSilentRow = await pool.query('SELECT * FROM auto_silent WHERE group_id = $1 AND is_enabled = TRUE', [g.id]);
    if (autoSilentRow.rows.length > 0) {
      const as = autoSilentRow.rows[0];
      try {
        const tzIntl = new Intl.DateTimeFormat('en-US', { timeZone: as.time_zone || 'UTC', hour: '2-digit', minute: '2-digit' });
        const parts = tzIntl.formatToParts(now);
        let hour = 0, minute = 0;
        parts.forEach(p => { if (p.type === 'hour') hour = parseInt(p.value, 10); if (p.type === 'minute') minute = parseInt(p.value, 10); });
        const nowMinutes = hour * 60 + minute;
        const startParts = (as.start_time || '00:00').split(':');
        const endParts = (as.end_time || '23:59').split(':');
        const startMinutes = parseInt(startParts[0], 10) * 60 + parseInt(startParts[1], 10);
        const endMinutes = parseInt(endParts[0], 10) * 60 + parseInt(endParts[1], 10);
        let inWindow = false;
        if (startMinutes <= endMinutes) {
          inWindow = nowMinutes >= startMinutes && nowMinutes <= endMinutes;
        } else {
          inWindow = nowMinutes >= startMinutes || nowMinutes <= endMinutes;
        }
        if (inWindow) {
          try { await ctx.deleteMessage(); } catch (e) {}
          await logActivity(g.id, ctx.from.id, 'auto_silent', 'Deleted during auto-silent window');
          return;
        }
      } catch (e) {}
    }

    // Flood detection
    const floodLimit = s ? s.flood_limit : 0;
    if (floodLimit > 0) {
      const nowMs = Date.now();
      const userMsgTimes = rateLimitMap.get(String(ctx.from.id)) || [];
      const recentMsgs = userMsgTimes.filter(t => nowMs - t < 60000);
      if (recentMsgs.length >= floodLimit) {
        try { await ctx.deleteMessage(); } catch (e) {}
        await logActivity(g.id, ctx.from.id, 'flood', 'Deleted flood message');
        return;
      }
    }

    if (!checkRateLimit(ctx.from.id, 20, 60000)) {
      try { await ctx.deleteMessage(); } catch (e) {}
      return;
    }

    const locks = await getAllLocks(g.id);
    const lockMap = {};
    locks.forEach(l => { lockMap[l.lock_type] = l.is_locked; });

    // Bot lock - delete messages from bots
    if (lockMap['bot'] && ctx.from.is_bot) {
      try { await ctx.deleteMessage(); } catch (e) {}
      await logActivity(g.id, ctx.from.id, 'lock_bot', 'Deleted bot message');
      return;
    }

    // Check timed exceptions per lock type
    const userExceptions = await getExceptions(g.id);
    const userExceptionMap = {};
    userExceptions.forEach(e => {
      if (e.user_telegram_id === ctx.from.id) {
        userExceptionMap[e.restriction_type] = true;
      }
    });

    const silentMode = await getSilentMode(g.id);
    if (silentMode && silentMode.is_active && !userExceptionMap['silent']) {
      try { await ctx.deleteMessage(); } catch (e) {}
      await logActivity(g.id, ctx.from.id, 'silent_mode', 'Deleted during silent mode');
      return;
    }

    // Repetitive message detection
    const repSettings = await getRepetitiveSettings(g.id);
    if (repSettings && repSettings.enabled && ctx.message.text) {
      const repKey = 'rep:' + g.id + ':' + ctx.from.id;
      if (!rateLimitMap.has(repKey)) rateLimitMap.set(repKey, []);
      const repTimes = rateLimitMap.get(repKey);
      const nowMs2 = Date.now();
      const recentRep = repTimes.filter(t => nowMs2 - t < (repSettings.time_window_seconds || 60) * 1000);
      if (recentRep.length >= (repSettings.message_limit || 5)) {
        try { await ctx.deleteMessage(); } catch (e) {}
        await logActivity(g.id, ctx.from.id, 'repetitive', 'Deleted repetitive message');
        return;
      }
      recentRep.push(nowMs2);
      rateLimitMap.set(repKey, recentRep);
    }

    // Content type locks (skip if user has exception for this type)
    const checkLock = (type) => lockMap[type] && !userExceptionMap[type];
    if (ctx.message.document && checkLock('file')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_file', 'Deleted file'); return; }
    if (ctx.message.contact && checkLock('contact')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_contact', 'Deleted contact'); return; }
    if (ctx.message.game && checkLock('game')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_game', 'Deleted game'); return; }
    if (ctx.message.location && checkLock('location')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_location', 'Deleted location'); return; }
    if (ctx.message.sticker && checkLock('sticker')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_sticker', 'Deleted sticker'); return; }
    if (ctx.message.animation && checkLock('gif')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_gif', 'Deleted gif'); return; }
    if (ctx.message.forward_from && checkLock('forward')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_forward', 'Deleted forward'); return; }
    if (ctx.message.text && checkLock('link')) {
      if (/(https?:\/\/|t\.me\/|telegram\.me\/)/i.test(ctx.message.text)) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_link', 'Deleted link'); return; }
    }
    if (ctx.message.text && checkLock('site')) {
      if (/\.(com|org|net|io|me|xyz|site|online|web)/i.test(ctx.message.text)) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_site', 'Deleted site'); return; }
    }
    if (ctx.message.text && checkLock('at')) {
      if (/@\w+/i.test(ctx.message.text)) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_at', 'Deleted @mention'); return; }
    }
    if (ctx.message.text && checkLock('rtl')) {
      if (/[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/.test(ctx.message.text)) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_rtl', 'Deleted right-to-left text'); return; }
    }
    if (ctx.message.poll && checkLock('poll')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_poll', 'Deleted poll'); return; }

    // Text control limits
    const tc = await getTextControl(g.id);
    if (tc && ctx.message.text) {
      const text = ctx.message.text;
      if (tc.max_text_length > 0 && text.length > tc.max_text_length) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_max_text', 'Deleted max text'); return; }
      if (tc.min_text_length > 0 && text.length < tc.min_text_length) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_min_text', 'Deleted min text'); return; }
      const wc = text.split(/\s+/).filter(w => w.length > 0).length;
      if (tc.max_word_count > 0 && wc > tc.max_word_count) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_max_words', 'Deleted max words'); return; }
      if (tc.min_word_count > 0 && wc < tc.min_word_count) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_min_words', 'Deleted min words'); return; }
      const ec = (text.match(/\p{Emoji}/gu) || []).length;
      if (tc.max_emoji_count > 0 && ec > tc.max_emoji_count) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_max_emoji', 'Deleted max emoji'); return; }
    }

    // Filter check
    if (ctx.message.text) {
      const filters = await getFilters(g.id);
      for (const f of filters) {
        if (ctx.message.text.toLowerCase().includes(f.filter_value.toLowerCase())) {
          try { await ctx.deleteMessage(); } catch (e) {}
          await logActivity(g.id, ctx.from.id, 'lock_filter', 'Deleted filtered word: ' + f.filter_value);
          return;
        }
      }
    }

    // Smart answer check
    if (ctx.message.text) {
      const answers = await getSmartAnswers(g.id);
      for (const a of answers) {
        if (ctx.message.text.toLowerCase().includes(a.trigger_text.toLowerCase())) {
          try { await ctx.reply(a.response_text); } catch (e) {}
          break;
        }
      }
    }

        const complete = await isVerificationComplete(g.id, ctx.from.id);
    if (!complete) {
      const mb = await getMemberBooster(g.id);
      const target = await getForceAddRequirement(g.id, ctx.from.id, s);
      const v = await getVerification(g.id, ctx.from.id);
      const count = await getAdditionCount(g.id, ctx.from.id);
      console.log('Member Booster debug:', 'gid=' + g.id, 'uid=' + ctx.from.id, 'mb.is_active=' + (mb ? mb.is_active : null), 'target=' + target, 'count=' + count, 'complete=' + complete, 'verified=' + (v ? v.restricted : null));
      // Only enforce Member Booster restriction when booster is active and requirement > 0
      if (mb && mb.is_active && target > 0) {
        let deleted = false;
        try {
          await ctx.deleteMessage();
          deleted = true;
        } catch (delErr) {
          console.error('Member Booster: deleteMessage failed for group ' + g.id + ' user ' + ctx.from.id + ':', delErr.message);
          // Fallback: try direct Telegram API call
          try {
            await ctx.telegram.deleteMessage(g.telegram_id, ctx.message.message_id);
            deleted = true;
          } catch (delErr2) {
            console.error('Member Booster: fallback deleteMessage also failed:', delErr2.message);
          }
        }
        if (!deleted) {
          console.error('Member Booster: could not delete message - ensure bot has can_delete_messages admin permission');
        }
        const current = await getAdditionCount(g.id, ctx.from.id);
        const remain = Math.max(0, target - current);
        const first = ctx.from.first_name || '';
        const last = ctx.from.last_name || '';
        const displayName = (first + ' ' + last).trim() || ('User ' + ctx.from.id);
        const notification = '👋 Hello, ' + displayName + '!\n\n'
          + 'To start sending messages in this group, please invite ' + remain + ' more new members to join our community.\n\n'
          + '📊 Your invitation progress: ' + current + '/' + target + '\n\n'
          + '🇪🇹 Help our community grow! Once you complete the invitation requirement, you can start chatting freely.';
        // Send notification to the group (always notify restricted users)
        let groupNotifyMsgId = null;
        try {
          const sent = await ctx.reply(notification);
          groupNotifyMsgId = sent.message_id;
          // Auto-delete notification after 60 seconds
          setTimeout(async () => {
            try {
              await ctx.telegram.deleteMessage(g.telegram_id, sent.message_id);
            } catch (e) {
              console.error('Member Booster: auto-delete notification failed:', e.message);
            }
          }, 60000);
        } catch (e) {
          try {
            const sent = await ctx.telegram.sendMessage(g.telegram_id, notification);
            groupNotifyMsgId = sent.message_id;
            // Auto-delete notification after 60 seconds
            setTimeout(async () => {
              try {
                await ctx.telegram.deleteMessage(g.telegram_id, sent.message_id);
              } catch (e2) {
                console.error('Member Booster: auto-delete notification failed:', e2.message);
              }
            }, 60000);
          } catch (e2) {
            console.error('Member Booster: could not send notification:', e2.message);
          }
        }
        // Record the group notification for cron-based auto-delete after 60 seconds
        if (groupNotifyMsgId) {
          try {
            await recordBoosterNotification(g.id, groupNotifyMsgId, ctx.from.id);
          } catch (e) {
            console.error('Member Booster: recordBoosterNotification failed:', e.message);
          }
        }
        // Removed DM notification to avoid sending to admin
        // Group notification already informs the restricted user
      }
    }
  } catch (err) { console.error('text handler error:', err.message); }
});

// ============================================================================
// /settarget - Set direct addition target (group only)
// ============================================================================

bot.command('settarget', async (ctx) => {
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
  const isAdmin = await isAdminCheck(ctx.from.id, ctx.chat.id);
  if (!isAdmin && !isSuperAdmin(ctx.from.id)) { await ctx.reply('Admins only.'); return; }
  const args = ctx.message.text.trim().split(/\s+/).slice(1);
  const target = parseInt(args[0], 10);
  if (!target || target < 1) { await ctx.reply('Invalid target number.'); return; }
  const g = await ensureGroup(ctx.chat);
  await setTargetAdditions(g.id, target);
  await ctx.reply('Direct addition target set to ' + target + ' for this group.');
  await logActivity(g.id, ctx.from.id, 'set_target', 'Target set to ' + target);
});

// ============================================================================
// Error Handler
// ============================================================================

bot.catch((err, ctx) => {
  console.error('Bot error:', err.message);
});

// ============================================================================
// Webhook Export
// ============================================================================

module.exports = async (req, res) => {
  try {
    if (req.method === 'POST' && req.body && req.body.update_id) {
      await bot.handleUpdate(req.body);
      return res.status(200).send('OK');
    }
    res.status(200).send('EthiBoost Bot is running');
  } catch (err) {
    console.error('Webhook error:', err.message);
    res.status(500).send('Error: ' + err.message);
  }
};

// Test-only hooks (used by test/booster_test.js, never exposed over HTTP)
module.exports._test = {
  handleMemberBoosterCommand,
  getMemberBoosterGuide,
  getForceAddRequirement,
  setUserCustomMax,
  clearUserCustomMax,
  getTopInviters,
  isVerificationComplete,
  recordMemberAddition,
  getAdditionCount,
  getMemberBooster,
  boosterNotifyAllowed,
  boosterNotifyCooldown,
  isAdminCheck,
  pool,
  recordBoosterNotification,
  getExpiredBoosterNotifications,
  deleteBoosterNotificationRecord
};
