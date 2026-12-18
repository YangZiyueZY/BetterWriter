#!/usr/bin/env node
// 纸墨 / Paper & Ink — 纸张主题对比度自查
// 用法: node docs/design/check-contrast.mjs
// 说明: 校验 8 套纸张主题中「文本 ≥ 4.5:1（WCAG 2.1 AA 正文）」「UI 边界/焦点环 ≥ 3:1（WCAG 1.4.11）」两档要求。
//       数值与 docs/design/paper-ink-mockups.html 的 CSS 令牌一一对应；如修改令牌，请同步本文件并重跑。

const THEMES = {
  moon: {
    name: "月白", bg: "#FAF8F3", surface: "#FFFFFF", surface2: "#F4F1EA",
    ink: "#1C1B19", ink2: "#57534B", ink3: "#6B655B",
    line: "#E7E1D6", lineControl: "#8C8577",
    accent: "#B4432F", accentHover: "#9C3725", accentInk: "#FFFFFF", accentSoft: "#B4432F", accentSoftAlpha: 0.10,
    success: "#3F6B4F", warning: "#8A6116", danger: "#B4432F",
  },
  mung: {
    name: "绿豆沙", bg: "#ECF2E5", surface: "#F8FBF4", surface2: "#E3ECDA",
    ink: "#1D241B", ink2: "#4F5B4A", ink3: "#5E6A58",
    line: "#D3DEC9", lineControl: "#7E8D73",
    accent: "#A8432E", accentHover: "#903624", accentInk: "#FFFFFF", accentSoft: "#A8432E", accentSoftAlpha: 0.10,
    success: "#3F6B4F", warning: "#7D5A12", danger: "#A8432E",
  },
  almond: {
    name: "杏仁黄", bg: "#F7F3D8", surface: "#FDFBEC", surface2: "#F0EAC8",
    ink: "#22211A", ink2: "#5B5846", ink3: "#6A664F",
    line: "#E3DDBD", lineControl: "#928A68",
    accent: "#A8402C", accentHover: "#8F3423", accentInk: "#FFFFFF", accentSoft: "#A8402C", accentSoftAlpha: 0.10,
    success: "#466240", warning: "#7C5810", danger: "#A8402C",
  },
  autumn: {
    name: "秋叶褐", bg: "#F5EADD", surface: "#FCF6EE", surface2: "#EFE0CE",
    ink: "#2A211A", ink2: "#6A5747", ink3: "#74604F",
    line: "#E2D1BE", lineControl: "#927A64",
    accent: "#A33F28", accentHover: "#89331F", accentInk: "#FFFFFF", accentSoft: "#A33F28", accentSoftAlpha: 0.10,
    success: "#4A6040", warning: "#7C5510", danger: "#A33F28",
  },
  sky: {
    name: "海天蓝", bg: "#E7EEF6", surface: "#F7FAFD", surface2: "#DDE8F3",
    ink: "#17212B", ink2: "#4B5A68", ink3: "#566575",
    line: "#D1DDEA", lineControl: "#71879E",
    accent: "#A8402C", accentHover: "#8F3423", accentInk: "#FFFFFF", accentSoft: "#A8402C", accentSoftAlpha: 0.10,
    success: "#3D6450", warning: "#7B5812", danger: "#A8402C",
  },
  aurora: {
    name: "极光灰", bg: "#EDEDF0", surface: "#F8F8FA", surface2: "#E4E4E9",
    ink: "#1D1D21", ink2: "#52525B", ink3: "#5E5E67",
    line: "#DADAE0", lineControl: "#85858F",
    accent: "#A8402C", accentHover: "#8F3423", accentInk: "#FFFFFF", accentSoft: "#A8402C", accentSoftAlpha: 0.10,
    success: "#3E6350", warning: "#7B5812", danger: "#A8402C",
  },
  grass: {
    name: "青草绿", bg: "#EDF3DA", surface: "#F8FCEF", surface2: "#E2ECC8",
    ink: "#1F2417", ink2: "#525A42", ink3: "#5E664B",
    line: "#D9E2C1", lineControl: "#808E66",
    accent: "#A8402C", accentHover: "#8F3423", accentInk: "#FFFFFF", accentSoft: "#A8402C", accentSoftAlpha: 0.10,
    success: "#3F6541", warning: "#7A5910", danger: "#A8402C",
  },
  night: {
    name: "夜读", bg: "#171614", surface: "#1F1D1A", surface2: "#292622",
    ink: "#EDE8DE", ink2: "#BDB5A7", ink3: "#A1998B",
    line: "#35322C", lineControl: "#7C776D",
    accent: "#E08A6E", accentHover: "#EC9C82", accentInk: "#1A1210", accentSoft: "#E08A6E", accentSoftAlpha: 0.16,
    success: "#8FB894", warning: "#D9B36C", danger: "#E08A6E",
  },
};

