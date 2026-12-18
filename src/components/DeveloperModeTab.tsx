import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Download, FileText, RefreshCw, Trash2 } from "lucide-react";
import { cn } from "../lib/utils";
import { adminApi } from "../services/api";
import { clearClientLogs, getClientLogs, subscribeClientLogs, type ClientLogEntry } from "../lib/clientLogger";
import {
  Badge,
  Banner,
  Button,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Toaster,
  toast,
} from "./ui";

type ClientLevel = "all" | "error" | "warn" | "info" | "debug";
type BadgeVariant = "danger" | "warning" | "neutral" | "outline";

const LEVEL_OPTIONS = [
  { value: "all", label: "全部级别" },
  { value: "error", label: "error" },
  { value: "warn", label: "warn" },
  { value: "info", label: "info" },
  { value: "debug", label: "debug" },
];

const CLIENT_LEVEL_OPTIONS = [
  { value: "all", label: "全部" },
  { value: "error", label: "error" },
  { value: "warn", label: "warn" },
  { value: "info", label: "info" },
  { value: "debug", label: "debug" },
];

const levelBadgeVariant = (level: string): BadgeVariant => {
  const normalized = level.toLowerCase();
  if (normalized === "error") return "danger";
  if (normalized === "warn" || normalized === "warning") return "warning";
  if (normalized === "debug") return "outline";
  return "neutral";
};

