import { createServer } from 'node:http';

const PORT = 4319;
const DEMO_APPS = ['chrome.exe', 'steam.exe', 'code.exe', 'spotify.exe', 'explorer.exe'];
let tick = 0;

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);

  if (url.pathname === '/api/metrics') {
    const cpu = Math.floor(Math.random() * 30) + 35;
    const ramUsed = Number((Math.random() * 4 + 18).toFixed(1));
    const gpu = Math.floor(Math.random() * 25) + 10;
    const netDown = Math.floor(Math.random() * 50) + 50;
    tick += 1;
    const activeForegroundApp = DEMO_APPS[Math.floor(tick / 5) % DEMO_APPS.length];

    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(
      JSON.stringify({
        cpu_usage_pct: cpu,
        ram_total_gb: 32,
        ram_used_gb: ramUsed,
        gpu_usage_pct: gpu,
        disk_total_gb: 1000,
        disk_used_gb: 720,
        net_down_mbps: netDown,
        net_up_mbps: Math.floor(Math.random() * 20) + 10,
        active_foreground_app: activeForegroundApp,
        processes: [
          {
            name: 'chrome.exe',
            ram_mb: Math.floor(Math.random() * 1500) + 1200,
            cpu_pct: Number((Math.random() * 15).toFixed(1)),
            connections: [
              { ip: '142.250.183.14', port: 443, domain: 'google.com', bytes_sent: 5_200_000, bytes_received: 21_000_000, protocol: 'TCP' },
              { ip: '34.117.59.81', port: 80, domain: 'doubleclick.net', bytes_sent: 180_000, bytes_received: 640_000, protocol: 'TCP' },
            ],
          },
          {
            name: 'vscode.exe',
            ram_mb: 850,
            cpu_pct: 5.2,
            connections: [
              { ip: '140.82.121.4', port: 443, domain: 'github.com', bytes_sent: 900_000, bytes_received: 4_100_000, protocol: 'TCP' },
            ],
          },
          {
            name: 'discord.exe',
            ram_mb: 420,
            cpu_pct: 2.1,
            connections: [
              { ip: '162.159.128.233', port: 443, domain: 'discord.gg', bytes_sent: 2_400_000, bytes_received: 9_800_000, protocol: 'UDP' },
            ],
          },
        ],
      }),
    );
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

server.listen(PORT, () => {
  console.log(`Mock Cortex Signal Desk listening on http://localhost:${PORT}`);
  console.log(`Endpoint: http://localhost:${PORT}/api/metrics`);
});
