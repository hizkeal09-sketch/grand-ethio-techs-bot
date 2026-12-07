/**
 * Cron endpoint: Auto-delete expired Member Booster group notification messages.
 * Runs every minute via Vercel Cron.
 * Deletes notification messages older than 60 seconds from groups.
 */

require('dotenv').config();
const { Pool } = require('pg');

const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

const BOT_TOKEN = process.env.BOT_TOKEN;
const TELEGRAM_API = 'https://api.telegram.org/bot' + BOT_TOKEN + '/deleteMessage';

async function deleteTelegramMessage(chatId, messageId) {
  try {
    const res = await fetch(TELEGRAM_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, message_id: messageId })
    });
    const json = await res.json();
    if (!json.ok) {
      console.error('Telegram deleteMessage failed:', JSON.stringify(json));
    }
    return json.ok;
  } catch (e) {
    console.error('Telegram deleteMessage error:', e.message);
    return false;
  }
}

module.exports = async (req, res) => {
  let client;
  try {
    client = await pool.connect();

    // Get notifications older than 60 seconds
    const result = await client.query(`
      SELECT id, group_id, message_id
      FROM member_booster_notifications
      WHERE created_at < NOW() - INTERVAL '60 seconds'
    `);

    const rows = result.rows;
    let deletedCount = 0;
    let failedCount = 0;

    for (const row of rows) {
      // Get the telegram chat id for this group
      const chatResult = await client.query('SELECT telegram_id FROM groups WHERE id = $1', [row.group_id]);
      if (chatResult.rows.length === 0) {
        // Group no longer exists, just remove the record
        await client.query('DELETE FROM member_booster_notifications WHERE id = $1', [row.id]);
        continue;
      }
      const chatId = chatResult.rows[0].telegram_id;

      const deleted = await deleteTelegramMessage(chatId, row.message_id);
      if (deleted) deletedCount++;
      else failedCount++;

      // Remove the record regardless of success (to avoid retrying forever)
      await client.query('DELETE FROM member_booster_notifications WHERE id = $1', [row.id]);
    }

    console.log('Booster notification cleanup: deleted=' + deletedCount + ', failed=' + failedCount + ', total=' + rows.length);

    return res.status(200).json({
      ok: true,
      processed: rows.length,
      deleted: deletedCount,
      failed: failedCount
    });
  } catch (err) {
    console.error('Cron booster notification cleanup error:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  } finally {
    if (client) client.release();
  }
};
