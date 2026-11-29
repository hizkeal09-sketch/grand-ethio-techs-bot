module.exports = async (req, res) => {
  if (req.method === 'POST' && req.body && req.body.update_id) {
    return res.status(200).send('OK');
  }
  res.status(200).send('Grand Ethio Techs Bot is running');
};