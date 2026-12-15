import express from 'express';
import fs from 'fs';
import path from 'path';
import cors from 'cors';

const app = express();

// 1. 强制字符集中间件 (必须放在最前面)
// 这行代码会强制给所有响应加上 charset=utf-8 头部，彻底消灭问号
app.use((req, res, next) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  next();
});

app.use(cors());
app.use(express.json({ limit: '50mb' }));

const DB_DIR = '/data/data/com.termux/files/home/projects/线材优化套裁系统/database/';
const PUBLIC_DIR = '/data/data/com.termux/files/home/projects/线材优化套裁系统/public_json_editor';

if (!fs.existsSync(DB_DIR)) {
  fs.mkdirSync(DB_DIR, { recursive: true });
}

// 2. 托管静态网页
// 注意：如果这行报错，请检查文件夹名是否真的叫 public_json_editor
app.use('/', express.static(PUBLIC_DIR));

// --- API 接口 ---

app.get('/api/files', (req, res) => {
  try {
    const files = fs.readdirSync(DB_DIR).filter(f => f.endsWith('.json'));
    // 注意：发送 JSON 时，res.json 会自动把 Content-Type 改回 application/json
    res.json({ success: true, files });
  } catch (error) {
    res.status(500).json({ success: false, error: '无法读取目录' });
  }
});

app.get('/api/file/:filename', (req, res) => {
  try {
    const filePath = path.join(DB_DIR, req.params.filename);
    if (fs.existsSync(filePath)) {
      const data = fs.readFileSync(filePath, 'utf-8');
      res.json({ success: true, data: JSON.parse(data) });
    } else {
      res.status(404).json({ success: false, error: '文件不存在' });
    }
  } catch (error) {
    res.status(500).json({ success: false, error: '文件内容损坏' });
  }
});

app.post('/api/file/:filename', (req, res) => {
  try {
    const filePath = path.join(DB_DIR, req.params.filename);
    fs.writeFileSync(filePath, JSON.stringify(req.body, null, 2), 'utf-8');
    res.json({ success: true, message: '保存成功' });
  } catch (error) {
    res.status(500).json({ success: false, error: '写入失败' });
  }
});

app.listen(3030, () => {
  console.log('✅ 字符集增强版后台已启动: http://localhost:3030');
});