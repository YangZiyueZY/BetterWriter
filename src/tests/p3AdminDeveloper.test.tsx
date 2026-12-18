import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 20000 });
import { clearToasts } from "../components/ui";

const mocks = vi.hoisted(() => {
  const state = { clientLogs: [] as Array<{ ts: number; level: string; msg: string }> };
  return {
    state,
    getMetrics: vi.fn(),
    getBackendLogs: vi.fn(),
    getClientLogs: vi.fn(() => state.clientLogs),
    subscribeClientLogs: vi.fn(() => () => {}),
    clearClientLogs: vi.fn(() => { state.clientLogs = []; }),
  };
});

vi.mock("../services/api", () => ({
  adminApi: {
    getMetrics: mocks.getMetrics,
    getBackendLogs: mocks.getBackendLogs,
  },
}));

vi.mock("../lib/clientLogger", () => ({
  getClientLogs: mocks.getClientLogs,
  subscribeClientLogs: mocks.subscribeClientLogs,
  clearClientLogs: mocks.clearClientLogs,
}));

import { DeveloperModeTab } from "../components/DeveloperModeTab";

const now = Date.now();

const metricsFixture = {
  pid: 4242,
  uptime: 123.4,
  mem: { rss: 104857600, heapUsed: 52428800 },
  hostname: "bw-host",
  loadavg: [0.5, 0.4, 0.3],
  cpu: { percent: 12.34 },
  cpuCount: 8,
  disk: { usedPercent: 42.5, usedBytes: 10737418240 },
  network: { io: { rxBytes: 1048576, txBytes: 2097152 } },
  processes: { list: [{ pid: 1, name: "node", cpu: 1.2, memPercent: 3.4 }] },
};

const backendLogsFixture = [
  { ts: now - 1000, level: "error", module: "auth", msg: "Error: boom\n    at foo (x.js:1)" },
  { ts: now - 2000, level: "info", module: "app", msg: "started" },
];

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
if (typeof globalThis.ResizeObserver === "undefined") {
  (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver = ResizeObserverStub;
}
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
}
if (!Element.prototype.releasePointerCapture) {
  Element.prototype.releasePointerCapture = () => {};
}
if (!Element.prototype.scrollIntoView) {
  Element.prototype.scrollIntoView = () => {};
}

const originalCreateObjectURL = (URL as any).createObjectURL;
const originalRevokeObjectURL = (URL as any).revokeObjectURL;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.clientLogs = [
    { ts: Date.now() - 1000, level: "error", msg: "请求失败" },
    { ts: Date.now() - 2000, level: "warn", msg: "慢查询" },
    { ts: Date.now() - 3000, level: "info", msg: "应用启动" },
  ];
  mocks.getMetrics.mockResolvedValue(metricsFixture);
  mocks.getBackendLogs.mockResolvedValue({ logs: backendLogsFixture });
});

afterEach(() => {
  clearToasts();
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(document, "hidden");
  if (originalCreateObjectURL) {
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: originalCreateObjectURL });
  } else {
    delete (URL as any).createObjectURL;
  }
  if (originalRevokeObjectURL) {
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: originalRevokeObjectURL });
  } else {
    delete (URL as any).revokeObjectURL;
  }
});

