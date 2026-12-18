import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 20000 });
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { clearToasts } from "../components/ui";

const mocks = vi.hoisted(() => ({
  listUsers: vi.fn(),
  bulkStatus: vi.fn(),
  resetPassword: vi.fn(),
  deleteUser: vi.fn(),
  bulkDelete: vi.fn(),
  listAudits: vi.fn(),
}));

vi.mock("../services/api", () => ({
  adminApi: {
    listUsers: mocks.listUsers,
    bulkStatus: mocks.bulkStatus,
    resetPassword: mocks.resetPassword,
    deleteUser: mocks.deleteUser,
    bulkDelete: mocks.bulkDelete,
    listAudits: mocks.listAudits,
  },
}));

vi.mock("../store/useStore", () => ({
  useStore: () => ({ user: { id: 1, username: "root", role: "admin" } }),
}));

import { AdminUsersTab } from "../components/AdminUsersTab";

const allUsers = [
  { id: 1, username: "root", role: "admin", status: "active", createdAt: 1700000000000, lastLoginAt: 1700000100000 },
  ...Array.from({ length: 24 }, (_, i) => ({
    id: i + 2,
    username: i === 0 ? "alice" : `user${i + 2}`,
    role: i === 1 ? "admin" : "user",
    status: i % 3 === 0 ? "disabled" : "active",
    createdAt: 1700000000000 + i,
    lastLoginAt: 1700000100000 + i,
  })),
];

const defaultListUsers = async (params: any) => {
  let filtered = allUsers;
  if (params?.q) filtered = filtered.filter((u) => u.username.includes(params.q));
  if (params?.status) filtered = filtered.filter((u) => u.status === params.status);
  const page = params?.page || 1;
  const limit = params?.limit || 20;
  return {
    users: filtered.slice((page - 1) * limit, page * limit),
    total: filtered.length,
    page,
    limit,
  };
};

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
  mocks.listUsers.mockImplementation(defaultListUsers);
  mocks.bulkStatus.mockResolvedValue({ ok: true });
  mocks.resetPassword.mockResolvedValue({ ok: true, newPassword: "gen-pass-123" });
  mocks.deleteUser.mockResolvedValue({ ok: true });
  mocks.bulkDelete.mockResolvedValue({ ok: true });
  mocks.listAudits.mockResolvedValue({
    audits: [{ id: 1, action: "user.delete", targetUserId: 5, createdAt: 1700000000000, meta: { ok: true } }],
  });
});

afterEach(() => {
  clearToasts();
  if (originalMatchMedia) {
    Object.defineProperty(window, "matchMedia", { writable: true, configurable: true, value: originalMatchMedia });
  } else {
    delete (window as any).matchMedia;
  }
});

