import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  History,
  Lock,
  RefreshCw,
  Search,
  Trash2,
  UserRoundCog,
  Users,
} from "lucide-react";
import { useStore } from "../store/useStore";
import { adminApi } from "../services/api";
import {
  Badge,
  Banner,
  Button,
  Checkbox,
  ConfirmDialog,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  IconButton,
  Input,
  SegmentedControl,
  Skeleton,
  Toaster,
  toast,
} from "./ui";

type AdminUserRole = "admin" | "user";

type AdminUserRow = {
  id: number;
  username: string;
  role?: AdminUserRole;
  status: "active" | "disabled";
  createdAt: number | string | null;
  lastLoginAt: number | null;
};

type StatusFilter = "all" | "active" | "disabled";

const PAGE_SIZE = 20;

const STATUS_OPTIONS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "全部" },
  { value: "active", label: "启用" },
  { value: "disabled", label: "禁用" },
];

const formatTs = (ts: any): string => {
  const n = typeof ts === "number" ? ts : Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "-";
  const d = new Date(n);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
};

const getErrorMessage = (err: any, fallback: string): string => {
  const data = err?.response?.data;
  if (typeof data?.error === "string" && data.error) return data.error;
  if (typeof err?.message === "string" && err.message) return err.message;
  return fallback;
};

const useMobileLayout = (): boolean => {
  const query = "(max-width: 767px)";
  const [isMobile, setIsMobile] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  });
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    const update = () => setIsMobile(mql.matches);
    update();
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", update);
      return () => mql.removeEventListener("change", update);
    }
    mql.addListener(update);
    return () => mql.removeListener(update);
  }, []);
  return isMobile;
};

const PasswordResetDialog: React.FC<{
  isOpen: boolean;
  username: string;
  onClose: () => void;
  onConfirm: (newPassword: string) => void;
  loading?: boolean;
  error?: string | null;
  resultPassword?: string | null;
}> = ({ isOpen, username, onClose, onConfirm, loading = false, error = null, resultPassword }) => {
  const [value, setValue] = useState("");
  const [copied, setCopied] = useState(false);
  const [step, setStep] = useState<"confirm" | "input" | "result">("confirm");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setValue("");
      setCopied(false);
      setStep(resultPassword ? "result" : "confirm");
    }
  }, [isOpen, resultPassword]);

  useEffect(() => {
    if (isOpen && step === "input") inputRef.current?.focus();
  }, [isOpen, step]);

  const trimmed = value.trim();
  const tooShort = trimmed.length > 0 && trimmed.length < 6;

  const copy = async () => {
    if (!resultPassword) return;
    try {
      await navigator.clipboard.writeText(resultPassword);
      setCopied(true);
      toast({ tone: "success", title: "已复制新密码" });
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      toast({ tone: "error", title: "复制失败", description: "请手动选中密码后复制。" });
    }
  };

  const submit = () => {
    if (loading || tooShort) return;
    onConfirm(value);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open && !loading) onClose(); }}>
      <DialogContent
        closeLabel="关闭重置密码弹窗"
        onOpenAutoFocus={(event) => {
          if (step === "input") {
            event.preventDefault();
            inputRef.current?.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>重置密码</DialogTitle>
          <DialogDescription>账号：{username}</DialogDescription>
        </DialogHeader>
        <DialogBody>
          {resultPassword ? (
            <div className="space-y-2">
              <div className="text-sm font-medium text-ink">新密码（仅显示一次）</div>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={resultPassword}
                  aria-label="新密码"
                  className="font-mono"
                  onFocus={(event) => event.currentTarget.select()}
                />
                <IconButton
                  aria-label={copied ? "已复制新密码" : "复制新密码"}
                  title="复制新密码"
                  onClick={() => void copy()}
                  className="h-10 w-10 shrink-0 border border-line-control bg-surface"
                >
                  {copied ? <Check className="h-4 w-4 text-success" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
                </IconButton>
              </div>
              <p className="m-0 text-xs leading-[1.55] text-ink-3">请立即复制并交付给用户，关闭后将无法再次查看。</p>
            </div>
          ) : step === "confirm" ? (
            <div className="space-y-2 text-sm">
              <p className="m-0 font-medium text-ink">确认要重置该账号密码？</p>
              <p className="m-0 text-ink-2">重置后，该账号的所有设备将立即下线，旧密码随即失效。</p>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="m-0 text-sm text-ink-2">可指定新密码；留空则自动生成 16 位随机密码。</p>
              <Field label="新密码（可选）" hint="至少 6 位；留空自动生成。" error={tooShort ? "密码至少需要 6 位。" : undefined}>
                <Input
                  ref={inputRef}
                  type="text"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  placeholder="留空自动生成（至少 6 位）"
                  autoComplete="new-password"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      submit();
                    }
                  }}
                />
              </Field>
              {error ? <Banner tone="danger" title="重置失败">{error}</Banner> : null}
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          {resultPassword ? (
            <Button onClick={onClose}>我已保存</Button>
          ) : step === "confirm" ? (
            <>
              <Button variant="secondary" onClick={onClose} disabled={loading}>取消</Button>
              <Button onClick={() => setStep("input")}>继续</Button>
            </>
          ) : (
            <>
              <Button variant="secondary" onClick={onClose} disabled={loading}>取消</Button>
              <Button onClick={submit} loading={loading} disabled={tooShort}>确认重置</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const UserListSkeleton: React.FC<{ mobile: boolean }> = ({ mobile }) => (
  <div className="rounded-md border border-line bg-surface" role="status" aria-label="正在加载用户列表">
    {mobile ? (
      <div className="space-y-2 p-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="space-y-2 rounded-md border border-line p-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-9 w-full" />
          </div>
        ))}
      </div>
    ) : (
      <div className="divide-y divide-line">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-3">
            <Skeleton className="h-4 w-4 shrink-0" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="hidden h-4 w-28 sm:block" />
            <Skeleton className="h-4 w-16" />
          </div>
        ))}
      </div>
    )}
  </div>
);

