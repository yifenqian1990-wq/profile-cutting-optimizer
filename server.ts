
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { fileURLToPath } from 'url';
import { Worker } from 'worker_threads';
import { optimizeCutting } from './src/lib/optimizer.server.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', true);
const PORT = parseInt(process.env.API_PORT || '3001', 10);

app.use(cors());
app.use(express.json({ limit: '50mb' }));

// 客户端诊断日志上报接口
app.post('/api/client-log', (req, res) => {
  try {
    const { level = 'info', type = 'App', message = '', detail = null, stack = null } = req.body || {};
    const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress;
    const time = new Date().toLocaleTimeString('zh-CN');
    console.log(`[${time}][ClientLog][${String(level).toUpperCase()}][${ip}] [${type}] ${message}`);
    if (detail) console.log('  -> Detail:', JSON.stringify(detail));
    if (stack) console.log('  -> Stack:', stack);
  } catch (err) {
    console.error('[ClientLog] 记录日志失败:', err);
  }
  res.json({ ok: true });
});

// Task storage
const tasks = new Map<string, {
  status: 'pending' | 'processing' | 'completed' | 'error';
  progress: number;
  result?: any;
  error?: string;
  startTime: number;
  worker?: Worker;
  timeoutHandle?: NodeJS.Timeout;
}>();

// API Routes

// ---- 授权验证：30 天免费试用 + IP 豁免 ----
// 豁免：两个 VPS 的公网 IP、本地回环与局域网地址段（家里本地网络/本地部署）
const EXEMPT_IPS = new Set(['113.20.8.186', '192.227.141.11']);
const TRIAL_DAYS = 30;

function getClientIp(req: any): string {
  const xff = req.headers['x-forwarded-for'];
  const raw = (Array.isArray(xff) ? xff[0] : xff) || req.socket?.remoteAddress || '';
  return String(raw).split(',')[0].trim().replace(/^::ffff:/, '');
}

