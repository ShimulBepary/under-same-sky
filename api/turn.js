// Short-lived TURN logins from Cloudflare Realtime, so two devices on different networks (phone data, strict NAT) can still connect.
// shortcut: anyone can call this and spend relay quota (1,000 GB/month free); add rate limiting if the app gets real traffic.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const id = process.env.CF_TURN_KEY_ID, token = process.env.CF_TURN_API_TOKEN;
  if (!id || !token) return res.status(503).json({ iceServers: [] });
  try {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${id}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 21600 }),
    });
    if (!r.ok) return res.status(502).json({ iceServers: [] });
    const { iceServers } = await r.json();
    res.status(200).json({ iceServers: Array.isArray(iceServers) ? iceServers : [iceServers] });
  } catch {
    res.status(502).json({ iceServers: [] });
  }
}
