/**
 * Grand Ethio Techs - Message Handlers
 * Handles new_chat_members, left_chat_member, text messages, and moderation
 */

const db = require('../services/db');
const { t, formatUserName, formatMention, logActivity, isVerificationComplete, isAdmin, isSuperAdmin, getUserLang, checkRateLimit, updateChannelVerificationStatus } = require('../utils/helpers');
const config = require('../config/config');

/**
 * Register all message handlers on the bot
 */
function handleMessages(bot) {

  // -------------------------------------------------------------------------
  // Handle new chat members (direct member addition detection)
  // -------------------------------------------------------------------------
  bot.on('new_chat_members', async (ctx) => {
    try {
      if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;

      await db.upsertUser(ctx.from);
      await db.ensureGroup(ctx.chat);
      const group = await db.getGroupByTelegramId(ctx.chat.id);
      const settings = await db.getGroupSettings(group.id);
      const target = settings ? settings.target_additions : config.defaultTargetAdditions;

      const newMembers = ctx.message.new_chat_members || [];
      const adder = ctx.from; // the person who added them

      for (const member of newMembers) {
        // Skip bots
        if (member.is_bot) continue;

        await db.upsertUser(member);

        // Check if this is an unattributed join
        const isSelfJoin = adder && adder.id === member.id;
        const isBotAdd = adder && adder.is_bot;
        const isUnattributed = isSelfJoin || isBotAdd || !adder;

        // Check if already a member (rejoin)
        const existingVerification = await db.getVerification(group.id, member.id);
        const alreadyMember = existingVerification !== null;

        let counted = false;

        if (!isUnattributed && !alreadyMember && adder && !adder.is_bot) {
          counted = await db.recordMemberAddition(
            group.id,
            adder.id,
            member.id,
            'new_chat_members'
          );
        }

        // Ensure verification record exists for the new member
        await db.ensureVerification(group.id, member.id);

        // If the adder got credit, update their additions_completed status
        if (counted && adder && !adder.is_bot) {
          const adderCount = await db.getAdditionCount(group.id, adder.id);
          const additionsDone = adderCount >= target;
          await db.setAdditionsCompleted(group.id, adder.id, additionsDone);

          // Notify the adder via DM (with fallback)
          try {
            const remaining = Math.max(0, target - adderCount);
            await ctx.telegram.sendMessage(
              adder.id,
              ctx.t('addition_counted', {
                name: formatUserName(member),
                current: adderCount,
                target: target
              }, adder.id)
            );
          } catch (e) {
            // User hasn't started bot privately - post in group instead
            try {
              await ctx.reply(
                ctx.t('addition_counted', {
                  name: formatUserName(member),
                  current: adderCount,
                  target: target
                }, ctx.from.id)
              );
            } catch (e2) {
              // Ignore
            }
          }
        }

        // Post welcome message in the GROUP (not just DM)
        const isExempt = await db.isExempt(group.id, member.id);
        const currentCount = await db.getAdditionCount(group.id, member.id);
        const remaining = Math.max(0, target - currentCount);

        // Group welcome message
        try {
          if (isExempt) {
            await ctx.reply(
              ctx.t('welcome_exempt', { name: formatUserName(member), group: ctx.chat.title }, ctx.from.id)
            );
          } else {
            await ctx.reply(
              ctx.t('welcome_new_member', {
                name: formatUserName(member),
                group: ctx.chat.title,
                target: target,
                current: currentCount,
                remaining: remaining
              }, ctx.from.id)
            );
          }
        } catch (e) {
          console.error('Failed to post group welcome:', e.message);
        }

        // DM welcome to new member (may fail if they haven't started bot)
        try {
          if (isExempt) {
            await ctx.telegram.sendMessage(
              member.id,
              ctx.t('welcome_exempt', { name: formatUserName(member), group: ctx.chat.title }, member.id)
            );
            await db.setVerified(group.id, member.id, true);
            await db.setAdditionsCompleted(group.id, member.id, true);
          } else {
            await ctx.telegram.sendMessage(
              member.id,
              ctx.t('welcome_new_member', {
                name: formatUserName(member),
                group: ctx.chat.title,
                target: target,
                current: currentCount,
                remaining: remaining
              }, member.id)
            );
          }
        } catch (e) {
          // User hasn't started bot privately - group message already posted above
        }

        // Restrict the new member from sending messages (unless exempt)
        if (!isExempt) {
          try {
            await ctx.telegram.restrictChatMember(group.telegram_id, member.id, {
              can_send_messages: false,
              can_send_media_messages: false,
              can_send_polls: false,
              can_send_other_messages: false,
              can_add_web_page_previews: false,
              can_change_info: false,
              can_invite_users: false,
              can_pin_messages: false
            });
          } catch (e) {
            console.error('Failed to restrict new member:', e.message);
            // Bot may not have restrict permissions - post warning in group
            try {
              await ctx.reply('⚠️ I need "Restrict Members" permission to enforce verification. Please grant it in group settings.');
            } catch (e2) {
              // Ignore
            }
          }
        }

        await logActivity(group.id, adder ? adder.id : null, 'new_member_join', `New member ${member.id} joined, counted=${counted}, exempt=${isExempt}`);
      }
    } catch (err) {
      console.error('new_chat_members handler error:', err);
    }
  });

  // -------------------------------------------------------------------------
  // Handle left chat members
  // -------------------------------------------------------------------------
  bot.on('left_chat_member', async (ctx) => {
    try {
      if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
      await db.ensureGroup(ctx.chat);
      const group = await db.getGroupByTelegramId(ctx.chat.id);
      const leftMember = ctx.message.left_chat_member;
      if (leftMember && !leftMember.is_bot) {
        await logActivity(group.id, leftMember.id, 'member_left', `Member ${leftMember.id} left`);
        // Permanent counting: addition records are NOT deleted when members leave
      }
    } catch (err) {
      console.error('left_chat_member handler error:', err);
    }
  });

  // -------------------------------------------------------------------------
  // Handle text messages in groups (moderation, restrictions)
  // -------------------------------------------------------------------------
  bot.on('text', async (ctx) => {
    try {
      if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) return;
      await db.upsertUser(ctx.from);

      await db.ensureGroup(ctx.chat);
      const group = await db.getGroupByTelegramId(ctx.chat.id);
      const settings = await db.getGroupSettings(group.id);

      // Check if user is admin - admins bypass restrictions
      const isGroupAdmin = await isAdmin(ctx.from.id, ctx.chat.id, bot);
      const isSuper = isSuperAdmin(ctx.from.id);
      if (isGroupAdmin || isSuper) return;

      // Check exemption
      const isExempt = await db.isExempt(group.id, ctx.from.id);
      if (isExempt) return;

      // Rate limiting
      if (!checkRateLimit(ctx.from.id, 20, 60000)) {
        try {
          await ctx.deleteMessage();
        } catch (e) {}
        try {
          await ctx.telegram.sendMessage(
            ctx.from.id,
            ctx.t('rate_limited', {}, ctx.from.id)
          );
        } catch (e) {}
        return;
      }

      // Lock enforcement
      const locks = await db.getAllLocks(group.id);
      const lockMap = {};
      locks.forEach(l => { lockMap[l.lock_type] = l.is_locked; });

      const silentMode = await db.getSilentMode(group.id);
      if (silentMode && silentMode.is_active) {
        try {
          await ctx.deleteMessage();
        } catch (e) {}
        return;
      }

      // Content type locks
      if (ctx.message.voice && lockMap.voice) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_voice', 'Deleted voice message');
        return;
      }
      if (ctx.message.audio && lockMap.audio) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_audio', 'Deleted audio message');
        return;
      }
      if (ctx.message.photo && lockMap.image) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_image', 'Deleted image message');
        return;
      }
      if (ctx.message.video && lockMap.film) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_film', 'Deleted video message');
        return;
      }
      if (ctx.message.document && lockMap.file) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_file', 'Deleted file message');
        return;
      }
      if (ctx.message.contact && lockMap.contact) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_contact', 'Deleted contact message');
        return;
      }
      if (ctx.message.game && lockMap.game) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_game', 'Deleted game message');
        return;
      }
      if (ctx.message.location && lockMap.location) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_location', 'Deleted location message');
        return;
      }
      if (ctx.message.sticker && lockMap.sticker) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_sticker', 'Deleted sticker message');
        return;
      }
      if (ctx.message.animation && lockMap.gif) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_gif', 'Deleted GIF message');
        return;
      }
      if (ctx.message.forward_from && lockMap.forward) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_forward', 'Deleted forwarded message');
        return;
      }
      if (ctx.message.text && lockMap.link) {
        const hasLink = /(https?:\/\/|t\.me\/|telegram\.me\/)/i.test(ctx.message.text);
        if (hasLink) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_link', 'Deleted message with link');
          return;
        }
      }
      if (ctx.message.text && lockMap.site) {
        const hasSite = /\.(com|org|net|io|me|xyz|site|online|web)/i.test(ctx.message.text);
        if (hasSite) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_site', 'Deleted message with site domain');
          return;
        }
      }
      if (ctx.message.text && lockMap.at) {
        const hasAt = /@\w+/i.test(ctx.message.text);
        if (hasAt) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_at', 'Deleted message with @mention');
          return;
        }
      }
      if (ctx.message.text && lockMap.bot_command) {
        if (ctx.message.entities && ctx.message.entities.some(e => e.type === 'bot_command')) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_bot_command', 'Deleted bot command message');
          return;
        }
      }
      if (ctx.message.poll && lockMap.poll) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_poll', 'Deleted poll message');
        return;
      }
      if (ctx.message.reply_markup && ctx.message.reply_markup.inline_keyboard && lockMap.inline_button) {
        await ctx.deleteMessage();
        await logActivity(group.id, ctx.from.id, 'lock_inline_button', 'Deleted message with inline button');
        return;
      }

      // Text control limits
      const textControl = await db.getTextControl(group.id);
      if (textControl && ctx.message.text) {
        const text = ctx.message.text;
        if (textControl.max_text_length > 0 && text.length > textControl.max_text_length) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_max_text', 'Deleted message exceeding max text length');
          return;
        }
        if (textControl.min_text_length > 0 && text.length < textControl.min_text_length) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_min_text', 'Deleted message below min text length');
          return;
        }
        const wordCount = text.split(/\s+/).filter(w => w.length > 0).length;
        if (textControl.max_word_count > 0 && wordCount > textControl.max_word_count) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_max_words', 'Deleted message exceeding max word count');
          return;
        }
        if (textControl.min_word_count > 0 && wordCount < textControl.min_word_count) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_min_words', 'Deleted message below min word count');
          return;
        }
        const emojiCount = (text.match(/\p{Emoji}/gu) || []).length;
        if (textControl.max_emoji_count > 0 && emojiCount > textControl.max_emoji_count) {
          await ctx.deleteMessage();
          await logActivity(group.id, ctx.from.id, 'lock_max_emoji', 'Deleted message exceeding max emoji count');
          return;
        }
      }

      // Filter check
      if (ctx.message.text) {
        const filters = await db.getFilters(group.id);
        for (const f of filters) {
          if (ctx.message.text.toLowerCase().includes(f.filter_value.toLowerCase())) {
            try {
              await ctx.deleteMessage();
            } catch (e) {}
            await logActivity(group.id, ctx.from.id, 'lock_filter', `Deleted message containing filtered word: ${f.filter_value}`);
            return;
          }
        }
      }

      // Smart answer check
      if (ctx.message.text) {
        const answers = await db.getSmartAnswers(group.id);
        for (const a of answers) {
          if (ctx.message.text.toLowerCase().includes(a.trigger_text.toLowerCase())) {
            try {
              await ctx.reply(a.response_text);
            } catch (e) {}
            break;
          }
        }
      }

      // Prohibited word filtering
      if (settings && settings.link_restrictions) {
        const prohibitedWord = await db.checkProhibitedWords(group.id, ctx.message.text || '');
        if (prohibitedWord) {
          try {
            await ctx.deleteMessage();
          } catch (e) {}
          try {
            await ctx.telegram.sendMessage(
              ctx.from.id,
              ctx.t('word_removed_msg', {}, ctx.from.id)
            );
          } catch (e) {}
          await logActivity(group.id, ctx.from.id, 'prohibited_word', `Used prohibited word: ${prohibitedWord}`);
          return;
        }
      }

      // Link restriction
      if (settings && settings.link_restrictions) {
        const hasLink = /(https?:\/\/|t\.me\/|telegram\.me\/)/i.test(ctx.message.text || '');
        if (hasLink) {
          try {
            await ctx.deleteMessage();
          } catch (e) {}
          try {
            await ctx.telegram.sendMessage(
              ctx.from.id,
              ctx.t('link_removed', {}, ctx.from.id)
            );
          } catch (e) {}
          await logActivity(group.id, ctx.from.id, 'link_restriction', 'Posted a link');
          return;
        }
      }

      // Check channel subscription status first (if channel verification enabled)
      if (settings && settings.channel_verification) {
        const channelSubscribed = await updateChannelVerificationStatus(ctx, group.id, ctx.from.id);
        if (!channelSubscribed) {
          try {
            await ctx.deleteMessage();
          } catch (e) {}
          const channels = await db.getChannels(group.id);
          const channelList = channels.map(c => c.channel_username || c.channel_id).join('\n');
          try {
            await ctx.telegram.sendMessage(
              ctx.from.id,
              ctx.t('channel_required', {}, ctx.from.id) + '\n' + channelList
            );
          } catch (e) {}
          return;
        }
      }

      // Check verification
      const complete = await isVerificationComplete(group.id, ctx.from.id);
      if (!complete) {
        try {
          await ctx.deleteMessage();
        } catch (e) {
          // cannot delete
        }
        const target = settings ? settings.target_additions : config.defaultTargetAdditions;
        const current = await db.getAdditionCount(group.id, ctx.from.id);
        try {
          await ctx.telegram.sendMessage(
            ctx.from.id,
            ctx.t('verification_instructions', {
              target: target,
              current: current
            }, ctx.from.id) +
            '\n\n' + (settings && settings.channel_verification ? ctx.t('channel_required', {}, ctx.from.id) : '')
          );
        } catch (e) {
          // user may have blocked bot - post in group as reply
          try {
            await ctx.reply(
              ctx.t('verification_instructions', {
                target: target,
                current: current
              }, ctx.from.id)
            );
          } catch (e2) {
            // Ignore
          }
        }
      }
    } catch (err) {
      console.error('text handler error:', err);
    }
  });
}

module.exports = { handleMessages };
