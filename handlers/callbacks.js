/**
 * Grand Ethio Techs - Callback Query Handlers
 * Handles inline keyboard button presses
 */

const db = require('../services/db');
const { t, isAdmin, isSuperAdmin, logActivity, getUserLang, checkAllChannelsSubscribed } = require('../utils/helpers');
const config = require('../config/config');

/**
 * Get chat ID from callback context - ctx.chat may not always be present
 */
function getChatFromCtx(ctx) {
  // Try ctx.chat first
  if (ctx.chat && ctx.chat.id) return ctx.chat;
  // Try message.chat (the message the keyboard was attached to)
  if (ctx.message && ctx.message.chat && ctx.message.chat.id) return ctx.message.chat;
  // Try inline_message
  if (ctx.inlineMessage && ctx.inlineMessage.chat && ctx.inlineMessage.chat.id) return ctx.inlineMessage.chat;
  return null;
}

/**
 * Register all callback query handlers on the bot
 */
function handleCallbacks(bot) {
  bot.action(/^admin_(.+)$/, async (ctx) => {
    try {
      const action = ctx.match[1];
      await db.upsertUser(ctx.from);

      const chat = getChatFromCtx(ctx);
      if (!chat) {
        await ctx.answerCbQuery('Unable to determine group context.');
        return;
      }

      // Verify actual Telegram admin status
      const isGroupAdmin = await isAdmin(ctx.from.id, chat.id);
      const isSuper = isSuperAdmin(ctx.from.id);
      if (!isGroupAdmin && !isSuper) {
        await ctx.answerCbQuery(ctx.t('admin_only', {}, ctx.from.id));
        return;
      }

      await db.ensureGroup(chat);
      const group = await db.getGroupByTelegramId(chat.id);
      const settings = await db.getGroupSettings(group.id);
      const target = settings ? settings.target_additions : config.defaultTargetAdditions;
      const channelMode = settings ? settings.channel_verification : false;

      // -----------------------------------------------------------------
      // Main dashboard
      // -----------------------------------------------------------------
      if (action === 'back') {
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
            ]
          ]
        };
        await ctx.editMessageText(
          ctx.t('admin_dashboard', {}, ctx.from.id) +
          '\n\nTarget additions: ' + target +
          '\nChannel verification: ' + (channelMode ? 'Enabled' : 'Disabled') +
          '\nLanguage: ' + (settings ? settings.language : 'en').toUpperCase(),
          { reply_markup: keyboard }
        );
      }

      // -----------------------------------------------------------------
      // Statistics
      // -----------------------------------------------------------------
      else if (action === 'stats') {
        const stats = await db.getExtendedStats(group.id);
        await ctx.editMessageText(
          ctx.t('stats_title', { group: chat.title }, ctx.from.id) + '\n\n' +
          ctx.t('stats_total_additions', { count: stats.totalAdditions }, ctx.from.id) + '\n' +
          ctx.t('stats_verified', { count: stats.verifiedMembers }, ctx.from.id) + '\n' +
          ctx.t('stats_pending', { count: stats.pendingMembers }, ctx.from.id) + '\n' +
          ctx.t('stats_channels', { count: stats.requiredChannels }, ctx.from.id) + '\n' +
          '\nNew members today: ' + stats.newMembersToday +
          '\nNew members this week: ' + stats.newMembersThisWeek +
          '\nNew members this month: ' + stats.newMembersThisMonth +
          '\nAdditions today: ' + stats.additionsToday +
          '\nAdditions this week: ' + stats.additionsThisWeek +
          '\nAdditions this month: ' + stats.additionsThisMonth +
          '\n\nTarget additions: ' + target +
          '\nChannel verification: ' + (channelMode ? 'Enabled' : 'Disabled'),
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: 'Back', callback_data: 'admin_back' }]
              ]
            }
          }
        );
      }

      // -----------------------------------------------------------------
      // Channels
      // -----------------------------------------------------------------
      else if (action === 'channels') {
        const channels = await db.getChannels(group.id);
        let text = 'Required Channels:\n\n';
        if (channels.length === 0) {
          text += 'None configured.';
        } else {
          channels.forEach((c, i) => {
            text += `${i + 1}. ${c.channel_username || c.channel_id}\n`;
          });
        }
        text += '\nUse /channels to add or remove channels.';
        await ctx.editMessageText(text, {
          reply_markup: {
            inline_keyboard: [
              [{ text: 'Toggle Channel Mode', callback_data: 'admin_toggle_channelmode' }],
              [{ text: 'Back', callback_data: 'admin_back' }]
            ]
          }
        });
      }

      else if (action === 'toggle_channelmode') {
        const newMode = !channelMode;
        await db.toggleChannelVerification(group.id, newMode);
        await ctx.answerCbQuery(newMode ? ctx.t('channel_mode_enabled', {}, ctx.from.id) : ctx.t('channel_mode_disabled', {}, ctx.from.id));
        // Refresh channels view
        const channels = await db.getChannels(group.id);
        let text = 'Required Channels:\n\n';
        if (channels.length === 0) {
          text += 'None configured.';
        } else {
          channels.forEach((c, i) => {
            text += `${i + 1}. ${c.channel_username || c.channel_id}\n`;
          });
        }
        text += '\nChannel verification: ' + (newMode ? 'Enabled' : 'Disabled') +
          '\nUse /channels to add or remove channels.';
        await ctx.editMessageText(text, {
          reply_markup: {
            inline_keyboard: [
              [{ text: 'Toggle Channel Mode', callback_data: 'admin_toggle_channelmode' }],
              [{ text: 'Back', callback_data: 'admin_back' }]
            ]
          }
        });
      }

      // -----------------------------------------------------------------
      // Settings
      // -----------------------------------------------------------------
      else if (action === 'settings') {
        await ctx.editMessageText(
          ctx.t('settings_title', {}, ctx.from.id) + '\n\n' +
          ctx.t('settings_target', { target: target }, ctx.from.id) + '\n' +
          ctx.t('settings_channel_mode', { mode: channelMode ? 'Enabled' : 'Disabled' }, ctx.from.id) + '\n' +
          ctx.t('settings_language', { lang: (settings ? settings.language : 'en').toUpperCase() }, ctx.from.id) + '\n' +
          ctx.t('settings_anti_spam', { status: (settings ? settings.anti_spam : true) ? 'Enabled' : 'Disabled' }, ctx.from.id) + '\n' +
          ctx.t('settings_warning_limit', { limit: settings ? settings.warning_limit : config.defaultWarningLimit }, ctx.from.id) +
          '\n\nUse /settarget, /welcome, /language commands to change settings.',
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: 'Back', callback_data: 'admin_back' }]
              ]
            }
          }
        );
      }

      // -----------------------------------------------------------------
      // Leaderboard
      // -----------------------------------------------------------------
      else if (action === 'leaderboard') {
        const keyboard = {
          inline_keyboard: [
            [
              { text: 'Top 10 (All-time)', callback_data: 'admin_lb_alltime' },
              { text: 'Top 20 (All-time)', callback_data: 'admin_lb_alltime20' }
            ],
            [
              { text: 'Daily', callback_data: 'admin_lb_daily' },
              { text: 'Weekly', callback_data: 'admin_lb_weekly' }
            ],
            [
              { text: 'Monthly', callback_data: 'admin_lb_monthly' },
              { text: 'Back', callback_data: 'admin_back' }
            ]
          ]
        };
        await ctx.editMessageText(ctx.t('leaderboard_title', {}, ctx.from.id) + '\n\nSelect a period:', {
          reply_markup: keyboard
        });
      }

      else if (action === 'lb_alltime') {
        const leaderboard = await db.getLeaderboard(group.id, 10);
        let text = 'Leaderboard - Top 10 (All-time)\n\n';
        if (leaderboard.length === 0) {
          text += ctx.t('leaderboard_empty', {}, ctx.from.id);
        } else {
          leaderboard.forEach((entry, i) => {
            text += `#${i + 1}. ${entry.user_id} - ${entry.additions} additions\n`;
          });
        }
        await ctx.editMessageText(text, {
          reply_markup: { inline_keyboard: [[{ text: 'Back', callback_data: 'admin_leaderboard' }]] }
        });
      }

      else if (action === 'lb_alltime20') {
        const leaderboard = await db.getLeaderboard(group.id, 20);
        let text = 'Leaderboard - Top 20 (All-time)\n\n';
        if (leaderboard.length === 0) {
          text += ctx.t('leaderboard_empty', {}, ctx.from.id);
        } else {
          leaderboard.forEach((entry, i) => {
            text += `#${i + 1}. ${entry.user_id} - ${entry.additions} additions\n`;
          });
        }
        await ctx.editMessageText(text, {
          reply_markup: { inline_keyboard: [[{ text: 'Back', callback_data: 'admin_leaderboard' }]] }
        });
      }

      else if (action === 'lb_daily') {
        const leaderboard = await db.getLeaderboardByPeriod(group.id, 'daily', 10);
        let text = 'Leaderboard - Top 10 (Daily)\n\n';
        if (leaderboard.length === 0) {
          text += ctx.t('leaderboard_empty', {}, ctx.from.id);
        } else {
          leaderboard.forEach((entry, i) => {
            text += `#${i + 1}. ${entry.user_id} - ${entry.additions} additions\n`;
          });
        }
        await ctx.editMessageText(text, {
          reply_markup: { inline_keyboard: [[{ text: 'Back', callback_data: 'admin_leaderboard' }]] }
        });
      }

      else if (action === 'lb_weekly') {
        const leaderboard = await db.getLeaderboardByPeriod(group.id, 'weekly', 10);
        let text = 'Leaderboard - Top 10 (Weekly)\n\n';
        if (leaderboard.length === 0) {
          text += ctx.t('leaderboard_empty', {}, ctx.from.id);
        } else {
          leaderboard.forEach((entry, i) => {
            text += `#${i + 1}. ${entry.user_id} - ${entry.additions} additions\n`;
          });
        }
        await ctx.editMessageText(text, {
          reply_markup: { inline_keyboard: [[{ text: 'Back', callback_data: 'admin_leaderboard' }]] }
        });
      }

      else if (action === 'lb_monthly') {
        const leaderboard = await db.getLeaderboardByPeriod(group.id, 'monthly', 10);
        let text = 'Leaderboard - Top 10 (Monthly)\n\n';
        if (leaderboard.length === 0) {
          text += ctx.t('leaderboard_empty', {}, ctx.from.id);
        } else {
          leaderboard.forEach((entry, i) => {
            text += `#${i + 1}. ${entry.user_id} - ${entry.additions} additions\n`;
          });
        }
        await ctx.editMessageText(text, {
          reply_markup: { inline_keyboard: [[{ text: 'Back', callback_data: 'admin_leaderboard' }]] }
        });
      }

      // -----------------------------------------------------------------
      // Moderation
      // -----------------------------------------------------------------
      else if (action === 'moderation') {
        const exemptions = await db.getExemptions(group.id);
        await ctx.editMessageText(
          'Moderation Settings\n\n' +
          'Use these commands:\n' +
          '/warn <user> [reason] - Warn a member\n' +
          '/mute <user> [minutes] - Temporary mute\n' +
          '/unmute <user> - Unmute a member\n' +
          '/ban <user> [reason] - Ban a member\n' +
          '/unban <user> - Unban a member\n' +
          '/exempt <user> - Exempt from verification\n' +
          '/lookup <user> - Member lookup\n' +
          '/prohibitedwords - List prohibited words\n' +
          '/addword <word> - Add prohibited word\n' +
          '/removeword <word> - Remove prohibited word\n\n' +
          'Exempted members: ' + exemptions.length,
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: 'Back', callback_data: 'admin_back' }]
              ]
            }
          }
        );
      }

      // -----------------------------------------------------------------
      // Welcome
      // -----------------------------------------------------------------
      else if (action === 'welcome') {
        const welcomeMsg = settings ? settings.welcome_message : 'Not set';
        const welcomeEnabled = settings ? settings.welcome_enabled : true;
        await ctx.editMessageText(
          'Welcome Messages: ' + (welcomeEnabled ? 'Enabled' : 'Disabled') + '\n\n' +
          'Current message:\n' + welcomeMsg +
          '\n\nUse /welcome <message> to set a custom welcome message.',
          {
            reply_markup: {
              inline_keyboard: [
                [{ text: 'Back', callback_data: 'admin_back' }]
              ]
            }
          }
        );
      }

      // -----------------------------------------------------------------
      // Exemptions
      // -----------------------------------------------------------------
      else if (action === 'exempt') {
        const exemptions = await db.getExemptions(group.id);
        let text = 'Exempted Members:\n\n';
        if (exemptions.length === 0) {
          text += 'None';
        } else {
          exemptions.forEach(e => {
            text += `- ${e.user_telegram_id}\n`;
          });
        }
        text += '\nUse /exempt <user> to exempt, /lookup <user> to check.';
        await ctx.editMessageText(text, {
          reply_markup: {
            inline_keyboard: [
              [{ text: 'Back', callback_data: 'admin_back' }]
            ]
          }
        });
      }

      // -----------------------------------------------------------------
      // Activity Logs
      // -----------------------------------------------------------------
      else if (action === 'activity') {
        const logs = await db.getActivityLogs(group.id, 20);
        let text = 'Recent Activity:\n\n';
        if (logs.length === 0) {
          text += 'No activity logged.';
        } else {
          logs.forEach(l => {
            const userInfo = l.user_telegram_id ? ` (user: ${l.user_telegram_id})` : '';
            text += `- ${l.action}${userInfo}: ${l.details || 'N/A'}\n`;
          });
        }
        await ctx.editMessageText(text, {
          reply_markup: {
            inline_keyboard: [
              [{ text: 'Back', callback_data: 'admin_back' }]
            ]
          }
        });
      }

      await ctx.answerCbQuery();
    } catch (err) {
      console.error('Callback handler error:', err);
      try {
        await ctx.answerCbQuery('An error occurred.');
      } catch (e) {
        // Ignore
      }
    }
  });

  // Handle channel subscription verification callback
  bot.action(/^verify_channels$/, async (ctx) => {
    try {
      await db.upsertUser(ctx.from);
      const chat = getChatFromCtx(ctx);
      if (!chat || (chat.type !== 'group' && chat.type !== 'supergroup')) {
        await ctx.answerCbQuery('This only works in groups.');
        return;
      }
      await db.ensureGroup(chat);
      const group = await db.getGroupByTelegramId(chat.id);
      const settings = await db.getGroupSettings(group.id);
      const channelVerificationEnabled = settings ? settings.channel_verification : false;

      if (!channelVerificationEnabled) {
        await ctx.answerCbQuery('Channel verification is not enabled.');
        return;
      }

      const subscribed = await checkAllChannelsSubscribed(ctx, group.id, ctx.from.id);
      await db.setChannelsSubscribed(group.id, ctx.from.id, subscribed);
      const additionsCount = await db.getAdditionCount(group.id, ctx.from.id);
      const target = settings ? settings.target_additions : config.defaultTargetAdditions;
      const additionsDone = additionsCount >= target;
      const fullyVerified = additionsDone && subscribed;
      await db.setVerified(group.id, ctx.from.id, fullyVerified);
      await db.setAdditionsCompleted(group.id, ctx.from.id, additionsDone);
      await ctx.answerCbQuery(fullyVerified ? 'Verification complete! You are unlocked.' : 'Not all requirements completed yet.');
    } catch (err) {
      console.error('verify_channels callback error:', err);
      try {
        await ctx.answerCbQuery('An error occurred.');
      } catch (e) {
        // Ignore
      }
    }
  });
}

module.exports = { handleCallbacks };
