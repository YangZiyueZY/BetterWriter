import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 20000 });
import { clearToasts } from "../components/ui";

const mocks = vi.hoisted(() => ({
  listDevices: vi.fn(),
  deleteDevice: vi.fn(),
  bulkDeleteDevices: vi.fn(),
  undoDeleteDevice: vi.fn(),
  listSecurityAlerts: vi.fn(),
  readSecurityAlert: vi.fn(),
  logout: vi.fn(),
}));

vi.mock("../services/api", () => ({
  userApi: {
    listDevices: mocks.listDevices,
    deleteDevice: mocks.deleteDevice,
    bulkDeleteDevices: mocks.bulkDeleteDevices,
    undoDeleteDevice: mocks.undoDeleteDevice,
    listSecurityAlerts: mocks.listSecurityAlerts,
    readSecurityAlert: mocks.readSecurityAlert,
  },
}));

vi.mock("../store/useStore", () => ({
  useStore: () => ({ logout: mocks.logout }),
}));

import { DeviceManagementPanel } from "../components/DeviceManagementPanel";

const now = Date.now();

const baseDevice = {
  deviceModel: null as string | null,
  osInfo: "Windows 11",
  lastLoginAt: now - 1000,
  lastLoginIp: "10.0.0.1",
  lastLoginLocation: "北京",
  lastSeenAt: now - 500,
  revokedAt: null as number | null,
  deletedAt: null as number | null,
  undoUntil: null as number | null,
  anomalous: false,
  anomalyReason: null as string | null,
  isCurrent: false,
};

const devices = [
  { ...baseDevice, id: "d1", deviceName: "我的电脑", deviceType: "desktop", deviceModel: "XPS 13", isCurrent: true },
  { ...baseDevice, id: "d2", deviceName: "随身手机", deviceType: "mobile", osInfo: "Android 15", lastLoginIp: "10.0.0.2", lastLoginLocation: "上海", anomalous: true, anomalyReason: "异地登录" },
  { ...baseDevice, id: "d3", deviceName: "旧平板", deviceType: "tablet", osInfo: null, lastLoginIp: null, lastLoginLocation: null, revokedAt: now - 1000, deletedAt: now - 1000, undoUntil: now + 60000 },
];

const alerts = [
  { id: "a1", type: "new_device", title: "新设备登录", message: "检测到新设备登录，请确认是否为本人操作。", createdAt: now - 1000, readAt: null },
];

const defaultListDevices = async (params: any) => ({
  devices,
  total: devices.length,
  page: params?.page || 1,
  limit: params?.limit || 10,
});

const stubMatchMedia = (matches: boolean) => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
};

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listDevices.mockImplementation(defaultListDevices);
  mocks.deleteDevice.mockResolvedValue({ ok: true });
  mocks.bulkDeleteDevices.mockResolvedValue({ ok: true });
  mocks.undoDeleteDevice.mockResolvedValue({ ok: true });
  mocks.listSecurityAlerts.mockResolvedValue({ alerts });
  mocks.readSecurityAlert.mockResolvedValue({ ok: true });
});

afterEach(() => {
  clearToasts();
  if (originalMatchMedia) {
    Object.defineProperty(window, "matchMedia", { writable: true, configurable: true, value: originalMatchMedia });
  } else {
    delete (window as any).matchMedia;
  }
});