describe("DeveloperModeTab", () => {
  it("加载指标、进程表、前后端日志并保留请求参数", async () => {
    render(<DeveloperModeTab />);
    expect(screen.getByRole("status", { name: "正在加载服务器状态" })).toBeInTheDocument();
    expect(await screen.findByText("bw-host")).toBeInTheDocument();
    expect(screen.getByText("pid 4242")).toBeInTheDocument();
    expect(screen.getByText("uptime 123s")).toBeInTheDocument();
    expect(screen.getByText("100 MB")).toBeInTheDocument();
    expect(screen.getByText("heap 50 MB")).toBeInTheDocument();
    expect(screen.getByText("load 0.50 0.40 0.30")).toBeInTheDocument();
    expect(screen.getByText("12.3%")).toBeInTheDocument();
    expect(screen.getByText("8 cores")).toBeInTheDocument();
    expect(screen.getByText("42.5%")).toBeInTheDocument();
    expect(screen.getByText("1 MB RX")).toBeInTheDocument();
    expect(screen.getByText("2 MB TX")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "进程状态（Top）" })).toBeInTheDocument();
    expect(screen.getByText("node")).toBeInTheDocument();
    expect(mocks.getBackendLogs).toHaveBeenCalledWith(expect.objectContaining({
      level: undefined,
      module: undefined,
      q: undefined,
      limit: 500,
      from: expect.any(Number),
      to: expect.any(Number),
    }));

    const backendSection = screen.getByRole("region", { name: "后端日志" });
    expect(await within(backendSection).findByText("started")).toBeInTheDocument();
    expect(backendSection).toHaveTextContent("Error: boom");
    expect(backendSection).toHaveTextContent("at foo (x.js:1)");
    expect(within(backendSection).getByText("[auth]")).toBeInTheDocument();

    const clientSection = screen.getByRole("region", { name: "前端日志" });
    expect(within(clientSection).getByText("应用启动")).toBeInTheDocument();
    expect(within(clientSection).getByText("请求失败")).toBeInTheDocument();
    expect(within(clientSection).getByText("慢查询")).toBeInTheDocument();
  });

  it("轮询在页面可见时每 5 秒刷新，隐藏时暂停，恢复可见时立即刷新", async () => {
    vi.useFakeTimers();
    render(<DeveloperModeTab />);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mocks.getMetrics).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mocks.getMetrics).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(mocks.getMetrics).toHaveBeenCalledTimes(2);
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(mocks.getMetrics).toHaveBeenCalledTimes(3);
  });

  it("前端日志支持关键字/级别筛选、导出与清空", async () => {
    const user = userEvent.setup();
    const createObjectURL = vi.fn(() => "blob:mock");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, writable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, writable: true, value: revokeObjectURL });
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<DeveloperModeTab />);
    const clientSection = screen.getByRole("region", { name: "前端日志" });
    expect(await within(clientSection).findByText("请求失败")).toBeInTheDocument();

    const keyword = within(clientSection).getByLabelText("关键字");
    await user.type(keyword, "失败");
    expect(within(clientSection).getByText("请求失败")).toBeInTheDocument();
    expect(within(clientSection).queryByText("应用启动")).not.toBeInTheDocument();
    await user.clear(keyword);

    const levelSelect = within(clientSection).getByRole("combobox", { name: "前端日志级别" });
    await user.click(levelSelect);
    const warnOption = await screen.findByRole("option", { name: "warn" });
    await user.click(warnOption);
    await waitFor(() => expect(within(clientSection).queryByText("请求失败")).not.toBeInTheDocument());
    expect(within(clientSection).getByText("慢查询")).toBeInTheDocument();
    expect(within(clientSection).queryByText("应用启动")).not.toBeInTheDocument();

    await user.click(within(clientSection).getByRole("button", { name: "导出" }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("已导出前端日志")).toBeInTheDocument();

    await user.click(within(clientSection).getByRole("button", { name: "清空" }));
    expect(mocks.clearClientLogs).toHaveBeenCalledTimes(1);
    expect(await within(clientSection).findByText("暂无日志")).toBeInTheDocument();
  });

  it("后端日志筛选仅在点击刷新后应用", async () => {
    const user = userEvent.setup();
    render(<DeveloperModeTab />);
    const backendSection = screen.getByRole("region", { name: "后端日志" });
    expect(await within(backendSection).findByText("started")).toBeInTheDocument();
    expect(mocks.getBackendLogs).toHaveBeenCalledTimes(1);

    await user.type(within(backendSection).getByLabelText("模块"), "auth");
    await user.type(within(backendSection).getByLabelText("关键字"), "boom");
    expect(mocks.getBackendLogs).toHaveBeenCalledTimes(1);

    const levelSelect = within(backendSection).getByRole("combobox", { name: "后端日志级别" });
    await user.click(levelSelect);
    const errorOption = await screen.findByRole("option", { name: "error" });
    await user.click(errorOption);
    expect(mocks.getBackendLogs).toHaveBeenCalledTimes(1);

    await user.click(within(backendSection).getByRole("button", { name: "刷新" }));
    await waitFor(() => expect(mocks.getBackendLogs).toHaveBeenLastCalledWith(expect.objectContaining({
      level: "error",
      module: "auth",
      q: "boom",
      limit: 500,
    })));
  });

  it("指标与日志加载失败展示错误态并可重试", async () => {
    const user = userEvent.setup();
    mocks.getMetrics.mockRejectedValueOnce(new Error("指标不可用"));
    mocks.getBackendLogs.mockRejectedValueOnce({ response: { data: { error: "日志目录不可读" } } });
    render(<DeveloperModeTab />);
    expect(await screen.findByText("加载服务器状态失败")).toBeInTheDocument();
    expect(screen.getByText("指标不可用")).toBeInTheDocument();
    expect(await screen.findByText("加载后端日志失败")).toBeInTheDocument();
    expect(screen.getByText("日志目录不可读")).toBeInTheDocument();

    const metricsBanner = screen.getByText("加载服务器状态失败").closest("[role=alert]") as HTMLElement;
    await user.click(within(metricsBanner).getByRole("button", { name: "重试" }));
    expect(await screen.findByText("bw-host")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("加载服务器状态失败")).not.toBeInTheDocument());

    const backendBanner = screen.getByText("加载后端日志失败").closest("[role=alert]") as HTMLElement;
    await user.click(within(backendBanner).getByRole("button", { name: "重试" }));
    const backendSection = screen.getByRole("region", { name: "后端日志" });
    expect(await within(backendSection).findByText("started")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("加载后端日志失败")).not.toBeInTheDocument());
  });
});
