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

async function logActivity(gid, uid, action, details) {
  await pool.query(`INSERT INTO activity_logs (group_id, user_telegram_id, action, details, created_at)
    VALUES ($1,$2,$3,$4,CURRENT_TIMESTAMP)`, [gid, uid || null, action, details || null]);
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

// Get groups where the user is an admin (for DM-based configuration)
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

// Helper: resolve group for DM-only commands
// Returns { group, args } or null (and sends error message to user)
async function resolveDMGroup(ctx, args) {
  if (!ctx.chat || ctx.chat.type !== 'private') {
    await ctx.reply('⚠️ This command only works in direct message with the bot.\nPlease DM @GrandEthioTechsBot to configure your groups.');
    return null;
  }
  
  let groupIdArg = null;
  let remainingArgs = args;
  if (args.length > 0) {
    const potentialId = parseInt(args[0], 10);
    if (!isNaN(potentialId) && potentialId < 0) {
      groupIdArg = potentialId;
      remainingArgs = args.slice(1);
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

// /groups - List groups the user administers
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

async function getBotPermissions(gid) {
  try {
    const m = await bot.telegram.getChatMember(gid, bot.options ? (bot.options.bot ? bot.options.bot.id : 0) : 0);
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

// ============================================================================
// DEFINITIONS
// ============================================================================

async function getDefinition(gid, word) {
  const r = await pool.query('SELECT * FROM group_definitions WHERE group_id = $1 AND word = $2', [gid, word]);
  return r.rows[0] || null;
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

async function getDefinitions(gid) {
  const r = await pool.query('SELECT * FROM group_definitions WHERE group_id = $1 ORDER BY word', [gid]);
  return r.rows;
}

// ============================================================================
// TIMED EXCEPTIONS
// ============================================================================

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

// ============================================================================
// REPETITIVE MESSAGE SETTINGS
// ============================================================================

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

// SUPER_ADMIN_IDS defined below

// ============================================================================
// COMMANDS
// ============================================================================

bot.command('start', async (ctx) => {
  await upsertUser(ctx.from);
  if (ctx.chat && (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup')) {
    await ensureGroup(ctx.chat);
    const g = await ensureGroup(ctx.chat);
    await logActivity(g.id, ctx.from.id, 'start', 'Bot started in group');
    await ctx.reply('Grand Ethio Techs Bot has been added to ' + (ctx.chat.title || 'this group') + '! Use /admin to configure.');
  } else {
    await ctx.reply('Grand Ethio Techs Bot Help:\n/start - Start the bot\n/help - Show this help\n/admin - Administrator dashboard\n/stats - Group statistics\n/locks - View locks\n/silent - Toggle silent mode\n/filter - Manage filters\n/smartanswer - Manage smart answers\n/autopin - Auto pin messages\n/autosilent - Auto silent mode\n/textcontrol - Text limits\n/leaderboard - Top members\n/check - Verification status');
  }
});

bot.command('help', async (ctx) => {
  await upsertUser(ctx.from);
  await ctx.reply('Grand Ethio Techs Bot Help:\n/start - Start the bot\n/help - Show this help\n/admin - Administrator dashboard\n/stats - Group statistics\n/locks - View locks\n/silent - Toggle silent mode\n/filter - Manage filters\n/smartanswer - Manage smart answers\n/autopin - Auto pin messages\n/autosilent - Auto silent mode\n/textcontrol - Text limits\n/leaderboard - Top members\n/check - Verification status');
});

bot.command('admin', async (ctx) => {
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) {
    await ctx.reply('Use this command in a group.');
    return;
  }
  const isAdmin = await isAdminCheck(ctx.from.id, ctx.chat.id);
  if (!isAdmin && !isSuperAdmin(ctx.from.id)) {
    await ctx.reply('This command is for administrators only.');
    return;
  }
  const g = await ensureGroup(ctx.chat);
  const s = await getGroupSettings(g.id);
  const locks = await getAllLocks(g.id);
  const silent = await getSilentMode(g.id);
  let text = '🔒 Group Settings Dashboard\n\n';
  text += 'Target additions: ' + (s ? s.target_additions : 5) + '\n';
  text += 'Channel verification: ' + (s && s.channel_verification ? 'Enabled' : 'Disabled') + '\n';
  text += 'Silent mode: ' + (silent && silent.is_active ? '🔇 Active' : '🔊 Off') + '\n';
  if (locks.length > 0) {
    text += '\nActive locks:\n';
    locks.forEach(l => { if (l.is_locked) text += '  ✅ ' + l.lock_type + '\n'; });
  }
  text += '\nUse /locks to view all locks.\nUse /lock <type> to toggle a lock.\nUse /silent to toggle silent mode.';
  await ctx.reply(text);
});

bot.command('stats', async (ctx) => {
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
  const isAdmin = await isAdminCheck(ctx.from.id, ctx.chat.id);
  if (!isAdmin && !isSuperAdmin(ctx.from.id)) { await ctx.reply('Admins only.'); return; }
  const g = await ensureGroup(ctx.chat);
  const st = await getGroupStats(g.id);
  await ctx.reply('📊 Group Statistics\nTotal additions: ' + st.totalAdditions + '\nVerified: ' + st.verifiedMembers + '\nPending: ' + st.pendingMembers + '\nRequired channels: ' + st.requiredChannels);
});

bot.command('check', async (ctx) => {
  await upsertUser(ctx.from);
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
  const g = await ensureGroup(ctx.chat);
  const v = await getVerification(g.id, ctx.from.id);
  const s = await getGroupSettings(g.id);
  const c = await getAdditionCount(g.id, ctx.from.id);
  const target = s ? s.target_additions : 5;
  const complete = await isVerificationComplete(g.id, ctx.from.id);
  await ctx.reply('Your verification: ' + (complete ? '✅ Verified' : '⏳ Pending') + '\nAdditions: ' + c + '/' + target);
});

bot.command('leaderboard', async (ctx) => {
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
  const g = await ensureGroup(ctx.chat);
  const lb = await getLeaderboard(g.id, 10);
  let text = '🏆 Leaderboard - Top 10\n\n';
  if (lb.length === 0) text += 'No additions yet.';
  else lb.forEach((e, i) => { text += '#' + (i + 1) + '. ' + e.user_id + ' - ' + e.additions + ' additions\n'; });
  await ctx.reply(text);
});

bot.command('locks', async (ctx) => {
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
  const isAdmin = await isAdminCheck(ctx.from.id, ctx.chat.id);
  if (!isAdmin && !isSuperAdmin(ctx.from.id)) { await ctx.reply('Admins only.'); return; }
  const g = await ensureGroup(ctx.chat);
  const locks = await getAllLocks(g.id);
  const silent = await getSilentMode(g.id);
  const tc = await getTextControl(g.id);
  const filters = await getFilters(g.id);
  const answers = await getSmartAnswers(g.id);
  let text = '🔒 Group Locks & Settings\n\n';
  if (locks.length === 0) text += 'No locks configured.\n';
  else {
    text += 'Locks:\n';
    locks.forEach(l => { text += (l.is_locked ? '✅' : '✖️') + ' ' + l.lock_type + '\n'; });
  }
  text += '\nSilent Mode: ' + (silent && silent.is_active ? '🔇 Active' : '🔊 Off') + '\n';
  if (tc) {
    text += '\n📝 Text Control:\n  Max text: ' + (tc.max_text_length || 0) + '\n  Max words: ' + (tc.max_word_count || 0) + '\n  Max emoji: ' + (tc.max_emoji_count || 0);
  }
  text += '\n\nFilters: ' + filters.length + '\nSmart Answers: ' + answers.length;
  text += '\n\nUse /lock <type> to toggle.\nUse /silent to toggle silent mode.\nUse /textcontrol <maxText> <minText> <maxWords> <minWords> <maxEmoji>.';
  await ctx.reply(text);
});

bot.command('lock', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const type = args[0];
  if (!type) { await ctx.reply('Usage: /lock <group_id> <type>\nExample: /lock -1001234567 link'); return; }
  const existing = await getLock(g.id, type);
  const newStatus = !existing || !existing.is_locked;
  await setLock(g.id, type, newStatus);
  await ctx.reply((newStatus ? '✅' : '✖️') + ' Lock ' + type + ' ' + (newStatus ? 'enabled' : 'disabled') + '\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'toggle_lock', 'Toggled ' + type + ' to ' + newStatus + ' in ' + g.title);
});

bot.command('unlock', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const type = args[0];
  if (!type) { await ctx.reply('Usage: /unlock <group_id> <type>\nExample: /unlock -1001234567 link'); return; }
  await setLock(g.id, type, false);
  await ctx.reply('✖️ Lock ' + type + ' disabled\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'unlock', 'Unlocked ' + type + ' in ' + g.title);
});

bot.command('silent', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  const existing = await getSilentMode(g.id);
  const newStatus = !existing || !existing.is_active;
  await setSilentMode(g.id, newStatus);
  await ctx.reply(newStatus ? '🔇 Silent mode activated' : '🔊 Silent mode deactivated\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'toggle_silent', 'Silent mode ' + (newStatus ? 'activated' : 'deactivated') + ' in ' + g.title);
});

bot.command('textcontrol', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const mx = parseInt(args[0], 10) || 0;
  const mn = parseInt(args[1], 10) || 0;
  const mxw = parseInt(args[2], 10) || 0;
  const mnw = parseInt(args[3], 10) || 0;
  const mxemoji = parseInt(args[4], 10) || 0;
  await setTextControl(g.id, mx, mn, mxw, mnw, mxemoji);
  await ctx.reply('📝 Text Control:\nMax text: ' + (mx || 0) + '\nMin text: ' + (mn || 0) + '\nMax words: ' + (mxw || 0) + '\nMin words: ' + (mnw || 0) + '\nMax emoji: ' + (mxemoji || 0) + '\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'set_textcontrol', 'Set text control limits in ' + g.title);
});

bot.command('filter', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const action = args[0];
  const word = args[1];
  if (action === 'add' && word) {
    await addFilter(g.id, 'word', word);
    await ctx.reply('✅ Filter added: ' + word + '\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'add_filter', 'Added filter: ' + word + ' in ' + g.title);
  } else if (action === 'remove' && word) {
    await removeFilter(g.id, word);
    await ctx.reply('✖️ Filter removed: ' + word + '\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'remove_filter', 'Removed filter: ' + word + ' in ' + g.title);
  } else if (action === 'list') {
    const filters = await getFilters(g.id);
    if (filters.length === 0) await ctx.reply('No filters configured.\nGroup: ' + g.title);
    else {
      let text = '🙊 Filters (Group: ' + g.title + ')\n\n';
      filters.forEach((f, i) => { text += (i + 1) + '. ' + f.filter_value + '\n'; });
      await ctx.reply(text);
    }
  } else {
    await ctx.reply('Usage: /filter <group_id> add <word> | /filter <group_id> remove <word> | /filter <group_id> list');
  }
});

bot.command('smartanswer', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const action = args[0];
  if (action === 'add') {
    const trig = args[1];
    const resp = args.slice(2).join(' ');
    if (!trig || !resp) { await ctx.reply('Usage: /smartanswer <group_id> add <trigger> <response>\nExample: /smartanswer -1001234567 add hello hi'); return; }
    await addSmartAnswer(g.id, trig, resp);
    await ctx.reply('✅ Smart answer added: "' + trig + '" → "' + resp + '"\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'add_smartanswer', 'Added: ' + trig + ' in ' + g.title);
  } else if (action === 'remove') {
    const trig = args[1];
    if (!trig) { await ctx.reply('Usage: /smartanswer <group_id> remove <trigger>\nExample: /smartanswer -1001234567 remove hello'); return; }
    await removeSmartAnswer(g.id, trig);
    await ctx.reply('✖️ Smart answer removed: ' + trig + '\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'remove_smartanswer', 'Removed: ' + trig + ' in ' + g.title);
  } else if (action === 'list') {
    const answers = await getSmartAnswers(g.id);
    if (answers.length === 0) await ctx.reply('No smart answers.\nGroup: ' + g.title);
    else {
      let text = '🤖 Smart Answers (Group: ' + g.title + ')\n\n';
      answers.forEach((a, i) => { text += (i + 1) + '. "' + a.trigger_text + '" → "' + a.response_text + '"\n'; });
      await ctx.reply(text);
    }
  } else {
    await ctx.reply('Usage: /smartanswer <group_id> add <trigger> <response> | /smartanswer <group_id> remove <trigger> | /smartanswer <group_id> list');
  }
});

bot.command('autopin', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const existing = await getAutoPin(g.id);
  if (existing) {
    await deleteAutoPin(g.id);
    await ctx.reply('✖️ Auto-pin disabled\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'disable_autopin', 'Disabled auto-pin in ' + g.title);
  } else {
    const msgId = parseInt(args[0], 10);
    if (!msgId) { await ctx.reply('Usage: /autopin <group_id> <message_id>\nReply to a message in the group, note its ID, then use /autopin <group_id> <message_id> in DM.'); return; }
    try {
      await bot.telegram.pinChatMessage(g.telegram_id, msgId);
      await setAutoPin(g.id, msgId);
      await ctx.reply('✅ Auto-pin enabled for message ' + msgId + '\nGroup: ' + g.title);
      await logActivity(g.id, ctx.from.id, 'enable_autopin', 'Enabled auto-pin for message ' + msgId + ' in ' + g.title);
    } catch (e) { await ctx.reply('Failed to pin message. Make sure I have pin permissions.'); }
  }
});

bot.command('autosilent', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const action = args[0];
  const tz = args[1] || '+3.30';
  if (action === 'enable') {
    await pool.query(`INSERT INTO auto_silent (group_id, is_enabled, time_zone, created_at)
      VALUES ($1,TRUE,$2,CURRENT_TIMESTAMP)
      ON CONFLICT (group_id) DO UPDATE SET is_enabled = TRUE, time_zone = $2, created_at = CURRENT_TIMESTAMP`, [g.id, tz]);
    await ctx.reply('⚡️ Auto silent mode enabled (timezone: ' + tz + ')\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'enable_autosilent', 'Enabled auto silent: ' + tz + ' in ' + g.title);
  } else if (action === 'disable') {
    await pool.query(`INSERT INTO auto_silent (group_id, is_enabled, time_zone, created_at)
      VALUES ($1,FALSE,$2,CURRENT_TIMESTAMP)
      ON CONFLICT (group_id) DO UPDATE SET is_enabled = FALSE, time_zone = $2, created_at = CURRENT_TIMESTAMP`, [g.id, tz]);
    await ctx.reply('⚡️ Auto silent mode disabled\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'disable_autosilent', 'Disabled auto silent in ' + g.title);
  } else {
    await ctx.reply('Usage: /autosilent <group_id> enable <timezone> | /autosilent <group_id> disable\nExample: /autosilent -1001234567 enable +3.30');
  }
});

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
// /test - Comprehensive group settings report
// ============================================================================

bot.command('test', async (ctx) => {
  // DM-only command
  if (!ctx.chat || ctx.chat.type !== 'private') {
    await ctx.reply('⚠️ This command only works in direct message with the bot.\nPlease DM @GrandEthioTechsBot to configure your groups.');
    return;
  }
  const args = ctx.message.text.trim().split(/\s+/).slice(1);
  const groupArg = args[0];
  let g = null;

  if (groupArg) {
    // Resolve group by telegram_id
    const gid = parseInt(groupArg, 10);
    if (!isNaN(gid)) {
      const r = await pool.query('SELECT id, telegram_id, title FROM groups WHERE telegram_id = $1', [gid]);
      if (r.rows.length > 0) {
        g = r.rows[0];
      }
    }
    if (!g) {
      await ctx.reply('❌ Group not found: ' + groupArg + '\nUse /groups to see your groups.');
      return;
    }
  } else {
    const groups = await pool.query('SELECT id, telegram_id, title FROM groups ORDER BY title');
    const adminGroups = [];
    for (const row of groups.rows) {
      try {
        const m = await bot.telegram.getChatMember(row.telegram_id, ctx.from.id);
        if (m.status === 'creator' || m.status === 'administrator') {
          adminGroups.push(row);
        }
      } catch (e) {}
    }
    if (adminGroups.length === 0) {
      await ctx.reply('❌ You are not an admin of any groups with this bot.');
      return;
    }
    if (adminGroups.length === 1) {
      g = adminGroups[0];
    } else {
      let text = '🔸 Select a group:\n\n';
      adminGroups.forEach((gr, i) => {
        text += (i + 1) + '. ' + gr.title + ' (`' + gr.telegram_id + '`)\n';
      });
      text += '\nUsage: /test <group_id>\nExample: /test -1001234567';
      await ctx.reply(text);
      return;
    }
  }
  const s = await getGroupSettings(g.id);
  const locks = await getAllLocks(g.id);
  const silent = await getSilentMode(g.id);
  const tc = await getTextControl(g.id);
  const filters = await getFilters(g.id);
  const definitions = await getDefinitions(g.id);
  const answers = await getSmartAnswers(g.id);
  const exceptions = await getExceptions(g.id);
  const autoSilent = await pool.query('SELECT * FROM auto_silent WHERE group_id = $1', [g.id]);
  const repSettings = await getRepetitiveSettings(g.id);
  const perms = await getBotPermissions(g.telegram_id);

  let text = '🔸 Group Settings Report\n\n';
  text += '✌ The Robot Reports ✌\n\n';
  text += '🌏 Language: ' + (s ? s.language : 'en') + ' 🇺🇸\n\n';

  text += '🔶 Silent Mode\n';
  text += '🔔 Group silent (mute) mode: ' + (silent && silent.is_active ? 'Active' : 'Inactive') + ' 🥳\n\n';

  text += '🔶 Locks\n';
  const lockTypes = [
    'voice','audio','image','film','file','contact','game','location','sticker',
    'gif','forward','link','site','at','welcome','user_left','join_message',
    'add_user','bot','delete_welcome','warn','apk','poll','inline_button',
    'bot_command','rtl','ltr','smart_protector','captcha','chat','welcome_date',
    'hashtag','bot_sound','member_booster','emoji','emoji_counter','pre_filtered',
    'pin_channel','new_line','flood','spoiler','nsfw','suspicious_ads',
    'mute_warning','message_history','edit_message','booster_mute_warning',
    'mute_unadded','story','admin','at_admin'
  ];
  const lockMap = {};
  locks.forEach(l => { lockMap[l.lock_type] = l.is_locked; });
  lockTypes.forEach(lt => {
    const status = lockMap[lt] ? '✅' : '✖️';
    text += status + ' Lock ' + lt.charAt(0).toUpperCase() + lt.slice(1) + '\n';
  });

  text += '\n🔶 Filters\n';
  text += '🙊 Number of Filters: ' + filters.length + '\n';

  text += '\n📚 Definitions\n';
  text += '📚 Number of Defines: ' + definitions.length + '\n';

  text += '\n🤖 Smart Answers\n';
  text += '⚡ Number of Smart Answers: ' + answers.length + '\n';

  text += '\n🔶 Auto Pin\n';
  text += '⚡ Number of Auto Pin: ' + (await getAutoPin(g.id) ? 1 : 0) + '\n';

  text += '\n🔶 Repetitive Messages\n';
  text += '⚡ Number of Repetitive Messages: 0\n';
  text += '⚡ Mode: ' + (repSettings ? repSettings.mode : 'copy') + '\n';

  text += '\n🔶 Timed Exceptions\n';
  text += '⚡ Number of Timed Exceptions: ' + exceptions.length + '\n';

  text += '\n🔶 Justs / Restrictions\n';
  text += '✖ Restriction number\n✖ Restriction voice\n✖ Restriction image\n✖ Restriction film\n✖ Restriction text\n';

  text += '\n🔶 Text Control\n';
  text += 'max text length => ' + (tc && tc.max_text_length > 0 ? tc.max_text_length : 'deactivate') + '\n';
  text += 'min text length => ' + (tc && tc.min_text_length > 0 ? tc.min_text_length : 'deactivate') + '\n';
  text += 'max word count => ' + (tc && tc.max_word_count > 0 ? tc.max_word_count : 'deactivate') + '\n';
  text += 'min word count => ' + (tc && tc.min_word_count > 0 ? tc.min_word_count : 'deactivate') + '\n';
  text += 'Maximum number of Emoji allowed in text => ' + (tc && tc.max_emoji_count > 0 ? tc.max_emoji_count : 'deactivate') + '\n';

  text += '\n🔶 Auto Silent Mode\n';
  const as = autoSilent.rows[0];
  text += '⚡ No auto silent mode is set.\n';
  if (as && as.is_enabled) {
    text += '⚡ Auto silent mode: Enabled (' + as.start_time + ' - ' + as.end_time + ', TZ: ' + as.time_zone + ')\n';
  }

  text += '\n🔶 Time Zone\n';
  text += 'time zone: ' + (s ? s.timezone : 'UTC') + '\n';
  const now = new Date();
  try {
    const tzIntl = new Intl.DateTimeFormat('en-US', { timeZone: s ? s.timezone : 'UTC', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    text += 'Current hour: ' + tzIntl.format(now) + '\n';
  } catch (e) {
    text += 'Current hour: ' + now.toISOString() + '\n';
  }

  text += '\n🔶 Flood Detection\n';
  text += '⚡ Flood limit: ' + (s ? s.flood_limit : 0) + ' (0 = disabled)\n';

  text += '\n🔶 Group Info\n';
  text += 'Group name: ' + (ctx.chat.title || 'Unknown') + '\n';
  text += 'Group ID: ' + ctx.chat.id + '\n';
  text += 'Auto-delete time: ' + (s && s.auto_delete_seconds > 0 ? s.auto_delete_seconds + ' seconds' : 'Not configured') + '\n';

  text += '\n⚡ This group is protected by (@GrandEthioTechsBot)\n';
  text += 'Permissions:\n';
  if (perms) {
    const permMap = {
      can_manage_chat: 'can_manage_chat',
      can_change_info: 'can_change_info',
      can_delete_messages: 'can_delete_messages',
      can_invite_users: 'can_invite_users',
      can_restrict_members: 'can_restrict_members',
      can_pin_messages: 'can_pin_messages',
      can_manage_video_chats: 'can_manage_video_chats',
      can_post_stories: 'can_post_stories',
      can_edit_stories: 'can_edit_stories',
      can_delete_stories: 'can_delete_stories'
    };
    Object.entries(permMap).forEach(([key, label]) => {
      text += label + ': ' + (perms[key] ? '✅' : '✖️') + '\n';
    });
  } else {
    text += 'Permissions: Unable to fetch bot permissions.\n';
  }

  text += '\n🌱\n';
  await ctx.reply(text);
});

// ============================================================================
// /define - Add or view group definitions
// ============================================================================

bot.command('define', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const word = args[0];
  const def = args.slice(1).join(' ');
  if (!word) { await ctx.reply('Usage: /define <group_id> <word> <description>\nExample: /define -1001234567 hello greeting'); return; }
  if (!def) {
    const d = await getDefinition(g.id, word);
    if (d) await ctx.reply('Definition of "' + word + '":\n' + d.definition + '\nGroup: ' + g.title);
    else await ctx.reply('No definition found for "' + word + '".');
  } else {
    await addDefinition(g.id, word, def);
    await ctx.reply('✅ Definition added: "' + word + '" = "' + def + '"\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'add_definition', 'Added: ' + word + ' in ' + g.title);
  }
});

bot.command('undefine', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const word = args[0];
  if (!word) { await ctx.reply('Usage: /undefine <group_id> <word>\nExample: /undefine -1001234567 hello'); return; }
  await removeDefinition(g.id, word);
  await ctx.reply('✖️ Definition removed: ' + word + '\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'remove_definition', 'Removed: ' + word + ' in ' + g.title);
});

bot.command('defines', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  const definitions = await getDefinitions(g.id);
  let text = '📚 Group Definitions\n\n';
  if (definitions.length === 0) text += 'No definitions configured.';
  else {
    definitions.forEach((d, i) => { text += (i + 1) + '. ' + d.word + ' = ' + d.definition + '\n'; });
  }
  await ctx.reply(text);
});

// ============================================================================
// /timezone - Set group timezone
// ============================================================================

bot.command('timezone', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const tz = args[0];
  if (!tz) {
    const s = await getGroupSettings(g.id);
    await ctx.reply('Current timezone: ' + (s ? s.timezone : 'UTC') + '\nGroup: ' + g.title);
    return;
  }
  await pool.query('UPDATE group_settings SET timezone = $2, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1', [g.id, tz]);
  await ctx.reply('✅ Timezone set to: ' + tz + '\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'set_timezone', 'Timezone: ' + tz + ' in ' + g.title);
});

// ============================================================================
// /unsilent - Disable silent mode
// ============================================================================

bot.command('unsilent', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  await setSilentMode(g.id, false);
  await ctx.reply('🔊 Silent mode deactivated\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'unsilent', 'Silent mode deactivated in ' + g.title);
});

// ============================================================================
// /lock all / /unlock all - Bulk lock management
// ============================================================================

bot.command('lockall', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  const types = [
    'voice','audio','image','film','file','contact','game','location','sticker',
    'gif','forward','link','site','at','poll','inline_button','bot_command'
  ];
  for (const t of types) {
    await setLock(g.id, t, true);
  }
  await ctx.reply('✅ All locks enabled (except admin-critical types)\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'lock_all', 'Locked all types in ' + g.title);
});

bot.command('unlockall', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  const types = [
    'voice','audio','image','film','file','contact','game','location','sticker',
    'gif','forward','link','site','at','poll','inline_button','bot_command'
  ];
  for (const t of types) {
    await setLock(g.id, t, false);
  }
  await ctx.reply('✖️ All locks disabled\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'unlock_all', 'Unlocked all types in ' + g.title);
});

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
// MESSAGE HANDLERS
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
    const g = await getGroupByTelegramId ? await getGroupByTelegramId(ctx.chat.id) : null;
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
      const sameMsgCount = recentRep.filter(t => true).length; // count all in window
      if (sameMsgCount >= (repSettings.message_limit || 5)) {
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
// /exception - Add timed exception for a user
// ============================================================================

bot.command('exception', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const uid = parseInt(args[0], 10);
  const type = args[1];
  const minutes = parseInt(args[2], 10);
  if (!uid || !type || !minutes) {
    await ctx.reply('Usage: /exception <group_id> <user_id> <type> <minutes>\nExample: /exception -1001234567 123456789 link 60');
    return;
  }
  const expiresAt = new Date(Date.now() + minutes * 60000).toISOString();
  await addException(g.id, uid, type, expiresAt);
  await ctx.reply('✅ Exception added for user ' + uid + ' on ' + type + ' for ' + minutes + ' minutes\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'add_exception', 'Exception for ' + uid + ' on ' + type + ' in ' + g.title);
});

// ============================================================================
// /unexception - Remove timed exception
// ============================================================================

bot.command('unexception', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const uid = parseInt(args[0], 10);
  const type = args[1];
  if (!uid || !type) {
    await ctx.reply('Usage: /unexception <group_id> <user_id> <type>\nExample: /unexception -1001234567 123456789 link');
    return;
  }
  await removeException(g.id, uid, type);
  await ctx.reply('✖️ Exception removed for user ' + uid + ' on ' + type + '\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'remove_exception', 'Removed exception for ' + uid + ' in ' + g.title);
});

// ============================================================================
// /exceptions - List active exceptions
// ============================================================================

bot.command('exceptions', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  const exceptions = await getExceptions(g.id);
  let text = '⏰ Timed Exceptions\nGroup: ' + g.title + '\n\n';
  if (exceptions.length === 0) text += 'No active exceptions.';
  else {
    exceptions.forEach((e, i) => {
      text += (i + 1) + '. User ' + e.user_telegram_id + ' - ' + e.restriction_type + ' (expires: ' + e.expires_at + ')\n';
    });
  }
  await ctx.reply(text);
});

// ============================================================================
// /repetitive - Configure repetitive message detection
// ============================================================================

bot.command('repetitive', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const action = args[0];
  const mode = args[1] || 'copy';
  const limit = parseInt(args[2], 10) || 5;
  const window = parseInt(args[3], 10) || 60;
  if (action === 'enable') {
    await setRepetitiveSettings(g.id, true, mode, limit, window);
    await ctx.reply('⚡ Repetitive detection enabled (mode: ' + mode + ', limit: ' + limit + ', window: ' + window + 's)\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'enable_repetitive', 'Enabled repetitive detection in ' + g.title);
  } else if (action === 'disable') {
    await setRepetitiveSettings(g.id, false, mode, limit, window);
    await ctx.reply('⚡ Repetitive detection disabled\nGroup: ' + g.title);
    await logActivity(g.id, ctx.from.id, 'disable_repetitive', 'Disabled repetitive detection in ' + g.title);
  } else {
    await ctx.reply('Usage: /repetitive <group_id> enable <mode> <limit> <window>\nModes: copy, forward\nExample: /repetitive -1001234567 enable copy 5 60');
  }
});

// ============================================================================
// /flood - Set flood limit
// ============================================================================

bot.command('flood', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const limit = parseInt(args[0], 10);
  if (!limit || limit < 1) {
    await ctx.reply('Usage: /flood <group_id> <limit>\nExample: /flood -1001234567 10');
    return;
  }
  await pool.query('UPDATE group_settings SET flood_limit = $2, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1', [g.id, limit]);
  await ctx.reply('⚡ Flood limit set to ' + limit + ' messages per minute\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'set_flood', 'Flood limit: ' + limit + ' in ' + g.title);
});

// ============================================================================
// /autodelete - Set auto-delete time
// ============================================================================

bot.command('autodelete', async (ctx) => {
  const resolved = await resolveDMGroup(ctx, ctx.message.text.trim().split(/\s+/).slice(1));
  if (!resolved) return;
  const g = resolved.group;
  let args = resolved.args;
  const seconds = parseInt(args[0], 10);
  if (!seconds || seconds < 0) {
    await ctx.reply('Usage: /autodelete <group_id> <seconds>\nExample: /autodelete -1001234567 300');
    return;
  }
  await pool.query('UPDATE group_settings SET auto_delete_seconds = $2, updated_at = CURRENT_TIMESTAMP WHERE group_id = $1', [g.id, seconds]);
  await ctx.reply('⏰ Auto-delete time set to ' + seconds + ' seconds\nGroup: ' + g.title);
  await logActivity(g.id, ctx.from.id, 'set_autodelete', 'Auto-delete: ' + seconds + ' in ' + g.title);
});

bot.catch((err, ctx) => {
  console.error('Bot error:', err.message);
});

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
