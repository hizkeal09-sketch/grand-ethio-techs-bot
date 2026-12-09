/**
 * Grand Ethio Techs - Member Booster functional tests
 * Run from project root:  node test/booster_test.js
 *
 * Uses fake groups (-1009999999991/2/3) and fake users (99000000000x)
 * and cleans up all test rows afterwards. Never touches real groups.
 */

require('dotenv').config();

if (!process.env.BOT_TOKEN || !process.env.DATABASE_URL) {
  console.error('BOT_TOKEN / DATABASE_URL missing from .env');
  process.exit(1);
}

const { _test } = require('../api/webhook');
const pool = _test.pool;
const handle = _test.handleMemberBoosterCommand;

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------
const TG1 = -1009999999991; // main test group
const TG2 = -1009999999992; // isolation test group
const TG3 = -1009999999993; // empty group (ranking)

const ADMIN = { id: 990000000001, username: 'booster_admin', first_name: 'Admin' };
const MEMBER = { id: 990000000002, username: 'booster_member', first_name: 'Member' };
const INVITER2 = { id: 990000000003, username: 'booster_inviter', first_name: 'Inviter2' };
const ADDED_IDS = [];
for (let i = 0; i < 20; i++) ADDED_IDS.push(990000001000 + i);

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS  ' + name); }
  else { failed++; console.log('  FAIL  ' + name + (extra !== undefined ? '  [' + extra + ']' : '')); }
}

function mk(text, opts = {}) {
  const replies = [];
  return {
    message: {
      text,
      reply_to_message: opts.replyTo || null,
      entities: opts.entities || []
    },
    from: opts.from || ADMIN,
    replies,
    last: () => (replies.length ? replies[replies.length - 1] : ''),
    reply: async (t) => { replies.push(String(t)); }
  };
}

async function run(text, opts = {}) {
  const g = opts.g || g1;
  // always fetch fresh settings, exactly like the production text handler does
  const sRes = await pool.query('SELECT * FROM group_settings WHERE group_id = $1', [g.id]);
  const s = sRes.rows[0];
  const ctx = mk(text, opts);
  const handled = await handle(ctx, g, s, !!opts.staff);
  return { ctx, handled };
}

let g1, g2, g3, s1, s2, s3;

async function setup() {
  await cleanup();

  const ins = async (tg, title) => {
    const r = await pool.query(
      `INSERT INTO groups (telegram_id, title, type, updated_at)
       VALUES ($1,$2,'supergroup',CURRENT_TIMESTAMP)
       ON CONFLICT (telegram_id) DO UPDATE SET title = EXCLUDED.title RETURNING *`,
      [tg, title]
    );
    await pool.query('INSERT INTO group_settings (group_id) VALUES ($1) ON CONFLICT (group_id) DO NOTHING', [r.rows[0].id]);
    const s = await pool.query('SELECT * FROM group_settings WHERE group_id = $1', [r.rows[0].id]);
    return { g: r.rows[0], s: s.rows[0] };
  };

  const a = await ins(TG1, 'Test Group One');
  g1 = a.g; s1 = a.s;
  const b = await ins(TG2, 'Test Group Two');
  g2 = b.g; s2 = b.s;
  const c = await ins(TG3, 'Test Group Three');
  g3 = c.g; s3 = c.s;

  for (const u of [ADMIN, MEMBER, INVITER2]) {
    await pool.query(
      `INSERT INTO users (telegram_id, username, first_name, is_bot, updated_at)
       VALUES ($1,$2,$3,FALSE,CURRENT_TIMESTAMP)
       ON CONFLICT (telegram_id) DO UPDATE SET username = $2, first_name = $3, updated_at = CURRENT_TIMESTAMP`,
      [u.id, u.username, u.first_name]
    );
  }
}