export const AdminUsersTab: React.FC = () => {
  const { user } = useStore();
  const isMobile = useMobileLayout();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadingAudits, setLoadingAudits] = useState(true);
  const [auditsError, setAuditsError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [audits, setAudits] = useState<any[]>([]);
  const [selected, setSelected] = useState<Record<number, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState<{ open: boolean; target?: AdminUserRow }>(() => ({ open: false }));
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkBusy, setBulkBusy] = useState<"active" | "disabled" | null>(null);
  const [resetFlow, setResetFlow] = useState<{ open: boolean; target?: AdminUserRow; resultPassword?: string | null }>(() => ({ open: false, resultPassword: null }));
  const [resetLoading, setResetLoading] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const isProtected = useCallback(
    (u: AdminUserRow) => u.role === "admin" || (user != null && u.id === user.id),
    [user],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.listUsers({ q, status: status === "all" ? undefined : status, page, limit: PAGE_SIZE });
      const nextUsers: AdminUserRow[] = Array.isArray(res?.users) ? res.users : [];
      const nextTotal = typeof res?.total === "number" ? res.total : nextUsers.length;
      setUsers(nextUsers);
      setTotal(nextTotal);
      const nextPageCount = Math.max(1, Math.ceil(nextTotal / PAGE_SIZE));
      if (page > nextPageCount) setPage(nextPageCount);
      setSelected((prev) => {
        const next: Record<number, boolean> = {};
        for (const u of nextUsers) {
          if (prev[u.id]) next[u.id] = true;
        }
        return next;
      });
    } catch (err) {
      setError(getErrorMessage(err, "加载用户列表失败，请稍后重试。"));
    } finally {
      setLoading(false);
    }
  }, [q, status, page]);

  const refreshAudits = useCallback(async () => {
    setLoadingAudits(true);
    setAuditsError(null);
    try {
      const res = await adminApi.listAudits({ page: 1, limit: 50 });
      setAudits(Array.isArray(res?.audits) ? res.audits : []);
    } catch (err) {
      setAuditsError(getErrorMessage(err, "加载审计日志失败，请稍后重试。"));
    } finally {
      setLoadingAudits(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void refreshAudits();
  }, [refreshAudits]);

  const selectableUsers = useMemo(() => users.filter((u) => !isProtected(u)), [users, isProtected]);
  const selectedIds = useMemo(
    () => users.filter((u) => selected[u.id] && !isProtected(u)).map((u) => u.id),
    [users, selected, isProtected],
  );
  const allChecked = selectableUsers.length > 0 && selectableUsers.every((u) => selected[u.id]);
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const toggleAll = () => {
    if (allChecked) {
      setSelected({});
      return;
    }
    const next: Record<number, boolean> = {};
    for (const u of selectableUsers) next[u.id] = true;
    setSelected(next);
  };

  const toggleOne = (u: AdminUserRow) => {
    if (isProtected(u)) return;
    setSelected((prev) => ({ ...prev, [u.id]: !prev[u.id] }));
  };

  const bulkSetStatus = async (nextStatus: "active" | "disabled") => {
    if (selectedIds.length === 0) return;
    const ids = selectedIds;
    setBulkBusy(nextStatus);
    try {
      await adminApi.bulkStatus(ids, nextStatus);
      toast({
        tone: "success",
        title: nextStatus === "active" ? "已批量启用账号" : "已批量禁用账号",
        description: `共 ${ids.length} 个账号${nextStatus === "disabled" ? "，其登录会话已失效。" : "。"}`,
      });
      await refresh();
    } catch (err) {
      toast({
        tone: "error",
        title: nextStatus === "active" ? "批量启用失败" : "批量禁用失败",
        description: getErrorMessage(err, "请稍后重试。"),
      });
    } finally {
      setBulkBusy(null);
    }
  };

  const doDelete = async (target: AdminUserRow) => {
    await adminApi.deleteUser(target.id);
    toast({ tone: "success", title: "账号已删除", description: `已删除账号 ${target.username}，并清理其数据。` });
    await refresh();
  };

  const doBulkDelete = async () => {
    const ids = selectedIds;
    if (ids.length === 0) return;
    await adminApi.bulkDelete(ids);
    setSelected({});
    toast({ tone: "success", title: "已批量删除账号", description: `已删除 ${ids.length} 个账号，并清理其数据。` });
    await refresh();
  };

  const beginReset = (target: AdminUserRow) => {
    setResetError(null);
    setResetFlow({ open: true, target, resultPassword: null });
  };

  const closeReset = () => {
    if (resetLoading) return;
    setResetFlow({ open: false, resultPassword: null });
    setResetError(null);
  };

  const confirmReset = async (newPassword: string) => {
    if (!resetFlow.target) return;
    setResetLoading(true);
    setResetError(null);
    try {
      const res = await adminApi.resetPassword(resetFlow.target.id, newPassword.trim() || undefined);
      setResetFlow((s) => ({ ...s, resultPassword: res?.newPassword || null }));
      toast({ tone: "success", title: "密码已重置", description: `账号 ${resetFlow.target.username} 的旧会话已失效。` });
    } catch (err) {
      setResetError(getErrorMessage(err, "重置密码失败，请稍后重试。"));
    } finally {
      setResetLoading(false);
    }
  };

  const renderRowActions = (u: AdminUserRow, mobile: boolean) => {
    const protectedUser = isProtected(u);
    const protectedReason = u.role === "admin" ? "管理员账号受保护，不可删除" : "当前登录账号不可删除";
    const extra = mobile ? "h-11 flex-1" : "";
    return (
      <>
        <Button variant="secondary" size="sm" onClick={() => beginReset(u)} aria-label={`重置 ${u.username} 的密码`} className={extra}>
          <UserRoundCog aria-hidden="true" />
          重置密码
        </Button>
        {protectedUser ? (
          <Button variant="secondary" size="sm" disabled title={protectedReason} aria-label={`${u.username} 受保护，不可删除`} className={extra}>
            <Lock aria-hidden="true" />
            受保护
          </Button>
        ) : (
          <Button variant="danger-ghost" size="sm" onClick={() => setConfirmDelete({ open: true, target: u })} aria-label={`删除 ${u.username}`} className={extra}>
            <Trash2 aria-hidden="true" />
            删除
          </Button>
        )}
      </>
    );
  };

  const renderRoleBadge = (u: AdminUserRow) => (
    <Badge variant={u.role === "admin" ? "accent" : "neutral"}>{u.role === "admin" ? "管理员" : "普通用户"}</Badge>
  );

  const renderStatusBadge = (u: AdminUserRow) =>
    u.status === "active" ? (
      <Badge variant="success">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        启用
      </Badge>
    ) : (
      <Badge variant="warning">
        <Ban className="h-3 w-3" aria-hidden="true" />
        禁用
      </Badge>
    );

  const activeFilters = q.trim().length > 0 || status !== "all";

  return (
    <div className="space-y-6 font-ui text-ink" data-testid="admin-users-tab">
      <Toaster />
      <section className="space-y-3" aria-labelledby="admin-users-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="admin-users-heading" className="m-0 text-base font-semibold leading-[1.45] text-ink">用户账号</h3>
            <p className="m-0 mt-1 text-[13px] leading-[1.55] text-ink-2">
              当前登录：{user?.username || "-"}。管理员账号与当前账号受保护，不可禁用或删除。
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void refresh()} loading={loading} className="h-11 md:h-9">
            <RefreshCw aria-hidden="true" />
            刷新
          </Button>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            aria-label="搜索用户名"
            placeholder="搜索用户名"
            leadingIcon={<Search aria-hidden="true" />}
            value={q}
            onChange={(event) => { setQ(event.target.value); setPage(1); }}
            className="h-11 sm:flex-1 md:h-10"
          />
          <SegmentedControl
            aria-label="账号状态筛选"
            options={STATUS_OPTIONS}
            value={status}
            onValueChange={(next) => { setStatus(next); setPage(1); }}
            className="h-11 w-full justify-between sm:w-auto sm:justify-start md:h-[38px]"
          />
        </div>

        {error && users.length > 0 ? (
          <Banner
            tone="danger"
            title="刷新用户列表失败"
            action={<Button variant="secondary" size="sm" onClick={() => void refresh()}>重试</Button>}
          >
            {error}
          </Banner>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13px] text-ink-2" aria-live="polite">
            共 {total} 位用户{selectedIds.length > 0 ? `，已选 ${selectedIds.length} 位` : ""}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void bulkSetStatus("active")}
              disabled={selectedIds.length === 0 || bulkBusy !== null}
              loading={bulkBusy === "active"}
              className="h-11 md:h-9"
            >
              批量启用
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void bulkSetStatus("disabled")}
              disabled={selectedIds.length === 0 || bulkBusy !== null}
              loading={bulkBusy === "disabled"}
              className="h-11 md:h-9"
            >
              批量禁用
            </Button>
            <Button
              variant="danger-ghost"
              size="sm"
              onClick={() => setConfirmBulkDelete(true)}
              disabled={selectedIds.length === 0 || bulkBusy !== null}
              className="h-11 md:h-9"
            >
              <Trash2 aria-hidden="true" />
              批量删除
            </Button>
          </div>
        </div>

        {loading && users.length === 0 ? (
          <UserListSkeleton mobile={isMobile} />
        ) : error && users.length === 0 ? (
          <div className="rounded-md border border-line bg-surface">
            <EmptyState
              icon={<AlertTriangle aria-hidden="true" />}
              title="无法加载用户列表"
              description={error}
              action={<Button variant="secondary" size="sm" onClick={() => void refresh()}>重试</Button>}
            />
          </div>
        ) : users.length === 0 ? (
          <div className="rounded-md border border-line bg-surface">
            <EmptyState
              icon={<Users aria-hidden="true" />}
              title="暂无用户"
              description={activeFilters ? "没有符合当前搜索或筛选条件的账号。" : "系统中还没有账号数据。"}
              action={<Button variant="secondary" size="sm" onClick={() => void refresh()}>刷新</Button>}
            />
          </div>
        ) : isMobile ? (
          <ul className="m-0 list-none space-y-2 p-0" aria-label="用户列表">
            {users.map((u) => {
              const protectedUser = isProtected(u);
              return (
                <li key={u.id} className="rounded-md border border-line bg-surface p-3">
                  <div className="flex items-start gap-2">
                    <Checkbox
                      className="mt-0.5"
                      aria-label={protectedUser ? `${u.username} 受保护，不可选择` : `选择 ${u.username}`}
                      checked={Boolean(selected[u.id])}
                      disabled={protectedUser}
                      onCheckedChange={() => toggleOne(u)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="break-all text-sm font-medium text-ink">{u.username}</span>
                        {renderRoleBadge(u)}
                        {user != null && u.id === user.id ? <Badge variant="outline">当前账号</Badge> : null}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        {renderStatusBadge(u)}
                        {protectedUser ? (
                          <span className="inline-flex items-center gap-1 text-xs text-ink-3">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            受保护账号
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>
                  <dl className="m-0 mt-3 grid grid-cols-1 gap-x-3 gap-y-2 text-[13px] min-[480px]:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="text-xs text-ink-3">注册时间</dt>
                      <dd className="m-0 tabular-nums text-ink-2">{formatTs(u.createdAt)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs text-ink-3">最后登录</dt>
                      <dd className="m-0 tabular-nums text-ink-2">{formatTs(u.lastLoginAt)}</dd>
                    </div>
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {renderRowActions(u, true)}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="overflow-x-auto rounded-md border border-line bg-surface">
            <table className="w-full min-w-[760px] border-collapse text-sm" aria-label="用户列表">
              <thead className="bg-surface-2 text-xs text-ink-2">
                <tr>
                  <th scope="col" className="w-10 px-3 py-2.5 text-left">
                    <Checkbox
                      aria-label="全选当前页可选账号"
                      checked={allChecked ? true : selectedIds.length > 0 ? "indeterminate" : false}
                      disabled={selectableUsers.length === 0}
                      onCheckedChange={toggleAll}
                    />
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">用户名</th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">注册时间</th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">最后登录</th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">状态</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const protectedUser = isProtected(u);
                  return (
                    <tr key={u.id} className="align-middle text-ink-2">
                      <td className="border-t border-line px-3 py-2.5">
                        <Checkbox
                          aria-label={protectedUser ? `${u.username} 受保护，不可选择` : `选择 ${u.username}`}
                          checked={Boolean(selected[u.id])}
                          disabled={protectedUser}
                          onCheckedChange={() => toggleOne(u)}
                        />
                      </td>
                      <td className="border-t border-line px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="break-all font-medium text-ink">{u.username}</span>
                          {renderRoleBadge(u)}
                          {user != null && u.id === user.id ? <Badge variant="outline">当前账号</Badge> : null}
                        </div>
                      </td>
                      <td className="border-t border-line px-3 py-2.5 text-[13px] tabular-nums">{formatTs(u.createdAt)}</td>
                      <td className="border-t border-line px-3 py-2.5 text-[13px] tabular-nums">{formatTs(u.lastLoginAt)}</td>
                      <td className="border-t border-line px-3 py-2.5">{renderStatusBadge(u)}</td>
                      <td className="border-t border-line px-3 py-2.5">
                        <div className="flex flex-wrap justify-end gap-2">{renderRowActions(u, false)}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-col items-start justify-between gap-2 text-[13px] text-ink-2 sm:flex-row sm:items-center">
          <div>第 {page} / {pageCount} 页（共 {total} 位）</div>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="h-11 md:h-9"
            >
              上一页
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              disabled={page >= pageCount || loading}
              className="h-11 md:h-9"
            >
              下一页
            </Button>
          </div>
        </div>
      </section>

      <section className="space-y-3" aria-labelledby="admin-audits-heading">
        <div className="flex items-center justify-between gap-3 border-t border-line pt-5">
          <div className="min-w-0">
            <h3 id="admin-audits-heading" className="m-0 text-base font-semibold leading-[1.45] text-ink">操作审计日志</h3>
            <p className="m-0 mt-1 text-xs leading-[1.55] text-ink-3">最近 50 条管理操作记录。</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void refreshAudits()} loading={loadingAudits} className="h-11 md:h-9">
            <RefreshCw aria-hidden="true" />
            刷新
          </Button>
        </div>
        {auditsError ? (
          <Banner
            tone="danger"
            title="加载审计日志失败"
            action={<Button variant="secondary" size="sm" onClick={() => void refreshAudits()}>重试</Button>}
          >
            {auditsError}
          </Banner>
        ) : null}
        {loadingAudits && audits.length === 0 ? (
          <div className="space-y-2 rounded-md border border-line bg-surface p-3" role="status" aria-label="正在加载审计日志">
            {[0, 1, 2].map((i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            ))}
          </div>
        ) : audits.length === 0 ? (
          auditsError ? null : (
            <div className="rounded-md border border-line bg-surface">
              <EmptyState
                compact
                icon={<History aria-hidden="true" />}
                title="暂无审计记录"
                description="管理员执行操作后，记录会显示在这里。"
              />
            </div>
          )
        ) : (
          <div className="max-h-[260px] overflow-y-auto rounded-md border border-line bg-surface">
            <ul className="m-0 list-none divide-y divide-line p-0" aria-label="操作审计日志">
              {audits.map((a, idx) => (
                <li key={`${a.id}-${idx}`} className="px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="break-all font-medium text-ink">{a.action}</span>
                    <span className="text-xs tabular-nums text-ink-3">{formatTs(a.createdAt)}</span>
                    {a.targetUserId ? <Badge variant="outline">target#{a.targetUserId}</Badge> : null}
                  </div>
                  {a.meta ? (
                    <div className="mt-1 break-all font-mono text-xs leading-[1.6] text-ink-3">
                      {typeof a.meta === "string" ? a.meta : JSON.stringify(a.meta)}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={confirmDelete.open}
        onOpenChange={(open) => { if (!open) setConfirmDelete({ open: false }); }}
        title="确认删除账号？"
        description={
          confirmDelete.target
            ? `将删除账号 ${confirmDelete.target.username}，并清理其数据（文档/存储配置/本地上传）。此操作不可撤销。`
            : ""
        }
        confirmLabel="删除"
        cancelLabel="取消"
        tone="danger"
        icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
        onConfirm={() => {
          if (!confirmDelete.target) return;
          return doDelete(confirmDelete.target);
        }}
      />

      <ConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={(open) => { if (!open) setConfirmBulkDelete(false); }}
        title="确认批量删除？"
        description={`将删除选中的 ${selectedIds.length} 个账号，并清理其数据。管理员账号与当前账号不会被删除。此操作不可撤销。`}
        confirmLabel="删除"
        cancelLabel="取消"
        tone="danger"
        icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
        onConfirm={() => doBulkDelete()}
      />

      <PasswordResetDialog
        isOpen={resetFlow.open}
        username={resetFlow.target?.username || ""}
        onClose={closeReset}
        onConfirm={(pw) => void confirmReset(pw)}
        loading={resetLoading}
        error={resetError}
        resultPassword={resetFlow.resultPassword || null}
      />
    </div>
  );
};