describe("DeviceManagementPanel", () => {
  it("加载设备、状态徽标、异常标记与安全提醒", async () => {
    render(<DeviceManagementPanel />);
    expect(screen.getByRole("status", { name: "正在加载设备列表" })).toBeInTheDocument();
    expect(await screen.findByText("我的电脑")).toBeInTheDocument();
    expect(mocks.listDevices).toHaveBeenCalledWith(expect.objectContaining({ q: "", deviceType: "all", ip: "", page: 1, limit: 10 }));
    expect(screen.getByRole("table", { name: "设备列表" })).toBeInTheDocument();
    expect(screen.getByText("当前设备")).toBeInTheDocument();
    expect(screen.getByText("已登录")).toBeInTheDocument();
    expect(screen.getByText("历史设备")).toBeInTheDocument();
    expect(screen.getByText("异地登录")).toBeInTheDocument();
    expect(mocks.listSecurityAlerts).toHaveBeenCalledWith({ onlyUnread: true });
    expect(await screen.findByText("新设备登录")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "移除 我的电脑" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "撤销移除 旧平板" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "移除 旧平板" })).not.toBeInTheDocument();
  });

  it("搜索与 IP 筛选触发查询并重置页码", async () => {
    const user = userEvent.setup();
    render(<DeviceManagementPanel />);
    await screen.findByText("我的电脑");
    await user.type(screen.getByLabelText("搜索设备"), "手机");
    await waitFor(() => expect(mocks.listDevices).toHaveBeenLastCalledWith(expect.objectContaining({ q: "手机", page: 1 })));
    await user.type(screen.getByLabelText("IP 地址"), "10.0");
    await waitFor(() => expect(mocks.listDevices).toHaveBeenLastCalledWith(expect.objectContaining({ q: "手机", ip: "10.0", page: 1 })));
    expect(screen.getByRole("combobox", { name: "设备类型" })).toHaveTextContent("全部类型");
  });

  it("移除设备：确认弹窗 → 密码确认 → 调用删除并刷新", async () => {
    const user = userEvent.setup();
    render(<DeviceManagementPanel />);
    await screen.findByText("我的电脑");
    await user.click(screen.getByRole("button", { name: "移除 我的电脑" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveAccessibleName("确认移除登录设备？");
    expect(confirm).toHaveTextContent("移除后该设备将自动登出，并可在 5 分钟内撤销。");
    await waitFor(() => expect(within(confirm).getByRole("button", { name: "取消" })).toHaveFocus());
    await user.click(within(confirm).getByRole("button", { name: "继续" }));

    const dialog = await screen.findByRole("dialog", { name: "请输入密码确认移除" });
    const pwInput = within(dialog).getByLabelText("当前账号密码");
    await waitFor(() => expect(pwInput).toHaveFocus());
    expect(within(dialog).getByRole("button", { name: "确认移除" })).toBeDisabled();
    await user.type(pwInput, "pw123");
    await user.click(within(dialog).getByRole("button", { name: "显示密码" }));
    expect(pwInput).toHaveAttribute("type", "text");
    await user.click(within(dialog).getByRole("button", { name: "确认移除" }));
    await waitFor(() => expect(mocks.deleteDevice).toHaveBeenCalledWith("d1", "pw123"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(await screen.findByText("已移除设备")).toBeInTheDocument();
    await waitFor(() => expect(mocks.listDevices.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it("密码错误时在弹窗内提示并保持打开", async () => {
    const user = userEvent.setup();
    mocks.deleteDevice.mockRejectedValueOnce({ response: { data: { error: "密码错误" } } });
    render(<DeviceManagementPanel />);
    await screen.findByText("我的电脑");
    await user.click(screen.getByRole("button", { name: "移除 我的电脑" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "继续" }));
    const dialog = await screen.findByRole("dialog", { name: "请输入密码确认移除" });
    await user.type(within(dialog).getByLabelText("当前账号密码"), "wrong");
    await user.click(within(dialog).getByRole("button", { name: "确认移除" }));
    expect(await within(dialog).findByText("密码错误")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "请输入密码确认移除" })).toBeInTheDocument();
  });

  it("批量移除选中设备并通过密码确认", async () => {
    const user = userEvent.setup();
    render(<DeviceManagementPanel />);
    await screen.findByText("我的电脑");
    await user.click(screen.getByRole("checkbox", { name: "选择设备 随身手机" }));
    await user.click(screen.getByRole("checkbox", { name: "选择设备 旧平板" }));
    expect(screen.getByText("已选 2 / 3")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "批量移除（2）" }));
    const confirm = await screen.findByRole("alertdialog");
    expect(confirm).toHaveTextContent("将移除选中的 2 台设备");
    await user.click(within(confirm).getByRole("button", { name: "继续" }));
    const dialog = await screen.findByRole("dialog", { name: "请输入密码确认移除" });
    await user.type(within(dialog).getByLabelText("当前账号密码"), "pw123");
    await user.click(within(dialog).getByRole("button", { name: "确认移除" }));
    await waitFor(() => expect(mocks.bulkDeleteDevices).toHaveBeenCalledWith(["d2", "d3"], "pw123"));
    expect(await screen.findByText("已移除 2 台设备")).toBeInTheDocument();
  });

  it("撤销移除与标记安全提醒已读", async () => {
    const user = userEvent.setup();
    render(<DeviceManagementPanel />);
    await screen.findByText("旧平板");
    await screen.findByText("新设备登录");
    await user.click(screen.getByRole("button", { name: "撤销移除 旧平板" }));
    await waitFor(() => expect(mocks.undoDeleteDevice).toHaveBeenCalledWith("d3"));
    expect(await screen.findByText("已撤销移除")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "将提醒“新设备登录”标记为已读" }));
    await waitFor(() => expect(mocks.readSecurityAlert).toHaveBeenCalledWith("a1"));
    expect(await screen.findByText("已标记为已读")).toBeInTheDocument();
  });

  it("加载失败展示错误态并可重试", async () => {
    const user = userEvent.setup();
    mocks.listDevices.mockRejectedValueOnce(new Error("网络异常"));
    render(<DeviceManagementPanel />);
    expect(await screen.findByText("无法加载设备列表")).toBeInTheDocument();
    expect(screen.getByText("网络异常")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("我的电脑")).toBeInTheDocument();
  });

  it("翻页调用 page=2 并更新页码", async () => {
    const user = userEvent.setup();
    mocks.listDevices.mockImplementation(async (params: any) => {
      if (params?.page === 2) {
        return { devices: [{ ...baseDevice, id: "d9", deviceName: "第二页设备", deviceType: "desktop" }], total: 25 };
      }
      return { devices, total: 25 };
    });
    render(<DeviceManagementPanel />);
    await screen.findByText("我的电脑");
    expect(screen.getByText("第 1 / 3 页（共 25 台）")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "下一页" }));
    await waitFor(() => expect(mocks.listDevices).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
    expect(await screen.findByText("第二页设备")).toBeInTheDocument();
    expect(screen.getByText("第 2 / 3 页（共 25 台）")).toBeInTheDocument();
  });

  it("移动端降级为卡片列表，支持移除与撤销", async () => {
    const user = userEvent.setup();
    stubMatchMedia(true);
    render(<DeviceManagementPanel />);
    expect(await screen.findByText("我的电脑")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "设备列表" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getAllByText("IP 地址").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "移除 旧平板" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "撤销移除 旧平板" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "移除 随身手机" }));
    expect(await screen.findByRole("alertdialog")).toBeInTheDocument();
  });
});
