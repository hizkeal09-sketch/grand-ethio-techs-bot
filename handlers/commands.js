/**
 * Grand Ethio Techs - Command Handlers
 * All bot command handlers
 */

const db = require('../services/db');
const { pool } = require('../database/connection');
const { t, getUserLang, isAdmin, isSuperAdmin, formatUserName, formatMention, logActivity, getRemainingAdditions, isVerificationComplete } = require('../utils/helpers');
const config = require('../config/config');

/**
 * Register all command handlers on the bot
 */
function handleCommands(bot) {

  // -------------------------------------------------------------------------
  // /start
  // -------------------------------------------------------------------------
  bot.command('start', async (ctx) => {
    await db.upsertUser(ctx.from);
    const lang = await getUserLang(ctx.from.id);
    const isGroup = ctx.chat && (ctx.chat.type === 'group' || ctx.chat.type === 'supergroup');

    if (isGroup) {
      await db.ensureGroup(ctx.chat);
      const group = await db.getGroupByTelegramId(ctx.chat.id);
      await logActivity(group.id, ctx.from.id, 'start', 'Bot started in group');
      await ctx.reply(ctx.t('bot_added', { group: ctx.chat.title }, ctx.from.id));
    } else {
      await ctx.reply(ctx.t('help', {}, ctx.from.id), {
        parse_mode: 'Markdown'
      });
    }
  });

  // -------------------------------------------------------------------------
  // /help
  // -------------------------------------------------------------------------
  bot.command('help', async (ctx) => {
    await db.upsertUser(ctx.from);
    await ctx.reply(ctx.t('help', {}, ctx.from.id), {
      parse_mode: 'Markdown'
    });
  });

  // -------------------------------------------------------------------------
  // /check - check verification status
  // -------------------------------------------------------------------------
  bot.command('check', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) {
      await ctx.reply(ctx.t('not_admin', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const verification = await db.getVerification(group.id, ctx.from.id);
    const settings = await db.getGroupSettings(group.id);
    const target = settings ? settings.target_additions : config.defaultTargetAdditions;
    const current = await db.getAdditionCount(group.id, ctx.from.id);

    let additionsStatus = verification ? verification.additions_completed : false;
    let channelStatus = verification ? verification.channels_subscribed : true;
    const channelVerificationEnabled = settings ? settings.channel_verification : false;

    if (channelVerificationEnabled) {
      channelStatus = verification ? verification.channels_subscribed : false;
    }

    const additionsDone = current >= target;
    const channelText = channelVerificationEnabled
      ? (channelStatus ? 'Done' : 'Not done')
      : 'Not required';

    const overall = isVerificationComplete(group.id, ctx.from.id) ? 'Verified' : 'Pending';

    await ctx.reply(
      ctx.t('verification_status', {
        status: overall,
        current: current,
        target: target,
        channelStatus: channelText
      }, ctx.from.id)
    );
  });

  // -------------------------------------------------------------------------
  // /instructions - show verification instructions
  // -------------------------------------------------------------------------
  bot.command('instructions', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const settings = await db.getGroupSettings(group.id);
    const target = settings ? settings.target_additions : config.defaultTargetAdditions;
    const current = await db.getAdditionCount(group.id, ctx.from.id);
    const remaining = Math.max(0, target - current);

    let text = ctx.t('verification_instructions', {
      target: target,
      current: current
    }, ctx.from.id);

    if (settings && settings.channel_verification) {
      text += '\n\n' + ctx.t('channel_required', {}, ctx.from.id);
    }

    await ctx.reply(text);
  });

  // -------------------------------------------------------------------------
  // /language - change language
  // -------------------------------------------------------------------------
  bot.command('language', async (ctx) => {
    await db.upsertUser(ctx.from);
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const lang = args[0];
    if (lang === 'en' || lang === 'am') {
      await db.setUserLanguage(ctx.from.id, lang);
      await ctx.reply(ctx.t('language_set', { lang: lang.toUpperCase() }, ctx.from.id));
    } else {
      const current = await getUserLang(ctx.from.id);
      await ctx.reply(ctx.t('language_current', { lang: current.toUpperCase() }, ctx.from.id));
    }
  });

  // -------------------------------------------------------------------------
  // /admin - administrator dashboard
  // -------------------------------------------------------------------------
  bot.command('admin', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) {
      await ctx.reply(ctx.t('not_admin', {}, ctx.from.id));
      return;
    }
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const settings = await db.getGroupSettings(group.id);
    const target = settings ? settings.target_additions : config.defaultTargetAdditions;
    const channelMode = settings ? settings.channel_verification : false;

    const keyboard = {
      inline_keyboard: [
        [
          { text: ctx.t('admin_menu_stats', {}, ctx.from.id), callback_data: 'admin_stats' },
          { text: ctx.t('admin_menu_channels', {}, ctx.from.id), callback_data: 'admin_channels' }
        ],
        [
          { text: ctx.t('admin_menu_settings', {}, ctx.from.id), callback_data: 'admin_settings' },
          { text: ctx.t('admin_menu_leaderboard', {}, ctx.from.id), callback_data: 'admin_leaderboard' }
        ],
        [
          { text: ctx.t('admin_menu_moderation', {}, ctx.from.id), callback_data: 'admin_moderation' },
          { text: ctx.t('admin_menu_welcome', {}, ctx.from.id), callback_data: 'admin_welcome' }
        ],
        [
          { text: ctx.t('admin_menu_exempt', {}, ctx.from.id), callback_data: 'admin_exempt' },
          { text: ctx.t('admin_menu_activity', {}, ctx.from.id), callback_data: 'admin_activity' }
        ],
        [
          { text: ctx.t('back_to_menu', {}, ctx.from.id), callback_data: 'admin_back' }
        ]
      ]
    };

    await ctx.reply(
      ctx.t('admin_dashboard', {}, ctx.from.id) +
      '\n\nTarget additions: ' + target +
      '\nChannel verification: ' + (channelMode ? 'Enabled' : 'Disabled'),
      {
        reply_markup: keyboard
      }
    );
    await logActivity(group.id, ctx.from.id, 'admin_dashboard', 'Opened admin dashboard');
  });

  // -------------------------------------------------------------------------
  // /stats
  // -------------------------------------------------------------------------
  bot.command('stats', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const stats = await db.getGroupStats(group.id);
    await ctx.reply(
      ctx.t('stats_title', { group: ctx.chat.title }, ctx.from.id) + '\n\n' +
      ctx.t('stats_total_additions', { count: stats.totalAdditions }, ctx.from.id) + '\n' +
      ctx.t('stats_verified', { count: stats.verifiedMembers }, ctx.from.id) + '\n' +
      ctx.t('stats_pending', { count: stats.pendingMembers }, ctx.from.id) + '\n' +
      ctx.t('stats_channels', { count: stats.requiredChannels }, ctx.from.id)
    );
    await logActivity(group.id, ctx.from.id, 'stats', 'Viewed group statistics');
  });

  // -------------------------------------------------------------------------
  // /settarget
  // -------------------------------------------------------------------------
  bot.command('settarget', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const target = parseInt(args[0], 10);
    if (!target || target < 1) {
      await ctx.reply(ctx.t('invalid_target', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.setTargetAdditions(group.id, target);
    await ctx.reply(ctx.t('target_set', { target: target }, ctx.from.id));
    await logActivity(group.id, ctx.from.id, 'set_target', `Target set to ${target}`);
  });

  // -------------------------------------------------------------------------
  // /channels
  // -------------------------------------------------------------------------
  bot.command('channels', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const channels = await db.getChannels(group.id);
    if (channels.length === 0) {
      await ctx.reply(ctx.t('channel_list_empty', {}, ctx.from.id));
      return;
    }
    const list = channels.map(c => c.channel_username || c.channel_id).join('\n');
    await ctx.reply(ctx.t('channel_list', { channels: list }, ctx.from.id));
    await logActivity(group.id, ctx.from.id, 'view_channels', 'Viewed required channels');
  });

  // -------------------------------------------------------------------------
  // /channelmode
  // -------------------------------------------------------------------------
  bot.command('channelmode', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const enable = args[0] === 'enable' || args[0] === 'on' || args[0] === '1';
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.toggleChannelVerification(group.id, enable);
    await ctx.reply(enable ? ctx.t('channel_mode_enabled', {}, ctx.from.id) : ctx.t('channel_mode_disabled', {}, ctx.from.id));
    await logActivity(group.id, ctx.from.id, 'toggle_channel_verification', `Channel verification ${enable ? 'enabled' : 'disabled'}`);
  });

  // -------------------------------------------------------------------------
  // /verify
  // -------------------------------------------------------------------------
  bot.command('verify', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.setVerified(group.id, targetId, true);
    await ctx.reply(ctx.t('verify_member', { user: targetId }, ctx.from.id));
    await logActivity(group.id, ctx.from.id, 'manual_verify', `Verified user ${targetId}`);
  });

  // -------------------------------------------------------------------------
  // /exempt
  // -------------------------------------------------------------------------
  bot.command('exempt', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.addExemption(group.id, targetId, 'Manual exemption', ctx.from.id);
    await ctx.reply(ctx.t('exempt_added', { user: targetId }, ctx.from.id));
    await logActivity(group.id, ctx.from.id, 'add_exemption', `Exempted user ${targetId}`);
  });

  // -------------------------------------------------------------------------
  // /setcount
  // -------------------------------------------------------------------------
  bot.command('setcount', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    const count = parseInt(args[1], 10);
    if (!targetId || count < 0) {
      await ctx.reply(ctx.t('invalid_target', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.setManualCount(group.id, targetId, count, ctx.from.id);
    await ctx.reply(ctx.t('count_set', { user: targetId, count: count }, ctx.from.id));
    await logActivity(group.id, ctx.from.id, 'set_count', `Set count for ${targetId} to ${count}`);
  });

  // -------------------------------------------------------------------------
  // /resetcount
  // -------------------------------------------------------------------------
  bot.command('resetcount', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.resetCount(group.id, targetId, ctx.from.id);
    await ctx.reply(ctx.t('count_reset', { user: targetId }, ctx.from.id));
    await logActivity(group.id, ctx.from.id, 'reset_count', `Reset count for ${targetId}`);
  });

  // -------------------------------------------------------------------------
  // /settings
  // -------------------------------------------------------------------------
  bot.command('settings', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const settings = await db.getGroupSettings(group.id);
    const target = settings ? settings.target_additions : config.defaultTargetAdditions;
    const channelMode = settings ? settings.channel_verification : false;
    const lang = settings ? settings.language : 'en';
    const antiSpam = settings ? settings.anti_spam : true;
    const warningLimit = settings ? settings.warning_limit : config.defaultWarningLimit;

    await ctx.reply(
      ctx.t('settings_title', {}, ctx.from.id) + '\n\n' +
      ctx.t('settings_target', { target: target }, ctx.from.id) + '\n' +
      ctx.t('settings_channel_mode', { mode: channelMode ? 'Enabled' : 'Disabled' }, ctx.from.id) + '\n' +
      ctx.t('settings_language', { lang: lang.toUpperCase() }, ctx.from.id) + '\n' +
      ctx.t('settings_anti_spam', { status: antiSpam ? 'Enabled' : 'Disabled' }, ctx.from.id) + '\n' +
      ctx.t('settings_warning_limit', { limit: warningLimit }, ctx.from.id)
    );
  });

  // -------------------------------------------------------------------------
  // /broadcast
  // -------------------------------------------------------------------------
  bot.command('broadcast', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const message = args.join(' ');
    if (!message) {
      await ctx.reply('Please provide a message to broadcast.');
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const members = await db.getPendingVerifications(group.id);
    let sent = 0;
    for (const m of members) {
      try {
        await ctx.telegram.sendMessage(m.user_telegram_id, message);
        sent++;
      } catch (e) {
        // user may have blocked bot
      }
    }
    await ctx.reply(ctx.t('broadcast_sent', { count: sent }, ctx.from.id));
    await logActivity(group.id, ctx.from.id, 'broadcast', `Sent to ${sent} recipients`);
  });

  // -------------------------------------------------------------------------
  // /warn - Add warning to member
  // -------------------------------------------------------------------------
  bot.command('warn', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    const reason = args.slice(1).join(' ') || 'No reason provided';
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.addWarning(group.id, targetId, ctx.from.id, reason);
    const count = await db.getWarningCount(group.id, targetId);
    const settings = await db.getGroupSettings(group.id);
    const limit = settings ? settings.warning_limit : config.defaultWarningLimit;
    await ctx.reply(ctx.t('warning_added', { user: targetId, count: count, limit: limit }, ctx.from.id));
    if (count >= limit) {
      try {
        await ctx.telegram.restrictChatMember(group.telegram_id, targetId, {
          can_send_messages: false,
          can_send_media_messages: false,
          can_send_polls: false,
          can_send_other_messages: false,
          can_add_web_page_previews: false
        });
        await ctx.reply(ctx.t('warning_limit', { user: targetId }, ctx.from.id));
      } catch (e) {
        await ctx.reply('Failed to mute user. Make sure I have restrict permissions.');
      }
    }
    await logActivity(group.id, ctx.from.id, 'warn', `Warned user ${targetId}: ${reason}`);
  });

  // -------------------------------------------------------------------------
  // /mute - Temporary mute member
  // -------------------------------------------------------------------------
  bot.command('mute', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    const durationMinutes = parseInt(args[1], 10) || 60;
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const untilDate = Math.floor(Date.now() / 1000) + (durationMinutes * 60);
    try {
      await ctx.telegram.restrictChatMember(group.telegram_id, targetId, {
        can_send_messages: false,
        can_send_media_messages: false,
        can_send_polls: false,
        can_send_other_messages: false,
        can_add_web_page_previews: false,
        until_date: untilDate
      });
      await ctx.reply(ctx.t('unmuted', { user: targetId }, ctx.from.id).replace('unmuted', 'muted for ' + durationMinutes + ' minutes'));
    } catch (e) {
      await ctx.reply('Failed to mute user. Make sure I have restrict permissions.');
    }
    await logActivity(group.id, ctx.from.id, 'mute', `Muted user ${targetId} for ${durationMinutes} minutes`);
  });

  // -------------------------------------------------------------------------
  // /unmute - Unmute member
  // -------------------------------------------------------------------------
  bot.command('unmute', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    try {
      await ctx.telegram.restrictChatMember(group.telegram_id, targetId, {
        can_send_messages: true,
        can_send_media_messages: true,
        can_send_polls: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true
      });
      await ctx.reply(ctx.t('unmuted', { user: targetId }, ctx.from.id));
    } catch (e) {
      await ctx.reply('Failed to unmute user. Make sure I have restrict permissions.');
    }
    await logActivity(group.id, ctx.from.id, 'unmute', `Unmuted user ${targetId}`);
  });

  // -------------------------------------------------------------------------
  // /ban - Ban member from group
  // -------------------------------------------------------------------------
  bot.command('ban', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    const reason = args.slice(1).join(' ') || 'No reason provided';
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    try {
      await ctx.telegram.banChatMember(group.telegram_id, targetId);
      await ctx.reply(ctx.t('banned', { user: targetId }, ctx.from.id));
    } catch (e) {
      await ctx.reply('Failed to ban user. Make sure I have ban permissions.');
    }
    await logActivity(group.id, ctx.from.id, 'ban', `Banned user ${targetId}: ${reason}`);
  });

  // -------------------------------------------------------------------------
  // /unban - Unban member
  // -------------------------------------------------------------------------
  bot.command('unban', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    try {
      await ctx.telegram.unbanChatMember(group.telegram_id, targetId);
      await ctx.reply(ctx.t('unbanned', { user: targetId }, ctx.from.id));
    } catch (e) {
      await ctx.reply('Failed to unban user.');
    }
    await logActivity(group.id, ctx.from.id, 'unban', `Unbanned user ${targetId}`);
  });

  // -------------------------------------------------------------------------
  // /welcome - Set custom welcome message
  // -------------------------------------------------------------------------
  bot.command('welcome', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const message = args.join(' ');
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    if (message) {
      await db.updateGroupSetting(group.id, 'welcome_message', message);
      await ctx.reply('Welcome message updated.');
    } else {
      const settings = await db.getGroupSettings(group.id);
      const current = settings ? settings.welcome_message : 'Not set';
      await ctx.reply('Current welcome message:\n' + current);
    }
    await logActivity(group.id, ctx.from.id, 'welcome', 'Updated welcome message');
  });

  // -------------------------------------------------------------------------
  // /lookup - Member lookup
  // -------------------------------------------------------------------------
  bot.command('lookup', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const targetId = parseInt(args[0], 10);
    if (!targetId) {
      await ctx.reply(ctx.t('member_not_found', {}, ctx.from.id));
      return;
    }
    const verification = await db.getVerification(group.id, targetId);
    const count = await db.getAdditionCount(group.id, targetId);
    const settings = await db.getGroupSettings(group.id);
    const target = settings ? settings.target_additions : config.defaultTargetAdditions;
    const isExempt = await db.isExempt(group.id, targetId);
    const warnings = await db.getWarningCount(group.id, targetId);

    let text = `Member Lookup: ${targetId}\n`;
    text += `Additions: ${count}/${target}\n`;
    text += `Verified: ${verification ? verification.verified : false}\n`;
    text += `Exempt: ${isExempt}\n`;
    text += `Warnings: ${warnings}\n`;
    await ctx.reply(text);
  });

  // -------------------------------------------------------------------------
  // /prohibitedwords - List prohibited words
  // -------------------------------------------------------------------------
  bot.command('prohibitedwords', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const words = await db.getProhibitedWords(group.id);
    if (words.length === 0) {
      await ctx.reply('No prohibited words configured.');
    } else {
      await ctx.reply('Prohibited words:\n' + words.join('\n'));
    }
  });

  // -------------------------------------------------------------------------
  // /addword - Add prohibited word
  // -------------------------------------------------------------------------
  bot.command('addword', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const word = args[0];
    if (!word) {
      await ctx.reply('Please provide a word to prohibit.');
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.addProhibitedWord(group.id, word);
    await ctx.reply(`Prohibited word added: ${word}`);
    await logActivity(group.id, ctx.from.id, 'add_prohibited_word', `Added word: ${word}`);
  });

  // -------------------------------------------------------------------------
  // /removeword - Remove prohibited word
  // -------------------------------------------------------------------------
  bot.command('removeword', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const word = args[0];
    if (!word) {
      await ctx.reply('Please provide a word to remove.');
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.removeProhibitedWord(group.id, word);
    await ctx.reply(`Prohibited word removed: ${word}`);
    await logActivity(group.id, ctx.from.id, 'remove_prohibited_word', `Removed word: ${word}`);
  });

  // -------------------------------------------------------------------------
  // /leaderboard with period - Top members by period
  // -------------------------------------------------------------------------
  bot.command('leaderboard', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const period = args[0] || 'all-time';
    const limit = args[1] === '20' ? 20 : 10;

    let leaderboard;
    if (period === 'all-time') {
      leaderboard = await db.getLeaderboard(group.id, limit);
    } else {
      leaderboard = await db.getLeaderboardByPeriod(group.id, period, limit);
    }

    if (leaderboard.length === 0) {
      await ctx.reply(ctx.t('leaderboard_empty', {}, ctx.from.id));
      return;
    }
    let text = `Leaderboard - ${period.charAt(0).toUpperCase() + period.slice(1)} (Top ${limit})\n\n`;
    leaderboard.forEach((entry, i) => {
      text += `#${i + 1}. ${entry.user_id} - ${entry.additions} additions\n`;
    });
    await ctx.reply(text);
  });

  // -------------------------------------------------------------------------
  // /createcompetition - Create a member addition competition
  // -------------------------------------------------------------------------
  bot.command('createcompetition', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const name = args[0];
    const targetAdditions = parseInt(args[1], 10);
    const rewardDescription = args.slice(2).join(' ') || 'No reward specified';
    if (!name || !targetAdditions || targetAdditions < 1) {
      await ctx.reply('Usage: /createcompetition <name> <target_additions> <reward description>\nExample: /createcompetition SummerBoost 10 Free promo for winner!');
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const competition = await db.createCompetition(group.id, name, targetAdditions, rewardDescription, ctx.from.id);
    await ctx.reply(
      `Competition created!\n` +
      `ID: ${competition.id}\n` +
      `Name: ${name}\n` +
      `Target: ${targetAdditions} additions\n` +
      `Reward: ${rewardDescription}\n` +
      `Status: Active\n` +
      `Members can join with: /joincompetition ${competition.id}`
    );
    await logActivity(group.id, ctx.from.id, 'create_competition', `Created competition: ${name} (target: ${targetAdditions})`);
  });

  // -------------------------------------------------------------------------
  // /competition - List active competitions
  // -------------------------------------------------------------------------
  bot.command('competition', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const competitions = await db.getActiveCompetitions(group.id);
    if (competitions.length === 0) {
      await ctx.reply('No active competitions. Use /createcompetition to start one.');
      return;
    }
    let text = 'Active Competitions:\n\n';
    competitions.forEach((c, i) => {
      text += `${i + 1}. ID: ${c.id} - ${c.name}\n`;
      text += `   Target: ${c.target_additions} additions | Reward: ${c.reward_description || 'None'}\n`;
      text += `   Join with: /joincompetition ${c.id}\n\n`;
    });
    await ctx.reply(text);
  });

  // -------------------------------------------------------------------------
  // /joincompetition - Join a competition
  // -------------------------------------------------------------------------
  bot.command('joincompetition', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const competitionId = parseInt(args[0], 10);
    if (!competitionId) {
      await ctx.reply('Usage: /joincompetition <competition_id>');
      return;
    }
    const competition = await db.getCompetition(competitionId);
    if (!competition) {
      await ctx.reply('Competition not found.');
      return;
    }
    if (competition.status !== 'active') {
      await ctx.reply('This competition is not active.');
      return;
    }
    await db.joinCompetition(competitionId, ctx.from.id);
    await ctx.reply(`You joined competition: ${competition.name} (Target: ${competition.target_additions} additions)`);
    await logActivity(competition.group_id, ctx.from.id, 'join_competition', `Joined competition ${competitionId}`);
  });

  // -------------------------------------------------------------------------
  // /endcompetition - End a competition and show results
  // -------------------------------------------------------------------------
  bot.command('endcompetition', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const competitionId = parseInt(args[0], 10);
    if (!competitionId) {
      await ctx.reply('Usage: /endcompetition <competition_id>');
      return;
    }
    const competition = await db.getCompetition(competitionId);
    if (!competition) {
      await ctx.reply('Competition not found.');
      return;
    }
    if (competition.status !== 'active') {
      await ctx.reply('This competition is not active.');
      return;
    }
    await db.endCompetition(competitionId);
    const leaderboard = await db.getCompetitionLeaderboard(competitionId, 10);
    let text = `Competition Ended: ${competition.name}\n\n`;
    text += `Target: ${competition.target_additions} additions\n`;
    text += `Reward: ${competition.reward_description || 'None'}\n\n`;
    if (leaderboard.length === 0) {
      text += 'No participants.';
    } else {
      text += 'Results:\n';
      leaderboard.forEach((entry, i) => {
        const reached = entry.additions >= competition.target_additions ? ' ✅ TARGET REACHED' : '';
        text += `#${i + 1}. ${entry.user_id} - ${entry.additions} additions${reached}\n`;
      });
    }
    await ctx.reply(text);
    await logActivity(competition.group_id, ctx.from.id, 'end_competition', `Ended competition ${competitionId}`);
  });

  // -------------------------------------------------------------------------
  // /locks - Display all locks for the group
  // -------------------------------------------------------------------------
  bot.command('locks', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const locks = await db.getAllLocks(group.id);
    const silent = await db.getSilentMode(group.id);
    const textControl = await db.getTextControl(group.id);
    const filters = await db.getFilters(group.id);
    const smartAnswers = await db.getSmartAnswers(group.id);

    let text = '🔒 Group Locks & Settings\n\n';

    if (locks.length === 0) {
      text += 'No locks configured. Use /lock <type> to toggle.\n\n';
    } else {
      text += 'Locks:\n';
      locks.forEach(l => {
        const status = l.is_locked ? '✅' : '✖️';
        text += `${status} lock ${l.lock_type}\n`;
      });
      text += '\n';
    }

    text += `🔇 Silent Mode: ${silent && silent.is_active ? '🔔 Active' : '🥳 Not active'}\n`;

    if (textControl) {
      text += `\n📝 Text Control:\n`;
      text += `  Max text length: ${textControl.max_text_length || 0} (0 = disabled)\n`;
      text += `  Min text length: ${textControl.min_text_length || 0} (0 = disabled)\n`;
      text += `  Max word count: ${textControl.max_word_count || 0} (0 = disabled)\n`;
      text += `  Min word count: ${textControl.min_word_count || 0} (0 = disabled)\n`;
      text += `  Max emoji count: ${textControl.max_emoji_count || 0} (0 = disabled)\n`;
    }

    text += `\n🙊 Filters: ${filters.length}\n`;
    text += `🤖 Smart Answers: ${smartAnswers.length}\n`;

    text += `\nUse /lock <type> to toggle a lock.\n`;
    text += `Use /silent to toggle silent mode.\n`;
    text += `Use /textcontrol to set text limits.\n`;
    text += `Use /filter add <word> to add a filter.\n`;
    text += `Use /smartanswer add <trigger> <response> to add smart answer.`;

    await ctx.reply(text);
  });

  // -------------------------------------------------------------------------
  // /lock - Toggle a specific lock
  // -------------------------------------------------------------------------
  bot.command('lock', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const lockType = args[0];
    if (!lockType) {
      await ctx.reply('Usage: /lock <type>\nExample: /lock link\nAvailable: voice, audio, image, film, file, contact, game, location, sticker, gif, forward, link, site, at, welcome, user_left, join_message, add_user, bot, delete_welcome, warn, apk, poll, inline_button, bot_command, rtl, ltr, smart_protector, captcha, chat, welcome_date, hashtag, bot_sound, member_booster, emoji, emoji_counter, pre_filtered, pin_channel, new_line, flood, spoiler, nsfw, suspicious_ads, mute_warning, message_history, edit_message, booster_mute_warning, mute_unadded, story, admin, at_admin');
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const existing = await db.getLock(group.id, lockType);
    const newStatus = !existing || !existing.is_locked;
    await db.setLock(group.id, lockType, newStatus);
    const statusText = newStatus ? '✅ Locked' : '✖️ Unlocked';
    await ctx.reply(`${statusText} lock: ${lockType}`);
    await logActivity(group.id, ctx.from.id, 'toggle_lock', `Toggled lock ${lockType} to ${newStatus}`);
  });

  // -------------------------------------------------------------------------
  // /silent - Toggle silent mode
  // -------------------------------------------------------------------------
  bot.command('silent', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const existing = await db.getSilentMode(group.id);
    const newStatus = !existing || !existing.is_active;
    await db.setSilentMode(group.id, newStatus);
    await ctx.reply(newStatus ? '🔇 Silent mode activated' : '🔊 Silent mode deactivated');
    await logActivity(group.id, ctx.from.id, 'toggle_silent', `Silent mode ${newStatus ? 'activated' : 'deactivated'}`);
  });

  // -------------------------------------------------------------------------
  // /textcontrol - Set text control limits
  // -------------------------------------------------------------------------
  bot.command('textcontrol', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const maxText = parseInt(args[0], 10) || 0;
    const minText = parseInt(args[1], 10) || 0;
    const maxWords = parseInt(args[2], 10) || 0;
    const minWords = parseInt(args[3], 10) || 0;
    const maxEmoji = parseInt(args[4], 10) || 0;
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    await db.setTextControl(group.id, maxText, minText, maxWords, minWords, maxEmoji);
    await ctx.reply(
      `📝 Text Control updated:\n` +
      `  Max text length: ${maxText || 0} (0 = disabled)\n` +
      `  Min text length: ${minText || 0} (0 = disabled)\n` +
      `  Max word count: ${maxWords || 0} (0 = disabled)\n` +
      `  Min word count: ${minWords || 0} (0 = disabled)\n` +
      `  Max emoji count: ${maxEmoji || 0} (0 = disabled)`
    );
    await logActivity(group.id, ctx.from.id, 'set_textcontrol', `Set text control limits`);
  });

  // -------------------------------------------------------------------------
  // /filter - Manage word filters
  // -------------------------------------------------------------------------
  bot.command('filter', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const action = args[0];
    const word = args[1];
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);

    if (action === 'add' && word) {
      await db.addFilter(group.id, 'word', word);
      await ctx.reply(`✅ Filter added: ${word}`);
      await logActivity(group.id, ctx.from.id, 'add_filter', `Added filter: ${word}`);
    } else if (action === 'remove' && word) {
      await db.removeFilter(group.id, word);
      await ctx.reply(`✖️ Filter removed: ${word}`);
      await logActivity(group.id, ctx.from.id, 'remove_filter', `Removed filter: ${word}`);
    } else if (action === 'list') {
      const filters = await db.getFilters(group.id);
      if (filters.length === 0) {
        await ctx.reply('No filters configured.');
      } else {
        let text = '🙊 Filters:\n\n';
        filters.forEach((f, i) => {
          text += `${i + 1}. ${f.filter_value}\n`;
        });
        await ctx.reply(text);
      }
    } else {
      await ctx.reply('Usage: /filter add <word> | /filter remove <word> | /filter list');
    }
  });

  // -------------------------------------------------------------------------
  // /smartanswer - Manage smart answers
  // -------------------------------------------------------------------------
  bot.command('smartanswer', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const action = args[0];
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);

    if (action === 'add') {
      const trigger = args[1];
      const response = args.slice(2).join(' ');
      if (!trigger || !response) {
        await ctx.reply('Usage: /smartanswer add <trigger> <response>');
        return;
      }
      await db.addSmartAnswer(group.id, trigger, response);
      await ctx.reply(`✅ Smart answer added: "${trigger}" → "${response}"`);
      await logActivity(group.id, ctx.from.id, 'add_smartanswer', `Added smart answer: ${trigger}`);
    } else if (action === 'remove') {
      const trigger = args[1];
      if (!trigger) {
        await ctx.reply('Usage: /smartanswer remove <trigger>');
        return;
      }
      await db.removeSmartAnswer(group.id, trigger);
      await ctx.reply(`✖️ Smart answer removed: ${trigger}`);
      await logActivity(group.id, ctx.from.id, 'remove_smartanswer', `Removed smart answer: ${trigger}`);
    } else if (action === 'list') {
      const answers = await db.getSmartAnswers(group.id);
      if (answers.length === 0) {
        await ctx.reply('No smart answers configured.');
      } else {
        let text = '🤖 Smart Answers:\n\n';
        answers.forEach((a, i) => {
          text += `${i + 1}. "${a.trigger_text}" → "${a.response_text}"\n`;
        });
        await ctx.reply(text);
      }
    } else {
      await ctx.reply('Usage: /smartanswer add <trigger> <response> | /smartanswer remove <trigger> | /smartanswer list');
    }
  });

  // -------------------------------------------------------------------------
  // /autopin - Toggle auto-pin
  // -------------------------------------------------------------------------
  bot.command('autopin', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);
    const existing = await db.getAutoPin(group.id);
    if (existing) {
      await pool.query('DELETE FROM auto_pin WHERE group_id = $1', [group.id]);
      await ctx.reply('✖️ Auto-pin disabled');
      await logActivity(group.id, ctx.from.id, 'disable_autopin', 'Disabled auto-pin');
    } else {
      // Pin the current reply target or last message
      const replyTo = ctx.message.reply_to_message;
      if (!replyTo) {
        await ctx.reply('Reply to a message to auto-pin it, or use /settings to configure.');
        return;
      }
      try {
        await ctx.telegram.pinChatMessage(group.telegram_id, replyTo.message_id);
        await db.setAutoPin(group.id, replyTo.message_id);
        await ctx.reply('✅ Auto-pin enabled and message pinned');
        await logActivity(group.id, ctx.from.id, 'enable_autopin', `Enabled auto-pin for message ${replyTo.message_id}`);
      } catch (e) {
        await ctx.reply('Failed to pin message. Make sure I have pin permissions.');
      }
    }
  });

  // -------------------------------------------------------------------------
  // /autosilent - Configure auto silent mode
  // -------------------------------------------------------------------------
  bot.command('autosilent', async (ctx) => {
    await db.upsertUser(ctx.from);
    if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
    const admin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
    if (!admin && !isSuperAdmin(ctx.from.id)) {
      await ctx.reply(ctx.t('admin_only', {}, ctx.from.id));
      return;
    }
    const args = ctx.message.text.trim().split(/\s+/).slice(1);
    const action = args[0];
    const timeZone = args[1] || '+3.30';
    await db.ensureGroup(ctx.chat);
    const group = await db.getGroupByTelegramId(ctx.chat.id);

    if (action === 'enable') {
      await db.setAutoSilent(group.id, true, timeZone);
      await ctx.reply(`⚡️ Auto silent mode enabled (timezone: ${timeZone})`);
      await logActivity(group.id, ctx.from.id, 'enable_autosilent', `Enabled auto silent: ${timeZone}`);
    } else if (action === 'disable') {
      await db.setAutoSilent(group.id, false, timeZone);
      await ctx.reply('⚡️ Auto silent mode disabled');
      await logActivity(group.id, ctx.from.id, 'disable_autosilent', 'Disabled auto silent');
    } else {
      await ctx.reply('Usage: /autosilent enable <timezone> | /autosilent disable\nExample: /autosilent enable +3.30');
    }
  });
}

module.exports = { handleCommands };
