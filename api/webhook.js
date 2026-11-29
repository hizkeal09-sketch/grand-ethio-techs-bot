const { Telegraf } = require('telegraf');
const { Pool } = require('pg');

const bot = new Telegraf(process.env.BOT_TOKEN);
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

bot.command('start', async (ctx) => {
  await ctx.reply('Grand Ethio Techs Bot is running! Use /admin in a group.');
});

bot.command('admin', async (ctx) => {
  if (!ctx.chat || (ctx.chat.type !== 'group' && ctx.chat.type !== 'supergroup')) {
    await ctx.reply('Use this in a group.');
    return;
  }
  await ctx.reply('Admin dashboard - Bot is working!');
});

bot.command('help', async (ctx) => {
  await ctx.reply('/start - Test bot\n/admin - Admin dashboard\n/help - Help');
});

bot.command('settarget', async (ctx) => {
  await ctx.reply('Target set command received.');
});

bot.command('stats', async (ctx) => {
  await ctx.reply('Stats command received.');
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