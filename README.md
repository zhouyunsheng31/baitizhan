# 百题斩

拍照录题 + 艾宾浩斯遗忘曲线复习的单页应用，部署在 Cloudflare Workers。

## 特性

- **拍照识别**：调用百度千帆 OCR（unlimited-ocr-2 / PaddleOCR-VL）识别题目并按题型分区
- **自动排期**：按 1 / 2 / 4 / 7 / 15 / 30 天的艾宾浩斯间隔编排复习计划
- **复习日历**：GitHub 风格热力图 + 月历视图
- **多主题**：10 种 Material 3 Expressive 颜色主题，支持明暗模式
- **云端同步**：登录后可在多台设备之间同步题目与复习进度

## 开发

```bash
npm install
npm run dev        # 本地 wrangler dev
npm run deploy     # 部署到 Cloudflare
```

环境变量（wrangler secret）：

- `QIANFAN_API_KEY` — 百度千帆 API 密钥
- `AUTH_SECRET` — 账号签名密钥

## 部署

已部署：[baitizhan.zhouyunsheng31.workers.dev](https://baitizhan.zhouyunsheng31.workers.dev)