const formatTs = (ts: number): string => {
  const d = new Date(ts);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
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

// datetime-local 默认精确到分钟；"截止时间"按整分钟包含，避免漏掉当前分钟内的日志。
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

const downloadText = (filename: string, content: string) => {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

const MetricCell: React.FC<{ label: string; value: React.ReactNode; detail?: React.ReactNode }> = ({ label, value, detail }) => (
  <div className="min-w-0 bg-surface p-4">
    <dt className="text-xs font-medium leading-[1.5] text-ink-3">{label}</dt>
    <dd className="m-0 mt-1 break-words text-[15px] font-semibold leading-[1.45] text-ink">{value}</dd>
    {detail ? <dd className="m-0 mt-1 break-words text-xs leading-[1.55] text-ink-2">{detail}</dd> : null}
  </div>
);

export const DeveloperModeTab: React.FC = () => {
  const [metrics, setMetrics] = useState<any>(null);
  const [metricsLoaded, setMetricsLoaded] = useState(false);
  const [loadingMetrics, setLoadingMetrics] = useState(true);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [backendLogs, setBackendLogs] = useState<any[]>([]);
  const [loadingBackendLogs, setLoadingBackendLogs] = useState(true);
  const [backendLogsError, setBackendLogsError] = useState<string | null>(null);
  const [backendLevel, setBackendLevel] = useState<string>("all");
  const [backendModule, setBackendModule] = useState<string>("");
  const [backendQ, setBackendQ] = useState<string>("");
  const [backendFrom, setBackendFrom] = useState<string>(() => toDateTimeLocal(Date.now() - 6 * 60 * 60 * 1000));
  const [backendTo, setBackendTo] = useState<string>(() => toDateTimeLocal(Date.now()));
  const [clientLevel, setClientLevel] = useState<ClientLevel>("all");
  const [clientQ, setClientQ] = useState("");
  const [clientFrom, setClientFrom] = useState<string>(() => toDateTimeLocal(Date.now() - 60 * 60 * 1000));
  const [clientTo, setClientTo] = useState<string>(() => toDateTimeLocal(Date.now()));
  const [clientLogs, setClientLogs] = useState<ClientLogEntry[]>(() => getClientLogs());

  useEffect(() => subscribeClientLogs(() => setClientLogs(getClientLogs())), []);

  const refreshMetrics = useCallback(async (silent = false) => {
    if (!silent) setLoadingMetrics(true);
    try {
      const res = await adminApi.getMetrics();
      setMetrics(res ?? null);
      setMetricsError(null);
    } catch (err) {
      setMetricsError(getErrorMessage(err, "加载服务器状态失败，请稍后重试。"));
    } finally {
      setMetricsLoaded(true);
      if (!silent) setLoadingMetrics(false);
    }
  }, []);

  const refreshBackendLogs = useCallback(async () => {
    setLoadingBackendLogs(true);
    setBackendLogsError(null);
    try {
      const from = fromDateTimeLocal(backendFrom) ?? Date.now() - 6 * 60 * 60 * 1000;
      const to = toDateTimeLocalEnd(backendTo) ?? Date.now();
      const res = await adminApi.getBackendLogs({
        level: backendLevel === "all" ? undefined : backendLevel,
        module: backendModule || undefined,
        q: backendQ || undefined,
        from,
        to,
        limit: 500,
      });
      setBackendLogs(Array.isArray(res?.logs) ? res.logs : []);
    } catch (err) {
      setBackendLogsError(getErrorMessage(err, "加载后端日志失败，请稍后重试。"));
    } finally {
      setLoadingBackendLogs(false);
    }
  }, [backendFrom, backendTo, backendLevel, backendModule, backendQ]);

  const refreshBackendLogsRef = useRef(refreshBackendLogs);
  useEffect(() => {
    refreshBackendLogsRef.current = refreshBackendLogs;
  }, [refreshBackendLogs]);

  useEffect(() => {
    void refreshMetrics();
    void refreshBackendLogsRef.current();
    const tick = () => {
      if (typeof document === "undefined" || !document.hidden) void refreshMetrics(true);
    };
    const timer = window.setInterval(tick, 5000);
    const onVisibility = () => {
      if (typeof document !== "undefined" && !document.hidden) void refreshMetrics(true);
    };
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(timer);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [refreshMetrics]);

  const filteredClientLogs = useMemo(() => {
    const from = fromDateTimeLocal(clientFrom) ?? 0;
    const to = toDateTimeLocalEnd(clientTo) ?? Date.now();
    return clientLogs.filter((l) => {
      if (l.ts < from || l.ts > to) return false;
      if (clientLevel !== "all" && l.level !== clientLevel) return false;
      if (clientQ && !l.msg.includes(clientQ)) return false;
      return true;
    });
  }, [clientLogs, clientLevel, clientQ, clientFrom, clientTo]);

  const exportClient = () => {
    try {
      downloadText(`client-logs-${Date.now()}.json`, JSON.stringify(filteredClientLogs, null, 2));
      toast({ tone: "success", title: "已导出前端日志", description: `共 ${filteredClientLogs.length} 条。` });
    } catch (err) {
      toast({ tone: "error", title: "导出失败", description: getErrorMessage(err, "无法创建下载文件。") });
    }
  };

  const exportBackend = () => {
    try {
      downloadText(`backend-logs-${Date.now()}.json`, JSON.stringify(backendLogs, null, 2));
      toast({ tone: "success", title: "已导出后端日志", description: `共 ${backendLogs.length} 条。` });
    } catch (err) {
      toast({ tone: "error", title: "导出失败", description: getErrorMessage(err, "无法创建下载文件。") });
    }
  };

  const handleClearClient = () => {
    clearClientLogs();
    setClientLogs(getClientLogs());
    toast({ tone: "success", title: "已清空前端日志" });
  };

  return (
    <div className="space-y-6 font-ui text-ink" data-testid="developer-mode-tab">
      <Toaster />
      <section className="space-y-3" aria-labelledby="dev-metrics-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="dev-metrics-heading" className="m-0 flex items-center gap-1.5 text-base font-semibold leading-[1.45] text-ink">
              <Activity className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
              <span>服务器状态</span>
            </h3>
            <p className="m-0 mt-1 text-xs leading-[1.55] text-ink-3">轮询刷新：5 秒（页面隐藏时暂停）</p>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void refreshMetrics()} loading={loadingMetrics} className="h-11 md:h-9">
            <RefreshCw aria-hidden="true" />
            刷新
          </Button>
        </div>

        {metricsError ? (
          <Banner
            tone="danger"
            title="加载服务器状态失败"
            action={<Button variant="secondary" size="sm" onClick={() => void refreshMetrics()}>重试</Button>}
          >
            {metricsError}
          </Banner>
        ) : null}

        {!metricsLoaded && !metricsError ? (
          <div
            className="grid grid-cols-1 gap-px overflow-hidden rounded-md border border-line bg-line min-[480px]:grid-cols-2 lg:grid-cols-3"
            role="status"
            aria-label="正在加载服务器状态"
          >
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="bg-surface p-4">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="mt-2 h-5 w-24" />
                <Skeleton className="mt-2 h-3 w-20" />
              </div>
            ))}
          </div>
        ) : metrics || !metricsError ? (
          <dl className="m-0 grid grid-cols-1 gap-px overflow-hidden rounded-md border border-line bg-line min-[480px]:grid-cols-2 lg:grid-cols-3">
            <MetricCell label="进程" value={`pid ${metrics?.pid ?? "-"}`} detail={metrics?.uptime ? `uptime ${Math.floor(metrics.uptime)}s` : "-"} />
            <MetricCell
              label="内存（进程）"
              value={metrics?.mem?.rss ? `${Math.round(metrics.mem.rss / 1024 / 1024)} MB` : "-"}
              detail={metrics?.mem?.heapUsed ? `heap ${Math.round(metrics.mem.heapUsed / 1024 / 1024)} MB` : null}
            />
            <MetricCell
              label="系统"
              value={metrics?.hostname ?? "-"}
              detail={Array.isArray(metrics?.loadavg) ? `load ${metrics.loadavg.map((n: any) => Number(n).toFixed(2)).join(" ")}` : null}
            />
            <MetricCell
              label="CPU（进程）"
              value={typeof metrics?.cpu?.percent === "number" ? `${metrics.cpu.percent.toFixed(1)}%` : "-"}
              detail={metrics?.cpuCount ? `${metrics.cpuCount} cores` : null}
            />
            <MetricCell
              label="磁盘"
              value={typeof metrics?.disk?.usedPercent === "number" ? `${metrics.disk.usedPercent.toFixed(1)}%` : "-"}
              detail={metrics?.disk?.usedBytes ? `${Math.round(metrics.disk.usedBytes / 1024 / 1024 / 1024)} GB used` : null}
            />
            <MetricCell
              label="网络 IO"
              value={metrics?.network?.io?.rxBytes ? `${Math.round(metrics.network.io.rxBytes / 1024 / 1024)} MB RX` : "-"}
              detail={metrics?.network?.io?.txBytes ? `${Math.round(metrics.network.io.txBytes / 1024 / 1024)} MB TX` : null}
            />
          </dl>
        ) : null}

        {Array.isArray(metrics?.processes?.list) ? (
          <div className="overflow-hidden rounded-md border border-line bg-surface">
            <div className="border-b border-line px-3 py-2.5 text-sm font-semibold text-ink">进程状态（Top）</div>
            <div className="max-h-[220px] overflow-auto">
              <table className="w-full min-w-[420px] border-collapse text-left font-mono text-xs" aria-label="进程状态（Top）">
                <thead className="bg-surface-2 text-ink-2">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">pid</th>
                    <th scope="col" className="px-3 py-2 font-medium">name</th>
                    <th scope="col" className="px-3 py-2 font-medium">cpu</th>
                    <th scope="col" className="px-3 py-2 font-medium">mem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {metrics.processes.list.slice(0, 30).map((p: any, i: number) => (
                    <tr key={`${p.pid || p.name}-${i}`} className="text-ink-2">
                      <td className="px-3 py-2">{p.pid ?? "-"}</td>
                      <td className="break-all px-3 py-2">{p.name ?? "-"}</td>
                      <td className="px-3 py-2">{p.cpu ?? "-"}</td>
                      <td className="px-3 py-2">{p.memPercent ?? p.mem ?? "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      <section className="space-y-3 border-t border-line pt-5" aria-labelledby="dev-client-logs-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="dev-client-logs-heading" className="m-0 text-base font-semibold leading-[1.45] text-ink">前端日志</h3>
            <p className="m-0 mt-1 text-xs leading-[1.55] text-ink-3">
              捕获 console 日志（最多 2000 条）；显示 {filteredClientLogs.length} / {clientLogs.length} 条。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger-ghost"
              size="sm"
              onClick={handleClearClient}
              disabled={clientLogs.length === 0}
              className="h-11 md:h-9"
            >
              <Trash2 aria-hidden="true" />
              清空
            </Button>
            <Button variant="secondary" size="sm" onClick={exportClient} className="h-11 md:h-9">
              <Download aria-hidden="true" />
              导出
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="级别">
            <Select
              aria-label="前端日志级别"
              options={CLIENT_LEVEL_OPTIONS}
              value={clientLevel}
              onValueChange={(value) => setClientLevel(value as ClientLevel)}
              className="h-11 md:h-10"
            />
          </Field>
          <Field label="起始时间">
            <Input
              type="datetime-local"
              value={clientFrom}
              onChange={(event) => setClientFrom(event.target.value)}
              className="h-11 md:h-10"
            />
          </Field>
          <Field label="截止时间">
            <Input
              type="datetime-local"
              value={clientTo}
              onChange={(event) => setClientTo(event.target.value)}
              className="h-11 md:h-10"
            />
          </Field>
          <Field label="关键字">
            <Input
              value={clientQ}
              onChange={(event) => setClientQ(event.target.value)}
              placeholder="搜索日志内容"
              className="h-11 md:h-10"
            />
          </Field>
        </div>

        {filteredClientLogs.length === 0 ? (
          <div className="rounded-md border border-line bg-surface">
            <EmptyState
              compact
              icon={<FileText aria-hidden="true" />}
              title="暂无日志"
              description={clientLogs.length === 0 ? "当前还没有捕获到前端日志。" : "调整级别、时间范围或关键字后重试。"}
            />
          </div>
        ) : (
          <ul className="m-0 max-h-[320px] list-none divide-y divide-line overflow-y-auto rounded-md border border-line bg-surface p-0" aria-label="前端日志列表">
            {filteredClientLogs.map((l, idx) => (
              <li
                key={`${l.ts}-${idx}`}
                className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-3 py-2 font-mono text-xs leading-[1.65] text-ink-2"
              >
                <Badge variant={levelBadgeVariant(l.level)} className="shrink-0 font-mono uppercase">{l.level}</Badge>
                <span className="shrink-0 tabular-nums text-ink-3">{formatTs(l.ts)}</span>
                <span className="min-w-0 flex-1 break-words text-ink">{l.msg}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3 border-t border-line pt-5" aria-labelledby="dev-backend-logs-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="dev-backend-logs-heading" className="m-0 text-base font-semibold leading-[1.45] text-ink">后端日志</h3>
            <p className="m-0 mt-1 text-xs leading-[1.55] text-ink-3">
              JSONL 日志（默认拉取最近 6 小时）；共 {backendLogs.length} 条。修改筛选项后点击「刷新」应用。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refreshBackendLogs()}
              loading={loadingBackendLogs}
              className="h-11 md:h-9"
            >
              <RefreshCw aria-hidden="true" />
              刷新
            </Button>
            <Button variant="secondary" size="sm" onClick={exportBackend} className="h-11 md:h-9">
              <Download aria-hidden="true" />
              导出
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="级别">
            <Select
              aria-label="后端日志级别"
              options={LEVEL_OPTIONS}
              value={backendLevel}
              onValueChange={setBackendLevel}
              className="h-11 md:h-10"
            />
          </Field>
          <Field label="模块">
            <Input
              value={backendModule}
              onChange={(event) => setBackendModule(event.target.value)}
              placeholder="模块（精确匹配）"
              className="h-11 md:h-10"
            />
          </Field>
          <Field label="关键字">
            <Input
              value={backendQ}
              onChange={(event) => setBackendQ(event.target.value)}
              placeholder="搜索日志内容"
              className="h-11 md:h-10"
            />
          </Field>
          <Field label="起始时间">
            <Input
              type="datetime-local"
              value={backendFrom}
              onChange={(event) => setBackendFrom(event.target.value)}
              className="h-11 md:h-10"
            />
          </Field>
          <Field label="截止时间">
            <Input
              type="datetime-local"
              value={backendTo}
              onChange={(event) => setBackendTo(event.target.value)}
              className="h-11 md:h-10"
            />
          </Field>
        </div>

        {backendLogsError ? (
          <Banner
            tone="danger"
            title="加载后端日志失败"
            action={<Button variant="secondary" size="sm" onClick={() => void refreshBackendLogs()}>重试</Button>}
          >
            {backendLogsError}
          </Banner>
        ) : null}

        {loadingBackendLogs && backendLogs.length === 0 && !backendLogsError ? (
          <div className="space-y-2 rounded-md border border-line bg-surface p-3" role="status" aria-label="正在加载后端日志">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-2">
                <Skeleton className="h-4 w-12 shrink-0" />
                <Skeleton className="h-4 flex-1" />
              </div>
            ))}
          </div>
        ) : !backendLogsError && backendLogs.length === 0 ? (
          <div className="rounded-md border border-line bg-surface">
            <EmptyState
              compact
              icon={<FileText aria-hidden="true" />}
              title="暂无日志"
              description="当前时间范围与筛选条件下没有后端日志。"
            />
          </div>
        ) : backendLogs.length > 0 ? (
          <ul className="m-0 max-h-[360px] list-none divide-y divide-line overflow-y-auto rounded-md border border-line bg-surface p-0" aria-label="后端日志列表">
            {backendLogs.map((l: any, idx: number) => {
              const msg = String(l?.msg || "");
              const isStack = msg.includes("\n") || msg.includes(" at ");
              const lines = msg.split("\n");
              const lvl = String(l?.level ?? "");
              return (
                <li
                  key={`${l.ts}-${idx}`}
                  className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-3 py-2 font-mono text-xs leading-[1.65] text-ink-2"
                >
                  <Badge variant={levelBadgeVariant(lvl)} className="shrink-0 font-mono uppercase">{lvl || "-"}</Badge>
                  <span className="shrink-0 tabular-nums text-ink-3">{formatTs(Number(l.ts) || 0)}</span>
                  {l.module ? <span className="shrink-0 break-all text-ink-3">[{l.module}]</span> : null}
                  <span className={cn("min-w-0 flex-1 break-words text-ink", isStack && "whitespace-pre-wrap")}>
                    {lines.map((line, i) => {
                      const isError = line.startsWith("Error") || line.includes("Error:");
                      const isAt = line.includes(" at ");
                      return (
                        <span key={i} className={cn(isError && "text-danger", isAt && "text-warning")}>
                          {line}
                          {i < lines.length - 1 ? "\n" : ""}
                        </span>
                      );
                    })}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
      </section>
    </div>
  );
};
