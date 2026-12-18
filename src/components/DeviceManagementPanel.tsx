import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  History,
  Monitor,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { userApi } from "../services/api";
import { useStore } from "../store/useStore";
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
  Select,
  Skeleton,
  Toaster,
  toast,
} from "./ui";

type DeviceRow = {
  id: string;
  deviceName: string;
  deviceModel: string | null;
  deviceType: string;
  osInfo: string | null;
  lastLoginAt: number;
  lastLoginIp: string | null;
  lastLoginLocation: string | null;
  lastSeenAt: number;
  revokedAt: number | null;
  deletedAt: number | null;
  undoUntil: number | null;
  anomalous: boolean;
  anomalyReason: string | null;
  isCurrent: boolean;
};

type SecurityAlertRow = {
  id: string;
  type: string;
  title: string;
  message: string;
  createdAt: number;
  readAt: number | null;
};

const PAGE_LIMIT = 10;

const DEVICE_TYPE_OPTIONS = [
  { value: "all", label: "全部类型" },
  { value: "desktop", label: "电脑" },
  { value: "mobile", label: "手机" },
  { value: "tablet", label: "平板" },
  { value: "unknown", label: "未知" },
];

const DEVICE_TYPE_LABELS: Record<string, string> = {
  desktop: "电脑",
  mobile: "手机",
  tablet: "平板",
  unknown: "未知",
};

const deviceTypeLabel = (type: string): string => DEVICE_TYPE_LABELS[type] || type || "未知";

const formatMinute = (ts: number | null): string => {
  if (!ts) return "-";
  const d = new Date(ts);
  return d.toLocaleString(undefined, { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
};

const toDateTimeLocal = (ts: number): string => {
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
};

const fromDateTimeLocal = (s: string): number | null => {
  if (!s) return null;
  const ts = new Date(s).getTime();
  return Number.isFinite(ts) ? ts : null;
};

// datetime-local 默认精确到分钟；"截止时间"按整分钟包含，避免漏掉当前分钟内的记录。
const toDateTimeLocalEnd = (s: string): number | null => {
  const ts = fromDateTimeLocal(s);
  if (ts == null) return null;
  return s.length <= 16 ? ts + 59_999 : ts;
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

const PasswordConfirmDialog: React.FC<{
  open: boolean;
  title: string;
  onOpenChange: (open: boolean) => void;
  onConfirm: (password: string) => Promise<void>;
  loading?: boolean;
}> = ({ open, title, onOpenChange, onConfirm, loading = false }) => {
  const [pw, setPw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showPw, setShowPw] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setPw("");
      setError(null);
      setShowPw(false);
    }
  }, [open]);

  const submit = async () => {
    if (loading) return;
    if (!pw) {
      setError("请输入当前账号密码。");
      inputRef.current?.focus();
      return;
    }
    setError(null);
    try {
      await onConfirm(pw);
    } catch (err) {
      setError(getErrorMessage(err, "验证失败，请检查密码后重试。"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !loading) onOpenChange(false); }}>
      <DialogContent
        closeLabel="关闭密码确认弹窗"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>为保护账号安全，请输入当前账号密码进行验证。</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <Field label="当前账号密码" error={error ?? undefined}>
            {(control) => (
              <div className="relative">
                <Input
                  {...control}
                  ref={inputRef}
                  type={showPw ? "text" : "password"}
                  value={pw}
                  onChange={(event) => { setPw(event.target.value); if (error) setError(null); }}
                  placeholder="输入当前账号密码"
                  autoComplete="current-password"
                  className="pr-11"
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      void submit();
                    }
                  }}
                />
                <IconButton
                  aria-label={showPw ? "隐藏密码" : "显示密码"}
                  aria-pressed={showPw}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-1.5 top-1/2 h-8 w-8 -translate-y-1/2"
                >
                  {showPw ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </IconButton>
              </div>
            )}
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={() => onOpenChange(false)} disabled={loading}>取消</Button>
          <Button variant="danger" onClick={() => void submit()} loading={loading} disabled={!pw}>确认移除</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const DeviceStatusBadges: React.FC<{ device: DeviceRow }> = ({ device: d }) => {
  const status = d.isCurrent ? "current" : d.deletedAt || d.revokedAt ? "removed" : "active";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {status === "current" ? (
        <Badge variant="accent">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          当前设备
        </Badge>
      ) : status === "active" ? (
        <Badge variant="success">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
          已登录
        </Badge>
      ) : (
        <Badge variant="neutral">
          <History className="h-3 w-3" aria-hidden="true" />
          历史设备
        </Badge>
      )}
      {d.anomalous ? (
        <span
          className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-[3px] bg-accent-soft px-1.5 py-0.5 text-[11.5px] font-medium leading-[1.4] text-danger"
          title={d.anomalyReason || "异常登录"}
        >
          <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{d.anomalyReason || "异常登录"}</span>
        </span>
      ) : null}
    </div>
  );
};

