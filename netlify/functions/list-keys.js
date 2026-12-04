const { store, todayKey } = require('./_store');

const ONLINE_THRESHOLD_MS = 45 * 1000; // 45 second

function fmtDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'short', timeStyle: 'short' });
}

function fmtDuration(ms) {
  const totalSec = Math.round(ms / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

exports.handler = async (event) => {
  const auth = event.headers['x-admin-secret'];
  if (!auth || auth !== process.env.ADMIN_SECRET) {
    return { statusCode: 401, body: JSON.stringify({ error: 'Unauthorized' }) };
  }

  const db = store();
  const { blobs } = await db.list();
  const today = todayKey();
  const now = Date.now();

  const keys = await Promise.all(
    blobs.map(async (b) => {
      const record = await db.get(b.key, { type: 'json' });
      if (!record) return null;
      const usedToday = record.usage?.[today]?.secondsUsed || 0;

      const devicesArr = record.devices || (record.deviceIds || []).map(id => ({ id, model: 'Unknown (old data)', location: null, sessions: [] }));

      const devices = devicesArr.map(d => {
        const isOnline = d.lastHeartbeat && (now - d.lastHeartbeat) < ONLINE_THRESHOLD_MS;
        const sessions = (d.sessions || []).slice().reverse().map(s => ({
          start: fmtDate(s.start),
          end: fmtDate(s.end),
          duration: fmtDuration((s.end || s.start) - s.start),
        }));
        return {
          id: d.id,
          model: d.model || 'Unknown',
          location: d.location ? d.location.address : 'Not shared',
          online: isOnline,
          lastSeen: d.lastHeartbeat ? fmtDate(d.lastHeartbeat) : 'Never',
          sessions,
        };
      });

      return {
        key: record.key,
        label: record.label || '',
        blocked: record.blocked,
        dailyLimitSeconds: record.dailyLimitSeconds,
        usedTodaySeconds: usedToday,
        remainingTodaySeconds: Math.max(0, record.dailyLimitSeconds - usedToday),
        createdAt: record.createdAt,
        maxDevices: record.maxDevices || 1,
        deviceCount: devices.length,
        devices,
        flagged: !!record.flagged,
        resellerId: record.resellerId || null,
      };
    })
  );

  return {
    statusCode: 200,
    body: JSON.stringify({ ok: true, keys: keys.filter(Boolean) }),
  };
};
