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
  const v = await getVerification(gid, uid);
  if (!v) return false;
  const s = await getGroupSettings(gid);
  const ch = s ? s.channel_verification : false;
  if (ch) return v.additions_completed && v.channels_subscribed;
  return v.additions_completed;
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
    for (const row of r.rows) {
      try {
        const m = await bot.telegram.getChatMember(row.telegram_id, uid);
        if (m.status === 'creator' || m.status === 'administrator') {
          adminGroups.push(row);
        }
      } catch (e) {}
    }
    return adminGroups;
  } catch (e) { return []; }
}

// Resolve group from DM context - supports optional group_id as first arg
async function resolveDMGroup(ctx, rawArgs) {
  if (!ctx.chat || ctx.chat.type !== 'private') {
    await ctx.reply('⚠️ This command only works in direct message with the bot.\nPlease DM @GrandEthioTechsBot to configure your groups.');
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
// /start - Main menu (DM only)
// ============================================================================

bot.command('start', async (ctx) => {
  await upsertUser(ctx.from);
  if (ctx.chat && (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup')) {
    await ensureGroup(ctx.chat);
    await ctx.reply('Grand Ethio Techs Bot has been added to ' + (ctx.chat.title || 'this group') + '! Use /groups in DM to configure.');
  } else {
    const adminGroups = await getUserAdminGroups(ctx.from.id);
    if (adminGroups.length === 0) {
      await ctx.reply('Welcome to Grand Ethio Techs Bot!\n\nYou are not an admin of any groups yet. Add me to a group and make me administrator to get started.');
      return;
    }
    let text = 'GroupBooster\nat your service! Welcome to your group control center.\n\nSelect a group to configure:';
    const keyboard = [];
    for (const g of adminGroups) {
      keyboard.push([{ text: g.title + ' (' + g.telegram_id + ')', callback_data: 'selectgroup:' + g.telegram_id }]);
    }
    keyboard.push([{ text: '🔙 Back', callback_data: 'menu_main' }]);
    await ctx.reply(text, {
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
      await ctx.editMessageText('Welcome to Grand Ethio Techs Bot!\n\nYou are not an admin of any groups yet. Add me to a group and make me administrator to get started.');
      return;
    }
    let text = 'GroupBooster\nat your service! Welcome to your group control center.\n\nSelect a group to configure:';
    const keyboard = [];
    for (const g of adminGroups) {
      keyboard.push([{ text: g.title + ' (' + g.telegram_id + ')', callback_data: 'selectgroup:' + g.telegram_id }]);
    }
    keyboard.push([{ text: '🔙 Back', callback_data: 'menu_main' }]);
    await ctx.editMessageText(text, {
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
    let text = 'GroupBooster\nat your service! Welcome to your group control center, select:\n\n';
    text += 'Group : ' + g.title + '\n';
    text += 'Group ID : ' + g.telegram_id + '\n\n';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '〽️ Member Booster', callback_data: 'menu_booster:' + g.telegram_id }],
          [{ text: '🔒 Locks', callback_data: 'menu_locks:' + g.telegram_id }],
          [{ text: '✂️ Filters', callback_data: 'menu_filters:' + g.telegram_id }],
          [{ text: '⚡ Silence mode', callback_data: 'menu_silence:' + g.telegram_id }],
          [{ text: '📋 List of administrators', callback_data: 'menu_admins:' + g.telegram_id }],
          [{ text: '🌂 Smart answers', callback_data: 'menu_smartanswers:' + g.telegram_id }],
          [{ text: '🔄 Repetitive messages', callback_data: 'menu_repetitive:' + g.telegram_id }],
          [{ text: '📌 Auto pin', callback_data: 'menu_autopin:' + g.telegram_id }],
          [{ text: '🔙 Back', callback_data: 'menu_main' }]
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
    const status = mb && mb.is_active ? '✅ active (All)' : '❌ deactivate (All)';
    const maxVal = mb && mb.max_add ? mb.max_add : 0;
    const dailyVal = mb && mb.daily_limit ? mb.daily_limit : 0;
    const ch1 = mb && mb.channel1 ? mb.channel1 : 'Not set';
    const ch1Status = mb && mb.channel1_enabled ? '✅' : '❌';
    const ch2 = mb && mb.channel2 ? mb.channel2 : 'Not set';
    const ch2Status = mb && mb.channel2_enabled ? '✅' : '❌';
    const boostStatus = mb && mb.forced_boost ? '✅' : '❌';
    const btnStatus = mb && mb.btn_enabled ? '✅' : '❌';
    const hardStatus = mb && mb.hard_mode ? '✅' : '❌';
    const toggleBtn = mb && mb.is_active ? '❌ Deactivate MemberBooster' : '✅ Activate MemberBooster';
    const text = `〽️ Group MemberBooster status:
${status}

🔸 Current Settings:
Force add value: ${maxVal}
Daily limit: ${dailyVal}
Channel 1: ${ch1Status} ${ch1}
Channel 2: ${ch2Status} ${ch2}
Forced boost: ${boostStatus}
Inline button: ${btnStatus}
Hard mode: ${hardStatus}

🔸 What is MemberBooster?
Using this feature, your group users need to add new members to the group or join a channel to send messages, in which case your group members and channel will grow.

To activate this system, send the following command in the group:
!open MemberBooster

🔸 List of commands

▫️ Set custom value for force add

!max 5  -  Sets the value to 5
!max 0  -  A value of 0 will disable force add
!text The desired text  -  Changes the message displayed to the user, use !name instead of the username and !count instead of Number to add [variables: !name, !count, !added and !remain]
!text.channel text  -  for custom force join text settings
!text.daily text  -  set daily alert message
!text 0  -  Do not display warning text
!text 1  -  Display warning text
!daily 1  -  The user's daily value was set to 1
!daily.minute  -  Set daily limit period
!daily.mode  -  Set the daily mode, whether the daily limit of users is reset at 24 or not
!max.mode  -  In the case of forced add, do new members add or all members add

▫️ Forced channel join

Note  -  You must make the bot admin in your channel
!channel 1  -  Enable force join channel
!channel 0  -  Disable force join channel
!channel @YourChannelID  -  Set channel address
!channel2 1  -  Enable force join for second channel
!channel2 0  -  Disable force join for second channel
!channel2 @YourChannelID  -  Set second channel address

▫️ Forced boost

!forced_boost 1  -  Enable forced boost
!forced_boost 0  -  Disable forced boost

▫️ Bot panel

Note  -  This button appears below all MemberBooster messages
!btn 1  -  Enable Inline button
!btn 0  -  Disable Inline button
!btn [Button link]  -  Button link
!btn_text [Button text]  -  Button text

▫️ In response to the message

!remain  -  Shows user information
!free  -  Exempt the user from all robot restrictions
!!free  -  Remove from Exemption
!max  -  Custom force add setting
!!max  -  Revert to default force add setting
!daily  -  Custom daily settings
!!daily  -  Return the user to the daily default
!daily.reset  -  Reset the user's daily limit for the current day
!channel  -  Set custom channel force join
!!channel  -  Return user to the default channel subscription

▫️ Other commands

!memberbooster  -  Robot guide
!top  -  Top 50 users list
!top24  -  Top 50 users list in past 24 hours
!reset.daily  -  Reset amount and daily expiration of users
test123  -  MemberBooster test command
!hard_mode 1  -  1=Active, 0=deactivate

🌱`;
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: toggleBtn, callback_data: 'toggle_booster:' + g.telegram_id }],
          [{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]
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
    await logActivity(g.id, userId, 'toggle_booster', 'MemberBooster ' + (newStatus ? 'activated' : 'deactivated') + ' in ' + g.title);
    // Re-show booster screen
    const mb2 = await getMemberBooster(g.id);
    const status2 = mb2 && mb2.is_active ? '✅ active (All)' : '❌ deactivate (All)';
    const maxVal2 = mb2 && mb2.max_add ? mb2.max_add : 0;
    const dailyVal2 = mb2 && mb2.daily_limit ? mb2.daily_limit : 0;
    const ch1b = mb2 && mb2.channel1 ? mb2.channel1 : 'Not set';
    const ch1Status2 = mb2 && mb2.channel1_enabled ? '✅' : '❌';
    const ch2b = mb2 && mb2.channel2 ? mb2.channel2 : 'Not set';
    const ch2Status2 = mb2 && mb2.channel2_enabled ? '✅' : '❌';
    const boostStatus2 = mb2 && mb2.forced_boost ? '✅' : '❌';
    const btnStatus2 = mb2 && mb2.btn_enabled ? '✅' : '❌';
    const hardStatus2 = mb2 && mb2.hard_mode ? '✅' : '❌';
    const toggleBtn2 = mb2 && mb2.is_active ? '❌ Deactivate MemberBooster' : '✅ Activate MemberBooster';
    const text2 = `〽️ Group MemberBooster status:
${status2}

🔸 Current Settings:
Force add value: ${maxVal2}
Daily limit: ${dailyVal2}
Channel 1: ${ch1Status2} ${ch1b}
Channel 2: ${ch2Status2} ${ch2b}
Forced boost: ${boostStatus2}
Inline button: ${btnStatus2}
Hard mode: ${hardStatus2}

🔸 What is MemberBooster?
Using this feature, your group users need to add new members to the group or join a channel to send messages, in which case your group members and channel will grow.

To activate this system, send the following command in the group:
!open MemberBooster

🔸 List of commands

▫️ Set custom value for force add

!max 5  -  Sets the value to 5
!max 0  -  A value of 0 will disable force add
!text The desired text  -  Changes the message displayed to the user, use !name instead of the username and !count instead of Number to add [variables: !name, !count, !added and !remain]
!text.channel text  -  for custom force join text settings
!text.daily text  -  set daily alert message
!text 0  -  Do not display warning text
!text 1  -  Display warning text
!daily 1  -  The user's daily value was set to 1
!daily.minute  -  Set daily limit period
!daily.mode  -  Set the daily mode, whether the daily limit of users is reset at 24 or not
!max.mode  -  In the case of forced add, do new members add or all members add

▫️ Forced channel join

Note  -  You must make the bot admin in your channel
!channel 1  -  Enable force join channel
!channel 0  -  Disable force join channel
!channel @YourChannelID  -  Set channel address
!channel2 1  -  Enable force join for second channel
!channel2 0  -  Disable force join for second channel
!channel2 @YourChannelID  -  Set second channel address

▫️ Forced boost

!forced_boost 1  -  Enable forced boost
!forced_boost 0  -  Disable forced boost

▫️ Bot panel

Note  -  This button appears below all MemberBooster messages
!btn 1  -  Enable Inline button
!btn 0  -  Disable Inline button
!btn [Button link]  -  Button link
!btn_text [Button text]  -  Button text

▫️ In response to the message

!remain  -  Shows user information
!free  -  Exempt the user from all robot restrictions
!!free  -  Remove from Exemption
!max  -  Custom force add setting
!!max  -  Revert to default force add setting
!daily  -  Custom daily settings
!!daily  -  Return the user to the daily default
!daily.reset  -  Reset the user's daily limit for the current day
!channel  -  Set custom channel force join
!!channel  -  Return user to the default channel subscription

▫️ Other commands

!memberbooster  -  Robot guide
!top  -  Top 50 users list
!top24  -  Top 50 users list in past 24 hours
!reset.daily  -  Reset amount and daily expiration of users
test123  -  MemberBooster test command
!hard_mode 1  -  1=Active, 0=deactivate

🌱`;
    await ctx.editMessageText(text2, {
      reply_markup: {
        inline_keyboard: [
          [{ text: toggleBtn2, callback_data: 'toggle_booster:' + g.telegram_id }],
          [{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]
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
      ['voice','Voice'],['audio','Audio'],['image','Image'],['film','Film'],['file','File'],
      ['contact','Contact'],['game','Game'],['location','Location'],['sticker','Sticker'],
      ['gif','GIF'],['forward','Forwarded'],['link','Link'],['site','Site'],['at','@ mention'],
      ['welcome','Welcome'],['user_left','Left'],['join_message','Join'],['add_user','Add user'],
      ['bot','Bot'],['delete_welcome','Delete welcome'],['warn','Warn'],['apk','APK'],
      ['poll','Poll'],['inline_button','Inline button'],['bot_command','Bot command'],
      ['rtl','RTL'],['ltr','LTR'],['smart_protector','Smart protector'],['captcha','Captcha'],
      ['chat','Chat'],['welcome_date','Welcome date'],['hashtag','Hashtag'],
      ['bot_sound','Bot sound'],['member_booster','MemberBooster'],['emoji','Emoji'],
      ['emoji_counter','Emoji counter'],['pre_filtered','Pre-filtered words'],
      ['pin_channel','Pin from channel'],['new_line','New line'],['flood','Flood'],
      ['spoiler','Spoiler'],['nsfw','NSFW'],['suspicious_ads','Suspicious ads'],
      ['mute_warning','Mute warning'],['message_history','Message history'],
      ['edit_message','Edit message'],['booster_mute_warning','Booster mute warning'],
      ['mute_unadded','Mute unadded'],['story','Story'],['admin','Admin'],
      ['at_admin','@admin']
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
    keyboard.push([{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]);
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
    await logActivity(g.id, userId, 'toggle_lock', 'Toggled ' + lockType + ' to ' + newStatus + ' in ' + g.title);
    // Re-show locks menu with updated status
    const locks = await getAllLocks(g.id);
    const lockMap2 = {};
    locks.forEach(l => { lockMap2[l.lock_type] = l.is_locked; });
    const lockTypes2 = [
      ['voice','Voice'],['audio','Audio'],['image','Image'],['film','Film'],['file','File'],
      ['contact','Contact'],['game','Game'],['location','Location'],['sticker','Sticker'],
      ['gif','GIF'],['forward','Forwarded'],['link','Link'],['site','Site'],['at','@ mention'],
      ['welcome','Welcome'],['user_left','Left'],['join_message','Join'],['add_user','Add user'],
      ['bot','Bot'],['delete_welcome','Delete welcome'],['warn','Warn'],['apk','APK'],
      ['poll','Poll'],['inline_button','Inline button'],['bot_command','Bot command'],
      ['rtl','RTL'],['ltr','LTR'],['smart_protector','Smart protector'],['captcha','Captcha'],
      ['chat','Chat'],['welcome_date','Welcome date'],['hashtag','Hashtag'],
      ['bot_sound','Bot sound'],['member_booster','MemberBooster'],['emoji','Emoji'],
      ['emoji_counter','Emoji counter'],['pre_filtered','Pre-filtered words'],
      ['pin_channel','Pin from channel'],['new_line','New line'],['flood','Flood'],
      ['spoiler','Spoiler'],['nsfw','NSFW'],['suspicious_ads','Suspicious ads'],
      ['mute_warning','Mute warning'],['message_history','Message history'],
      ['edit_message','Edit message'],['booster_mute_warning','Booster mute warning'],
      ['mute_unadded','Mute unadded'],['story','Story'],['admin','Admin'],
      ['at_admin','@admin']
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
    keyboard2.push([{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]);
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
    let text = '✂️ Filters\nGroup: ' + g.title + '\n\n';
    if (filters.length === 0) text += 'No filters configured.';
    else {
      filters.forEach((f, i) => { text += (i + 1) + '. ' + f.filter_value + '\n'; });
    }
    text += '\nUse /filter <group_id> add <word> to add.';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]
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
    let text = '⚡ Silence mode Settings\nGroup: ' + g.title + '\n\n';
    text += 'Status: ' + (silent && silent.is_active ? '🔇 Active' : '🔊 Inactive') + '\n\n';
    text += 'Use /silent <group_id> to toggle.';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]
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
    let text = '📋 List of administrators\nGroup: ' + g.title + '\n\n';
    if (admins.length === 0) text += 'No administrators configured.';
    else {
      admins.forEach((a, i) => { text += (i + 1) + '. User ' + a.user_telegram_id + ' (' + a.role + ')\n'; });
    }
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]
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
    let text = '🌂 Smart answers\nGroup: ' + g.title + '\n\n';
    if (answers.length === 0) text += 'No smart answers configured.';
    else {
      answers.forEach((a, i) => { text += (i + 1) + '. "' + a.trigger_text + '" → "' + a.response_text + '"\n'; });
    }
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]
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
    let text = '🔄 Repetitive messages\nGroup: ' + g.title + '\n\n';
    text += 'Status: ' + (rep && rep.enabled ? '✅ Enabled' : '✖️ Disabled') + '\n';
    text += 'Mode: ' + (rep ? rep.mode : 'copy') + '\n';
    text += 'Limit: ' + (rep ? rep.message_limit : 5) + '\n';
    text += 'Window: ' + (rep ? rep.time_window_seconds : 60) + 's\n\n';
    text += 'Use /repetitive <group_id> enable <mode> <limit> <window>.';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]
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
    let text = '📌 Auto pin\nGroup: ' + g.title + '\n\n';
    text += 'Status: ' + (pin ? '✅ Enabled' : '✖️ Disabled') + '\n';
    if (pin) text += 'Pinned message ID: ' + pin.message_id + '\n';
    await ctx.editMessageText(text, {
      reply_markup: {
        inline_keyboard: [
          [{ text: '🔙 Back', callback_data: 'selectgroup:' + g.telegram_id }]
        ]
      }
    });
    return;
  }

  // Non-group-specific menu handlers
  if (data === 'menu_pro') {
    await ctx.editMessageText('👑 Get the pro version\n\nUpgrade to unlock premium features.\n\nContact @GrandEthioTechsBot for pricing.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_events') {
    await ctx.editMessageText('📋 Events\n\nGroup event logs will appear here.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_settings') {
    await ctx.editMessageText('⚙️ Group settings\n\nSelect a group to configure settings.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_justs') {
    await ctx.editMessageText('📐 Justs\n\nRestriction settings will appear here.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_freeusers') {
    await ctx.editMessageText('📋 List of free users\n\nNo free users configured.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_captcha') {
    await ctx.editMessageText('🤖 I\'m not a robot\n\nCAPTCHA settings will appear here.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_adder') {
    await ctx.editMessageText('🤖 What to do with the robot adder?\n\nRobot adder settings will appear here.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_booster') {
    await ctx.editMessageText('⚡ MemberBooster\n\nMember booster settings will appear here.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_instructions') {
    await ctx.editMessageText('💎 Instructions guide\n\nInstructions will appear here.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
    return;
  }

  if (data === 'menu_next') {
    await ctx.editMessageText('GroupBooster\nat your service! Page 2\n\nMore features coming soon.', {
      reply_markup: { inline_keyboard: [[{ text: '🔙 Back', callback_data: 'menu_main' }]] }
    });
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
    const adder = ctx.from;
    for (const member of newMembers) {
      if (member.is_bot) continue;
      await upsertUser(member);
      const isSelfJoin = adder && adder.id === member.id;
      const isBotAdd = adder && adder.is_bot;
      const isUnattributed = isSelfJoin || isBotAdd || !adder;
      const existingVerification = await pool.query('SELECT * FROM verifications WHERE group_id = $1 AND user_telegram_id = $2', [g.id, member.id]);
      const alreadyMember = existingVerification.rows.length > 0;
      let counted = false;
      if (!isUnattributed && !alreadyMember && adder && !adder.is_bot) {
        counted = await recordMemberAddition(g.id, adder.id, member.id, 'new_chat_members');
      }
      await ensureVerification(g.id, member.id);
      if (counted && adder && !adder.is_bot) {
        const ac = await getAdditionCount(g.id, adder.id);
        const done = ac >= target;
        await setAdditionsCompleted(g.id, adder.id, done);
        try {
          const remaining = Math.max(0, target - ac);
          await ctx.telegram.sendMessage(adder.id, 'Great! You directly added ' + (member.first_name || 'someone') + '. Progress: ' + ac + '/' + target + '. Remaining: ' + remaining + '.');
        } catch (e) {}
      }
      const isExempt = await isExempt(g.id, member.id);
      if (!isExempt) {
        try {
          await ctx.telegram.restrictChatMember(g.telegram_id, member.id, {
            can_send_messages: false, can_send_media_messages: false, can_send_polls: false,
            can_send_other_messages: false, can_add_web_page_previews: false, can_change_info: false,
            can_invite_users: false, can_pin_messages: false
          });
        } catch (e) {}
        const currentCount = await getAdditionCount(g.id, member.id);
        const remaining = Math.max(0, target - currentCount);
        try {
          await ctx.telegram.sendMessage(member.id, 'Welcome ' + (member.first_name || 'there') + '! You are restricted until you directly add ' + target + ' new member(s). Progress: ' + currentCount + '/' + target + '. Remaining: ' + remaining + '.');
        } catch (e) {}
      } else {
        await setVerified(g.id, member.id, true);
        await setAdditionsCompleted(g.id, member.id, true);
        try {
          await ctx.telegram.sendMessage(member.id, 'Welcome ' + (member.first_name || 'there') + '! You are exempt from verification.');
        } catch (e) {}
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
    const now = new Date();
    const isAdmin = await isAdminCheck(ctx.from.id, g.telegram_id);
    if (isAdmin || isSuperAdmin(ctx.from.id)) return;
    const isExempt = await isExempt(g.id, ctx.from.id);
    if (isExempt) return;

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
    if (ctx.message.voice && checkLock('voice')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_voice', 'Deleted voice'); return; }
    if (ctx.message.audio && checkLock('audio')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_audio', 'Deleted audio'); return; }
    if (ctx.message.photo && checkLock('image')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_image', 'Deleted image'); return; }
    if (ctx.message.video && checkLock('film')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_film', 'Deleted video'); return; }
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
    if (ctx.message.text && checkLock('bot_command')) {
      if (ctx.message.entities && ctx.message.entities.some(e => e.type === 'bot_command')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_bot_command', 'Deleted command'); return; }
    }
    if (ctx.message.poll && checkLock('poll')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_poll', 'Deleted poll'); return; }
    if (ctx.message.reply_markup && ctx.message.reply_markup.inline_keyboard && checkLock('inline_button')) { await ctx.deleteMessage(); await logActivity(g.id, ctx.from.id, 'lock_inline_button', 'Deleted inline button'); return; }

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
      try { await ctx.deleteMessage(); } catch (e) {}
      const target = s ? s.target_additions : 5;
      const current = await getAdditionCount(g.id, ctx.from.id);
      try {
        await ctx.telegram.sendMessage(ctx.from.id, 'Verification required. Additions: ' + current + '/' + target + '. Please directly add new members to this group.');
      } catch (e) {
        try { await ctx.reply('Verification required. Additions: ' + current + '/' + target + '.'); } catch (e2) {}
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
    res.status(200).send('Grand Ethio Techs Bot is running');
  } catch (err) {
    console.error('Webhook error:', err.message);
    res.status(500).send('Error: ' + err.message);
  }
};
