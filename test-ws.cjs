const WebSocket = require('ws');
const ws = new WebSocket('ws://localhost:3000/live');
ws.on('open', () => {
  console.log('connected');
  ws.send(JSON.stringify({ setup: true }));
});
ws.on('message', (msg) => {
  console.log('received:', msg.toString());
  process.exit(0);
});
ws.on('error', (err) => {
  console.error('error:', err);
  process.exit(1);
});