function isExemptIp(ip: string): boolean {
  if (!ip) return false;
  if (EXEMPT_IPS.has(ip)) return true;
  if (ip === '::1' || ip.startsWith('127.')) return true;
  const m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function licenseDbPath(): string {
  const dbDir = path.join(process.cwd(), 'database');
  if (!fs.existsSync(dbDir)) fs.mkdirSync(dbDir, { recursive: true });
  return path.join(dbDir, 'licenses.json');
}

function loadLicenses(): Record<string, any> {
  const dbPath = licenseDbPath();
  if (!fs.existsSync(dbPath)) return {};
  const content = fs.readFileSync(dbPath, 'utf-8');
  return content.trim() ? JSON.parse(content) : {};
}

function saveLicenses(licenses: Record<string, any>) {
  fs.writeFileSync(licenseDbPath(), JSON.stringify(licenses, null, 2));
}

function licenseExpired(info: any): boolean {
  if (!info || typeof info !== 'object' || !info.expireDate) return false;
  const parts = String(info.expireDate).split('-');
  if (parts.length !== 3) return false;
  const exp = new Date(`${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}T23:59:59.999`);
  return !isNaN(exp.getTime()) && new Date() > exp;
}

// 返回 null 表示放行；返回字符串为拒绝原因。新设备自动登记 30 天免费试用。
function checkAccess(req: any, deviceId: string): { ok: boolean; message?: string; trial?: boolean; expireDate?: string; exempt?: boolean } {
  if (isExemptIp(getClientIp(req))) return { ok: true, exempt: true };
  if (!deviceId) return { ok: false, message: '机器码缺失' };
  let licenses: Record<string, any>;
  try {
    licenses = loadLicenses();
  } catch {
    return { ok: false, message: '后端数据库 JSON 格式错误，请检查 licenses.json 的标点和括号是否成对出现。' };
  }
  const info = licenses[deviceId];
  if (info === undefined) {
    const exp = new Date(Date.now() + TRIAL_DAYS * 24 * 3600 * 1000);
    const expireDate = exp.toISOString().slice(0, 10);
    licenses[deviceId] = { remark: '免费试用', trial: true, startDate: new Date().toISOString().slice(0, 10), expireDate };
    try { saveLicenses(licenses); } catch (e) { console.error('试用登记写入失败', e); }
    return { ok: true, trial: true, expireDate };
  }
  if (licenseExpired(info)) {
    return { ok: false, message: info.trial
      ? `免费试用已于 ${info.expireDate} 到期，请联系管理员授权。`
      : `设备授权已于 ${info.expireDate} 到期。` };
  }
  return { ok: true, trial: !!info.trial, expireDate: info.expireDate };
}

app.post('/api/auth/verify', (req, res) => {
  const { deviceId } = req.body || {};
  const r = checkAccess(req, deviceId || '');
  if (r.ok) {
    res.json({ success: true, trial: !!r.trial, exempt: !!r.exempt, expireDate: r.expireDate });
  } else {
    res.json({ success: false, message: r.message });
  }
});

app.post('/api/optimize', async (req, res) => {
  const { demands, stocks, fixedPlans, settings, purchases = [] } = req.body;
  const access = checkAccess(req, (req.headers['x-device-id'] as string) || req.body.deviceId || '');
  if (!access.ok) {
    return res.status(403).json({ success: false, message: access.message || '未授权' });
  }
  const taskId = uuidv4();
  
  console.log(`[Optimizer] Starting task ${taskId} (Worker Mode)`);
  res.json({ taskId });

  try {
    const workerOptions: any = {
      workerData: { demands, stocks, fixedPlans, settings, purchases }
    };
    if (process.execArgv && process.execArgv.length > 0) {
      workerOptions.execArgv = process.execArgv;
    }
    const worker = new Worker(new URL('./optimizer-worker.ts', import.meta.url), workerOptions);

    const timeoutMinutes = (settings && typeof settings.timeoutMinutes === 'number' && settings.timeoutMinutes > 0)
      ? Number(settings.timeoutMinutes)
      : 10;
    const timeoutMs = timeoutMinutes * 60 * 1000;

    const timeoutHandle = setTimeout(() => {
      const task = tasks.get(taskId);
      if (task && task.status === 'processing') {
        console.log(`[Optimizer] Task ${taskId} timed out (${timeoutMinutes} minute limit), terminating worker`);
        task.status = 'error';
        task.error = `Optimization timed out (${timeoutMinutes} minute limit)`;
        if (task.worker) {
          task.worker.terminate();
        }
      }
    }, timeoutMs);

    tasks.set(taskId, {
      status: 'processing',
      progress: 5, 
      startTime: Date.now(),
      worker,
      timeoutHandle
    });

    worker.on('message', (message) => {
      const task = tasks.get(taskId);
      if (!task) return;

      if (message.type === 'progress') {
        task.progress = message.progress;
      } else if (message.type === 'completed') {
        console.log(`[Optimizer] Task ${taskId} completed`);
        task.status = 'completed';
        task.progress = 100;
        task.result = message.result;
        if (task.timeoutHandle) clearTimeout(task.timeoutHandle);
        worker.terminate();
      } else if (message.type === 'error') {
        console.error(`[Optimizer] Task ${taskId} worker error:`, message.error);
        task.status = 'error';
        task.error = message.error;
        if (task.timeoutHandle) clearTimeout(task.timeoutHandle);
        worker.terminate();
      }
    });

    worker.on('error', (err) => {
      console.error(`[Optimizer] Task ${taskId} worker fatal error:`, err);
      const task = tasks.get(taskId);
      if (task) {
        task.status = 'error';
        task.error = err.message;
        if (task.timeoutHandle) clearTimeout(task.timeoutHandle);
      }
    });

    worker.on('exit', (code) => {
      if (code !== 0) {
        console.log(`[Optimizer] Task ${taskId} worker exited with code ${code}`);
      }
    });

  } catch (err) {
    console.error(`[Optimizer] Task ${taskId} failed to spawn worker, fallback to main thread:`, err);
    tasks.set(taskId, {
      status: 'processing',
      progress: 5,
      startTime: Date.now()
    });
    optimizeCutting(demands, stocks, fixedPlans, settings, purchases, (p) => {
      const task = tasks.get(taskId);
      if (task && task.status === 'processing') task.progress = p;
    }).then(result => {
      const task = tasks.get(taskId);
      if (task) {
        task.status = 'completed';
        task.progress = 100;
        task.result = result;
      }
    }).catch(error => {
      const task = tasks.get(taskId);
      if (task) {
        task.status = 'error';
        task.error = error instanceof Error ? error.message : String(error);
      }
    });
  }
});

app.get('/api/status/:taskId', (req, res) => {
  const task = tasks.get(req.params.taskId);
  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }
  // Return task info but exclude worker and timeoutHandle to avoid JSON serialization error
  const { worker, timeoutHandle, ...safeTask } = task;
  res.json(safeTask);
});

app.post('/api/cancel/:taskId', (req, res) => {
  const { taskId } = req.params;
  const task = tasks.get(taskId);
  if (!task) {
    return res.status(404).json({ error: 'Task not found' });
  }
  if (task.status === 'processing') {
    console.log(`[Optimizer] Task ${taskId} cancelled by user`);
    task.status = 'error';
    task.error = 'Optimization cancelled by user';
    task.progress = 0;
    if (task.timeoutHandle) {
      clearTimeout(task.timeoutHandle);
    }
    if (task.worker) {
      task.worker.terminate();
    }
    return res.json({ success: true, message: 'Optimization stopped' });
  }
  res.json({ success: false, message: 'Task is not running' });
});

// 1. 让 Express 能够识别并提供 dist 文件夹里的静态资源（js, css, 图片等）
const distPath = path.join(process.cwd(), 'dist'); 

// 关键防缓存配置：确保 index.html 永不被浏览器或 CDN 强缓存，保证代码发布即刻生效
app.use((req, res, next) => {
  if (req.path === '/' || req.path.endsWith('.html')) {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }
  next();
});

app.use(express.static(distPath, {
  etag: true,
  lastModified: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
  }
}));

// 2. 兜底路由：把所有非 API 的请求，全部交给 dist/index.html，由前端 React 路由处理
app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.sendFile(path.join(distPath, 'index.html'));
});

// Start explicitly as backend only API server
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Backend API Server running on http://localhost:${PORT}`);
});
