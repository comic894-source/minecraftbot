require('dotenv').config();
const axios = require('axios');
const express = require('express');

// Validate environment variables
const FONNTE_TOKEN = process.env.FONNTE_TOKEN;
const GROUP_ID = process.env.GROUP_ID;
const SERVER_IP = process.env.SERVER_IP;
const CHECK_INTERVAL = parseInt(process.env.CHECK_INTERVAL || '60000', 10);
const INITIAL_PORT = parseInt(process.env.PORT || '3000', 10);

if (!FONNTE_TOKEN || FONNTE_TOKEN === 'TOKEN_FONNTE') {
  console.error('[ERROR] FONNTE_TOKEN is not configured properly in .env');
  process.exit(1);
}

if (!GROUP_ID) {
  console.error('[ERROR] GROUP_ID is not configured in .env');
  process.exit(1);
}

if (!SERVER_IP || SERVER_IP === 'IP_SERVER_ATERNOS') {
  console.error('[ERROR] SERVER_IP is not configured in .env');
  process.exit(1);
}

console.log('[INFO] Starting MinecraftBot...');
console.log('[INFO] MinecraftBot starting with configuration:');
console.log(`- Server IP: ${SERVER_IP}`);
console.log(`- Group ID: ${GROUP_ID}`);
console.log(`- Check Interval: ${CHECK_INTERVAL} ms`);

// Keep track of the last known status
// null = unknown, 'ONLINE', 'OFFLINE'
let lastStatus = null;

// Graceful shutdown on Ctrl+C (SIGINT) and SIGTERM
process.on('SIGINT', () => {
  console.log('\n[INFO] Stopping MinecraftBot (SIGINT)...');
  process.exit(0);
});
process.on('SIGTERM', () => {
  console.log('\n[INFO] Stopping MinecraftBot (SIGTERM)...');
  process.exit(0);
});

/**
 * Sends a WhatsApp notification to the configured Group ID using Fonnte API
 * @param {string} status 'ONLINE' | 'OFFLINE'
 */
async function sendWhatsAppNotification(status) {
  const url = 'https://api.fonnte.com/send';
  let message = '';

  if (status === 'ONLINE') {
    message = `🟢 MINECRAFT SERVER ONLINE\n\nStatus: ONLINE\nSERVER SEKARANG ONLINE\n\nServer berhasil dinyalakan.\nSelamat bermain! 🎮`;
  } else {
    message = `🔴 MINECRAFT SERVER OFFLINE\n\nStatus: OFFLINE\nSERVER OFFLINE GUYS\n\nServer sedang mati atau tidak dapat diakses.`;
  }

  try {
    await axios.post(url, {
      target: GROUP_ID,
      message: message
    }, {
      headers: {
        'Authorization': FONNTE_TOKEN,
        'Content-Type': 'application/json'
      },
      timeout: 10000 // 10 seconds timeout
    });
  } catch (error) {
    const errorMsg = error.response ? JSON.stringify(error.response.data) : error.message;
    console.error(`[ERROR] Failed to send WhatsApp notification via Fonnte API: ${errorMsg}`);
  }
}

/**
 * Checks the status of the Minecraft Java server via api.mcstatus.io
 */
async function checkMinecraftServer() {
  const url = `https://api.mcstatus.io/v2/status/java/${encodeURIComponent(SERVER_IP)}`;

  try {
    const response = await axios.get(url, { timeout: 10000 });
    
    if (response.status === 200 && response.data) {
      const isOnline = response.data.online === true;
      const currentStatus = isOnline ? 'ONLINE' : 'OFFLINE';

      console.log(`[CHECK] Server status: ${currentStatus}`);

      if (currentStatus !== lastStatus) {
        const previousStatus = lastStatus;
        lastStatus = currentStatus;

        if (previousStatus !== null) {
          console.log(`[CHANGE] Status berubah ${previousStatus} → ${currentStatus}`);
        } else {
          console.log(`[CHANGE] Status berubah null → ${currentStatus}`);
        }

        await sendWhatsAppNotification(currentStatus);
        console.log(`[WA] ${currentStatus === 'ONLINE' ? 'Online' : 'Offline'} notification sent`);
      } else {
        console.log(`[NO ACTION] Status tidak berubah`);
      }
    } else {
      console.warn(`[WARNING] Unexpected response status from mcstatus.io API: ${response.status}`);
    }
  } catch (error) {
    if (error.code === 'ECONNABORTED' || error.message.includes('timeout')) {
      console.warn(`[WARNING] Pengecekan server timeout (Server timeout).`);
    } else if (error.response && (error.response.status === 400 || error.response.status === 404)) {
      console.error(`[ERROR] Minecraft server tidak ditemukan (Invalid hostname/IP: ${SERVER_IP}).`);
    } else {
      console.warn(`[WARNING] Gagal memanggil Minecraft status API: ${error.message}`);
    }
  }
}

// Start checking on interval
setInterval(checkMinecraftServer, CHECK_INTERVAL);

// Run the first check immediately
checkMinecraftServer();

// Initialize small Express server for health checks
const app = express();

app.get('/health', (req, res) => {
  res.json({
    status: 'running',
    minecraftServer: SERVER_IP,
    lastKnownStatus: lastStatus || 'INITIALIZING',
    timestamp: new Date().toISOString()
  });
});

app.get('/test-wa', async (req, res) => {
  const url = 'https://api.fonnte.com/send';
  const testMessage = `🧪 *MinecraftBot Test Alert*\n\nWhatsApp connection test is successful!\nConfigured IP: ${SERVER_IP}`;
  
  console.log(`[TEST] Manually triggering WhatsApp test message to: ${GROUP_ID}`);
  
  try {
    const response = await axios.post(url, {
      target: GROUP_ID,
      message: testMessage
    }, {
      headers: {
        'Authorization': FONNTE_TOKEN,
        'Content-Type': 'application/json'
      },
      timeout: 10000
    });
    
    console.log(`[TEST] WhatsApp test sent. Fonnte Response:`, response.data);
    res.json({
      success: true,
      message: 'Test message sent successfully. Please check your WhatsApp group!',
      fonnteResponse: response.data
    });
  } catch (error) {
    const errorMsg = error.response ? error.response.data : error.message;
    console.error(`[TEST ERROR] Failed to send WhatsApp test message:`, errorMsg);
    res.status(500).json({
      success: false,
      message: 'Failed to send test WhatsApp message',
      error: errorMsg
    });
  }
});

/**
 * Starts the Express server with fallback port handling on EADDRINUSE error
 * @param {number} port
 */
function startServer(port) {
  const server = app.listen(port);

  server.on('listening', () => {
    console.log(`[INFO] Web server running on port ${port}.`);
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.log(`[INFO] Port ${port} sedang digunakan.`);
      const nextPort = port + 1;
      console.log(`[INFO] Switching to port ${nextPort}...`);
      startServer(nextPort);
    } else {
      console.error(`[ERROR] Web server error: ${error.message}`);
    }
  });
}

// Start the Express server
startServer(INITIAL_PORT);