const hexToRgb = (hex) => hex.replace("#", "").match(/../g).map((h) => parseInt(h, 16));
const toLin = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const luminance = (hex) => { const [r, g, b] = hexToRgb(hex).map(toLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const la = luminance(a), lb = luminance(b); const hi = Math.max(la, lb), lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05); };
const blend = (fg, bg, alpha) => "#" + hexToRgb(fg).map((c, i) => Math.round(c * alpha + hexToRgb(bg)[i] * (1 - alpha)).toString(16).padStart(2, "0")).join("");
const ratio = (n) => n.toFixed(2);

// 文本对：要求 ≥ 4.5:1
const TEXT_PAIRS = [
  ["墨色 ink / 纸底 bg", (t) => contrast(t.ink, t.bg)],
  ["墨色 ink / 表面 surface", (t) => contrast(t.ink, t.surface)],
  ["墨色 ink / 次级表面 surface-2", (t) => contrast(t.ink, t.surface2)],
  ["次级墨 ink-2 / 纸底 bg", (t) => contrast(t.ink2, t.bg)],
  ["次级墨 ink-2 / 表面 surface", (t) => contrast(t.ink2, t.surface)],
  ["次级墨 ink-2 / 次级表面 surface-2", (t) => contrast(t.ink2, t.surface2)],
  ["三级墨 ink-3 / 纸底 bg（占位、说明）", (t) => contrast(t.ink3, t.bg)],
  ["三级墨 ink-3 / 表面 surface", (t) => contrast(t.ink3, t.surface)],
  ["三级墨 ink-3 / 次级表面 surface-2", (t) => contrast(t.ink3, t.surface2)],
  ["强调色 accent / 纸底 bg", (t) => contrast(t.accent, t.bg)],
  ["强调色 accent / 表面 surface", (t) => contrast(t.accent, t.surface)],
  ["强调色 accent / 选中底 accent-soft（叠在表面）", (t) => contrast(t.accent, blend(t.accentSoft, t.surface, t.accentSoftAlpha))],
  ["按钮字 accent-ink / 强调底 accent", (t) => contrast(t.accentInk, t.accent)],
  ["按钮字 accent-ink / 强调悬停 accent-hover", (t) => contrast(t.accentInk, t.accentHover)],
  ["成功 success / 纸底 bg", (t) => contrast(t.success, t.bg)],
  ["成功 success / 表面 surface", (t) => contrast(t.success, t.surface)],
  ["警示 warning / 纸底 bg", (t) => contrast(t.warning, t.bg)],
  ["警示 warning / 表面 surface", (t) => contrast(t.warning, t.surface)],
  ["危险 danger / 纸底 bg", (t) => contrast(t.danger, t.bg)],
  ["危险 danger / 表面 surface", (t) => contrast(t.danger, t.surface)],
];

// 非文本（UI 边界、焦点环）：要求 ≥ 3:1
const UI_PAIRS = [
  ["控件边框 line-control / 纸底 bg", (t) => contrast(t.lineControl, t.bg)],
  ["控件边框 line-control / 表面 surface", (t) => contrast(t.lineControl, t.surface)],
  ["焦点环 accent / 纸底 bg", (t) => contrast(t.accent, t.bg)],
  ["焦点环 accent / 表面 surface", (t) => contrast(t.accent, t.surface)],
];

let failures = 0;
console.log("纸墨 / Paper & Ink — 对比度自查（WCAG 2.1 AA）");
console.log("文本 ≥ 4.5:1 · UI 边界与焦点环 ≥ 3:1\n");

const keys = Object.keys(THEMES);
for (const key of keys) {
  const t = THEMES[key];
  const fails = [];
  let minText = Infinity;
  for (const [label, fn] of TEXT_PAIRS) {
    const r = fn(t);
    if (r < minText) minText = r;
    if (r < 4.5) fails.push(label + " = " + ratio(r) + " (< 4.5)");
  }
  for (const [label, fn] of UI_PAIRS) {
    const r = fn(t);
    if (r < 3) fails.push(label + " = " + ratio(r) + " (< 3.0)");
  }
  failures += fails.length;
  const status = fails.length === 0 ? "PASS" : "FAIL";
  console.log("[" + status + "] " + key.padEnd(7) + " " + t.name + " · 墨/纸 " + ratio(contrast(t.ink, t.bg)) + ":1 · 次级墨/纸 " + ratio(contrast(t.ink2, t.bg)) + ":1 · 三级墨/纸 " + ratio(contrast(t.ink3, t.bg)) + ":1 · 强调/纸 " + ratio(contrast(t.accent, t.bg)) + ":1 · 主按钮字 " + ratio(contrast(t.accentInk, t.accent)) + ":1 · 控件边框/纸 " + ratio(contrast(t.lineControl, t.bg)) + ":1");
  for (const f of fails) console.log("        ✗ " + f);
}

console.log("\n汇总： " + (failures === 0 ? "8 套纸张全部通过（文本 " + TEXT_PAIRS.length + " 项 + UI " + UI_PAIRS.length + " 项）。" : failures + " 项未通过，请调整令牌。"));
process.exit(failures === 0 ? 0 : 1);
