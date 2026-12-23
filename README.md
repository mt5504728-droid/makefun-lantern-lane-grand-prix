# 灯笼巷大奖赛 — 卡丁车竞速

原创俯视角卡丁车游戏：你从第 6 格起步，和 5 位 AI 车手在挂满灯笼的
环形赛道上跑满 3 圈。撞发光的道具箱拿道具，漂移过弯，率先冲过
棋盘格终点线夺冠。

## 玩法

- **W / ↑** 油门，**S / ↓** 刹车·倒车，**A D / ← →** 转向
- **Shift** 漂移，**空格** 使用道具，**按住鼠标** 朝指针方向开
- **P** 暂停，**R** 回到赛道
- 道具：🌶 辣椒加速、🫧 泡泡护盾、🖋 墨汁陷阱（放在身后，踩中打转）
- 橙色箭头是加速带；冲出赛道压草地会明显减速
- HUD 显示圈数、名次、速度、实时名次榜与小地图

## 运行

纯静态文件、无网络请求，桌面浏览器离线可玩：

- 直接打开 `game/index.html`，或
- `node serve.ts` 后访问 http://localhost:8080

`main.ts` 是交件程序（Node 22）：把 `game/` 与 `screenshots/` 复制到
输出目录并生成 `dossier.json`。

## 结构

- `game/` — 游戏本体（index.html + src/main.js + src/style.css）
- `screenshots/` — 游戏实机截图
- `vendor/makefun-game.ts` — make.fun 官方库（原样复制）
- `main.ts` / `serve.ts` — 交件与本地预览

MIT 许可，见 LICENSE。画面、赛道、车手与音效均为原创，代码绘制、
WebAudio 合成，无外部素材。
