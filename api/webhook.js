/**
 * Grand Ethio Techs - Vercel Webhook Handler
 * Serverless entry point for Vercel deployment
 */

const { Telegraf } = require('telegraf');
require('dotenv').config();

const { handleCommands } = require('../handlers/commands');
const { handleMessages } = require('../handlers/messages');
const { handleCallbacks } = require('../handlers/callbacks');
const db = require('../services/db');

// Create bot instance
const bot = new Telegraf(process.env.BOT_TOKEN);

// Register handlers
handleCommands(bot);
handleMessages(bot);
handleCallbacks(bot);

// Error handling
bot.catch((err, ctx) => {
  console.error('Bot error:', err);
});

// Register bot commands with Telegram on cold start
const BOT_COMMANDS = [
  { command: 'start', description: 'Start the bot' },
  { command: 'help', description: 'Help and instructions' },
  { command: 'admin', description: 'Administrator dashboard' },
  { command: 'stats', description: 'Group statistics' },
  { command: 'settarget', description: 'Set direct-addition target' },
  { command: 'channels', description: 'Manage required channels' },
  { command: 'channelmode', description: 'Enable/disable channel verification' },
  { command: 'verify', description: 'Manually verify a member' },
  { command: 'exempt', description: 'Exempt a member' },
  { command: 'setcount', description: 'Adjust member addition count' },
  { command: 'resetcount', description: 'Reset member addition count' },
  { command: 'leaderboard', description: 'Display top members' },
  { command: 'settings', description: 'Group settings' },
  { command: 'broadcast', description: 'Send group announcements' },
  { command: 'check', description: 'Check verification status' },
  { command: 'instructions', description: 'Show verification instructions' },
  { command: 'language', description: 'Change language (en/am)' },
  { command: 'warn', description: 'Warn a member' },
  { command: 'mute', description: 'Temporary mute a member' },
  { command: 'unmute', description: 'Unmute a member' },
  { command: 'ban', description: 'Ban a member' },
  { command: 'unban', description: 'Unban a member' },
  { command: 'welcome', description: 'Set welcome message' },
  { command: 'lookup', description: 'Member lookup' },
  { command: 'prohibitedwords', description: 'List prohibited words' },
  { command: 'addword', description: 'Add prohibited word' },
  { command: 'removeword', description: 'Remove prohibited word' },
  { command: 'createcompetition', description: 'Create a competition' },
  { command: 'competition', description: 'List active competitions' },
  { command: 'joincompetition', description: 'Join a competition' },
  { command: 'endcompetition', description: 'End a competition' }
];

let commandsRegistered = false;

async function ensureCommandsRegistered() {
  if (!commandsRegistered) {
    try {
      await bot.telegram.setMyCommands(BOT_COMMANDS);
      commandsRegistered = true;
      console.log('Bot commands registered with Telegram');
    } catch (err) {
      console.error('Failed to register commands:', err.message);
    }
  }
}

// Export the webhook handler for Vercel
module.exports = async (req, res) => {
  try {
    // Ensure commands are registered on first request
    await ensureCommandsRegistered();

    // Handle webhook updates
    if (req.method === 'POST' && req.body && req.body.update_id) {
      await bot.handleUpdate(req.body, res);
      return res.status(200).send('OK');
    }

    // Health check
    res.status(200).send('Grand Ethio Techs Bot is running');
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(500).send('Internal Server Error');
  }
};