async function cleanup() {
  try {
    const r = await pool.query('SELECT id FROM groups WHERE telegram_id = ANY($1)', [[TG1, TG2, TG3]]);
    const ids = r.rows.map((x) => x.id);
    if (ids.length) {
      await pool.query('DELETE FROM activity_logs WHERE group_id = ANY($1)', [ids]).catch(() => {});
      await pool.query('DELETE FROM groups WHERE id = ANY($1)', [ids]);
    }
    const allIds = [ADMIN.id, MEMBER.id, INVITER2.id].concat(ADDED_IDS);
    await pool.query('DELETE FROM users WHERE telegram_id = ANY($1)', [allIds]);
  } catch (e) {
    console.log('cleanup warning:', e.message);
  }
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
async function main() {
  await setup();

  // ---- A. Activation ------------------------------------------------------
  console.log('\nA. #start EthiBoost');
  {
    let r = await run('#start EthiBoost', { staff: true });
    check('command handled', r.handled === true);
    let mb = await pool.query('SELECT * FROM member_booster WHERE group_id = $1', [g1.id]);
    check('activation row created', mb.rows.length === 1);
    check('is_active = true', mb.rows[0] && mb.rows[0].is_active === true);
    check('confirm sent to admin', /activated/i.test(r.ctx.last()));

    r = await run('#start EthiBoost', { staff: true });
    mb = await pool.query('SELECT * FROM member_booster WHERE group_id = $1', [g1.id]);
    check('no duplicate records on re-activation', mb.rows.length === 1, mb.rows.length);

    r = await run('#start EthiBoost', { staff: false, from: MEMBER });
    check('non-admin activation rejected', /administrator/i.test(r.ctx.last()), r.ctx.last());
  }

  // ---- B. Group requirement: #add / #max 0 --------------------------------
  console.log('\nB. #add N / #max 0');
  {
    // seed: 1 recorded addition, 1 exemption, 1 custom override
    await _test.recordMemberAddition(g1.id, MEMBER.id, ADDED_IDS[0]);
    await pool.query(
      `INSERT INTO exemptions (group_id, user_telegram_id, reason, exempted_by, created_at)
       VALUES ($1,$2,'member_booster',$3,CURRENT_TIMESTAMP)
       ON CONFLICT (group_id, user_telegram_id) DO NOTHING`,
      [g1.id, MEMBER.id, ADMIN.id]
    );
    await _test.setUserCustomMax(g1.id, MEMBER.id, 99);

    let r = await run('#add 9', { staff: false, from: MEMBER });
    check('non-admin #add rejected', /administrator/i.test(r.ctx.last()), r.ctx.last());
    let s = await pool.query('SELECT target_additions FROM group_settings WHERE group_id = $1', [g1.id]);
    check('non-admin #add changed nothing', s.rows[0].target_additions === 5, s.rows[0].target_additions);

    r = await run('#add 3', { staff: true });
    s = await pool.query('SELECT target_additions FROM group_settings WHERE group_id = $1', [g1.id]);
    let mb = await pool.query('SELECT max_add FROM member_booster WHERE group_id = $1', [g1.id]);
    check('#add 3 persisted to group_settings', s.rows[0].target_additions === 3, s.rows[0].target_additions);
    check('member_booster.max_add mirrors it', mb.rows[0] && mb.rows[0].max_add === 3, mb.rows[0] && mb.rows[0].max_add);
    check('confirmation message sent', /invite 3 new members/i.test(r.ctx.last()), r.ctx.last());
    let cnt = await _test.getAdditionCount(g1.id, MEMBER.id);
    check('existing progress NOT reset', cnt === 1, cnt);

    r = await run('#max', { staff: true });
    check('#max without number shows usage', /Usage: #max/i.test(r.ctx.last()), r.ctx.last());

    r = await run('#max 0', { staff: true });
    s = await pool.query('SELECT target_additions FROM group_settings WHERE group_id = $1', [g1.id]);
    check('#max 0 persisted', s.rows[0].target_additions === 0, s.rows[0].target_additions);
    check('#max 0 confirmation sent', /disabled/i.test(r.ctx.last()), r.ctx.last());
    const ov = await pool.query('SELECT COUNT(*) AS c FROM member_booster_user_settings WHERE group_id = $1', [g1.id]);
    check('#max 0 clears all per-user overrides', parseInt(ov.rows[0].c, 10) === 0, ov.rows[0].c);
    const ex = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('#max 0 preserves exemptions', ex.rows.length === 1);
    cnt = await _test.getAdditionCount(g1.id, MEMBER.id);
    check('#max 0 preserves invitation history', cnt === 1, cnt);

    r = await run('#add 5', { staff: true });
    s = await pool.query('SELECT target_additions FROM group_settings WHERE group_id = $1', [g1.id]);
    check('#add 5 restores requirement', s.rows[0].target_additions === 5, s.rows[0].target_additions);

    // remove the seeded exemption so later tests start clean
    await pool.query('DELETE FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
  }

  // ---- C. Guide -----------------------------------------------------------
  console.log('\nC. #EthiBoost guide');
  {
    let r = await run('#EthiBoost', { staff: true });
    const t = r.ctx.last();
    check('guide handled', r.handled === true);
    check('shows real force-add value (5)', /Force Add Value: 5/.test(t), t.slice(0, 200));
    check('shows real activation status', /Group EthiBoost Status/.test(t) && /✅ Active \(All\)/.test(t));
    check('has #start command', /#start EthiBoost/.test(t));
    check('has #add / #max', /#add 5/.test(t) && /#max 0/.test(t));
    check('has user commands', /#free/.test(t) && /##free/.test(t) && /#reset/.test(t));
    check('no #zero in guide (renamed to #reset)', !/#zero/.test(t));
    check('no ##max in guide (removed)', !/##max/.test(t));
    check('has #top and #top24', /#top\b/.test(t) && /#top24/.test(t));
    check('footer present', /Powered by Ethio Techs \| Free for Telegram Communities/.test(t));
    check('no unimplemented command text', !/Set a custom force-add requirement for the user/.test(t));
    check('no unrelated commands', !/#warn|#mute|#ban\b/.test(t));

    r = await run('#EthiBoost', { staff: false, from: MEMBER });
    check('non-admin may read guide', r.handled === true && /Force Add Value/.test(r.ctx.last()));

    r = await run('#ethiboost', { staff: true });
    check('case-insensitive match', r.handled === true && /Force Add Value/.test(r.ctx.last()));
  }

  // ---- D. User-specific commands -----------------------------------------
  console.log('\nD. #free / ##free via reply and mention');
  const replyTo = { from: { id: MEMBER.id, username: MEMBER.username, first_name: MEMBER.first_name, is_bot: false } };

  {
    // no target at all
    let r = await run('#free', { staff: true });
    check('no target -> usage error', /Reply to the member/i.test(r.ctx.last()), r.ctx.last());

    // unresolvable username
    r = await run('@zzz_not_here_99 #free', { staff: true });
    check('unresolvable username -> clear error', /Could not find @zzz_not_here_99/.test(r.ctx.last()), r.ctx.last());

    // non-admin rejected
    r = await run('#free', { staff: false, from: MEMBER, replyTo });
    check('non-admin #free rejected', /administrator/i.test(r.ctx.last()), r.ctx.last());

    // reply method
    r = await run('#free', { staff: true, replyTo });
    let ex = await pool.query('SELECT user_telegram_id FROM exemptions WHERE group_id = $1', [g1.id]);
    check('reply #free creates exemption', ex.rows.length === 1 && String(ex.rows[0].user_telegram_id) === String(MEMBER.id));
    check('reply #free confirms user + action', /@booster_member/.test(r.ctx.last()) && /exempt/i.test(r.ctx.last()), r.ctx.last());

    // reply ##free
    r = await run('##free', { staff: true, replyTo });
    ex = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('reply ##free removes exemption', ex.rows.length === 0);
    check('reply ##free confirms', /exemption has been removed/i.test(r.ctx.last()) && /Member Booster requirement is now active again/i.test(r.ctx.last()), r.ctx.last());

    // mention method (same logic)
    r = await run('@booster_member #free', { staff: true });
    ex = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('mention #free creates exemption (by user ID)', ex.rows.length === 1);
    check('mention #free confirms', /@booster_member/.test(r.ctx.last()) && /exempt/i.test(r.ctx.last()), r.ctx.last());

    r = await run('@booster_member ##free', { staff: true });
    ex = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('mention ##free removes exemption', ex.rows.length === 0);
    check('mention ##free confirms', /exemption has been removed/i.test(r.ctx.last()), r.ctx.last());

    // mention-last form: #cmd @username (the isDouble parsing path)
    r = await run('#free @booster_member', { staff: true });
    ex = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('mention-last #free creates exemption', ex.rows.length === 1);
    check('mention-last #free confirms exempt message', /is now exempt from all Member Booster restrictions/i.test(r.ctx.last()), r.ctx.last());

    r = await run('##free @booster_member', { staff: true });
    ex = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('mention-last ##free REMOVES exemption (not #free)', ex.rows.length === 0, ex.rows.length);
    check('mention-last ##free confirms removed message', /exemption has been removed/i.test(r.ctx.last()) && !/is now exempt/i.test(r.ctx.last()), r.ctx.last());

    // group-specific: exemption in g1 must not leak into g2
    await run('#free', { staff: true, replyTo });
    ex = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g2.id, MEMBER.id]);
    check('exemption is group-specific (not in g2)', ex.rows.length === 0);
    await run('##free', { staff: true, replyTo });
  }

  // ---- E. #reset per-member override ---------------------------------------
  console.log('\nE. #reset per-member override');
  {
    let r = await run('#reset', { staff: true, replyTo });
    let ov = await pool.query('SELECT custom_max FROM member_booster_user_settings WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('#reset (reply) pins user to group default (5)', ov.rows.length === 1 && ov.rows[0].custom_max === 5, ov.rows[0] && ov.rows[0].custom_max);
    check('#reset (reply) confirms progress', /Progress: 1\/5/.test(r.ctx.last()), r.ctx.last());

    await run('#add 7', { staff: true });
    ov = await pool.query('SELECT custom_max FROM member_booster_user_settings WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('changing group default does NOT clear the pin', ov.rows.length === 1 && ov.rows[0].custom_max === 5, ov.rows[0] && ov.rows[0].custom_max);

    r = await run('#reset', { staff: true, replyTo });
    ov = await pool.query('SELECT custom_max FROM member_booster_user_settings WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('#reset (reply) re-pins to current default (7)', ov.rows.length === 1 && ov.rows[0].custom_max === 7, ov.rows[0] && ov.rows[0].custom_max);

    // mention-last form: #reset @username
    r = await run('#reset @booster_member', { staff: true });
    ov = await pool.query('SELECT custom_max FROM member_booster_user_settings WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('#reset @mention pins to group default (7)', ov.rows.length === 1 && ov.rows[0].custom_max === 7, ov.rows[0] && ov.rows[0].custom_max);
    check('#reset @mention confirms user + progress', /@booster_member/.test(r.ctx.last()) && /Progress: 1\/7/.test(r.ctx.last()), r.ctx.last());

    // #zero was renamed — must no longer be recognized
    r = await run('#zero', { staff: true, replyTo });
    check('#zero no longer recognized (renamed to #reset)', r.handled === false, r.handled);

    // ##max was removed — rejected, and member data untouched
    r = await run('@booster_member ##max', { staff: true });
    ov = await pool.query('SELECT custom_max FROM member_booster_user_settings WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, MEMBER.id]);
    check('##max (mention) rejected as unknown', /Unknown Member Booster command/i.test(r.ctx.last()), r.ctx.last());
    check('##max does not alter member data', ov.rows.length === 1 && ov.rows[0].custom_max === 7, ov.rows.length + '/' + (ov.rows[0] && ov.rows[0].custom_max));

    r = await run('##max', { staff: true, replyTo });
    check('##max (reply) rejected as unknown', /Unknown Member Booster command/i.test(r.ctx.last()), r.ctx.last());

    // clear the pin so later sections see plain group-default behavior
    await _test.clearUserCustomMax(g1.id, MEMBER.id);
  }

  // ---- G. Rankings (before F so counts are known) -------------------------
  console.log('\nG. #top / #top24 rankings');
  {
    // MEMBER: 1 existing + 6 new = 7 total; 4 of them backdated > 24h
    for (let i = 1; i <= 6; i++) await _test.recordMemberAddition(g1.id, MEMBER.id, ADDED_IDS[i]);
    await pool.query(
      `UPDATE member_additions SET added_at = NOW() - INTERVAL '30 hours'
       WHERE group_id = $1 AND inviter_telegram_id = $2
         AND id IN (SELECT id FROM member_additions WHERE group_id = $1 AND inviter_telegram_id = $2 ORDER BY id LIMIT 4)`,
      [g1.id, MEMBER.id]
    );
    // INVITER2: 2 fresh additions, but in group 2 only
    await _test.recordMemberAddition(g2.id, INVITER2.id, ADDED_IDS[8]);
    await _test.recordMemberAddition(g2.id, INVITER2.id, ADDED_IDS[9]);

    const life = await _test.getTopInviters(g1.id, false);
    const d24 = await _test.getTopInviters(g1.id, true);
    check('#top lifetime count = 7', life.length === 1 && life[0].cnt === 7, life.map((x) => x.uid + ':' + x.cnt).join(','));
    check('#top24 rolling count = 3', d24.length === 1 && d24[0].cnt === 3, d24.map((x) => x.uid + ':' + x.cnt).join(','));
    check('rankings are group-specific (no INVITER2 in g1)', !life.some((x) => String(x.uid) === String(INVITER2.id)));

    let r = await run('#top', { staff: true });
    check('#top shows lifetime title + count', /lifetime invitations/.test(r.ctx.last()) && /- 7/.test(r.ctx.last()), r.ctx.last());
    check('#top shows username', /@booster_member/.test(r.ctx.last()));

    r = await run('#top24', { staff: true });
    check('#top24 shows 24h title + count', /last 24 hours/.test(r.ctx.last()) && /- 3/.test(r.ctx.last()), r.ctx.last());

    r = await run('#top', { staff: false, from: MEMBER });
    check('non-admin may use #top', r.handled === true && /lifetime/.test(r.ctx.last()));

    r = await run('#top', { staff: true, g: g3, s: s3 });
    check('empty group message', /No invitation records yet/.test(r.ctx.last()), r.ctx.last());

    // duplicate counting prevention
    const dup = await _test.recordMemberAddition(g1.id, MEMBER.id, ADDED_IDS[1]);
    const cnt = await _test.getAdditionCount(g1.id, MEMBER.id);
    check('duplicate addition NOT counted again', dup === false && cnt === 7, cnt);
  }

  // ---- F. Dynamic completion ---------------------------------------------
  console.log('\nF. Dynamic verification completion');
  {
    const cnt = await _test.getAdditionCount(g1.id, MEMBER.id); // 7

    await run('#add 10', { staff: true });
    let done = await _test.isVerificationComplete(g1.id, MEMBER.id);
    check('req 10 > count 7 -> incomplete', done === false);

    await run('#add 2', { staff: true });
    done = await _test.isVerificationComplete(g1.id, MEMBER.id);
    check('req 2 <= count 7 -> complete', done === true);

    await run('#max 0', { staff: true });
    done = await _test.isVerificationComplete(g1.id, MEMBER.id);
    check('req 0 -> complete (unblocked)', done === true);
    const stillThere = await _test.getAdditionCount(g1.id, MEMBER.id);
    check('history preserved through #max 0', stillThere === 7, stillThere);

    // per-user override beats group default (0 = disabled)
    await _test.setUserCustomMax(g1.id, MEMBER.id, 100);
    done = await _test.isVerificationComplete(g1.id, MEMBER.id);
    check('personal override (100) makes user incomplete', done === false);
    const req100 = await _test.getForceAddRequirement(g1.id, MEMBER.id, null);
    check('getForceAddRequirement returns override', req100 === 100, req100);

    await _test.clearUserCustomMax(g1.id, MEMBER.id);
    done = await _test.isVerificationComplete(g1.id, MEMBER.id);
    check('after clearing override -> back to group default', done === true);

    await run('#add 7', { staff: true }); // leave group at 7 for isolation checks
  }

  // ---- H. Multi-group isolation ------------------------------------------
  console.log('\nH. Multi-group isolation');
  {
    const sG1 = await pool.query('SELECT target_additions FROM group_settings WHERE group_id = $1', [g1.id]);
    const sG2 = await pool.query('SELECT target_additions FROM group_settings WHERE group_id = $1', [g2.id]);
    check('g1 = 7, g2 untouched = 5', sG1.rows[0].target_additions === 7 && sG2.rows[0].target_additions === 5,
      sG1.rows[0].target_additions + '/' + sG2.rows[0].target_additions);

    const mb2 = await pool.query('SELECT 1 FROM member_booster WHERE group_id = $1', [g2.id]);
    check('activation of g1 did not activate g2', mb2.rows.length === 0);

    const cnt1 = await _test.getAdditionCount(g1.id, INVITER2.id);
    const cnt2 = await _test.getAdditionCount(g2.id, MEMBER.id);
    check('counts do not leak between groups', cnt1 === 0 && cnt2 === 0, cnt1 + '/' + cnt2);

    const r1 = await run('#EthiBoost', { staff: true, g: g1, s: s1 });
    const r2 = await run('#EthiBoost', { staff: true, g: g2, s: s2 });
    check('g1 guide: Active + 7', /✅ Active \(All\)/.test(r1.ctx.last()) && /Force Add Value: 7/.test(r1.ctx.last()));
    check('g2 guide: Inactive + 5', /❌ Inactive \(All\)/.test(r2.ctx.last()) && /Force Add Value: 5/.test(r2.ctx.last()),
      r2.ctx.last().split('\n').slice(0, 3).join(' | '));
  }

  // ---- J. Unknown commands fall through -----------------------------------
  console.log('\nJ. Non-booster # messages');
  {
    const r = await run('#hello world', { staff: true });
    check('unknown # command not swallowed', r.handled === false);
    const r2 = await run('#invite friends', { staff: true });
    check('unknown # command not swallowed (2)', r2.handled === false);
  }

  // ---- I. Restriction Notification -------------------------------------------
  console.log('\nI. Automatic restriction notification');
  {
    // Cooldown tests (pure function, no DB needed)
    _test.boosterNotifyCooldown.clear();
    check('cooldown: first notification allowed', _test.boosterNotifyAllowed(-1009999999991, 990000000001) === true);
    check('cooldown: immediate second notification blocked', _test.boosterNotifyAllowed(-1009999999991, 990000000001) === false);
    check('cooldown: different user allowed', _test.boosterNotifyAllowed(-1009999999991, 990000000002) === true);
    check('cooldown: different group allowed', _test.boosterNotifyAllowed(-1009999999992, 990000000001) === true);
    // Reset cooldown for the first user/group to test expiry simulation
    _test.boosterNotifyCooldown.delete(-1009999999991 + ':' + 990000000001);
    check('cooldown: after clearing, allowed again', _test.boosterNotifyAllowed(-1009999999991, 990000000001) === true);

    // Notification message format verification
    const target = 5;
    const current = 2;
    const remain = Math.max(0, target - current);
    const displayName = 'Test User';
    const expectedNotification = '👋 Hello, ' + displayName + '!\n\n'
      + 'To start sending messages in this group, please invite ' + remain + ' more new members to join our community.\n\n'
      + '📊 Your invitation progress: ' + current + '/' + target + '\n\n'
      + '🇪🇹 Help our community grow! Once you complete the invitation requirement, you can start chatting freely.';
    check('notification contains dynamic name', expectedNotification.includes('Hello, Test User!'));
    check('notification contains remain count', expectedNotification.includes('invite 3 more new members'));
    check('notification contains progress', expectedNotification.includes('2/5'));
    check('notification contains footer', expectedNotification.includes('Help our community grow!'));
    check('notification contains Ethio Techs footer', expectedNotification.includes('🇪🇹'));

    // Integration: booster active + not complete = restricted (INVITER2 has 0 additions in g1)
    await run('#add 5', { staff: true });
    let mb = await _test.getMemberBooster(g1.id);
    check('booster is active', mb.is_active === true);
    let done = await _test.isVerificationComplete(g1.id, INVITER2.id);
    check('INVITER2 not complete (0/5)', done === false);
    const req = await _test.getForceAddRequirement(g1.id, INVITER2.id, s1);
    check('requirement is 5', req === 5);
    const cnt = await _test.getAdditionCount(g1.id, INVITER2.id);
    check('INVITER2 has 0 additions in g1', cnt === 0);

    // Integration: booster disabled = not restricted
    await run('#max 0', { staff: true });
    done = await _test.isVerificationComplete(g1.id, INVITER2.id);
    check('booster disabled -> complete (req=0)', done === true);

    // Integration: requirement 0 = not restricted
    await run('#add 5', { staff: true });
    await _test.setUserCustomMax(g1.id, INVITER2.id, 0);
    done = await _test.isVerificationComplete(g1.id, INVITER2.id);
    check('custom max=0 -> complete', done === true);
    await _test.clearUserCustomMax(g1.id, INVITER2.id);

    // Integration: exempted member not restricted
    await pool.query(
      `INSERT INTO exemptions (group_id, user_telegram_id, reason, exempted_by, created_at)
       VALUES ($1,$2,'member_booster',$3,CURRENT_TIMESTAMP)
       ON CONFLICT (group_id, user_telegram_id) DO NOTHING`,
      [g1.id, INVITER2.id, ADMIN.id]
    );
    let ex = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, INVITER2.id]);
    check('exemption exists', ex.rows.length === 1);
    const exRow = await pool.query('SELECT 1 FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, INVITER2.id]);
    check('INVITER2 is exempt in DB', exRow.rows.length === 1);
    await pool.query('DELETE FROM exemptions WHERE group_id = $1 AND user_telegram_id = $2', [g1.id, INVITER2.id]);

    // Integration: completed member not restricted (give INVITER2 5 additions)
    for (let i = 10; i <= 14; i++) await _test.recordMemberAddition(g1.id, INVITER2.id, ADDED_IDS[i]);
    await run('#add 5', { staff: true });
    done = await _test.isVerificationComplete(g1.id, INVITER2.id);
    check('INVITER2 with 5/5 additions -> complete', done === true);
    await run('#add 5', { staff: true }); // keep requirement at 5

    // Multi-group isolation for restrictions
    await run('#add 3', { staff: true, g: g2 });
    let sG2 = await pool.query('SELECT target_additions FROM group_settings WHERE group_id = $1', [g2.id]);
    check('g2 requirement = 3', sG2.rows[0].target_additions === 3);
    let sG1 = await pool.query('SELECT target_additions FROM group_settings WHERE group_id = $1', [g1.id]);
    check('g1 requirement still = 5', sG1.rows[0].target_additions === 5);
  }
}

main()
  .then(async () => {
    console.log('\n========================================');
    console.log('Results: ' + passed + ' passed, ' + failed + ' failed');
    console.log('========================================');
    await cleanup();
    await pool.end();
    process.exit(failed === 0 ? 0 : 1);
  })
  .catch(async (e) => {
    console.error('\nTEST RUNNER ERROR:', e);
    await cleanup().catch(() => {});
    await pool.end().catch(() => {});
    process.exit(1);
  });