const DeviceActions: React.FC<{
  device: DeviceRow;
  canUndo: boolean;
  undoing: boolean;
  onUndo: () => void;
  onRemove: () => void;
  mobile?: boolean;
}> = ({ device: d, canUndo, undoing, onUndo, onRemove, mobile = false }) => {
  const btnClass = mobile ? "h-11 flex-1" : "";
  if (canUndo) {
    return (
      <div className={mobile ? "flex gap-2" : "flex justify-end gap-2"}>
        <Button
          variant="secondary"
          size="sm"
          onClick={onUndo}
          loading={undoing}
          className={btnClass}
          aria-label={`撤销移除 ${d.deviceName}`}
        >
          <Clock aria-hidden="true" />
          撤销
        </Button>
        {mobile ? (
          <Button
            variant="danger-ghost"
            size="sm"
            onClick={onRemove}
            className={btnClass}
            aria-label={`移除 ${d.deviceName}`}
          >
            <Trash2 aria-hidden="true" />
            移除
          </Button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={mobile ? "flex" : "flex justify-end"}>
      <Button
        variant="danger-ghost"
        size="sm"
        onClick={onRemove}
        className={btnClass}
        aria-label={`移除 ${d.deviceName}`}
      >
        <Trash2 aria-hidden="true" />
        移除
      </Button>
    </div>
  );
};

const DeviceListSkeleton: React.FC<{ mobile: boolean }> = ({ mobile }) => (
  <div className="rounded-md border border-line bg-surface" role="status" aria-label="正在加载设备列表">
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
        {[0, 1, 2, 3].map((i) => (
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

export const DeviceManagementPanel: React.FC = () => {
  const { logout } = useStore();
  const isMobile = useMobileLayout();
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [alerts, setAlerts] = useState<SecurityAlertRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadingAlerts, setLoadingAlerts] = useState(true);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [deviceType, setDeviceType] = useState("all");
  const [ip, setIp] = useState("");
  const [from, setFrom] = useState(() => toDateTimeLocal(Date.now() - 30 * 24 * 60 * 60 * 1000));
  const [to, setTo] = useState(() => toDateTimeLocal(Date.now()));
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [confirmDelete, setConfirmDelete] = useState<{ open: boolean; ids: string[] }>({ open: false, ids: [] });
  const [passwordModal, setPasswordModal] = useState<{ open: boolean; ids: string[] }>({ open: false, ids: [] });
  const [deleting, setDeleting] = useState(false);
  const [undoing, setUndoing] = useState<Record<string, boolean>>({});
  const [readingAlert, setReadingAlert] = useState<Record<string, boolean>>({});

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const fromTs = fromDateTimeLocal(from) ?? 0;
      const toTs = toDateTimeLocalEnd(to) ?? 0;
      const res = await userApi.listDevices({ q, deviceType, ip, from: fromTs, to: toTs, page, limit: PAGE_LIMIT });
      const nextDevices: DeviceRow[] = Array.isArray(res?.devices) ? res.devices : [];
      const nextTotal = typeof res?.total === "number" ? res.total : nextDevices.length;
      setDevices(nextDevices);
      setTotal(nextTotal);
      const nextPageCount = Math.max(1, Math.ceil(nextTotal / PAGE_LIMIT));
      if (page > nextPageCount) setPage(nextPageCount);
      setSelected((prev) => {
        const next: Record<string, boolean> = {};
        for (const d of nextDevices) {
          if (prev[d.id]) next[d.id] = true;
        }
        return next;
      });
    } catch (err) {
      setError(getErrorMessage(err, "加载设备列表失败，请稍后重试。"));
    } finally {
      setLoading(false);
    }
  }, [q, deviceType, ip, from, to, page]);

  const refreshAlerts = useCallback(async () => {
    setLoadingAlerts(true);
    setAlertsError(null);
    try {
      const res = await userApi.listSecurityAlerts({ onlyUnread: true });
      setAlerts(Array.isArray(res?.alerts) ? res.alerts : []);
    } catch (err) {
      setAlertsError(getErrorMessage(err, "加载安全提醒失败，请稍后重试。"));
    } finally {
      setLoadingAlerts(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    void refreshAlerts();
  }, [refreshAlerts]);

  const selectedIds = useMemo(() => devices.filter((d) => selected[d.id]).map((d) => d.id), [devices, selected]);
  const allChecked = devices.length > 0 && devices.every((d) => selected[d.id]);
  const pageCount = useMemo(() => Math.max(1, Math.ceil(total / PAGE_LIMIT)), [total]);

  const toggleAll = () => {
    if (allChecked) {
      setSelected({});
      return;
    }
    const next: Record<string, boolean> = {};
    for (const d of devices) next[d.id] = true;
    setSelected(next);
  };

  const toggleOne = (id: string) => setSelected((prev) => ({ ...prev, [id]: !prev[id] }));

  const onDelete = (ids: string[]) => {
    if (ids.length === 0) return;
    setConfirmDelete({ open: true, ids });
  };

  const runDelete = async (password: string, ids: string[]) => {
    setDeleting(true);
    try {
      if (ids.length === 1) {
        const res = await userApi.deleteDevice(ids[0], password);
        if (res?.self) {
          logout();
          window.location.reload();
          return;
        }
      } else {
        const res = await userApi.bulkDeleteDevices(ids, password);
        if (res?.selfDeleted) {
          logout();
          window.location.reload();
          return;
        }
      }
      setSelected({});
      toast({
        tone: "success",
        title: ids.length > 1 ? `已移除 ${ids.length} 台设备` : "已移除设备",
        description: "设备已自动登出，5 分钟内可在列表中撤销。",
      });
      await refresh();
    } finally {
      setDeleting(false);
    }
  };

  const undo = async (id: string) => {
    setUndoing((m) => ({ ...m, [id]: true }));
    try {
      await userApi.undoDeleteDevice(id);
      toast({ tone: "success", title: "已撤销移除", description: "设备已恢复登录状态。" });
      await refresh();
    } catch (err) {
      toast({ tone: "error", title: "撤销失败", description: getErrorMessage(err, "请稍后重试。") });
    } finally {
      setUndoing((m) => ({ ...m, [id]: false }));
    }
  };

  const markAlertRead = async (id: string) => {
    setReadingAlert((m) => ({ ...m, [id]: true }));
    try {
      await userApi.readSecurityAlert(id);
      toast({ tone: "success", title: "已标记为已读" });
      await refreshAlerts();
    } catch (err) {
      toast({ tone: "error", title: "标记失败", description: getErrorMessage(err, "请稍后重试。") });
    } finally {
      setReadingAlert((m) => ({ ...m, [id]: false }));
    }
  };

  return (
    <div className="space-y-4 font-ui text-ink" data-testid="device-management-panel">
      <Toaster />
      <section className="space-y-3" aria-labelledby="device-management-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="device-management-heading" className="m-0 text-base font-semibold leading-[1.45] text-ink">登录设备</h3>
            <p className="m-0 mt-1 text-[13px] leading-[1.55] text-ink-2">
              管理已登录设备。移除需要密码确认，设备会立即登出，5 分钟内可撤销。
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void refresh()} loading={loading} className="h-11 md:h-9">
            <RefreshCw aria-hidden="true" />
            刷新
          </Button>
        </div>

        <div className="space-y-3">
          <Field label="搜索设备">
            <Input
              leadingIcon={<Search aria-hidden="true" />}
              value={q}
              onChange={(event) => { setPage(1); setQ(event.target.value); }}
              placeholder="设备名 / 系统 / 地点"
              className="h-11 md:h-10"
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="设备类型">
              <Select
                aria-label="设备类型"
                options={DEVICE_TYPE_OPTIONS}
                value={deviceType}
                onValueChange={(value) => { setPage(1); setDeviceType(value); }}
                className="h-11 md:h-10"
              />
            </Field>
            <Field label="IP 地址">
              <Input
                value={ip}
                onChange={(event) => { setPage(1); setIp(event.target.value); }}
                placeholder="模糊匹配"
                className="h-11 md:h-10"
              />
            </Field>
            <Field label="起始时间">
              <Input
                type="datetime-local"
                value={from}
                onChange={(event) => { setPage(1); setFrom(event.target.value); }}
                className="h-11 md:h-10"
              />
            </Field>
            <Field label="截止时间">
              <Input
                type="datetime-local"
                value={to}
                onChange={(event) => { setPage(1); setTo(event.target.value); }}
                className="h-11 md:h-10"
              />
            </Field>
          </div>
        </div>

        {alertsError ? (
          <Banner
            tone="danger"
            title="加载安全提醒失败"
            action={<Button variant="secondary" size="sm" onClick={() => void refreshAlerts()} loading={loadingAlerts}>重试</Button>}
          >
            {alertsError}
          </Banner>
        ) : null}

        {alerts.length > 0 ? (
          <section className="rounded-md border border-line bg-surface" aria-labelledby="security-alerts-heading">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2.5">
              <h4 id="security-alerts-heading" className="m-0 flex items-center gap-1.5 text-sm font-semibold text-ink">
                <ShieldAlert className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                <span>安全提醒（{alerts.length}）</span>
              </h4>
              <Button variant="secondary" size="sm" onClick={() => void refreshAlerts()} loading={loadingAlerts} className="h-11 md:h-9">
                <RefreshCw aria-hidden="true" />
                刷新
              </Button>
            </div>
            <ul className="m-0 list-none divide-y divide-line p-0" aria-label="安全提醒列表">
              {alerts.slice(0, 3).map((a) => (
                <li key={a.id} className="px-3 py-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-medium text-ink">{a.title}</div>
                      <p className="m-0 mt-1 break-words text-[13px] leading-[1.55] text-ink-2">{a.message}</p>
                      <p className="m-0 mt-1 text-xs tabular-nums text-ink-3">{formatMinute(a.createdAt)}</p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void markAlertRead(a.id)}
                      loading={Boolean(readingAlert[a.id])}
                      aria-label={`将提醒“${a.title}”标记为已读`}
                      className="h-11 md:h-9"
                    >
                      标记已读
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
            {alerts.length > 3 ? (
              <p className="m-0 border-t border-line px-3 py-2 text-xs text-ink-3">
                还有 {alerts.length - 3} 条未读提醒，标记已读后将自动消失。
              </p>
            ) : null}
          </section>
        ) : null}

        {error && devices.length > 0 ? (
          <Banner
            tone="danger"
            title="刷新设备列表失败"
            action={<Button variant="secondary" size="sm" onClick={() => void refresh()}>重试</Button>}
          >
            {error}
          </Banner>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Checkbox
              label="全选当前页"
              checked={allChecked ? true : selectedIds.length > 0 ? "indeterminate" : false}
              disabled={devices.length === 0}
              onCheckedChange={toggleAll}
            />
            <span className="text-[13px] text-ink-2" aria-live="polite">已选 {selectedIds.length} / {devices.length}</span>
          </div>
          <Button
            variant="danger-ghost"
            size="sm"
            onClick={() => onDelete(selectedIds)}
            disabled={selectedIds.length === 0}
            className="h-11 md:h-9"
          >
            <Trash2 aria-hidden="true" />
            批量移除{selectedIds.length > 0 ? `（${selectedIds.length}）` : ""}
          </Button>
        </div>

        {loading && devices.length === 0 ? (
          <DeviceListSkeleton mobile={isMobile} />
        ) : error && devices.length === 0 ? (
          <div className="rounded-md border border-line bg-surface">
            <EmptyState
              icon={<AlertTriangle aria-hidden="true" />}
              title="无法加载设备列表"
              description={error}
              action={<Button variant="secondary" size="sm" onClick={() => void refresh()}>重试</Button>}
            />
          </div>
        ) : devices.length === 0 ? (
          <div className="rounded-md border border-line bg-surface">
            <EmptyState
              icon={<Monitor aria-hidden="true" />}
              title="暂无设备记录"
              description="调整搜索或筛选条件后重试；新设备登录后会显示在这里。"
              action={<Button variant="secondary" size="sm" onClick={() => void refresh()}>刷新</Button>}
            />
          </div>
        ) : isMobile ? (
          <ul className="m-0 list-none space-y-2 p-0" aria-label="设备列表">
            {devices.map((d) => {
              const now = Date.now();
              const canUndo = Boolean(d.undoUntil && d.undoUntil > now && d.deletedAt);
              return (
                <li key={d.id} className="rounded-md border border-line bg-surface p-3">
                  <div className="flex items-start gap-2">
                    <Checkbox
                      className="mt-0.5"
                      aria-label={`选择设备 ${d.deviceName}`}
                      checked={Boolean(selected[d.id])}
                      onCheckedChange={() => toggleOne(d.id)}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-medium text-ink">{d.deviceName}</div>
                      <div className="mt-0.5 break-words text-xs text-ink-3">{d.deviceModel || "-"}</div>
                    </div>
                  </div>
                  <div className="mt-2">
                    <DeviceStatusBadges device={d} />
                  </div>
                  <dl className="m-0 mt-3 grid grid-cols-1 gap-x-3 gap-y-2 text-[13px] min-[480px]:grid-cols-2">
                    <div className="min-w-0">
                      <dt className="text-xs text-ink-3">类型 / 系统</dt>
                      <dd className="m-0 break-words text-ink-2">{deviceTypeLabel(d.deviceType)} · {d.osInfo || "-"}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs text-ink-3">最后登录</dt>
                      <dd className="m-0 tabular-nums text-ink-2">{formatMinute(d.lastLoginAt)}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs text-ink-3">IP 地址</dt>
                      <dd className="m-0 break-all font-mono text-xs text-ink-2">{d.lastLoginIp || "-"}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-xs text-ink-3">地点</dt>
                      <dd className="m-0 break-words text-ink-2">{d.lastLoginLocation || "-"}</dd>
                    </div>
                    <div className="min-w-0 min-[480px]:col-span-2">
                      <dt className="text-xs text-ink-3">最后活跃</dt>
                      <dd className="m-0 tabular-nums text-ink-2">{formatMinute(d.lastSeenAt)}</dd>
                    </div>
                  </dl>
                  <div className="mt-3">
                    <DeviceActions
                      device={d}
                      canUndo={canUndo}
                      undoing={Boolean(undoing[d.id])}
                      onUndo={() => void undo(d.id)}
                      onRemove={() => onDelete([d.id])}
                      mobile
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="overflow-x-auto rounded-md border border-line bg-surface">
            <table className="w-full min-w-[860px] border-collapse text-sm" aria-label="设备列表">
              <thead className="bg-surface-2 text-xs text-ink-2">
                <tr>
                  <th scope="col" className="w-10 px-3 py-2.5 text-left">
                    <span className="sr-only">选择</span>
                  </th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">设备</th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">类型 / 系统</th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">最后登录</th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">IP / 地点</th>
                  <th scope="col" className="px-3 py-2.5 text-left font-medium">状态</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {devices.map((d) => {
                  const now = Date.now();
                  const canUndo = Boolean(d.undoUntil && d.undoUntil > now && d.deletedAt);
                  return (
                    <tr key={d.id} className="align-top text-ink-2">
                      <td className="border-t border-line px-3 py-2.5">
                        <Checkbox
                          aria-label={`选择设备 ${d.deviceName}`}
                          checked={Boolean(selected[d.id])}
                          onCheckedChange={() => toggleOne(d.id)}
                        />
                      </td>
                      <td className="border-t border-line px-3 py-2.5">
                        <div className="break-words font-medium text-ink">{d.deviceName}</div>
                        <div className="mt-0.5 break-words text-xs text-ink-3">{d.deviceModel || "-"}</div>
                      </td>
                      <td className="border-t border-line px-3 py-2.5">
                        <div>{deviceTypeLabel(d.deviceType)}</div>
                        <div className="mt-0.5 break-words text-xs text-ink-3">{d.osInfo || "-"}</div>
                      </td>
                      <td className="border-t border-line px-3 py-2.5">
                        <div className="tabular-nums">{formatMinute(d.lastLoginAt)}</div>
                        <div className="mt-0.5 flex items-center gap-1 text-xs tabular-nums text-ink-3">
                          <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>最后活跃 {formatMinute(d.lastSeenAt)}</span>
                        </div>
                      </td>
                      <td className="border-t border-line px-3 py-2.5">
                        <div className="break-all font-mono text-xs">{d.lastLoginIp || "-"}</div>
                        <div className="mt-0.5 break-words text-xs text-ink-3">{d.lastLoginLocation || "-"}</div>
                      </td>
                      <td className="border-t border-line px-3 py-2.5">
                        <DeviceStatusBadges device={d} />
                      </td>
                      <td className="border-t border-line px-3 py-2.5">
                        <DeviceActions
                          device={d}
                          canUndo={canUndo}
                          undoing={Boolean(undoing[d.id])}
                          onUndo={() => void undo(d.id)}
                          onRemove={() => onDelete([d.id])}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-col items-start justify-between gap-2 text-[13px] text-ink-2 sm:flex-row sm:items-center">
          <div>第 {page} / {pageCount} 页（共 {total} 台）</div>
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

      <ConfirmDialog
        open={confirmDelete.open}
        onOpenChange={(open) => { if (!open) setConfirmDelete({ open: false, ids: [] }); }}
        title="确认移除登录设备？"
        description={
          confirmDelete.ids.length === 1
            ? "移除后该设备将自动登出，并可在 5 分钟内撤销。"
            : `将移除选中的 ${confirmDelete.ids.length} 台设备，移除后将自动登出，并可在 5 分钟内撤销。`
        }
        confirmLabel="继续"
        cancelLabel="取消"
        tone="danger"
        icon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
        onConfirm={() => { setPasswordModal({ open: true, ids: confirmDelete.ids }); }}
      />

      <PasswordConfirmDialog
        open={passwordModal.open}
        title="请输入密码确认移除"
        onOpenChange={(open) => { if (!open) setPasswordModal({ open: false, ids: [] }); }}
        onConfirm={async (pw) => {
          await runDelete(pw, passwordModal.ids);
          setPasswordModal({ open: false, ids: [] });
        }}
        loading={deleting}
      />
    </div>
  );
};
