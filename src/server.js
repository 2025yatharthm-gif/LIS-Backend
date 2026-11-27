import os from 'node:os';
import { loadConfig } from './config.js';
import { createDatabase } from './db/database.js';
import { createApp } from './app.js';

function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];

  for (const netList of Object.values(interfaces)) {
    if (!netList) continue;
    for (const net of netList) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return addresses;
}

const config = loadConfig();
const db = createDatabase(config.dbPath);
const app = createApp(db, config);

const server = app.listen(config.port, config.host, () => {
  const lanIps = getLanAddresses();
  console.log(`Institute LIS Backend running on http://localhost:${config.port}`);
  if (config.host === '0.0.0.0' && lanIps.length > 0) {
    for (const ip of lanIps) {
      console.log(`LAN Backend URL: http://${ip}:${config.port}`);
    }
  }
  console.log(`SQLite database: ${config.dbPath}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
