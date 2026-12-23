// 灯笼巷大奖赛（Node 22，仅标准库）
// 原创俯视角卡丁车竞速：6 台卡丁车同场、3 圈、道具箱（辣椒加速 /
// 泡泡护盾 / 墨汁陷阱）、加速带、漂移、AI 对手与名次榜。可玩游戏在
// game/：纯静态文件、无网络请求，桌面浏览器离线打开即可玩。本程序负责
// 交件：把 game/ 与 screenshots/ 复制到输出目录，并用 vendored 的
// make.fun 库写出 dossier.json。
// 本地检查：mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
console.log('灯笼巷大奖赛 dossier 已写入 ' + join(out, 'dossier.json'));