describe("AdminUsersTab", () => {
  it("加载用户列表、角色徽标、受保护账号与分页信息", async () => {
    render(<AdminUsersTab />);
    expect(screen.getByRole("status", { name: "正在加载用户列表" })).toBeInTheDocument();
    expect(await screen.findByText("alice")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "用户列表" })).toBeInTheDocument();
    expect(mocks.listUsers).toHaveBeenCalledWith({ q: "", status: undefined, page: 1, limit: 20 });
    expect(screen.getAllByText("管理员").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("普通用户").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("第 1 / 2 页（共 25 位）")).toBeInTheDocument();
    const rootCheckbox = screen.getByRole("checkbox", { name: "root 受保护，不可选择" });
    expect(rootCheckbox).toBeDisabled();
    expect(screen.getByRole("button", { name: "root 受保护，不可删除" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "删除 alice" })).toBeInTheDocument();
    expect(screen.getByText("user.delete")).toBeInTheDocument();
    expect(screen.getByText("操作审计日志")).toBeInTheDocument();
  });

  it("搜索、状态筛选与翻页调用对应 API", async () => {
    const user = userEvent.setup();
    render(<AdminUsersTab />);
    await screen.findByText("alice");

    await user.click(screen.getByRole("button", { name: "下一页" }));
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
    expect(await screen.findByText("user21")).toBeInTheDocument();
    expect(screen.getByText("第 2 / 2 页（共 25 位）")).toBeInTheDocument();

    const search = screen.getByRole("textbox", { name: "搜索用户名" });
    await user.type(search, "alice");
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith(expect.objectContaining({ q: "alice", page: 1 })));
    expect(await screen.findByText("alice")).toBeInTheDocument();
    expect(screen.queryByText("user21")).not.toBeInTheDocument();

    const group = screen.getByRole("group", { name: "账号状态筛选" });
    await user.click(within(group).getByRole("button", { name: "禁用" }));
    await waitFor(() => expect(mocks.listUsers).toHaveBeenLastCalledWith(expect.objectContaining({ status: "disabled", page: 1 })));
  });

  it("批量启用/禁用与批量删除使用选中账号（管理员不可选）", async () => {
    const user = userEvent.setup();
    render(<AdminUsersTab />);
    await screen.findByText("alice");
    expect(screen.getByRole("button", { name: "批量启用" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: "选择 alice" }));
    expect(screen.getByRole("button", { name: "批量启用" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "批量启用" }));
    await waitFor(() => expect(mocks.bulkStatus).toHaveBeenCalledWith([2], "active"));
    expect(await screen.findByText("已批量启用账号")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: "批量禁用" })).toBeEnabled());

    await user.click(screen.getByRole("button", { name: "批量禁用" }));
    await waitFor(() => expect(mocks.bulkStatus).toHaveBeenCalledWith([2], "disabled"));
    await waitFor(() => expect(screen.getByRole("button", { name: "批量删除" })).toBeEnabled());

    await user.click(screen.getByRole("button", { name: "批量删除" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveAccessibleName("确认批量删除？");
    expect(dialog).toHaveTextContent("将删除选中的 1 个账号");
    await user.click(within(dialog).getByRole("button", { name: "删除" }));
    await waitFor(() => expect(mocks.bulkDelete).toHaveBeenCalledWith([2]));
    expect(await screen.findByText("已批量删除账号")).toBeInTheDocument();
  });

  it("删除单个账号需确认，取消不发请求", async () => {
    const user = userEvent.setup();
    render(<AdminUsersTab />);
    await screen.findByText("alice");
    await user.click(screen.getByRole("button", { name: "删除 alice" }));
    let dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveAccessibleName("确认删除账号？");
    expect(dialog).toHaveTextContent("alice");
    await user.click(within(dialog).getByRole("button", { name: "取消" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(mocks.deleteUser).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "删除 alice" }));
    dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "删除" }));
    await waitFor(() => expect(mocks.deleteUser).toHaveBeenCalledWith(2));
    expect(await screen.findByText("账号已删除")).toBeInTheDocument();
  });

  it("重置密码：分步确认、长度校验、错误提示与结果复制", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    render(<AdminUsersTab />);
    await screen.findByText("alice");

    await user.click(screen.getByRole("button", { name: "重置 alice 的密码" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAccessibleName("重置密码");
    expect(dialog).toHaveTextContent("账号：alice");
    await user.click(within(dialog).getByRole("button", { name: "继续" }));

    const input = await within(dialog).findByLabelText("新密码（可选）");
    await user.type(input, "123");
    expect(within(dialog).getByText("密码至少需要 6 位。")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "确认重置" })).toBeDisabled();
    await user.clear(input);
    await user.type(input, "secret123");
    await user.click(within(dialog).getByRole("button", { name: "确认重置" }));
    await waitFor(() => expect(mocks.resetPassword).toHaveBeenCalledWith(2, "secret123"));

    const passwordField = await within(dialog).findByLabelText("新密码");
    expect(passwordField).toHaveValue("gen-pass-123");
    expect(await screen.findByText("密码已重置")).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "复制新密码" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("gen-pass-123"));
    await user.click(within(dialog).getByRole("button", { name: "我已保存" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("重置密码失败时在弹窗内显示错误并保持打开", async () => {
    const user = userEvent.setup();
    mocks.resetPassword.mockRejectedValueOnce({ response: { data: { error: "密码过于简单" } } });
    render(<AdminUsersTab />);
    await screen.findByText("alice");
    await user.click(screen.getByRole("button", { name: "重置 alice 的密码" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "继续" }));
    await user.type(await within(dialog).findByLabelText("新密码（可选）"), "secret123");
    await user.click(within(dialog).getByRole("button", { name: "确认重置" }));
    expect(await within(dialog).findByText("密码过于简单")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("加载失败展示错误态并可重试", async () => {
    const user = userEvent.setup();
    mocks.listUsers.mockRejectedValueOnce({ response: { data: { error: "后端维护中" } } });
    render(<AdminUsersTab />);
    expect(await screen.findByText("无法加载用户列表")).toBeInTheDocument();
    expect(screen.getByText("后端维护中")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "重试" }));
    expect(await screen.findByText("alice")).toBeInTheDocument();
    expect(screen.queryByText("无法加载用户列表")).not.toBeInTheDocument();
  });

  it("移动端降级为卡片列表并保留受保护说明", async () => {
    stubMatchMedia(true);
    render(<AdminUsersTab />);
    expect(await screen.findByText("alice")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "用户列表" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getAllByText("受保护账号").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("button", { name: "删除 alice" })).toBeInTheDocument();
  });
});

describe("纸墨令牌约束", () => {
  const files = ["AdminUsersTab.tsx", "DeviceManagementPanel.tsx", "DeveloperModeTab.tsx"];
  it("三个面板不出现硬编码色值与旧色板类", () => {
    for (const file of files) {
      const source = readFileSync(resolve(process.cwd(), "src/components", file), "utf8");
      const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      expect(code, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(code, file).not.toMatch(/\brgba?\(/);
      expect(code, file).not.toMatch(
        /\b(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|white|black)-\d{2,3}\b/,
      );
      expect(code, file).not.toContain("ConfirmModal");
      expect(code, file).not.toContain("framer-motion");
    }
  });
});
